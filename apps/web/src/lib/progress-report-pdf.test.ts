import { FORECAST_LABEL } from "@stem/shared";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONTENT, PAGE, SIZE } from "@/lib/document-style";
import type { Note } from "@/lib/notes";
import { fetchFromPublic, joined, readBack, type DrawnText } from "@/lib/pdf-test-support";
import type { ProgressData } from "@/lib/progress-data";
import { buildProgressReport, progressReportFileName } from "@/lib/progress-report-pdf";
import { FULL_NEW_RESULTS, HARD_LINK, SAMPLE_NOW, emptyCase, fullCase, hardCase } from "@/lib/progress-report-fixtures";

beforeEach(() => {
  vi.stubGlobal("fetch", fetchFromPublic);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const report = async (data: ProgressData) => readBack(await buildProgressReport({ data, now: SAMPLE_NOW }));
const onPage = (texts: DrawnText[], page: number) => texts.filter((t) => t.page === page);
/** The footer is the only thing drawn below the content area. */
const body = (texts: DrawnText[]) => texts.filter((t) => t.y >= CONTENT.bottom);

// buildLines orders lines by subject name, then level.
const LINES = ["A level Chemistry", "Year 9 Computing", "GCSE Maths", "GCSE Physics"];

describe("progress report pdf", () => {
  it("report_has_a_summary_and_a_page_per_line", async () => {
    const read = await report(fullCase());

    // Each line starts its own page, titled with its level and subject, in the order of the pages.
    const starts = LINES.map((name) => read.texts.find((t) => t.size === SIZE.title && t.text === name)?.page ?? 0);
    expect(starts.every((p) => p > 1)).toBe(true);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    for (const [i, page] of starts.entries()) expect(onPage(read.texts, page)[0].text).toBe(LINES[i]);

    // The summary: the logo, the child, the dates covered, and each line with its latest figure, trend and forecast.
    expect(read.imagesPerPage[0]).toBe(1);
    const summaryTexts = read.texts.filter((t) => t.page < starts[0]);
    const summary = joined(body(summaryTexts));
    for (const s of ["Progress report", "Amara", "Index number SE-2026-0042", "from 5 Dec 2025 to 24 Nov 2026", ...LINES]) expect(summary).toContain(s);
    expect(summary).toContain("GCSE Physics Grade 5 6 7"); // the arrows between grades are drawn, not written
    expect(summary).toContain("GCSE Maths 59% 71%");
    expect(summary).toContain("A level Chemistry Grade B");
    expect(summary).toContain("Year 9 Computing Grade 6 7 7");
    for (const latest of ["Grade 7", "71.3%", "Grade B"]) expect(summaryTexts.some((t) => t.size === SIZE.title && t.text === latest), latest).toBe(true);
    expect(summary).toContain("Likely 5 to 7 (estimate)");
    expect(summary).toContain("Likely 6 to 7 (estimate)");
    expect(summary.split(FORECAST_LABEL)).toHaveLength(3); // each forecast carries its label

    // "New" sits beside the results of the most recently finished series (Autumn mocks 2026) and nothing else: once on
    // the summary and once on its line's page.
    const news = read.texts.filter((t) => t.text === "New");
    expect(news).toHaveLength(FULL_NEW_RESULTS.length * 2);
    for (const pill of news) {
      const beside = read.texts.filter((t) => t.page === pill.page && Math.abs(t.y - pill.y) < 3 && t.x < pill.x);
      expect(FULL_NEW_RESULTS).toContain(beside.at(-1)?.text);
    }
    expect(news.filter((t) => t.page < starts[0])).toHaveLength(FULL_NEW_RESULTS.length);

    // A line's page: its results, topics, the latest Topics to revise and its notes, signed.
    const physics = joined(body(read.texts.filter((t) => t.page >= starts[3])));
    for (const s of ["Physics Higher Paper 1", "Physics Higher Paper 2", "Topics", "Strongest", "Weakest", "Topics to revise", "Waves", "Electricity", "Notes"]) {
      expect(physics).toContain(s);
    }
    expect(physics).toContain("Raj Patel, Physics teacher");
    expect(physics).toContain("A real step up on forces this term.");
    expect(read.texts.filter((t) => t.text === "edited")).toHaveLength(1);
    const maths = joined(body(read.texts.filter((t) => t.page >= starts[2] && t.page < starts[3])));
    expect(maths).toContain("Grace Okafor, tutor");
    expect(maths).toContain("Amara’s method is much tidier. Next session: simultaneous equations.");
    expect(maths).toContain("different paper");
    expect(maths).toContain("Absent");
    // The result with no level is on the summary, and so is a note on a subject and level with no results.
    expect(summary).toContain("Entrance practice test");
    expect(summary).toContain("Other notes We have started some A level Maths reading over the holidays. Grace Okafor, tutor 28 Nov 2026 · A level Maths");
  });

  it("report_with_no_results", async () => {
    const read = await report(emptyCase());
    expect(read.pageCount).toBe(1);
    const text = joined(read.texts);
    for (const s of ["Progress report", "Ben", "Index number SE-2026-0043", "No results yet.", "Page 1 of 1"]) expect(text).toContain(s);
    for (const s of ["Grade", "Topics", "Likely", "New"]) expect(text).not.toContain(s);
  });

  it("report_survives_non_latin_names", async () => {
    const data = hardCase();
    data.student = { ...data.student, firstName: "Łukasz 😀 Ørsted" };
    data.points = [...data.points, { ...data.points[3], bookingId: "booking-cjk", examTitle: "数学", paper: "Paper 1", level: "year_8", startsAt: "2026-11-27T09:00:00.000Z" }];
    const read = await report(data);
    const text = joined(read.texts);
    // Made safe: a letter the standard fonts cannot draw becomes a question mark, an emoji goes, and what they can draw stays.
    expect(text).toContain("?ukasz Ørsted");
    expect(text).toContain("?? Paper 1");
    expect(text).toContain("?ucja’s “best” paper yet – keep going…");
    expect(text).toContain("Zoë Ørsted-?api?ska, tutor");
    for (const t of read.texts) expect(t.text).not.toMatch(/[\u{1F300}-\u{1FAFF}�]/u);
  });

  it("report_carries_no_marker_or_hidden_note", async () => {
    const data = fullCase();
    const secrets = ["Marker McMarkface", "marker@example.org", "LEAD-NOTE-TEXT", "SENT-BACK-TEXT", "HIDDEN-NOTE-TEXT", "WITHDRAWN-NOTE-TEXT", "HIDDEN-REASON", "REMARK-REASON"];
    // Whatever else an answer might carry, the report draws only what it reads by name.
    data.points = data.points.map((p) => ({
      ...p,
      marker: "Marker McMarkface",
      markers: [{ name: "Marker McMarkface", email: "marker@example.org" }],
      leadNote: "LEAD-NOTE-TEXT",
      sentBackNote: "SENT-BACK-TEXT",
      feePence: 1500,
      remark: { reason: "REMARK-REASON", feePence: 1500, outcome: "changed" },
    }));
    const staffOnly = (n: Partial<Note>): Note => ({ ...data.notes[0], noteId: `x-${n.body}`, ...n });
    data.notes = [
      ...data.notes,
      staffOnly({ body: "HIDDEN-NOTE-TEXT", hidden: true, hiddenReason: "HIDDEN-REASON" }),
      staffOnly({ body: "WITHDRAWN-NOTE-TEXT", withdrawn: true }),
    ];
    const bytes = await buildProgressReport({ data, now: SAMPLE_NOW });
    const text = joined((await readBack(bytes)).texts);
    for (const s of secrets) expect(text, s).not.toContain(s);
    for (const word of ["Re-mark", "re-mark", "Marker", "marker", "fee", "£", "Hidden", "Withdrawn"]) expect(text, word).not.toContain(word);
    // Nor anywhere else in the file (its metadata included).
    const raw = Buffer.from(bytes).toString("latin1");
    for (const s of secrets) expect(raw, s).not.toContain(s);
  });

  it("file_name_is_safe", () => {
    expect(progressReportFileName({ firstName: "Amara", indexNumber: "SE-2026-0042" }, SAMPLE_NOW)).toBe("progress-report-Amara-SE-2026-0042-2026-11-30.pdf");
    // The day as London has it, letters folded to plain ones, anything else made a dash.
    expect(progressReportFileName({ firstName: "Łukasz 😀 O'Brien/../Zoë", indexNumber: "SE/2026 0042" }, new Date("2026-06-30T23:30:00Z"))).toBe(
      "progress-report-Lukasz-O-Brien-Zoe-SE-2026-0042-2026-07-01.pdf",
    );
    expect(progressReportFileName({ firstName: "数学 😀", indexNumber: null }, SAMPLE_NOW)).toBe("progress-report-child-2026-11-30.pdf");
    const long = progressReportFileName({ firstName: "A".repeat(200), indexNumber: "SE-1" }, SAMPLE_NOW);
    expect(long).toBe(`progress-report-${"A".repeat(40)}-SE-1-2026-11-30.pdf`);
  });

  it("nothing runs off the page in the hard case, and the 1,000-character link is drawn whole", async () => {
    const read = await report(hardCase());
    const doc = await PDFDocument.create();
    const regular = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    for (const t of read.texts) {
      const width = (t.bold ? bold : regular).widthOfTextAtSize(t.text, t.size);
      expect(t.x, t.text).toBeGreaterThanOrEqual(CONTENT.left - 0.01);
      expect(t.x + width, t.text).toBeLessThanOrEqual(CONTENT.right + 0.01);
      expect(t.y, t.text).toBeGreaterThanOrEqual(PAGE.margin - 0.01);
      expect(t.y, t.text).toBeLessThanOrEqual(CONTENT.top);
    }
    expect(body(read.texts).map((t) => t.text).join("")).toContain(HARD_LINK);
    expect(joined(read.texts)).toContain("Likely Merit to Distinction* (estimate)");
  });
});
