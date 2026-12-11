// Screenshots for the owner and admin user guide (docs/user-guide). Not part of the normal browser tests: it runs only
// with GUIDE_SHOTS=1, against the local Supabase stack, through the usual runner:
//
//   GUIDE_SHOTS=1 npm run e2e:local -- e2e/guide-admin.spec.ts
//
// It builds a believable season of mock exams once (realistic names, three exams at different stages, bookings in
// every state, students waiting for approval, staff) and keeps it, so the screenshots can be taken again without
// seeding again. The world's sign-in details live in the system temp folder only. Reset the local database
// (npx supabase db reset --local) to remove it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { ANON_KEY, SUPABASE_URL, clearLoginAttempts, createAccount, createPendingStudent, signInUI, svc, type TestAccount } from "./admin";
import { markAs, nextAs, seedMarkingExam } from "./marking";

test.skip(!process.env.GUIDE_SHOTS, "Guide screenshots run only with GUIDE_SHOTS=1");
test.describe.configure({ mode: "serial" });

const OUT = resolve(__dirname, "../../../docs/user-guide/images");
const WORLD = join(tmpdir(), "stem-guide-world.json");

type World = { admin: TestAccount; owner: TestAccount; maths: string; physics: string; chemistry: string; draft: string };
let world: World;

const must = <T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> => {
  if (r.error || r.data === null || r.data === undefined) throw new Error(`${what} failed: ${r.error?.message ?? "no row"}`);
  return r.data as NonNullable<T>;
};

async function callAs(who: TestAccount, fn: string, args: Record<string, unknown>): Promise<void> {
  const client = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const signed = await client.auth.signInWithPassword({ email: who.email, password: who.password });
  if (signed.error) throw new Error(`sign-in failed: ${signed.error.message}`);
  try {
    const r = await client.rpc(fn, args);
    if (r.error || r.data?.ok !== true) throw new Error(`${fn} failed: ${r.error?.message ?? JSON.stringify(r.data)}`);
  } finally {
    await client.auth.signOut({ scope: "local" });
  }
}

