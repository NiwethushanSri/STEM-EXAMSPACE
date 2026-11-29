import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ANON_KEY, SUPABASE_URL, cleanupKeepingRecords, createAccount, signInUI, svc, type TestAccount } from "./admin";
import { makeLead, nextAs, seedMarkingExam, type Login } from "./marking";
import { noSidewaysScroll } from "./scripts";

// What families read (Phase 4A Task 7): a parent of two children reads their published results and the annotated script,
// downloads the statement, and is told nothing of anyone else. Serial, against the local stack.
//
// Published results are frozen by the database (result_versions refuses every update and delete), so this spec cannot
// remove what it makes: the exams, scripts, bookings and accounts stay in the local database (rebuilt with
// "npx supabase db reset --local"). Everything it makes is unique to the run. It runs on the local stack only.
test.skip(!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SUPABASE_URL), "publishes results, which the database never lets go of: local stack only");
test.describe.configure({ mode: "serial" });

const RUN = crypto.randomUUID().slice(0, 6).replace(/[0-9]/g, "x");
const LEAD_NOTE = `LEADNOTE-${crypto.randomUUID().slice(0, 8)}`;
const REASON = `REASON-${crypto.randomUUID().slice(0, 8)}`;
const GRADES = [{ grade: "A", min_mark: 18 }, { grade: "B", min_mark: 10 }, { grade: "C", min_mark: 0 }];
/** The paper has three questions out of 5, 4 and 15. null is "No response". */
const MARKS: (number | null)[][] = [[5, null, 12], [5, 4, 8], [4, 3, 10], [3, 3, 9], [2, 2, 5]];
/** The widths the family pages are checked at for sideways scroll (Task 7): desktop, iPad and phone. */
const WIDTHS = [1440, 820, 390] as const;

