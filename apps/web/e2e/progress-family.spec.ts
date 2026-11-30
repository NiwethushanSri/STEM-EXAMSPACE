import { expect, test, type Page } from "@playwright/test";
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { SUPABASE_URL, cleanupKeepingRecords, createAccount, signInUI, svc, type TestAccount } from "./admin";
import type { Login } from "./marking";
import { LEAD_NOTE, REASON, bookingOf, link, progressHistory, publishAgain, withdrawResults, type History } from "./progress";
import { noSidewaysScroll } from "./scripts";

// What families read of their children's progress (Phase 4B Task 6): a parent of two children switches between them and
// reads one card per subject and level, the line page with its chart, the topics to revise after a result, a withdrawn
// result leaving the line, a student's own dashboard, and nothing of another family or of any marker. Serial, against the
// local stack, on the stand-in server: run it with E2E_PORT=3006 (see apps/web/e2e-local.mjs).
//
// Published results are frozen by the database, so this spec cannot remove what it makes: the exams, scripts, bookings and
// accounts stay in the local database (rebuilt with "npx supabase db reset --local"). Everything it makes is unique to the
// run. It runs on the local stack only.
test.skip(!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SUPABASE_URL), "publishes results, which the database never lets go of: local stack only");
test.describe.configure({ mode: "serial" });

const RUN = crypto.randomUUID().slice(0, 6).replace(/[0-9]/g, "x");
const WIDTHS = [1440, 820, 390] as const;
// The words the pages must carry (the shared module's constants, written out so this file needs no build of it).
const CHART_NOTE = "Papers differ in difficulty. Grades allow for that; percentages do not.";
const FORECAST_LABEL = "An estimate from mock results, not a prediction of the real exam";
const TOO_FEW = "Too few candidates to compare.";

let h: History;
let parent: TestAccount;
let other: TestAccount;
let noteTeacher: TestAccount; // teaches Physics, writes the notes
let physicsLine: string;
let mathsLine: string;
let latestPhysics: string; // the booking of the first child's newest Physics result
let secondChildResult: string;
const bodies: string[] = [];

