import { expect, test, type Page } from "@playwright/test";
import { SUPABASE_URL, cleanupKeepingRecords, createAccount, signInUI, svc, type TestAccount } from "./admin";
import type { Login } from "./marking";
import { LEAD_NOTE, REASON, bookingOf, link, progressHistory, type History } from "./progress";
import { noSidewaysScroll } from "./scripts";

// What staff read of a child's progress and results (Phase 4B Task 8): a Maths teacher's "Results" list, an exam's names and
// index numbers, a child's page showing the Maths line only, a result with the marked script and no statement or re-mark; a
// Physics tutor's "My students" and the child's dashboard with every subject; an admin opening "Progress" from the accounts
// list; a Physics result that is not found for a Maths teacher; and no fee, re-mark or marker's name in anything the browser
// is sent. Serial, against the local stack, on the stand-in server: run it from apps/web with
//   E2E_PORT=3006 node e2e-local.mjs e2e/progress-staff.spec.ts
//
// Published results are frozen by the database, so this spec cannot remove what it makes: the exams, scripts, bookings and
// accounts stay in the local database (rebuilt with "npx supabase db reset --local"). Everything it makes is unique to the
// run. It runs on the local stack only.
test.skip(!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SUPABASE_URL), "publishes results, which the database never lets go of: local stack only");
test.describe.configure({ mode: "serial" });

const RUN = crypto.randomUUID().slice(0, 6).replace(/[0-9]/g, "x");
const WIDTHS = [1440, 820, 390] as const;
const NOT_FOUND = "This page could not be found";

let h: History;
let teacher: TestAccount; // Maths
let tutor: TestAccount; // of the first child only
let latestMaths: string; // the booking of the first child's newest Maths result
let latestPhysics: string; // the booking of the first child's newest Physics result
let secondChildResult: string;
const bodies: string[] = [];

async function signIn(page: Page, who: Login, home: RegExp): Promise<void> {
  await signInUI(page, who.email, who.password);
  await expect(page).toHaveURL(home);
}

/** Every text body the browser gets from this site or the stack, so a response that holds a secret is found. */
function watch(page: Page) {
  page.on("response", async (r) => {
    if (!/json|text|x-component/.test(r.headers()["content-type"] ?? "")) return;
    try {
      bodies.push(await r.text());
    } catch {
      // A body that went away with a navigation.
    }
  });
}

/** How many times the script of a booking has been opened, as the audit log records it. */
async function openings(bookingId: string): Promise<number> {
  const r = await svc().from("audit_log").select("id", { count: "exact", head: true }).eq("action", "result_script_viewed").eq("target_id", bookingId);
  if (r.error) throw new Error(`audit read failed: ${r.error.message}`);
  return r.count ?? 0;
}

test.beforeAll(async () => {
  test.setTimeout(1_200_000);
  h = await progressHistory(RUN, { first: `Amara${RUN}`, second: `Ben${RUN}` });
  teacher = await createAccount({ role: "teacher", status: "active", firstName: "Maths" });
  tutor = await createAccount({ role: "tutor", status: "active", firstName: "Physics" });
  const linked = await svc().from("teacher_subjects").insert({ teacher_id: teacher.id, subject_id: h.mathsId });
  if (linked.error) throw new Error(`teacher link failed: ${linked.error.message}`);
  const tutored = await svc().from("tutor_students").insert({ tutor_id: tutor.id, student_id: h.first.account.id });
  if (tutored.error) throw new Error(`tutor link failed: ${tutored.error.message}`);
  latestMaths = await bookingOf(h.first.maths[1].examId, h.first.account.id);
  latestPhysics = await bookingOf(h.first.physics[3].examId, h.first.account.id);
  secondChildResult = await bookingOf(h.second.physics.examId, h.second.account.id);
});

// The accounts that can go are removed; those the database keeps for ever (published results) are renamed "kept-...".
test.afterAll(async () => {
  await cleanupKeepingRecords();
});

