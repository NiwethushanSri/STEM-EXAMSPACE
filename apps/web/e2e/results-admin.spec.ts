import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { ANON_KEY, SUPABASE_URL, cleanupKeepingRecords, signInUI } from "./admin";
import { markAs, nextAs, seedMarkingExam, type Login } from "./marking";

// What the admin does with results (Phase 4A Task 11): opens an approved exam's results, prepares them, previews and
// saves boundaries, sets a candidate absent with a reason, is stopped from publishing totals changed since the check,
// ticks "I have checked these totals", publishes, downloads the CSV, withdraws, then schedules a publication and
// cancels it. Serial, against the local stack. It also reads the exams list page (the embedded select under
// row-level security) and the "Results" card of the admin home.
//
// Published results are frozen by the database, so this spec cannot remove what it makes (see results-family.spec.ts):
// it runs on the local stack only, and every name is unique to the run.
test.skip(!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SUPABASE_URL), "publishes results, which the database never lets go of: local stack only");
test.describe.configure({ mode: "serial" });

const WITHDRAW_REASON = `Checking the totals again ${crypto.randomUUID().slice(0, 6)}`;
const ABSENT_REASON = `Was ill on the day ${crypto.randomUUID().slice(0, 6)}`;
/** Three questions out of 5, 4 and 15: totals 21, 17 and 10 out of 24. */
const MARKS = [[5, 4, 12], [4, 3, 10], [3, 2, 5]];

let exam: Awaited<ReturnType<typeof seedMarkingExam>>;
let admin: Login;

async function callAs(who: Login, fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const client = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const signed = await client.auth.signInWithPassword({ email: who.email, password: who.password });
  if (signed.error) throw new Error(`sign-in failed: ${signed.error.message}`);
  try {
    const r = await client.rpc(fn, args);
    if (r.error || r.data?.ok !== true) throw new Error(`${fn} failed: ${r.error?.message ?? JSON.stringify(r.data)}`);
    return r.data as Record<string, unknown>;
  } finally {
    await client.auth.signOut({ scope: "local" }); // local: the admin signed in the browser stays signed in
  }
}

async function noSidewaysScroll(page: Page, what: string): Promise<void> {
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: `${what} at ${width} px wide` })
      .toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

/** Signs the admin in and waits until the admin home has loaded, so the next page.goto does not cancel the sign-in. */
async function signInAdmin(page: Page): Promise<void> {
  await signInUI(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/admin$/);
}

const resultsUrl = () => `/admin/results/${exam.examId}`;
const state = (page: Page) => page.getByTestId("results-state");
const candidate = (page: Page, i: number) => page.getByRole("row").filter({ hasText: exam.students[i].indexNumber });

/** The first boundary's and second boundary's inputs: filled, and saved with the button. */
async function fillBoundaries(page: Page, a: string, b: string) {
  await page.getByLabel("Grade 1 label").fill("A");
  await page.getByLabel("Grade 1 lowest mark").fill(a);
  await page.getByLabel("Grade 2 label").fill("B");
  await page.getByLabel("Grade 2 lowest mark").fill(b);
}

test.beforeAll(async () => {
  test.setTimeout(300_000);
  exam = await seedMarkingExam({ scripts: 3 });
  admin = exam.admin;
  for (const marks of MARKS) await markAs(exam.marker, await nextAs(exam.marker, exam.examId), marks);
  await callAs(admin, "marking_approve", { p_exam: exam.examId });
});

// The accounts that can go are removed; those the database keeps for ever (published results) are renamed "kept-...".
test.afterAll(async () => {
  await cleanupKeepingRecords();
});

