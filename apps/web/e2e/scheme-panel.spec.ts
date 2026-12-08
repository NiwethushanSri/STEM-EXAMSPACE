import { expect, test, type Page } from "@playwright/test";
import { assertNoOwner, cleanup, clearLoginAttempts, countTestUsers, signInUI, svc } from "./admin";
import { removeMarkingExam, seedMarkingExam, type Login } from "./marking";

// The marker's Scheme panel: the mark scheme PDF slides in beside the mark panel and opens at the current question,
// found in the PDF's text by its number, or at the page the admin set when it is not found. One exam with one script,
// a 3-page scheme PDF (question 1 on page 1, question 2 on page 2, page 3 without question 3's number, so question 3 has
// its page set by hand). Every row and file is removed afterwards.

let examId: string;
let marker: Login;
let admin: Login;
let schemePath: string;

test.describe.configure({ mode: "serial" });

/** A plain PDF, one page per entry, each line in Helvetica. */
function pdf(pages: string[][]): Buffer {
  const objs: string[] = [];
  const add = (s: string) => objs.push(s);
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const kids: number[] = [];
  for (const lines of pages) {
    const body = lines.map((t, i) => `BT /F1 ${i === 0 ? 16 : 11} Tf 56 ${780 - i * 22} Td (${t.replace(/[()\\]/g, "\\$&")}) Tj ET`).join("\n");
    add(`<< /Length ${Buffer.byteLength(body, "latin1")} >>\nstream\n${body}\nendstream`);
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objs.length} 0 R >>`);
    kids.push(objs.length);
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n";
  const at: number[] = [];
  objs.forEach((o, i) => {
    at.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

test.beforeAll(async () => {
  await assertNoOwner();
  ({ examId, marker, admin } = await seedMarkingExam({ scripts: 2 }));
  const bytes = pdf([
    ["Mark scheme - Paper 1", "General marking guidance", "Credit any correct method.", "", "", "", "", "", "", "", "", "", "",
      "Question 1 (5 marks)", "M1 Uses speed = distance / time.", "A1 80 km/h with units."],
    ["Question 2 (4 marks)", "M1 Uses V = I R.", "A1 R = 24 ohms with units."],
    ["Extended answer (15 marks)", "Levels of response: thinking and braking distance."],
  ]);
  const fileId = crypto.randomUUID();
  schemePath = `${examId}/${fileId}.pdf`;
  const up = await svc().storage.from("mark-schemes").upload(schemePath, bytes, { contentType: "application/pdf" });
  if (up.error) throw new Error(`scheme upload: ${up.error.message}`);
  const row = await svc().from("exam_mark_scheme_files").insert({
    id: fileId, exam_id: examId, storage_path: schemePath, byte_size: bytes.length, state: "stored", uploaded_by: admin.id,
    uploaded_at: new Date().toISOString(),
  });
  if (row.error) throw new Error(`scheme row: ${row.error.message}`);
  // Question 3's number is not in the PDF: its page is set, as an admin would under Questions and mark scheme.
  const set = await svc().from("exam_questions").update({ scheme_page: 3 }).eq("exam_id", examId).eq("label", "3");
  if (set.error) throw new Error(`scheme page: ${set.error.message}`);
});
test.beforeEach(async () => {
  await clearLoginAttempts();
});
test.afterAll(async () => {
  if (schemePath) await svc().storage.from("mark-schemes").remove([schemePath]);
  if (examId) await removeMarkingExam(examId);
  await cleanup();
  expect(await countTestUsers()).toBe(0);
});

async function openPiece(page: Page): Promise<void> {
  await signInUI(page, marker.email, marker.password);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/marking");
  await page.getByRole("button", { name: /^Next script/ }).first().click();
  await page.waitForURL(/\/marking\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("page-surface")).toBeVisible();
}

const panel = (page: Page) => page.getByRole("region", { name: /^Mark scheme/ });

for (const size of [
  { name: "on a computer", viewport: { width: 1440, height: 900 } },
  { name: "on an iPad held sideways", viewport: { width: 1180, height: 820 } },
]) {
  test.describe(size.name, () => {
    test.use({ viewport: size.viewport });

    test("the Scheme panel opens at each question and follows the marker", async ({ page }) => {
      await openPiece(page);
      const button = page.getByRole("button", { name: /^Scheme/ });
      await expect(button).toHaveAttribute("aria-expanded", "false");
      await expect(panel(page)).toBeHidden();

      // Question 1: found in the text, on page 1 (further down the page).
      await button.click();
      await expect(panel(page)).toBeVisible();
      await expect(panel(page).getByRole("heading")).toHaveText("Mark scheme · Question 1");
      await expect(panel(page).getByText("Page 1 of 3")).toBeVisible();
      await expect(panel(page).getByRole("img", { name: "Mark scheme, page 1" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Hide the mark scheme" })).toHaveAttribute("aria-expanded", "true");
      // The script stays in view beside it.
      await expect(page.getByTestId("page-surface")).toBeVisible();
      await page.screenshot({ path: `test-results/scheme-panel-${size.viewport.width}-q1.png` });

      // The next question turns the panel to page 2, where question 2 is.
      await page.keyboard.press("ArrowDown");
      await expect(panel(page).getByRole("heading")).toHaveText("Mark scheme · Question 2");
      await expect(panel(page).getByText("Page 2 of 3")).toBeVisible();

      // The marker can turn pages, and go back to the question.
      await panel(page).getByRole("button", { name: "Previous page of the mark scheme" }).click();
      await expect(panel(page).getByText("Page 1 of 3")).toBeVisible();
      await panel(page).getByRole("button", { name: "Back to this question" }).click();
      await expect(panel(page).getByText("Page 2 of 3")).toBeVisible();

      // Question 3 is not in the text: the page the admin set.
      await page.keyboard.press("ArrowDown");
      await expect(panel(page).getByRole("heading")).toHaveText("Mark scheme · Question 3");
      await expect(panel(page).getByText("Page 3 of 3")).toBeVisible();
      await expect(panel(page).getByText(/Question 3 was not found in the PDF's text, so it opens at page 3\./)).toBeVisible();
      await page.screenshot({ path: `test-results/scheme-panel-${size.viewport.width}-q3.png` });

      // A mark can still be given while it is open.
      await page.getByRole("button", { name: "5 marks", exact: true }).click();
      await expect(page.getByTestId("save-status")).toHaveText("Saved");

      // Escape closes it and gives focus back to the button; M opens it again.
      await page.keyboard.press("Escape");
      await expect(panel(page)).toBeHidden();
      await expect(button).toBeFocused();
      await expect(button).toHaveAttribute("aria-expanded", "false");
      await page.keyboard.press("m");
      await expect(panel(page)).toBeVisible();
      await expect(panel(page).getByText("Page 3 of 3")).toBeVisible();
      await panel(page).getByRole("button", { name: "Close" }).click();
      await expect(panel(page)).toBeHidden();
    });
  });
}

test("the admin sees and sets a question's scheme page", async ({ page }) => {
  await signInUI(page, admin.email, admin.password);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto(`/admin/exams/${examId}/structure`);
  await expect(page.getByRole("button", { name: "Mark scheme (2 points, PDF page 3)" })).toBeVisible();
  await page.getByRole("button", { name: "Mark scheme (2 points, PDF page 3)" }).click();
  await expect(page.getByRole("spinbutton", { name: "Page of the mark scheme PDF for question 3" })).toHaveValue("3");
});