async function signIn(page: Page, who: Login): Promise<void> {
  await signInUI(page, who.email, who.password);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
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

test.beforeAll(async () => {
  test.setTimeout(1_200_000);
  h = await progressHistory(RUN, { first: `Amara${RUN}`, second: `Ben${RUN}` });
  parent = await createAccount({ role: "parent", status: "active", firstName: "Pat" });
  other = await createAccount({ role: "parent", status: "active", firstName: "Other" });
  const stranger = await createAccount({ status: "active", firstName: "Stranger", indexNumber: `E2EP-${RUN.toUpperCase()}-3` });
  noteTeacher = await createAccount({ role: "teacher", status: "active", firstName: "NoteTeacher" });
  const taught = await svc().from("teacher_subjects").insert({ teacher_id: noteTeacher.id, subject_id: h.physicsId });
  if (taught.error) throw new Error(`teacher link failed: ${taught.error.message}`);
  await link(parent, h.first.account.id);
  await link(parent, h.second.account.id);
  await link(other, stranger.id);
  physicsLine = `/account/progress/${h.first.account.id}/${h.physicsId}/gcse`;
  mathsLine = `/account/progress/${h.first.account.id}/${h.mathsId}/gcse`;
  latestPhysics = await bookingOf(h.first.physics[3].examId, h.first.account.id);
  secondChildResult = await bookingOf(h.second.physics.examId, h.second.account.id);
});

// The accounts that can go are removed; those the database keeps for ever (published results) are renamed "kept-...".
test.afterAll(async () => {
  await cleanupKeepingRecords();
});

test("parent_switches_between_children", async ({ page }) => {
  watch(page);
  await signIn(page, parent);
  await expect(page).toHaveURL(/\/parent$/);
  const sw = page.getByTestId("child-switch");
  await expect(sw.getByRole("link")).toHaveText([h.first.firstName, h.second.firstName]);

  // The first child (by first name): a card each for Physics and Maths.
  const cards = page.getByTestId("progress-card");
  await expect(cards).toHaveCount(2);
  const physics = cards.filter({ hasText: "Physics" });
  await expect(physics).toContainText("GCSE");
  await expect(physics).toContainText("Grade 6 → 6 → 7");
  await expect(physics).toContainText("Likely 6 to 7 (estimate)");
  await expect(physics).toContainText("Topics to revise: Electricity, Waves");
  await expect(cards.filter({ hasText: "Maths" })).toContainText("42% → 71%");
  await expect(page.getByText(h.second.firstName, { exact: true })).toHaveCount(1); // only in the switch
  await noSidewaysScroll(page, "the parent dashboard", WIDTHS);

  // The other child: their own card, and none of the first child's.
  await sw.getByRole("link", { name: h.second.firstName }).click();
  await expect(page).toHaveURL(/\?child=/);
  await expect(page.getByTestId("progress-card")).toHaveCount(1);
  await expect(page.getByTestId("progress-card")).toContainText("Grade 4");
  await expect(page.getByTestId("progress-card")).not.toContainText("Likely");
  await expect(page.getByTestId("result-row")).toHaveCount(1);
  await noSidewaysScroll(page, "the second child's dashboard", WIDTHS);

  // A child that is not one of theirs falls back to the first child (no error page).
  await page.goto(`/parent?child=${crypto.randomUUID()}`);
  await expect(page.getByTestId("progress-card")).toHaveCount(2);
  // And back to the first, from the switch.
  await page.getByTestId("child-switch").getByRole("link", { name: h.first.firstName }).click();
  await expect(page.getByTestId("progress-card")).toHaveCount(2);
});

test("the Physics line page shows the chart, every point, the notes, the forecast and topic strengths", async ({ page }) => {
  watch(page);
  await signIn(page, parent);
  await page.goto("/parent");
  await page.getByTestId("progress-card").filter({ hasText: "Physics" }).click();
  await expect(page).toHaveURL(new RegExp(`${physicsLine}$`));
  await expect(page.getByRole("heading", { name: /GCSE Physics/, level: 1 })).toBeVisible();
  const chart = page.getByRole("img", { name: new RegExp(`Progress in GCSE Physics ${RUN}: grade 5, then grade 6, then grade 6, then grade 7`) });
  await expect(chart).toBeVisible();
  await expect(page.getByTestId("chart-note")).toHaveText(CHART_NOTE);
  await expect(page.getByTestId("progress-forecast")).toContainText("Likely 6 to 7 (estimate)");
  await expect(page.getByTestId("progress-forecast")).toContainText(FORECAST_LABEL);
  const points = page.getByTestId("progress-point");
  await expect(points).toHaveCount(4);
  await expect(points.first()).toContainText("Grade 5");
  // The series labels the point of the exam that is in one, and no other.
  await expect(points.first().getByTestId("point-meta")).toContainText(h.seriesName);
  await expect(points.last().getByTestId("point-meta")).not.toContainText(h.seriesName);
  await expect(points.last()).toContainText("Grade 7");
  // The same paper four times: the raw marks show beside each. Five at the cohort: too few to compare.
  await expect(page.getByTestId("point-marks")).toHaveText(["14 out of 24", "17 out of 24", "19 out of 24", "18 out of 24"]);
  await expect(page.getByText(TOO_FEW)).toHaveCount(4);
  await expect(page.getByTestId("topic-strengths")).toContainText("Strongest");
  // Three topics, so all three are among the strongest (no topic is in both lists), and Forces leads.
  await expect(page.getByTestId("topics-strongest").getByRole("listitem")).toHaveCount(3);
  await expect(page.getByTestId("topics-strongest").getByRole("listitem").first()).toContainText("Forces");
  await noSidewaysScroll(page, "the Physics line", WIDTHS);

  // Each point links to its result page.
  await points.last().getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/account/results/${latestPhysics}$`));
});

test("the Maths points say different paper and carry no forecast", async ({ page }) => {
  await signIn(page, parent);
  await page.goto(mathsLine);
  await expect(page.getByTestId("progress-point")).toHaveCount(2);
  await expect(page.getByText("different paper", { exact: false })).toHaveCount(2);
  await expect(page.getByTestId("chart-note")).toHaveText(CHART_NOTE);
  await expect(page.getByTestId("progress-forecast")).toHaveCount(0);
  await expect(page.getByTestId("progress-summary")).toHaveText("42% → 71%");
  await noSidewaysScroll(page, "the Maths line", WIDTHS);
});

test("a result page shows Topics to revise, and none for a paper with no topics", async ({ page }) => {
  await signIn(page, parent);
  await page.goto(`/account/results/${latestPhysics}`);
  const section = page.getByTestId("topics-to-revise");
  await expect(section).toContainText("Topics to revise");
  await expect(section).toContainText("Electricity");
  await expect(section).toContainText("Waves");
  await expect(section).not.toContainText("Forces");
  await noSidewaysScroll(page, "a result with topics to revise", WIDTHS);
  await page.goto(`/account/results/${secondChildResult}`);
  await expect(page.getByTestId("result-total")).toBeVisible();
  await expect(page.getByTestId("topics-to-revise")).toHaveCount(0);
});

test("withdrawn_result_leaves_the_line", async ({ page }) => {
  await withdrawResults(h.first.physics[3], REASON);
  await signIn(page, parent);
  await page.goto(physicsLine);
  await expect(page.getByTestId("progress-point")).toHaveCount(3);
  await expect(page.getByTestId("progress-summary")).toHaveText("Grade 5 → 6 → 6");
  await page.goto("/parent");
  await expect(page.getByTestId("progress-card").filter({ hasText: "Physics" })).toContainText("Grade 5 → 6 → 6");
  await page.goto(`/account/results/${latestPhysics}`);
  await expect(page.getByText("These results are being checked again.")).toBeVisible();
  await expect(page.getByText(REASON)).toHaveCount(0);

  // Published again: the point is back.
  await publishAgain(h.first.physics[3]);
  await page.goto(physicsLine);
  await expect(page.getByTestId("progress-point")).toHaveCount(4);
  await expect(page.getByTestId("progress-summary")).toHaveText("Grade 6 → 6 → 7");
});

test("a student sees their own dashboard, with no switch", async ({ page }) => {
  await signIn(page, h.first.account);
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.getByTestId("progress-card")).toHaveCount(2);
  await expect(page.getByTestId("progress-card").filter({ hasText: "Physics" })).toContainText("Grade 6 → 6 → 7");
  await expect(page.getByTestId("child-switch")).toHaveCount(0);
  await expect(page.getByTestId("home-index")).toBeVisible();
  await noSidewaysScroll(page, "the student dashboard", WIDTHS);
  // /account/progress sends a student home.
  await page.goto("/account/progress");
  await expect(page).toHaveURL(/\/student$/);
});

test("another family's child's line is not found, and a parent's /account/progress goes to /parent", async ({ page }) => {
  await signIn(page, other);
  await page.goto(physicsLine);
  await expect(page.getByText("This page could not be found")).toBeVisible();
  // Exactly what a line that does not exist gets.
  await page.goto(`/account/progress/${crypto.randomUUID()}/${h.physicsId}/gcse`);
  await expect(page.getByText("This page could not be found")).toBeVisible();
  await page.goto(`/account/progress/${h.first.account.id}/${h.physicsId}/not-a-level`);
  await expect(page.getByText("This page could not be found")).toBeVisible();
  await page.goto("/account/progress");
  await expect(page).toHaveURL(/\/parent$/);
  await expect(page.getByTestId("progress-card")).toHaveCount(0);
});

// Notes (Phase 4B Task 10). One note goes through its life: a Physics teacher writes it on the child's newest Physics result,
// the parent reads it (dashboard, line page, result page), the teacher edits it, an admin hides it with a reason, and the
// parent no longer sees it. Each step is its own test, in this order.
const NOTE = "<b>bold</b> well done 🎉\nKeep revising Waves.";
const NOTE_EDITED = "<i>Much</i> better 🎉\nKeep revising Waves and Electricity.";
const HIDE_REASON = `Not for the family ${RUN}`;
const resultPath = () => `/staff/results/${latestPhysics}`;

function noteLine(page: Page, text: string) {
  return page.getByTestId("note").filter({ hasText: text });
}

test("note_renders_as_text: a teacher writes a note on a result", async ({ page }) => {
  await signIn(page, noteTeacher);
  await page.goto(resultPath());
  await expect(page.getByRole("heading", { name: "Write a note" })).toBeVisible();
  await page.getByTestId("note-input").fill(NOTE);
  await expect(page.getByTestId("note-count")).toHaveText(`${[...NOTE].length} / 1,000`);
  await page.getByRole("button", { name: "Save note" }).click();
  const note = page.getByTestId("note");
  await expect(note).toHaveCount(1);
  // The text as written: the tags are letters on the page, not markup, the emoji is whole, and the line break is kept.
  await expect(note.getByTestId("note-body")).toContainText("<b>bold</b> well done 🎉");
  await expect(note.locator("b")).toHaveCount(0);
  expect(await note.getByTestId("note-body").evaluate((e) => getComputedStyle(e).whiteSpace)).toBe("pre-line");
  expect(await note.getByTestId("note-body").innerText()).toBe(NOTE);
  await expect(note.getByTestId("note-signature")).toContainText("NoteTeacher Tester, ");
  await expect(note.getByTestId("note-signature")).toContainText("teacher");
  // The box is empty again, and the writer may edit or withdraw it; there is no Hide note for a teacher.
  await expect(page.getByTestId("note-input").first()).toHaveValue("");
  await expect(note.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(note.getByRole("button", { name: "Withdraw note" })).toBeVisible();
  await expect(note.getByRole("button", { name: "Hide note" })).toHaveCount(0);
  await noSidewaysScroll(page, "a result with a note", WIDTHS);
});

test("the parent sees New note on the dashboard, and the note on the line and the result page", async ({ page }) => {
  await signIn(page, parent);
  await expect(page).toHaveURL(/\/parent$/);
  const fresh = page.getByTestId("new-note");
  await expect(fresh).toHaveCount(1);
  await expect(fresh).toContainText("New note");
  await expect(fresh).toContainText("NoteTeacher Tester");
  await expect(fresh).toContainText("Physics");
  await expect(fresh).toContainText("<b>bold</b> well done 🎉");
  await expect(fresh).not.toContainText("Keep revising"); // the first line only
  await noSidewaysScroll(page, "the dashboard with a new note", WIDTHS);

  for (const path of [physicsLine, `/account/results/${latestPhysics}`]) {
    await page.goto(path);
    const note = page.getByTestId("note");
    await expect(note, path).toHaveCount(1);
    await expect(note.getByTestId("note-body")).toContainText("<b>bold</b> well done 🎉");
    await expect(note.locator("b")).toHaveCount(0);
    expect(await note.getByTestId("note-body").innerText()).toBe(NOTE);
    await expect(note.getByTestId("note-signature")).toContainText("NoteTeacher Tester, ");
    await expect(note.getByTestId("note-signature")).toContainText("Physics");
    await expect(note).not.toContainText("edited");
    // A family has no controls on a note.
    await expect(note.getByRole("button")).toHaveCount(0);
    await noSidewaysScroll(page, `a family page with a note (${path})`, WIDTHS);
  }
  // The Maths line has no note.
  await page.goto(mathsLine);
  await expect(page.getByTestId("note")).toHaveCount(0);
});

test("the teacher edits the note, and it reads edited", async ({ page }) => {
  await signIn(page, noteTeacher);
  await page.goto(resultPath());
  const note = noteLine(page, "<b>bold</b>");
  await note.getByRole("button", { name: "Edit" }).click();
  const box = note.getByTestId("note-input");
  await expect(box).toHaveValue(NOTE);
  // A note that is too long fails and keeps what was typed.
  await box.fill("x".repeat(1001));
  await expect(note.getByTestId("note-count")).toHaveText("1,001 / 1,000");
  await note.getByRole("button", { name: "Save changes" }).click();
  await expect(note.getByTestId("note-error")).toHaveText("Write a note of 1 to 1,000 characters.");
  await expect(box).toHaveValue("x".repeat(1001));
  await box.fill(NOTE_EDITED);
  await note.getByRole("button", { name: "Save changes" }).click();
  const edited = noteLine(page, "Much");
  await expect(edited).toHaveCount(1);
  await expect(edited).toContainText("edited");
  await expect(edited.locator("i")).toHaveCount(0);
});

test("the parent sees the edited note", async ({ page }) => {
  await signIn(page, parent);
  await page.goto(physicsLine);
  const note = page.getByTestId("note");
  await expect(note).toHaveCount(1);
  await expect(note.getByTestId("note-body")).toContainText("<i>Much</i> better 🎉");
  await expect(note).toContainText("edited");
  await expect(page.getByText("<b>bold</b>")).toHaveCount(0);
});

test("the admin hides the note with a reason, and the parent no longer sees it", async ({ page }) => {
  await signIn(page, h.admin);
  await page.goto(resultPath());
  const note = noteLine(page, "Much");
  await expect(note.getByRole("button", { name: "Edit" })).toHaveCount(0); // not theirs
  await expect(note.getByRole("button", { name: "Withdraw note" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Write a note" })).toHaveCount(0);
  await note.getByRole("button", { name: "Hide note" }).click();
  // No reason: refused, and the form stays.
  await note.getByRole("button", { name: "Hide note" }).click();
  await expect(note.getByTestId("note-error")).toHaveText("Give a reason of 3 to 300 characters.");
  await note.getByTestId("hide-reason").fill(HIDE_REASON);
  await note.getByRole("button", { name: "Hide note" }).click();
  // Admins still see it, labelled, with nothing left to do to it.
  await expect(note.getByTestId("note-hidden")).toHaveText(`Hidden: ${HIDE_REASON}`);
  await expect(note.getByRole("button", { name: "Hide note" })).toHaveCount(0);
  await expect(note.getByRole("button")).toHaveCount(0);

  await page.context().clearCookies();
  await signIn(page, parent);
  await expect(page.getByTestId("new-note")).toHaveCount(0);
  for (const path of [physicsLine, `/account/results/${latestPhysics}`]) {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expect(page.getByTestId("note")).toHaveCount(0);
    await expect(page.getByText(HIDE_REASON)).toHaveCount(0);
    await expect(page.getByText("Much")).toHaveCount(0);
  }
});

test("a note that is one long unbroken word wraps: no sideways scroll at 390", async ({ page }) => {
  const LINK = `https://example.com/${"a".repeat(100)}`; // 120 characters, no break
  await signIn(page, noteTeacher);
  await page.goto(resultPath());
  await page.getByTestId("note-input").fill(LINK);
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByTestId("note").filter({ hasText: LINK })).toHaveCount(1);
  await page.context().clearCookies();
  await signIn(page, parent);
  await expect(page.getByTestId("new-note")).toHaveCount(1);
  await noSidewaysScroll(page, "the dashboard with a long note", [390]);
  await page.goto(physicsLine);
  await expect(page.getByTestId("note")).toHaveCount(1);
  await noSidewaysScroll(page, "the line page with a long note", [390]);
  await page.goto(`/account/results/${latestPhysics}`);
  await expect(page.getByTestId("note")).toHaveCount(1);
  await noSidewaysScroll(page, "the result page with a long note", [390]);
});