/** Signs in through the page and waits until it has left the sign-in page, so the next page.goto does not cancel the sign-in. */
async function signIn(page: Page, who: Login): Promise<void> {
  await signInUI(page, who.email, who.password);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

async function as<T>(who: Login, fn: (c: SupabaseClient) => Promise<T>): Promise<T> {
  const client = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const r = await client.auth.signInWithPassword({ email: who.email, password: who.password });
  if (r.error) throw new Error(`sign-in failed: ${r.error.message}`);
  try {
    return await fn(client);
  } finally {
    await client.auth.signOut();
  }
}
async function call(who: Login, fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  return as(who, async (c) => {
    const r = await c.rpc(fn, args);
    if (r.error || r.data?.ok !== true) throw new Error(`${fn} failed: ${r.error?.message ?? JSON.stringify(r.data)}`);
    return r.data as Record<string, unknown>;
  });
}

/** The marker takes the next script and submits marks for its three questions (null: No response), with a tick on the
 * first page, a note written on the page, and a private note to the lead marker. */
async function mark(marker: Login, examId: string, marks: (number | null)[]): Promise<string> {
  const unitId = await nextAs(marker, examId);
  await markUnit(marker, unitId, marks);
  return unitId;
}

/** The marker opens the piece, saves marks for its three questions and submits it (a re-mark is submitted the same way). */
async function markUnit(marker: Login, unitId: string, marks: (number | null)[]): Promise<void> {
  await as(marker, async (c) => {
    const opened = await c.rpc("marking_unit_open", { p_unit: unitId });
    const o = opened.data as { marking: { id: string; rev: number }; structure: { questions: { id: string; parent_id: string | null }[] }; pages: { page_id: string }[] };
    const parents = new Set(o.structure.questions.flatMap((q) => (q.parent_id ? [q.parent_id] : [])));
    const leaves = o.structure.questions.filter((q) => !parents.has(q.id));
    const ops: Record<string, unknown>[] = leaves.map((q, i) => ({ op: "mark", question_id: q.id, mark: marks[i], na: marks[i] === null }));
    ops.push({ op: "ann_put", id: crypto.randomUUID(), page_id: o.pages[0].page_id, kind: "tick", x: 0.3, y: 0.2, question_id: leaves[0].id });
    ops.push({ op: "ann_put", id: crypto.randomUUID(), page_id: o.pages[1].page_id, kind: "text", x: 0.4, y: 0.3, text: "Well set out" });
    ops.push({ op: "note", text: LEAD_NOTE });
    const saved = await c.rpc("marking_save", { p_marking: o.marking.id, p_rev: o.marking.rev, p_ops: ops });
    if (saved.error || saved.data?.ok !== true) throw new Error(`marking_save failed: ${saved.error?.message ?? JSON.stringify(saved.data)}`);
    const sent = await c.rpc("marking_submit", { p_marking: o.marking.id, p_rev: saved.data.rev });
    if (sent.error || sent.data?.ok !== true) throw new Error(`marking_submit failed: ${sent.error?.message ?? JSON.stringify(sent.data)}`);
  });
}

/** The lead marker changes the final marks of some questions of a checked piece (by position among the questions), with a
 * reason: those questions then read "Changed on review". Written with the service key, as the lead's own review writes
 * them (source "lead", their id, a reason): a piece that is already checked has no screen a lead can open it on. */
async function review(lead: Login, unitId: string, changes: Record<number, number>): Promise<void> {
  const unit = (await svc().from("marking_units").select("exam_id").eq("id", unitId).single()).data!;
  const leaves = (await svc().from("exam_questions").select("id, position").eq("exam_id", unit.exam_id).is("parent_id", null).order("position")).data ?? [];
  const rows = Object.entries(changes).map(([i, mark]) => ({ unit_id: unitId, question_id: leaves[Number(i)].id, mark, not_attempted: false, source: "lead", set_by: lead.id, reason: REASON }));
  const written = await svc().from("final_marks").upsert(rows, { onConflict: "unit_id,question_id" });
  if (written.error) throw new Error(`final mark change failed: ${written.error.message}`);
}

type Exam = { examId: string; title: string; admin: Login; markers: Login[]; students: { firstName: string; lastName: string; indexNumber: string }[]; studentIds: string[]; units: string[] };

/** An exam with `n` marked scripts, approved, prepared with grade boundaries and, with `publish`, published. */
async function resultsExam(n: number, tag: string, publish: boolean, change = false, markers = 1): Promise<Exam> {
  const s = await seedMarkingExam({ scripts: n, markers });
  const units: string[] = [];
  for (let i = 0; i < n; i++) units.push(await mark(s.marker, s.examId, MARKS[i]));
  // The lead marker changes the first candidate's first and last questions (the second stays "No response").
  if (change) await review(await makeLead(s.examId), units[0], { 0: 4, 2: 12 });
  // The students get names no other page may show. Candidate i + 1 is the one whose piece was marked with MARKS[i]: the
  // next script a marker is given is not always the first student's, so the candidates are found through their pieces.
  const ids = (await svc().from("student_details").select("profile_id, index_number").in("index_number", s.students.map((x) => x.indexNumber))).data ?? [];
  const studentIds: string[] = [];
  for (const u of units) {
    const piece = (await svc().from("marking_units").select("scripts(bookings(student_id))").eq("id", u).single()).data as unknown as { scripts: { bookings: { student_id: string } } };
    studentIds.push(piece.scripts.bookings.student_id);
  }
  const students = studentIds.map((id) => s.students.find((x) => x.indexNumber === ids.find((r) => r.profile_id === id)!.index_number)!);
  for (const [i, id] of studentIds.entries()) await svc().from("profiles").update({ first_name: `${tag}${i + 1}First`, last_name: `${tag}${i + 1}Last` }).eq("id", id);
  await call(s.admin, "marking_approve", { p_exam: s.examId });
  await call(s.admin, "results_prepare", { p_exam: s.examId });
  await call(s.admin, "grade_boundaries_set", { p_exam: s.examId, p_grades: GRADES });
  if (publish) {
    const v = (await svc().from("exam_results").select("version").eq("exam_id", s.examId).single()).data!.version as number;
    await call(s.admin, "results_publish", { p_exam: s.examId, p_version: v });
  }
  return { examId: s.examId, title: s.title, admin: s.admin, markers: s.markers, students: students.map((x, i) => ({ ...x, firstName: `${tag}${i + 1}First`, lastName: `${tag}${i + 1}Last` })), studentIds, units };
}

const bookingOf = async (examId: string, studentId: string) => (await svc().from("bookings").select("id").eq("exam_id", examId).eq("student_id", studentId).single()).data!.id as string;
async function link(parent: TestAccount, studentId: string) {
  const r = await svc().from("parent_children").insert({ parent_id: parent.id, student_id: studentId });
  if (r.error) throw new Error(`link failed: ${r.error.message}`);
}

let a: Exam; // 5 candidates, published
let b: Exam; // 2 candidates, published: too few to compare
let u: Exam; // 1 candidate, prepared and not published
let parent: TestAccount;
let other: TestAccount;
let remarkParent: TestAccount; // the parent of the second candidate of a, who asks for a re-mark
let childA: string; // the first candidate of a
let childB: string; // the first candidate of b
let bookingA: string;
let bookingB: string;
let bookingR: string; // the second candidate of a
const bodies: string[] = [];

test.beforeAll(async () => {
  test.setTimeout(600_000);
  a = await resultsExam(5, `Alpha${RUN}`, true, true, 2);
  b = await resultsExam(2, `Bravo${RUN}`, true);
  u = await resultsExam(1, `Unpub${RUN}`, false);
  childA = a.studentIds[0];
  childB = b.studentIds[0];
  parent = await createAccount({ role: "parent", status: "active", firstName: "Pat" });
  other = await createAccount({ role: "parent", status: "active", firstName: "Other" });
  await link(parent, childA);
  await link(parent, childB);
  await link(parent, u.studentIds[0]);
  await link(other, a.studentIds[2]);
  remarkParent = await createAccount({ role: "parent", status: "active", firstName: "Remy" });
  await link(remarkParent, a.studentIds[1]);
  bookingA = await bookingOf(a.examId, childA);
  bookingB = await bookingOf(b.examId, childB);
  bookingR = await bookingOf(a.examId, a.studentIds[1]);
});

/** Every text body the browser gets from this site or the stack, so a response that holds a secret is found. */
function watch(page: Page) {
  page.on("response", async (r) => {
    const type = r.headers()["content-type"] ?? "";
    if (!/json|text|x-component/.test(type)) return;
    try {
      bodies.push(await r.text());
    } catch {
      // A body that went away with a navigation.
    }
  });
}

// The accounts that can go are removed; those the database keeps for ever (published results) are renamed "kept-...".
test.afterAll(async () => {
  await cleanupKeepingRecords();
});

test("a parent reads both children's published results and not the unpublished exam", async ({ page }) => {
  watch(page);
  await signIn(page, parent);
  await expect(page).toHaveURL(/\/parent$/);
  await expect(page.getByTestId("result-row").first()).toBeVisible();
  await page.goto("/account/results");
  await expect(page.getByRole("heading", { name: "Results", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: a.students[0].firstName })).toBeVisible();
  await expect(page.getByRole("heading", { name: b.students[0].firstName })).toBeVisible();
  await expect(page.getByTestId("result-row")).toHaveCount(2);
  await expect(page.getByText(u.title)).toHaveCount(0);
  await expect(page.getByText(u.students[0].firstName)).toHaveCount(0);
  await noSidewaysScroll(page, "the results list", WIDTHS);
});

test("one result: total, grade, rank, the marks table, the script with its ticks, and no secrets", async ({ page }) => {
  watch(page);
  await signIn(page, parent);
  await page.goto(`/account/results/${bookingA}`);
  await expect(page.getByTestId("result-total")).toContainText("out of 24");
  await expect(page.getByTestId("result-grade")).not.toHaveText("–");
  await expect(page.getByTestId("result-rank")).toContainText("of 5 who sat at home");
  const table = page.getByTestId("marks-table");
  await expect(table).toContainText("No response");
  await expect(table).toContainText("Changed on review");
  await expect(page.getByTestId("result-script")).toBeVisible();
  await expect(page.getByTestId("pages-viewer-page").locator("img")).toBeVisible();
  await expect(page.locator('[data-annotation-kind="tick"]').first()).toBeAttached();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Well set out").first()).toBeVisible();
  await noSidewaysScroll(page, "a result", WIDTHS);

  const text = await page.content();
  for (const secret of [LEAD_NOTE, REASON, ...a.students.slice(1).flatMap((s) => [s.firstName, s.lastName, s.indexNumber])]) {
    expect(text, secret).not.toContain(secret);
    for (const body of bodies) expect(body, secret).not.toContain(secret);
  }
});

test("a small cohort says too few to compare", async ({ page }) => {
  await signIn(page, parent);
  await page.goto(`/account/results/${bookingB}`);
  await expect(page.getByTestId("result-rank")).toHaveText("Too few candidates to compare.");
});

test("Download results statement saves a PDF", async ({ page }) => {
  await signIn(page, parent);
  await page.goto(`/account/results/${bookingA}`);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download results statement" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^results-statement-.*\.pdf$/);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  expect(Buffer.concat(chunks).subarray(0, 5).toString("latin1")).toBe("%PDF-");
});

test("another_familys_booking_is_not_found", async ({ page }) => {
  await signIn(page, other);
  await page.goto(`/account/results/${bookingA}`);
  await expect(page.getByText("This page could not be found")).toBeVisible();
  // Exactly what a booking that does not exist gets.
  await page.goto(`/account/results/${crypto.randomUUID()}`);
  await expect(page.getByText("This page could not be found")).toBeVisible();
  await expect(page.getByTestId("result-row")).toHaveCount(0);
});

test("withdrawn results say they are being checked", async ({ page }) => {
  await call(b.admin, "results_withdraw", { p_exam: b.examId, p_reason: REASON });
  await signIn(page, parent);
  await page.goto(`/account/results/${bookingB}`);
  await expect(page.getByText("These results are being checked again.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Download results statement" })).toHaveCount(0);
  await expect(page.getByTestId("result-script")).toHaveCount(0);
  await expect(page.getByText(REASON)).toHaveCount(0);
});