test("the teacher's Results lists the Maths exams, and an exam shows names and index numbers", async ({ page }) => {
  watch(page);
  await signIn(page, teacher, /\/teacher$/);
  await page.getByRole("link", { name: "Results", exact: true }).first().click();
  await expect(page).toHaveURL(/\/teacher\/results$/);
  const exams = page.getByTestId("results-exam");
  await expect(exams).toHaveCount(2);
  for (const e of h.first.maths) await expect(exams.filter({ hasText: e.title })).toHaveCount(1);
  for (const e of h.first.physics) await expect(exams.filter({ hasText: e.title })).toHaveCount(0);
  await expect(exams.first()).toContainText("GCSE");
  await expect(exams.first()).toContainText("Maths");
  await noSidewaysScroll(page, "the teacher's results list", WIDTHS);

  await exams.filter({ hasText: h.first.maths[0].title }).getByRole("link").click();
  await expect(page).toHaveURL(/\/teacher\/results\/[0-9a-f-]{36}$/);
  const row = page.getByTestId("results-row");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(`${h.first.firstName} Tester`);
  await expect(row).toContainText(h.first.account.indexNumber ?? "");
  await expect(row.getByRole("link", { name: "Result" })).toBeVisible();
  await noSidewaysScroll(page, "an exam's results", WIDTHS);

  // A Physics exam is not theirs: the page that is not there.
  await page.goto(`/teacher/results/${h.first.physics[0].examId}`);
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
});

test("opening a child shows the Maths line only, and its result shows the marked script", async ({ page }) => {
  watch(page);
  await signIn(page, teacher, /\/teacher$/);
  await page.goto("/teacher/results");
  await page.getByTestId("results-exam").filter({ hasText: h.first.maths[1].title }).getByRole("link").click();
  await page.getByTestId("results-row").getByRole("link", { name: "Progress" }).click();
  await expect(page).toHaveURL(new RegExp(`/staff/students/${h.first.account.id}$`));
  await expect(page.getByTestId("staff-student")).toHaveText(`${h.first.firstName} Tester`);
  await expect(page.getByTestId("staff-index")).toHaveText(h.first.account.indexNumber ?? "");
  const cards = page.getByTestId("progress-card");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Maths");
  await expect(cards).toContainText("42% → 71%");
  await expect(page.getByText("Physics")).toHaveCount(0);
  await expect(page.getByTestId("staff-latest-result")).toHaveCount(2);
  await noSidewaysScroll(page, "a child's staff page", WIDTHS);

  // The line page: its own back link, and results that open on the staff pages.
  await cards.click();
  await expect(page).toHaveURL(new RegExp(`/staff/students/${h.first.account.id}/${h.mathsId}/gcse$`));
  await expect(page.getByTestId("progress-point")).toHaveCount(2);
  await expect(page.getByRole("link", { name: "Back to my account" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: `Back to ${h.first.firstName} Tester` })).toBeVisible();
  const hrefs = await page.getByTestId("progress-point").getByRole("link").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  expect(hrefs.every((x) => x?.startsWith("/staff/results/"))).toBe(true);
  await noSidewaysScroll(page, "a staff line page", WIDTHS);
  await page.goto(`/staff/students/${h.first.account.id}/${h.physicsId}/gcse`);
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
});