/** Gives an account a realistic name and email (the profile and the sign-in both). */
async function rename(who: string | { id: string; email: string }, first: string, last: string, school?: string): Promise<string> {
  const id = typeof who === "string" ? who : who.id;
  const email = `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, "") + "@example.com";
  const u = await svc().auth.admin.updateUserById(id, { email, email_confirm: true });
  if (u.error) throw new Error(`rename ${first} failed: ${u.error.message}`);
  must(await svc().from("profiles").update({ first_name: first, last_name: last, email }).eq("id", id).select("id").single(), "profile rename");
  if (school) await svc().from("student_details").update({ school }).eq("profile_id", id);
  if (typeof who !== "string") who.email = email; // the helpers sign in with it
  return email;
}

const STUDENTS: [string, string, string][] = [
  ["Aisha", "Rahman", "Harrow High School"],
  ["Ben", "Carter", "Whitmore High School"],
  ["Chloe", "Nguyen", "Harrow High School"],
  ["Dev", "Patel", "Rooks Heath School"],
  ["Ella", "Murphy", "Whitmore High School"],
  ["Farhan", "Ali", "Rooks Heath School"],
  ["Grace", "Okoye", "Harrow High School"],
  ["Hannah", "Kim", "Whitmore High School"],
  ["Isaac", "Mensah", "Rooks Heath School"],
  ["Jade", "Thompson", "Harrow High School"],
];
const MARKED_NAMES: [string, string][] = [
  ["Kiran", "Shah"], ["Leo", "Fernandes"], ["Maya", "Collins"], ["Nathan", "Brooks"], ["Olivia", "Hughes"],
  ["Priyanka", "Desai"], ["Rhys", "Evans"], ["Sofia", "Rossi"], ["Tom", "Walker"],
];

/** Moves a seeded exam (and its markers' approvals) to a real subject, renames it and its candidates. */
async function dress(
  examId: string,
  subjectId: number,
  title: string,
  code: string,
  names: [string, string][],
  daysAgo: number,
  firstIndex: number,
  payer: TestAccount,
): Promise<void> {
  const exam = must(await svc().from("exams").select("subject_id, exam_code").eq("id", examId).single(), "exam read");
  const starts = new Date(Date.now() - daysAgo * 86_400_000);
  starts.setUTCHours(9, 0, 0, 0);
  must(await svc().from("marker_approvals").update({ subject_id: subjectId }).eq("subject_id", exam.subject_id).select("marker_id"), "approvals move");
  must(await svc().from("exams").update({
        subject_id: subjectId,
        title,
        paper: "Paper 1",
        starts_at: starts.toISOString(),
        booking_deadline: new Date(starts.getTime() - 5 * 86_400_000).toISOString(),
        price_pence: 2500,
        exam_code: code,
      }).eq("id", examId).select("id").single(), "exam dress");
  const scripts = must(await svc().from("scripts").select("id, number").eq("exam_id", examId), "scripts read") as { id: string; number: string }[];
  for (const sc of scripts) await svc().from("scripts").update({ number: sc.number.replace(exam.exam_code, code) }).eq("id", sc.id);
  await callAs(payer, "marker_rates_set", { p_exam: examId, p_rates: [{ pence: 1250 }], p_reason: "Standard rate per script" });
  await svc().from("subjects").delete().eq("id", exam.subject_id);
  const booked = must(await svc().from("bookings").select("student_id").eq("exam_id", examId), "bookings read") as { student_id: string }[];
  for (const [i, b] of booked.entries()) {
    const [first, last] = names[i % names.length];
    await rename(b.student_id, first, last, "Harrow High School");
    await svc().from("student_details").update({ index_number: `SE-2026-${String(firstIndex + i).padStart(4, "0")}` }).eq("profile_id", b.student_id);
  }
  must(await svc().from("bookings").update({ amount_pence: 2500 }).eq("exam_id", examId).select("id"), "booking prices");
}

async function seedWorld(): Promise<World> {
  const inDays = (n: number, hour = 9) => {
    const d = new Date(Date.now() + n * 86_400_000);
    d.setUTCHours(hour, 0, 0, 0);
    return d.toISOString();
  };

  // Staff.
  const owner = await createAccount({ role: "owner", firstName: "Taylor" });
  await rename(owner, "Taylor", "Grant");
  const admin = await createAccount({ role: "admin", firstName: "Alex" });
  await rename(admin, "Alex", "Morgan");
  const teacher = await createAccount({ role: "teacher" });
  await rename(teacher.id, "Ravi", "Kumar");
  const tutor = await createAccount({ role: "tutor" });
  await rename(tutor.id, "Sarah", "Bennett");

  // Venues.
  const harrow = must(await svc().from("venues").insert({ name: "Harrow Centre", rooms: ["Main Hall", "Room 2"] }).select("id").single(), "venue").id;
  must(await svc().from("venues").insert({ name: "Croydon Centre", rooms: ["Hall A", "Hall B"] }).select("id").single(), "venue");

  // An upcoming Maths mock, at a centre or at home, with bookings in every state.
  const starts = inDays(24);
  const maths = must(
    await svc()
      .from("exams")
      .insert({
        subject_id: 1,
        title: "GCSE Maths Mock (Higher)",
        paper: "Paper 1",
        format: "both",
        starts_at: starts,
        duration_minutes: 90,
        price_pence: 2500,
        price_confirmed: true,
        booking_deadline: new Date(Date.parse(starts) - 5 * 86_400_000).toISOString(),
        status: "published",
        created_by: admin.id,
      })
      .select("id")
      .single(),
    "maths exam",
  ).id;
  const centre = must(await svc().from("exam_centres").insert({ exam_id: maths, venue_id: harrow, room: "Main Hall", seat_limit: 40 }).select("id").single(), "centre").id;
  const states = ["paid", "paid", "paid", "paid", "paid", "awaiting_payment", "awaiting_payment", "cancel_requested", "paid", "paid"] as const;
  for (const [i, [first, last, school]] of STUDENTS.entries()) {
    const s = await createAccount({ status: "active", indexNumber: `SE-2026-${String(1 + i).padStart(4, "0")}` });
    await rename(s.id, first, last, school);
    const home = i >= 8;
    must(
      await svc()
        .from("bookings")
        .insert({
          exam_id: maths,
          student_id: s.id,
          booked_by: s.id,
          status: states[i],
          amount_pence: 2500,
          sitting: home ? "home" : "centre",
          ...(home ? {} : { centre_id: centre }),
        })
        .select("id")
        .single(),
      "booking",
    );
    if (i < 4) {
      must(
        await svc().from("attendance").insert({ exam_id: maths, student_id: s.id, status: "present", marked_by: admin.id, marked_at: new Date().toISOString() }).select("exam_id").single(),
        "attendance",
      );
    }
  }

  // A draft for later in the season.
  const later = inDays(60);
  const draft = must(
    await svc()
      .from("exams")
      .insert({
        subject_id: 5,
        title: "GCSE Biology Mock",
        paper: "Paper 2",
        format: "in_person",
        starts_at: later,
        duration_minutes: 105,
        price_pence: 2500,
        price_confirmed: false,
        booking_deadline: new Date(Date.parse(later) - 5 * 86_400_000).toISOString(),
        status: "draft",
        created_by: admin.id,
      })
      .select("id")
      .single(),
    "draft exam",
  ).id;

  // Students waiting for approval.
  const p1 = await createPendingStudent({ parentEmail: "m.osei@example.com", parentName: "Mary Osei", firstName: "Kwame" });
  await rename(p1.id, "Kwame", "Osei", "Rooks Heath School");
  const p2 = await createPendingStudent({ parentEmail: "j.wright@example.com", parentName: "James Wright", firstName: "Lily" });
  await rename(p2.id, "Lily", "Wright", "Whitmore High School");

  // A Physics mock in marking: 5 scripts, 2 markers, 2 scripts marked.
  const phys = await seedMarkingExam({ scripts: 5, markers: 2 });
  await rename(phys.admin, "Jordan", "Lee");
  await rename(phys.markers[0], "Priya", "Shah");
  await rename(phys.markers[1], "Daniel", "Okafor");
  await dress(phys.examId, 3, "A-level Physics Mock", "PHYSICS-P1-2026-12", MARKED_NAMES.slice(0, 5), 3, 11, phys.admin);
  for (const marks of [[4, 3, 12], [3, 2, 10]]) await markAs(phys.marker, await nextAs(phys.marker, phys.examId), marks);

  // A Chemistry mock, marked and approved, ready for results.
  const chem = await seedMarkingExam({ scripts: 4 });
  await rename(chem.admin, "Sam", "Patel");
  await rename(chem.marker, "Grace", "Liu");
  await dress(chem.examId, 4, "GCSE Chemistry Mock", "CHEMISTRY-P1-2026-12", MARKED_NAMES.slice(5), 8, 21, chem.admin);
  for (const marks of [[5, 4, 13], [4, 3, 11], [3, 2, 8], [2, 1, 6]]) await markAs(chem.marker, await nextAs(chem.marker, chem.examId), marks);
  await callAs(chem.admin, "marking_approve", { p_exam: chem.examId });

  return { admin, owner, maths, physics: phys.examId, chemistry: chem.examId, draft };
}

async function worldExists(w: World): Promise<boolean> {
  const { data } = await svc().from("profiles").select("id").eq("id", w.admin.id).maybeSingle();
  return Boolean(data);
}

test.beforeAll(async () => {
  test.setTimeout(600_000);
  mkdirSync(OUT, { recursive: true });
  if (existsSync(WORLD)) {
    const saved = JSON.parse(readFileSync(WORLD, "utf8")) as World;
    if (await worldExists(saved)) world = saved;
  }
  if (!world) {
    world = await seedWorld();
    writeFileSync(WORLD, JSON.stringify(world));
  }
});

test.beforeEach(async () => {
  await clearLoginAttempts();
});

async function shot(page: Page, name: string, opts: { full?: boolean } = {}): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  if (!opts.full) {
    await page.screenshot({ path: join(OUT, `${name}.png`) });
    return;
  }
  // A full-page capture with a tall window, so the side menu (full window height) runs to the bottom.
  const size = page.viewportSize()!;
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: size.width, height });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  await page.setViewportSize(size);
}

async function signIn(page: Page, who: TestAccount): Promise<void> {
  await signInUI(page, who.email, who.password);
  await expect(page).not.toHaveURL(/\/login/);
}

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

test("sign-in and home", async ({ page }) => {
  await page.goto("/login");
  await shot(page, "01-sign-in");
  await signIn(page, world.admin);
  await page.goto("/admin");
  await shot(page, "02-admin-home", { full: true });
});

/** A 4-page question paper that looks like one. */
async function questionPaper(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= 4; i++) {
    const p = doc.addPage([595.28, 841.89]);
    p.drawText("GCSE Mathematics Mock (Higher), Paper 1", { x: 60, y: 780, size: 14, font: bold });
    p.drawText(`Page ${i} of 4`, { x: 60, y: 760, size: 10, font });
    p.drawText(`${i}.  Answer all parts of this question in the space provided.`, { x: 60, y: 700, size: 12, font });
  }
  return Buffer.from(await doc.save());
}

test("dialogs: new exam, upload paper, invite staff", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, world.admin);

  // New exam: the form, partly filled in, not saved.
  await page.goto("/admin/exams");
  await page.getByRole("button", { name: "New exam" }).click();
  const form = page.getByRole("form", { name: "New exam" });
  await form.getByLabel("Subject", { exact: true }).selectOption({ label: "Physics" });
  await form.getByLabel("Title").fill("A-level Physics Mock");
  await form.getByLabel("Paper (optional)").fill("Paper 2");
  const centre = form.getByRole("group", { name: "Centre 1" });
  await centre.getByLabel("Venue", { exact: true }).selectOption({ label: "Harrow Centre" });
  await centre.getByLabel("Room", { exact: true }).selectOption("Main Hall");
  await centre.getByLabel("Seat limit").fill("40");
  const ymd = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  await form.getByLabel("Exam date (UK time)").fill(ymd(45));
  await form.getByLabel("Start time (UK time)").fill("09:30");
  await form.getByLabel("Duration (minutes)").fill("120");
  await form.getByLabel("Booking deadline date").fill(ymd(38));
  await form.getByLabel("Booking deadline time").fill("17:00");
  await form.getByLabel("Price (£)").fill("25.00");
  await page.evaluate(() => document.fonts.ready);
  await form.screenshot({ path: join(OUT, "05b-new-exam-form.png") });

  // Upload paper: once, on the Maths mock.
  await page.goto(`/admin/exams/${world.maths}`);
  await expect(page.getByRole("button", { name: "Upload paper" })).toBeVisible();
  if (await page.getByText("No paper has been uploaded yet.").isVisible()) {
    await page.getByRole("button", { name: "Upload paper" }).click();
    await page.locator("input[type=file]").setInputFiles({ name: "maths-paper-1.pdf", mimeType: "application/pdf", buffer: await questionPaper() });
    await shot(page, "06b-upload-paper");
    await page.getByRole("dialog").getByRole("button", { name: "Upload", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Paper version 1 uploaded" })).toBeVisible();
  }

  // Invite staff: filled in, not sent.
  await page.goto("/admin/accounts");
  await page.getByRole("button", { name: "Invite staff" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill("r.osei@example.com");
  await dialog.getByLabel("First name").fill("Rachel");
  await dialog.getByLabel("Last name").fill("Osei");
  await shot(page, "03b-invite-staff");
});

const PAGES: [string, (w: World) => string, boolean][] = [
  ["03-accounts", () => "/admin/accounts", false],
  ["04-venues", () => "/admin/venues", false],
  ["05-exams", () => "/admin/exams", false],
  ["06-exam-page", (w) => `/admin/exams/${w.maths}`, true],
  ["07-exam-structure", (w) => `/admin/exams/${w.physics}/structure`, false],
  ["08-bookings", () => "/admin/bookings", false],
  ["09-finance", () => "/admin/finance", true],
  ["11-attendance", () => "/admin/attendance", false],
  ["11b-attendance-register", (w) => `/admin/attendance/${w.maths}`, true],
  ["12-scripts", () => "/admin/scripts", true],
  ["13-marking", () => "/admin/marking", true],
  ["14-markers", () => "/admin/marking/markers", true],
  ["15-marking-statistics", (w) => `/admin/marking/${w.physics}/statistics`, true],
  ["16-marking-approval", (w) => `/admin/marking/${w.physics}/approval`, true],
  ["16b-marking-approved", (w) => `/admin/marking/${w.chemistry}/approval`, true],
  ["17-marker-payments", () => `/admin/marking/payments?month=${ukMonth()}`, true],
  ["18-results", () => "/admin/results", false],
];

/** This month in UK time, as the payments page takes it (2026-12). */
function ukMonth(): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit" }).formatToParts(new Date());
  return `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}`;
}

test("admin pages", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, world.admin);
  for (const [name, path, full] of PAGES) {
    await page.goto(path(world));
    await shot(page, name, { full });
  }

  // The bookings list, further down the bookings page.
  await page.goto("/admin/bookings");
  await page.getByRole("heading", { name: "Bookings", exact: true }).evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.evaluate(() => window.scrollBy(0, -24));
  await shot(page, "08b-bookings-list");

  // Results: prepared, with grade boundaries saved, once.
  await page.goto(`/admin/results/${world.chemistry}`);
  const prepare = page.getByRole("button", { name: "Prepare results" });
  await expect(page.getByRole("button", { name: "Add a grade" })).toBeVisible();
  if (await page.getByText("There are no candidates to show yet.").isVisible()) {
    await prepare.click();
    await expect(page.getByTestId("results-counts")).toBeVisible();
  }
  if (await page.getByText("No grades are set.").isVisible()) {
    const grades: [string, string][] = [["9", "20"], ["7", "16"], ["5", "12"], ["4", "9"]];
    for (let i = 0; i < grades.length; i++) await page.getByRole("button", { name: "Add a grade" }).click();
    for (const [i, [label, lowest]] of grades.entries()) {
      await page.getByLabel(`Grade ${i + 1} label`).fill(label);
      await page.getByLabel(`Grade ${i + 1} lowest mark`).fill(lowest);
    }
    await page.getByRole("button", { name: "Save boundaries" }).click();
    await expect(page.getByTestId("results-grades")).toBeVisible();
  }
  await page.reload();
  await shot(page, "19-results-exam", { full: true });
});

test("owner staff", async ({ page }) => {
  await signIn(page, world.owner);
  await page.goto("/owner/staff");
  await shot(page, "24-owner-staff");
  await page.getByRole("button", { name: "Invite staff" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill("j.lee@example.com");
  await dialog.getByLabel("First name").fill("Jamie");
  await dialog.getByLabel("Last name").fill("Lee");
  await dialog.getByLabel("Role").selectOption("admin");
  await shot(page, "25-owner-invite-admin");
});