const ASK_REASON = `ASKREASON-${crypto.randomUUID().slice(0, 8)}`;

test("a parent asks for a re-mark with a reason, is told the fee, cancels, and asks again", async ({ page }) => {
  // Re-marks open when the admin sets a fee.
  await call(a.admin, "remark_fee_set", { p_exam: a.examId, p_fee_pence: 500, p_reason: "Fee set for the test" });
  await signIn(page, remarkParent);
  await page.goto(`/account/results/${bookingR}`);
  await expect(page.getByTestId("remark-text")).toContainText("You can ask for a re-mark until");
  await page.getByRole("button", { name: "Ask for a re-mark" }).click();
  await expect(page.locator("p:not([data-testid])", { hasText: "The fee is £5.00." })).toBeVisible();
  await page.getByLabel("Why do you want a re-mark? (optional)").fill(ASK_REASON);
  await page.getByRole("button", { name: "Confirm the request" }).click();
  await expect(page.getByTestId("remark-text")).toContainText("The fee of £5.00 is due.");
  await noSidewaysScroll(page, "a requested re-mark", WIDTHS);
  await page.getByRole("button", { name: "Cancel the request" }).click();
  await expect(page.getByRole("button", { name: "Ask for a re-mark" })).toBeVisible();
  await page.getByRole("button", { name: "Ask for a re-mark" }).click();
  await page.getByLabel("Why do you want a re-mark? (optional)").fill(ASK_REASON);
  await page.getByRole("button", { name: "Confirm the request" }).click();
  await expect(page.getByTestId("remark-text")).toContainText("The fee of £5.00 is due.");
  // After a fresh load the request can still be cancelled: the page holds its id.
  await page.reload();
  await expect(page.getByTestId("remark-text")).toContainText("The fee of £5.00 is due.");
  await expect(page.getByRole("button", { name: "Cancel the request" })).toBeVisible();
});