test("result_page_for_staff_has_no_statement_or_remark, and opening the script is recorded once", async ({ page }) => {
  watch(page);
  await signIn(page, teacher, /\/teacher$/);
  await page.goto(`/staff/students/${h.first.account.id}`);
  await expect(page.getByTestId("staff-latest-result")).toHaveCount(2);
  // Links to a result are not prefetched, so looking at the child's page opens no script.
  const before = await openings(latestMaths);
  await page.waitForLoadState("networkidle");
  expect(await openings(latestMaths)).toBe(before);

  await page.getByTestId("staff-latest-result").filter({ hasText: h.first.maths[1].title }).getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/staff/results/${latestMaths}$`));
  await expect(page.getByTestId("result-student")).toContainText(`${h.first.firstName} Tester`);
  await expect(page.getByTestId("result-student")).toContainText(h.first.account.indexNumber ?? "");
  await expect(page.getByTestId("result-total")).toContainText("out of");
  await expect(page.getByTestId("result-script")).toBeVisible();
  await expect(page.getByTestId("pages-viewer-page").locator("img")).toBeVisible();
  await expect(page.locator('[data-annotation-kind="tick"]').first()).toBeAttached();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Well set out").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Download results statement" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ask for a re-mark" })).toHaveCount(0);
  await expect(page.getByText("re-mark", { exact: false })).toHaveCount(0);
  await expect(page.getByRole("link", { name: `Back to ${h.first.firstName} Tester` })).toBeVisible();
  await noSidewaysScroll(page, "a result for staff", WIDTHS);
  // One render, one opening of the script.
  expect(await openings(latestMaths)).toBe(before + 1);
});

test("physics_result_is_not_found_for_a_maths_teacher", async ({ page }) => {
  await signIn(page, teacher, /\/teacher$/);
  await page.goto(`/staff/results/${latestPhysics}`);
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
  await expect(page.getByTestId("result-script")).toHaveCount(0);
  // Exactly what a result that does not exist gets, and a child they have no results of.
  await page.goto(`/staff/results/${crypto.randomUUID()}`);
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
  await page.goto(`/staff/students/${h.second.account.id}`);
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
  await page.goto(`/staff/results/${secondChildResult}`);
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
  expect(await openings(latestPhysics)).toBe(0);
});

test("the tutor's My students lists the child, whose dashboard shows every subject", async ({ page }) => {
  watch(page);
  await signIn(page, tutor, /\/tutor$/);
  const list = page.getByTestId("tutor-student");
  await expect(page.getByRole("heading", { name: "My students" })).toBeVisible();
  await expect(list).toHaveCount(1);
  await expect(list).toContainText(`${h.first.firstName} Tester`);
  await expect(list).toContainText("6 results");
  await expect(page.getByText(h.second.firstName)).toHaveCount(0);
  await noSidewaysScroll(page, "the tutor's home", WIDTHS);

  await list.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/staff/students/${h.first.account.id}$`));
  const cards = page.getByTestId("progress-card");
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({ hasText: "Physics" })).toContainText("Grade 6 → 6 → 7");
  await expect(cards.filter({ hasText: "Maths" })).toContainText("42% → 71%");
  await noSidewaysScroll(page, "the tutor's view of a child", WIDTHS);

  // A child who is not theirs is not found.
  await page.goto(`/staff/students/${h.second.account.id}`);
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
  // And the tutor is not sent to a teacher's page.
  await page.goto("/teacher/results");
  await expect(page).toHaveURL(/\/tutor$/);
});