/** The text drawn on a PDF's pages, each piece joined by a space (the standard fonts write text as hex strings). */
async function pdfText(bytes: Buffer): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  let text = "";
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    const parts = contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents];
    for (const part of parts) {
      if (!(part instanceof PDFRawStream)) continue;
      const source = Buffer.from(decodePDFRawStream(part).decode()).toString("latin1");
      for (const m of source.matchAll(/<([0-9A-Fa-f]*)> Tj/g)) text += `${Buffer.from(m[1], "hex").toString("latin1")} `;
    }
  }
  return text.replace(/\s+/g, " ");
}

// Phase 4B Task 12: the progress report, made in the browser from the dashboard's data, for the chosen child only.
test("the parent downloads the progress report: a PDF of the chosen child is saved", async ({ page }) => {
  await signIn(page, parent);
  await expect(page).toHaveURL(/\/parent$/);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download progress report" }).click()]);
  expect(download.suggestedFilename()).toMatch(new RegExp(`^progress-report-${h.first.firstName}-E2EP-${RUN.toUpperCase()}-1-\\d{4}-\\d{2}-\\d{2}\\.pdf$`));
  const chunks: Buffer[] = [];
  for await (const c of await download.createReadStream()) chunks.push(c as Buffer);
  const bytes = Buffer.concat(chunks);
  expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  // A summary page, then a page each for GCSE Physics and GCSE Maths.
  expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(3);
  const text = await pdfText(bytes);
  for (const s of ["Progress report", h.first.firstName, `Index number E2EP-${RUN.toUpperCase()}-1`, `GCSE Physics ${RUN}`, `GCSE Maths ${RUN}`, "Grade 6 6 7", "Likely 6 to 7 (estimate)", FORECAST_LABEL, CHART_NOTE]) {
    expect(text, s).toContain(s);
  }
  // The live note is in it, signed; the hidden one, its reason, the other child and every marker are not.
  expect(text).toContain("NoteTeacher Tester, Physics");
  for (const secret of [h.second.firstName, "Much", HIDE_REASON, LEAD_NOTE, REASON, ...h.first.physics.flatMap((e) => e.markers.map((m) => m.email))]) {
    expect(text, secret).not.toContain(secret);
  }

  // Switched to the other child, the button makes that child's report.
  await page.getByTestId("child-switch").getByRole("link", { name: h.second.firstName }).click();
  await expect(page).toHaveURL(/\?child=/);
  const [second] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download progress report" }).click()]);
  expect(second.suggestedFilename()).toMatch(new RegExp(`^progress-report-${h.second.firstName}-E2EP-${RUN.toUpperCase()}-2-`));
});

test("no response on these pages names a marker or a note's hidden reason",async ({ page }) => {
  watch(page);
  await signIn(page, parent);
  for (const path of ["/parent", physicsLine, mathsLine, `/account/results/${latestPhysics}`]) {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    const text = await page.content();
    for (const secret of [LEAD_NOTE, REASON, HIDE_REASON, ...h.first.physics.flatMap((e) => e.markers.map((m) => m.email))]) {
      expect(text, `${secret} on ${path}`).not.toContain(secret);
    }
  }
  for (const secret of [LEAD_NOTE, REASON, HIDE_REASON, ...h.first.physics.flatMap((e) => e.markers.map((m) => m.email))]) {
    for (const body of bodies) expect(body, secret).not.toContain(secret);
  }
});