test("the admin finds the approved exam in the list, opens it and prepares the results", async ({ page }) => {
  await signInAdmin(page);
  await page.goto("/admin/results");
  const row = page.getByRole("row").filter({ hasText: exam.title }).first();
  await expect(row).toContainText("Not prepared");
  // The results pages are live: no "sample data" note (it once showed here and on the re-marks page).
  await expect(page.getByText("Preview — sample data")).toHaveCount(0);
  await noSidewaysScroll(page, "the results list");
  await row.getByRole("link", { name: "Open results" }).click();
  await expect(page).toHaveURL(new RegExp(`${resultsUrl()}$`));
  await expect(state(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Prepare results" }).click();
  await expect(state(page)).toHaveText("Prepared");
  await expect(candidate(page, 0)).toBeVisible();
  await expect(candidate(page, 1)).toBeVisible();
  await expect(candidate(page, 2)).toBeVisible();
  await expect(page.getByTestId("results-counts")).toBeVisible();
  await noSidewaysScroll(page, "the prepared results");
});

test("boundaries are previewed without saving, then saved", async ({ page }) => {
  await signInAdmin(page);
  await page.goto(resultsUrl());
  await page.getByRole("button", { name: "Add a grade" }).click();
  await page.getByRole("button", { name: "Add a grade" }).click();
  await fillBoundaries(page, "18", "10");
  await page.getByRole("button", { name: "Preview" }).click();
  const preview = page.getByTestId("boundary-preview");
  await expect(preview).toContainText("Preview (not saved)");
  await expect(preview.getByRole("row").filter({ hasText: /^A/ })).toContainText("1");
  // Nothing is saved yet: the candidates have no grade.
  await page.reload();
  await expect(page.getByTestId("boundary-rows")).toHaveCount(0);
  await page.getByRole("button", { name: "Add a grade" }).click();
  await page.getByRole("button", { name: "Add a grade" }).click();
  await fillBoundaries(page, "18", "10");
  await page.getByRole("button", { name: "Save boundaries" }).click();
  await expect(page.getByRole("status")).toContainText(/boundaries/i);
  await expect(page.getByLabel("Grade 1 lowest mark")).toHaveValue("18");
  await expect(page.getByTestId("results-grades")).toBeVisible();
});

test("a candidate is set absent with a reason", async ({ page }) => {
  await signInAdmin(page);
  await page.goto(resultsUrl());
  await candidate(page, 2).getByRole("button", { name: "Set status" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Status").selectOption("absent");
  await dialog.getByRole("button", { name: "Set status" }).click();
  await expect(dialog.getByText("Give a reason of 3 to 300 characters.")).toBeVisible();
  await dialog.getByLabel("Reason").fill(ABSENT_REASON);
  await dialog.getByRole("button", { name: "Set status" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(candidate(page, 2)).toContainText("Absent");
  await expect(candidate(page, 2)).toContainText(ABSENT_REASON);
});

test("changing a boundary clears the tick, and a change made behind the page's back is refused", async ({ page }) => {
  await signInAdmin(page);
  await page.goto(resultsUrl());
  const tick = page.getByLabel("I have checked these totals");
  const signOff = page.getByRole("button", { name: "Sign off and publish" });
  await expect(signOff).toBeDisabled();
  await tick.check();
  await expect(signOff).toBeEnabled();
  // Saving a boundary here: the totals have to be checked again.
  await page.getByLabel("Grade 2 lowest mark").fill("11");
  await page.getByRole("button", { name: "Save boundaries" }).click();
  await expect(page.getByLabel("Grade 2 lowest mark")).toHaveValue("11");
  await expect(tick).not.toBeChecked();
  await expect(signOff).toBeDisabled();

  // Ticked again, then a boundary changes somewhere else (another tab, another admin): publishing is refused.
  await tick.check();
  await callAs(admin, "grade_boundaries_set", {
    p_exam: exam.examId,
    p_grades: [{ grade: "A", min_mark: 18 }, { grade: "B", min_mark: 10 }],
    p_reason: "Changed in another tab",
  });
  await signOff.click();
  await expect(page.getByText("The results changed since you checked them. Check them again.")).toBeVisible();
  await expect(state(page)).toHaveText("Prepared");
  await page.reload();
  await expect(page.getByLabel("I have checked these totals")).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Sign off and publish" })).toBeDisabled();
});

test("ticking 'I have checked these totals' publishes, and the CSV starts with its header", async ({ page }) => {
  await signInAdmin(page);
  await page.goto(resultsUrl());
  await page.getByLabel("I have checked these totals").check();
  await page.getByRole("button", { name: "Sign off and publish" }).click();
  await expect(state(page)).toContainText("Published");
  await expect(page.getByRole("button", { name: "Withdraw results" })).toBeVisible();
  // Scheduled or published results are locked against preparing again and changing boundaries.
  await expect(page.getByRole("button", { name: "Prepare results" })).toBeDisabled();
  await expect(page.getByLabel("Grade 1 lowest mark")).toBeDisabled();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download CSV" }).click()]);
  const chunks: Buffer[] = [];
  for await (const c of await download.createReadStream()) chunks.push(c as Buffer);
  const csv = Buffer.concat(chunks).toString("utf8").replace(/^﻿/, "");
  expect(csv.split(/\r?\n/)[0]).toMatch(/^"Name","Index number","Mode","Status","Total","Maximum","Percentage","Grade","Rank"/);
  expect(csv).toContain(exam.students[0].indexNumber);
  expect(csv).toContain("Absent");
  await noSidewaysScroll(page, "the published results");
});

test("the exam's results can be withdrawn with a reason", async ({ page }) => {
  await signInAdmin(page);
  await page.goto(resultsUrl());
  await page.getByRole("button", { name: "Withdraw results" }).click();
  const dialog = page.getByRole("dialog", { name: "Withdraw results?" });
  await dialog.getByRole("button", { name: "Withdraw results" }).click();
  await expect(dialog.getByText("Give a reason of 3 to 300 characters.")).toBeVisible();
  await dialog.getByLabel("Reason").fill(WITHDRAW_REASON);
  await dialog.getByRole("button", { name: "Withdraw results" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(state(page)).toHaveText("Withdrawn");
  await expect(page.getByText(WITHDRAW_REASON)).toBeVisible();
});

test("a publication is scheduled, shows on the admin home, and is cancelled", async ({ page }) => {
  await signInAdmin(page);
  await page.goto(resultsUrl());
  await page.getByRole("button", { name: "Prepare results" }).click();
  await expect(state(page)).toHaveText("Prepared");
  const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("Publish at date").fill(day);
  await page.getByLabel("Publish at time").fill("10:00");
  await page.getByLabel("I have checked these totals").check();
  await page.getByRole("button", { name: "Sign off and publish" }).click();
  await expect(state(page)).toContainText("Publishing at");

  // The admin home: the Results card counts it and lists the exam by name.
  await page.goto("/admin");
  const card = page.getByTestId("results-dashboard");
  await expect(card).toBeVisible();
  await expect(page.getByTestId("tile-results-scheduled")).not.toHaveText("0");
  await expect(page.getByTestId("results-scheduled")).toContainText(exam.title);
  await expect(page.getByTestId("tile-results-to-prepare")).toBeVisible();
  await expect(page.getByTestId("tile-results-published")).toBeVisible();
  await expect(page.getByTestId("tile-results-remarks")).toBeVisible();
  await noSidewaysScroll(page, "the admin home");

  await page.goto(resultsUrl());
  await page.getByRole("button", { name: "Cancel the scheduled publication" }).click();
  await expect(state(page)).toHaveText("Prepared");
  await page.goto("/admin");
  await expect(page.getByTestId("results-scheduled").filter({ hasText: exam.title })).toHaveCount(0);
});

test("a publication that failed is listed on the admin home and its page says so", async ({ page }) => {
  // As the minute job leaves an exam whose approval went stale: prepared, with the failure and its reason recorded.
  // The service role cannot write exam_results (Ruling R25), so the local database is written to directly.
  execFileSync("docker", ["exec", "supabase_db_STEM-EXAMSPACE", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c",
    `update public.exam_results set publish_failed_at = now(), publish_failed_reason = 'approval_stale' where exam_id = '${exam.examId}'`]);
  await signInAdmin(page);
  const item = page.getByTestId("results-failed").getByRole("listitem").filter({ hasText: exam.title });
  await expect(item).toBeVisible();
  await expect(item).not.toContainText("approval_stale");
  await expect(page.getByTestId("results-alerts")).toContainText(/not published at (its|their) time/);
  await item.getByRole("link", { name: "Open" }).click();
  await expect(page).toHaveURL(new RegExp(`${resultsUrl()}$`));
  await expect(page.getByText("did not go ahead")).toBeVisible();
  // Left as it was found, so later runs see only their own failure.
  execFileSync("docker", ["exec", "supabase_db_STEM-EXAMSPACE", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c",
    `update public.exam_results set publish_failed_at = null, publish_failed_reason = null where exam_id = '${exam.examId}'`]);
});