test("the admin records payment and assigns a marker; the marker marks it; the parent sees Re-marked and the new total", async ({ page, browser }) => {
  test.setTimeout(300_000);
  // The admin, in the browser: Record payment, then Assign a marker.
  const marker = a.markers[1];
  await signIn(page, a.admin);
  await page.goto(`/admin/results/remarks?exam=${a.examId}`);
  const row = page.getByTestId("remark-row").filter({ hasText: ASK_REASON });
  await expect(row).toContainText("Waiting for payment");
  await row.getByRole("button", { name: "Record payment" }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Paid in cash at the centre");
  await page.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
  await expect(row).toContainText("Paid");
  await row.getByRole("button", { name: "Assign a marker" }).click();
  await page.getByRole("dialog").getByLabel("Marker").selectOption({ value: marker.id });
  await page.getByRole("dialog").getByRole("button", { name: "Assign" }).click();
  await expect(row).toContainText("Being re-marked");

  // The marker finds it in their list like any other, and marks it.
  const markerCtx = await browser.newContext();
  const markerPage = await markerCtx.newPage();
  await signIn(markerPage, marker);
  await markerPage.goto("/marking");
  await expect(markerPage.getByText(a.title).first()).toBeVisible();
  await markerCtx.close();
  const script = (await svc().from("scripts").select("id").eq("booking_id", bookingR).single()).data!.id as string;
  const unit = (await svc().from("marking_units").select("id").eq("script_id", script).single()).data!.id as string;
  await markUnit(marker, unit, [5, 4, 12]);

  // The parent sees Re-marked, the new total and a sentence, and nothing of who marked it.
  await signIn(page, remarkParent);
  await page.goto(`/account/results/${bookingR}`);
  await expect(page.getByText("Re-marked", { exact: true })).toBeVisible();
  await expect(page.getByTestId("result-total")).toContainText("21 out of 24");
  await expect(page.getByTestId("remark-text")).toContainText("The mark changed.");
  await expect(page.getByRole("button", { name: "Cancel the request" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ask for a re-mark" })).toHaveCount(0);
  const text = await page.content();
  for (const secret of [marker.email, ASK_REASON, LEAD_NOTE]) expect(text, secret).not.toContain(secret);
});