test("the admin opens Progress from the accounts list", async ({ page }) => {
  watch(page);
  await signIn(page, h.admin, /\/admin$/);
  await page.goto(`/admin/accounts?q=${encodeURIComponent(h.first.account.email)}`);
  const row = page.getByRole("row", { name: new RegExp(h.first.account.email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) });
  await expect(row).toHaveCount(1);
  await row.getByRole("link", { name: "Progress" }).click();
  await expect(page).toHaveURL(new RegExp(`/staff/students/${h.first.account.id}$`));
  await expect(page.getByTestId("staff-student")).toHaveText(`${h.first.firstName} Tester`);
  await expect(page.getByTestId("progress-card")).toHaveCount(2);
  await expect(page.getByTestId("staff-latest-result")).toHaveCount(5);
  await noSidewaysScroll(page, "the admin's view of a child", WIDTHS);
  await page.getByTestId("staff-latest-result").filter({ hasText: h.first.physics[3].title }).getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/staff/results/${latestPhysics}$`));
  await expect(page.getByTestId("result-script")).toBeVisible();
  await expect(page.getByTestId("topics-to-revise")).toContainText("Electricity");
  await expect(page.getByRole("button", { name: "Download results statement" })).toHaveCount(0);
});

test("a student or a parent is sent away from the staff pages", async ({ page }) => {
  await signIn(page, h.first.account, /\/student$/);
  await page.goto(`/staff/students/${h.first.account.id}`);
  await expect(page).toHaveURL(/\/student$/);
  await page.goto(`/staff/results/${latestPhysics}`);
  await expect(page).toHaveURL(/\/student$/);
});

// Notes (Phase 4B Task 10): who may write one, the live count, a failed write that keeps the text, and the limit counted in
// characters (an emoji is one).
test("a teacher writes a note on the line page: a failed write keeps the text, 1,000 emoji are accepted", async ({ page }) => {
  await signIn(page, teacher, /\/teacher$/);
  await page.goto(`/staff/students/${h.first.account.id}/${h.mathsId}/gcse`);
  await expect(page.getByRole("heading", { name: "Write a note" })).toBeVisible();
  const box = page.getByTestId("note-input");
  const count = page.getByTestId("note-count");

  // 1,001 characters: refused, and what was typed stays.
  await box.fill("a".repeat(1001));
  await expect(count).toHaveText("1,001 / 1,000");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByTestId("note-error")).toHaveText("Write a note of 1 to 1,000 characters.");
  await expect(box).toHaveValue("a".repeat(1001));
  await expect(page.getByTestId("note")).toHaveCount(0);

  // Spaces, tabs and line breaks at the ends are not counted; no-break spaces are.
  await box.fill(`\t \r\n${"😀".repeat(1000)}\n `);
  await expect(count).toHaveText("1,000 / 1,000");
  await box.fill(` ${"😀".repeat(1000)}`);
  await expect(count).toHaveText("1,001 / 1,000");
  await box.fill("😀".repeat(1001));
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByTestId("note-error")).toBeVisible();

  // 1,000 emoji: saved whole.
  await box.fill("😀".repeat(1000));
  await page.getByRole("button", { name: "Save note" }).click();
  const note = page.getByTestId("note");
  await expect(note).toHaveCount(1);
  await expect(note.getByTestId("note-body")).toHaveText("😀".repeat(1000));
  await expect(box).toHaveValue("");
  await expect(note.getByRole("button", { name: "Edit" })).toBeVisible();
  await noSidewaysScroll(page, "a staff line page with a note", WIDTHS);

  // The note is on the line, not on the result page of either exam.
  await page.goto(`/staff/results/${latestMaths}`);
  await expect(page.getByTestId("note")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Write a note" })).toBeVisible();
});

test("the tutor may write on the child's Physics line, and an admin reads notes but cannot write one", async ({ page }) => {
  await signIn(page, tutor, /\/tutor$/);
  await page.goto(`/staff/students/${h.first.account.id}/${h.physicsId}/gcse`);
  await expect(page.getByRole("heading", { name: "Write a note" })).toBeVisible();
  await page.getByTestId("note-input").fill("Keep going with Waves.");
  await page.getByRole("button", { name: "Save note" }).click();
  const note = page.getByTestId("note");
  await expect(note).toHaveCount(1);
  await expect(note.getByTestId("note-signature")).toContainText(", tutor");
  await expect(note.getByRole("button", { name: "Withdraw note" })).toBeVisible();

  // The admin sees it with Hide note and nothing else.
  await page.context().clearCookies();
  await signIn(page, h.admin, /\/admin$/);
  await page.goto(`/staff/students/${h.first.account.id}/${h.physicsId}/gcse`);
  const seen = page.getByTestId("note").filter({ hasText: "Keep going with Waves." });
  await expect(seen).toHaveCount(1);
  await expect(seen.getByRole("button", { name: "Hide note" })).toBeVisible();
  await expect(seen.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await expect(seen.getByRole("button", { name: "Withdraw note" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Write a note" })).toHaveCount(0);

  // The tutor withdraws it: the admin still reads it, labelled, with no Hide note.
  await page.context().clearCookies();
  await signIn(page, tutor, /\/tutor$/);
  await page.goto(`/staff/students/${h.first.account.id}/${h.physicsId}/gcse`);
  const mine = page.getByTestId("note").filter({ hasText: "Keep going with Waves." });
  await mine.getByRole("button", { name: "Withdraw note" }).click();
  await mine.getByRole("button", { name: "Yes, withdraw it" }).click();
  await expect(page.getByTestId("note")).toHaveCount(0);
  await page.context().clearCookies();
  await signIn(page, h.admin, /\/admin$/);
  await page.goto(`/staff/students/${h.first.account.id}/${h.physicsId}/gcse`);
  const gone = page.getByTestId("note").filter({ hasText: "Keep going with Waves." });
  await expect(gone.getByTestId("note-withdrawn")).toHaveText("Withdrawn by the writer");
  await expect(gone.getByRole("button")).toHaveCount(0);
});

// Phase 4B Task 12: "Tell parents" on /admin/series. The first child's first Physics exam is in the run's series; once a
// parent is linked, that is one child to tell. Email is off on the local stack, so the notice is queued and nothing is sent.
test("the admin finishes the series, sees how many will be emailed, tells parents and is told how many were queued", async ({ page }) => {
  const told = await createAccount({ role: "parent", status: "active", firstName: "Told" });
  await link(told, h.first.account.id);
  await signIn(page, h.admin, /\/admin$/);
  await page.goto("/admin/series");
  const row = page.getByRole("listitem").filter({ hasText: h.seriesName });
  await expect(row).toHaveCount(1);
  // Only a finished series can be told about.
  await expect(row.getByRole("button", { name: "Tell parents" })).toHaveCount(0);
  await row.getByRole("button", { name: "Finished" }).click();
  await expect(page.getByText("Series marked finished.")).toBeVisible();

  await row.getByRole("button", { name: "Tell parents" }).click();
  const panel = row.getByTestId("tell-parents");
  await expect(panel.getByTestId("tell-parents-question")).toHaveText("This will email the parents of 1 child.");
  await noSidewaysScroll(page, "the series page asking to tell parents", WIDTHS);
  await panel.getByRole("button", { name: "Tell parents" }).click();
  await expect(page.getByText("Queued emails to the parents of 1 child.")).toBeVisible();
  await expect(row.getByTestId("tell-parents")).toHaveCount(0);

  // One notice for the child and the series, waiting for the sender.
  const series = (await svc().from("exam_series").select("id").eq("name", h.seriesName).single()).data!.id as string;
  const notices = await svc().from("script_notices").select("id, student_id").eq("kind", "report_ready").eq("series_id", series);
  expect(notices.data).toEqual([expect.objectContaining({ student_id: h.first.account.id })]);

  // Pressing again finds nobody new to tell, and offers nothing to send.
  await row.getByRole("button", { name: "Tell parents" }).click();
  await expect(panel.getByTestId("tell-parents-question")).toHaveText("There are no parents to email for this series.");
  await expect(panel).toContainText("The parents of 1 child were told before and are not emailed again.");
  await expect(panel.getByRole("button", { name: "Tell parents" })).toHaveCount(0);
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(row.getByTestId("tell-parents")).toHaveCount(0);
});

test("no response on these pages carries a fee, a re-mark or a marker's name", async () => {
  const markers = [...h.first.physics, ...h.first.maths].flatMap((e) => e.markers.map((m) => m.email));
  const secrets = [LEAD_NOTE, REASON, ...markers];
  expect(bodies.length).toBeGreaterThan(0);
  for (const body of bodies) {
    for (const secret of secrets) expect(body, secret).not.toContain(secret);
    for (const word of ["fee_pence", "feePence", "remark_fee", "request_id", "lead_note", "sent_back_note"]) expect(body, word).not.toContain(word);
  }
});
