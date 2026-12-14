import { expect, test, type Page } from "@playwright/test";
import { SUPABASE_URL, cleanupKeepingRecords, createAccount, signInUI, svc, type TestAccount } from "./admin";
import type { Login } from "./marking";
import { LEAD_NOTE, REASON, bookingOf, call, link, markUnit, resultsExam, type Exam } from "./progress";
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
/** The widths the family pages are checked at for sideways scroll (Task 7): desktop, iPad and phone. */
const WIDTHS = [1440, 820, 390] as const;

/** Signs in through the page and waits until it has left the sign-in page, so the next page.goto does not cancel the sign-in. */
async function signIn(page: Page, who: Login): Promise<void> {
  await signInUI(page, who.email, who.password);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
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
