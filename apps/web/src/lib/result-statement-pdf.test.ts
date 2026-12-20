import { PDFDocument } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadFonts } from "@/lib/document-fonts";
import { CONTENT, PAGE, SIZE } from "@/lib/document-style";
import { fetchFromPublic, joined, readBack, type DrawnText, type ReadBack } from "@/lib/pdf-test-support";
import { remarkText } from "@/lib/remarks";
import { buildResultStatement, statementFileName } from "@/lib/result-statement-pdf";
import {
  DONE_REMARK,
  HARD_LONG_LABEL,
  HARD_QUESTIONS,
  HARD_TITLE,
  STATEMENT_NOW,
  absentStatement,
  fullStatement,
  hardStatement,
  statementResult as result,
} from "@/lib/result-statement-fixtures";
import type { MyResult } from "@/lib/results-family";

beforeEach(() => {
  vi.stubGlobal("fetch", fetchFromPublic);
  // The footer's "Made" day is the day the statement is made: fixed here (Date alone, so the fetch timeout still runs).
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(STATEMENT_NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const statement = async (r: MyResult) => readBack(await buildResultStatement(r));
/** The footer is the only thing drawn below the content area. */
const body = (texts: DrawnText[]) => texts.filter((t) => t.y >= CONTENT.bottom);
const isFooter = (t: DrawnText) => /^Page \d+ of \d+$/.test(t.text) || t.text.startsWith("Stem Examspace");

/** Every piece of text is inside the margins (its ink too: the font's overhang past its advance width), only the footer is
 * in the footer band, and no wrapped meta line starts with its separator. */
async function expectOnThePage(read: ReadBack): Promise<void> {
  const fonts = await loadFonts(await PDFDocument.create());
  for (const t of read.texts) {
    const ink = t.width + (t.bold ? fonts.bold : fonts.regular).overhang * t.size;
    expect(t.x, t.text).toBeGreaterThanOrEqual(CONTENT.left - 0.01);
    expect(t.x + ink, t.text).toBeLessThanOrEqual(CONTENT.right + 0.01);
    expect(t.y, t.text).toBeGreaterThanOrEqual(PAGE.margin - 0.01);
    expect(t.y, t.text).toBeLessThanOrEqual(CONTENT.top);
    if (t.y < CONTENT.bottom) expect(isFooter(t), `"${t.text}" sits in the footer band`).toBe(true);
    expect(t.text.startsWith("·"), t.text).toBe(false);
  }
}

describe("result statement pdf", () => {
  it("statement_pdf_has_the_marks_and_no_note", async () => {
    const read = await statement(result());
    expect(read.pageCount).toBe(1);
    const text = joined(read.texts);
    for (const s of ["Asha", "SE-2026-0042", "61.5 out of 80", "3rd of 42 who sat at a centre", "Everyone who sat (42): average 50, middle half 40 to 60."]) {
      expect(text, s).toContain(s);
    }
    // Each question's label, mark, marks available and everyone's average, as pieces of their own.
    for (const s of ["7", "1(a)", "3.5", "No response", "1(b)", "2", "6", "4", "2.1", "Changed on review"]) {
      expect(read.texts.some((t) => t.text === s), s).toBe(true);
    }
    for (const s of ["Question", "Mark", "Out of", "Everyone's average"]) expect(read.texts.some((t) => t.text === s && t.size === SIZE.caption && t.bold), s).toBe(true);
    // The figures are large, and the percentage carries its performance word.
    for (const s of ["61.5", "76.9%", "7", "3rd"]) expect(read.texts.some((t) => t.text === s && t.size === SIZE.title && t.bold), s).toBe(true);
    expect(text).toContain("Percentage 76.9% Strong");
    // Nothing a family may not see.
    for (const s of ["lead", "Lead", "marker", "Marker", "note", "Note"]) expect(text, s).not.toContain(s);
  });

  it("says too few to compare when there is no rank, and the status when there are no marks", async () => {
    const few = joined((await statement(result({ rank: null, rankCohort: null, cohort: null }))).texts);
    expect(few).toContain("Rank – Too few candidates to compare.");
    expect(few).not.toContain("Everyone who sat");
    const absent = joined((await statement(result({ status: "absent", total: null, maxTotal: null, percentage: null, grade: null, rank: null, rankCohort: null, cohort: null, questions: [] }))).texts);
    expect(absent).toContain("Absent");
    expect(absent).not.toContain("Total");
  });

  it("statement_pdf_survives_non_latin_names: Łucja reads back exactly in the brand font", async () => {
    const read = await statement(result({ firstName: "Łucja 😀 Ørsted", examTitle: "数学 Paper 1" }));
    expect(read.pageCount).toBe(1);
    for (const name of read.fonts) expect(name).toMatch(/^PlusJakartaSans-(Regular|Bold)-\d+$/);
    // Made drawable: what the brand font has stays (Polish letters among it), an emoji goes, and a character it has no
    // glyph for (Chinese) becomes a question mark.
    expect(read.texts.some((t) => t.text === "Łucja Ørsted" && t.size === SIZE.heading && t.bold)).toBe(true);
    expect(joined(read.texts)).toContain("?? Paper 1");
    for (const t of read.texts) expect(t.text, t.text).not.toMatch(/[\u{1F300}-\u{1FAFF}�]/u);
  });

  it("carries on over more pages when there are many questions: the header row repeats and nothing is drawn off the page", async () => {
    const hard = hardStatement();
    const read = await statement(hard);
    expect(read.pageCount).toBeGreaterThan(2);
    await expectOnThePage(read);
    // Every question with a short label once, in order (the two long labels wrap; the one changed on review is below).
    const short = hard.questions.map((q) => q.label).filter((l) => !l.includes(" "));
    expect(short).toHaveLength(HARD_QUESTIONS - 2);
    const labels = new Set(short);
    const isRow = (t: DrawnText) => t.bold && t.size === SIZE.body && labels.has(t.text);
    expect(read.texts.filter(isRow).map((t) => t.text)).toEqual(short);
    // On every page with questions, the header row comes before the first of them, and a later page opens with the
    // section's title, continued.
    let pagesWithRows = 0;
    for (let page = 1; page <= read.pageCount; page++) {
      const onPage = body(read.texts.filter((t) => t.page === page));
      expect(onPage.length, `page ${page} is blank`).toBeGreaterThan(0);
      const first = onPage.findIndex(isRow);
      if (first < 0) continue;
      pagesWithRows++;
      const header = onPage.findIndex((t) => t.text === "Question" && t.size === SIZE.caption && t.bold);
      expect(header, `page ${page}`).toBeGreaterThanOrEqual(0);
      expect(header, `page ${page}`).toBeLessThan(first);
      if (pagesWithRows > 1) expect(onPage[0].text, `page ${page}`).toBe("Marks by question (continued)");
    }
    expect(pagesWithRows).toBe(read.pageCount);
    // The long label's lines and its pill stay together on one page.
    const words = HARD_LONG_LABEL.split(" ");
    const start = read.texts.findIndex((t) => t.bold && t.size === SIZE.body && t.text.startsWith(words[0]));
    const end = read.texts.findIndex((t, i) => i > start && t.text === "Changed on review");
    expect(read.texts.slice(start, end + 1).every((t) => t.page === read.texts[start].page)).toBe(true);
    expect(joined(read.texts.slice(start, end + 1))).toContain(HARD_LONG_LABEL);
  });

  it("makes no statement while results are being checked", async () => {
    await expect(buildResultStatement(result({ state: "being_checked" }))).rejects.toThrow("There is no statement while results are being checked.");
  });

  it("names the file in plain letters", () => {
    expect(statementFileName({ examCode: "MATHS-P1/2026", examTitle: "x" })).toBe("results-statement-MATHS-P1-2026.pdf");
    expect(statementFileName({ examCode: null, examTitle: "数学" })).toBe("results-statement-exam.pdf");
  });
});

describe("the results statement in the house style (Task 12b)", () => {
  it("statement_has_brand_header_and_footer: the logo, title, name and index on page 1, and every page's footer", async () => {
    const read = await statement(hardStatement());
    expect(read.images).toHaveLength(1);
    expect(read.images[0].page).toBe(1);
    expect(read.imagesPerPage[0]).toBe(1);
    const page1 = read.texts.filter((t) => t.page === 1);
    expect(page1[0]).toMatchObject({ text: "Results statement", size: SIZE.title, bold: true });
    expect(page1.some((t) => t.text === "Index number SE-2026-0999")).toBe(true);
    // The name, as wrapped in the header: every letter, its "Ł" first.
    const name = page1.filter((t) => t.size === SIZE.heading && t.bold && t.y > page1.find((x) => x.text === "Index number SE-2026-0999")!.y);
    expect(name.map((t) => t.text).join("").replace(/\s/g, "")).toBe("Łucja-MałgorzataWiśniewska-Featherstonehaugh");
    // Every page: "Stem Examspace · Results statement · Made {day}" and "Page n of m".
    for (let page = 1; page <= read.pageCount; page++) {
      const footer = read.texts.filter((t) => t.page === page && t.y < CONTENT.bottom);
      expect(footer.map((t) => joined([t]))).toEqual(["Stem Examspace · Results statement · Made 30 Nov 2026", `Page ${page} of ${read.pageCount}`]);
    }
  });

  it("statement_prints_no_remark_detail: a re-marked result says Re-marked and nothing of the re-mark itself", async () => {
    const withRemark = result({ remarked: true, remark: DONE_REMARK });
    const bytes = await buildResultStatement(withRemark);
    const read = await readBack(bytes);
    const text = joined(read.texts);
    expect(read.texts.filter((t) => t.text === "Re-marked")).toHaveLength(1);
    expect(text).not.toContain(remarkText(DONE_REMARK));
    for (const s of ["Re-marked on", "The mark changed", "re-mark", "fee", "Fee", "£", "15.00", "26 Nov", "27 Nov", "4 Dec", "request"]) expect(text, s).not.toContain(s);
    // Exactly what the same result says with no re-mark object.
    expect(text).toBe(joined((await statement({ ...withRemark, remark: null })).texts));
    // Nor anywhere else in the file: its metadata included.
    const raw = Buffer.from(bytes).toString("latin1");
    for (const s of [DONE_REMARK.requestId as string, withRemark.bookingId]) expect(raw, s).not.toContain(s);
  });

  it("statement_long_title_wraps: a 200-character exam title wraps inside the margins, every word of it drawn", async () => {
    expect(HARD_TITLE).toHaveLength(200);
    const read = await statement(result({ examTitle: HARD_TITLE }));
    await expectOnThePage(read);
    const page1 = read.texts.filter((t) => t.page === 1);
    const after = page1.findIndex((t) => t.text === "Index number SE-2026-0042") + 1;
    const title: DrawnText[] = [];
    for (const t of page1.slice(after)) {
      if (t.size !== SIZE.heading || !t.bold) break;
      title.push(t);
    }
    expect(title.length).toBeGreaterThan(1);
    expect(joined(title)).toBe(HARD_TITLE);
  });

  it("statement_status_result: an absent result shows Absent and no figures or question table", async () => {
    for (const [status, word] of [["absent", "Absent"], ["withdrawn", "Withdrawn"], ["incomplete", "Incomplete"], ["disqualified", "Disqualified"]] as const) {
      // Whatever else comes with it (the exam's figures, questions), a result without marks shows its status alone.
      const r = { ...absentStatement(), status, questions: result().questions };
      const read = await statement(r);
      expect(read.pageCount).toBe(1);
      expect(read.texts.some((t) => t.text === word && t.size === SIZE.title && t.bold), word).toBe(true);
      const text = joined(body(read.texts));
      for (const s of ["Total", "Percentage", "Grade", "Rank", "out of", "%", "Everyone", "Question", "Mark", "Out of", "1(a)", "Re-marked"]) expect(text, `${status}: ${s}`).not.toContain(s);
      expect(text).toContain("English Language Paper 1");
      expect(text).toContain("Published Wed 25 Nov 2026, 10:00");
    }
  });

  it("the full case: twelve questions on one page, three changed on review, one with no response, re-marked, with everyone's figures", async () => {
    const full = fullStatement();
    const read = await statement(full);
    expect(read.pageCount).toBe(1);
    await expectOnThePage(read);
    const count = (s: string) => read.texts.filter((t) => t.text === s).length;
    expect(count("Changed on review")).toBe(3);
    expect(count("No response")).toBe(1);
    expect(count("Re-marked")).toBe(1);
    const text = joined(read.texts);
    for (const s of ["Total 46.5 out of 60", "Percentage 77.5% Strong", "Grade 7", "Rank 5th of 38 who sat at a centre", "Everyone who sat (38): average 39.2, middle half 31.5 to 47.", "Published Sat 28 Nov 2026, 09:30 Re-marked"]) {
      expect(text, s).toContain(s);
    }
    expect(text).not.toContain(remarkText(full.remark!));
  });

  it("the exam card gives the subject, code, date and where it was sat, in the site's own words (R41)", async () => {
    const text = joined((await statement(result())).texts);
    expect(text).toContain("Maths Paper 1 Maths · MATHS-P1-2026 · Fri 20 Nov 2026, 09:00 · At the centre");
    // The rank keeps its shared wording.
    expect(text).toContain("3rd of 42 who sat at a centre");
    expect(joined((await statement(result({ sitting: "home", subject: null, examCode: null }))).texts)).toContain("Maths Paper 1 Fri 20 Nov 2026, 09:00 · At home");
  });

  it("a result with no percentage, or no grade, leaves that figure out, as the old statement did", async () => {
    const captions = (read: ReadBack) => read.texts.filter((t) => t.size === SIZE.caption && ["Total", "Percentage", "Grade", "Rank"].includes(t.text)).map((t) => t.text);
    const noPercentage = await statement(result({ percentage: null }));
    expect(captions(noPercentage)).toEqual(["Total", "Grade", "Rank"]);
    expect(joined(noPercentage.texts)).not.toMatch(/%|Strong|Secure|To work on/);
    const noGrade = await statement(result({ grade: null }));
    expect(captions(noGrade)).toEqual(["Total", "Percentage", "Rank"]);
    const neither = await statement(result({ percentage: null, grade: null }));
    expect(captions(neither)).toEqual(["Total", "Rank"]);
    const text = joined(neither.texts);
    expect(text).toContain("Total 61.5 out of 80 Rank 3rd of 42 who sat at a centre");
    expect(text).not.toMatch(/%|Strong|Secure|To work on/);
    // Total and Rank keep the first two of the four columns.
    const x = (s: string) => neither.texts.find((t) => t.text === s && t.size === SIZE.caption)!.x;
    expect(x("Total")).toBeCloseTo(CONTENT.left + 14, 3); // the card's padding
    expect(x("Rank")).toBeGreaterThan(x("Total"));
    expect(x("Rank")).toBeLessThan(CONTENT.left + CONTENT.width / 2);
    await expectOnThePage(neither);
  });

  it("re-marked with no published date: the Re-marked pill alone at the card's left, with no empty caption before it", async () => {
    const read = await statement(result({ remarked: true, publishedAt: null }));
    const text = joined(read.texts);
    expect(text).not.toContain("Published");
    expect(read.texts.every((t) => t.text.trim() !== ""), "an empty piece of text is drawn").toBe(true);
    const pill = read.texts.filter((t) => t.text === "Re-marked");
    expect(pill).toHaveLength(1);
    // Its words start one pill padding (6 pt) in from the card's inner edge (14 pt of padding), where a caption would.
    expect(pill[0].x).toBeCloseTo(CONTENT.left + 14 + 6, 3);
    expect(pill[0].size).toBe(SIZE.caption);
    // Under everyone's figures, still inside the result card (above the table's heading).
    const cohort = read.texts.find((t) => t.text.startsWith("Everyone who sat"))!;
    const heading = read.texts.find((t) => t.text === "Marks by question")!;
    expect(pill[0].y).toBeLessThan(cohort.y);
    expect(pill[0].y).toBeGreaterThan(heading.y);
    // With a date, the pill follows it on the same line.
    const dated = (await statement(result({ remarked: true }))).texts;
    const published = dated.find((t) => t.text.startsWith("Published"))!;
    const after = dated.find((t) => t.text === "Re-marked")!;
    expect(after.y).toBeCloseTo(published.y, 0);
    expect(after.x).toBeGreaterThan(published.x + published.width);
  });

  it("a long grade steps down a size rather than break, and stays in its column", async () => {
    const read = await statement(result({ grade: "Distinction*" }));
    const grade = read.texts.filter((t) => t.text.includes("Distinction"));
    expect(grade.map((t) => [t.text, t.size])).toEqual([["Distinction*", SIZE.heading]]);
    // On the baseline of the other figures.
    expect(grade[0].y).toBeCloseTo(read.texts.find((t) => t.text === "61.5")!.y, 3);
    await expectOnThePage(read);
  });
});
