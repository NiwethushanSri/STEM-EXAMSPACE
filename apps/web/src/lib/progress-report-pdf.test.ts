import { FORECAST_LABEL, buildLines, levelLabel } from "@stem/shared";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONTENT, PAGE, SIZE } from "@/lib/document-style";
import type { Note } from "@/lib/notes";
import { fetchFromPublic, joined, readBack, type DrawnText, type ReadBack } from "@/lib/pdf-test-support";
import type { ProgressData } from "@/lib/progress-data";
import { UNREADABLE_NOTE, buildProgressReport, progressReportFileName } from "@/lib/progress-report-pdf";
import { BREAKS_RESULTS, FULL_NEW_RESULTS, HARD_LINK, HARD_NAME, SAMPLE_NOW, breaksCase, emptyCase, fullCase, hardCase } from "@/lib/progress-report-fixtures";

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
    expect(summary).toContain("A level Chemistry 1 result, on 24 Nov 2026"); // one result: its grade is the figure on the right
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
      // Bold ink may reach 0.06 em past the advance width (the font's boldOverhang); it must still end inside the margin.
      const width = (t.bold ? bold : regular).widthOfTextAtSize(t.text, t.size) + (t.bold ? 0.06 * t.size : 0);
      expect(t.x, t.text).toBeGreaterThanOrEqual(CONTENT.left - 0.01);
      expect(t.x + width, t.text).toBeLessThanOrEqual(CONTENT.right + 0.01);
      expect(t.y, t.text).toBeGreaterThanOrEqual(PAGE.margin - 0.01);
      expect(t.y, t.text).toBeLessThanOrEqual(CONTENT.top);
    }
    expect(body(read.texts).map((t) => t.text).join("")).toContain(HARD_LINK);
    expect(joined(read.texts)).toContain("Likely Merit to Distinction* (estimate)");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Fix round 1: pages break cleanly and keep headings with what follows.
// ---------------------------------------------------------------------------------------------------------------------

const isFooter = (t: DrawnText) => /^Page \d+ of \d+$/.test(t.text) || t.text.startsWith("Stem Examspace");
const TABLE_HEADERS = ["Result", "Percentage", "Grade", "Status"];

/** The bold texts at one size that open a list of texts, joined: a title or a heading, over however many lines it wraps. */
function opening(body: DrawnText[], size: number): string {
  const out: string[] = [];
  for (const t of body) {
    if (t.size !== size || !t.bold) break;
    out.push(t.text);
  }
  return out.join(" ");
}

/** The rules every report keeps on every page, whatever its data. */
function checkPages(read: ReadBack, data: ProgressData, label: string): void {
  const names = buildLines(data.points).lines.map((l) => `${levelLabel(l.level)} ${l.subject}`);
  let line: string | null = null;
  for (let page = 1; page <= read.pageCount; page++) {
    const all = read.texts.filter((t) => t.page === page);
    const onPage = body(all);
    // Something above the footer on every page (no blank pages), and nothing but the footer in the footer band.
    expect(onPage.length, `${label}: page ${page} is blank`).toBeGreaterThan(0);
    for (const t of all.filter((x) => x.y < CONTENT.bottom)) expect(isFooter(t), `${label}: "${t.text}" sits in the footer band`).toBe(true);
    // A heading, or a table's header row, is never the last thing on a page.
    const last = onPage[onPage.length - 1];
    expect(last.size === SIZE.heading && last.bold, `${label}: "${last.text}" is alone at the foot of page ${page}`).toBe(false);
    expect(last.size === SIZE.caption && last.bold && TABLE_HEADERS.includes(last.text), `${label}: a table header is alone at the foot of page ${page}`).toBe(false);
    // A line's first page opens with its title, and every later page of it with "{title} (continued)".
    const title = opening(onPage, SIZE.title);
    if (names.includes(title)) line = title;
    else if (line !== null) expect(opening(onPage, SIZE.heading).startsWith(`${line} (continued)`), `${label}: page ${page} does not open with ${line} (continued)`).toBe(true);
  }
}

describe("pages break cleanly (fix round 1)", () => {
  it("every page has body text, only the footer is in the footer band, no heading ends a page, and run-on pages carry their title", async () => {
    for (const [label, data] of [["full", fullCase()], ["empty", emptyCase()], ["hard", hardCase()], ["breaks", breaksCase()]] as const) {
      checkPages(await report(data), data, label);
    }
  });

  it("near any page foot: the same holds for a line with 1 to 22 results above its topics and notes", async () => {
    for (let results = 1; results <= 22; results++) {
      const data = breaksCase(results);
      checkPages(await report(data), data, `breaks with ${results} results`);
    }
  }, 30_000); // 22 reports

  it("the Notes heading moves to the next page with its whole first note rather than stay alone at the foot", async () => {
    const all = body((await report(breaksCase(BREAKS_RESULTS))).texts);
    const i = all.findIndex((t) => t.text === "Notes" && t.size === SIZE.heading);
    expect(all[i + 1].text).toMatch(/^This term has been a steady one/);
    expect(all[i + 1].page).toBe(all[i].page);
    // It moved: only the line's title, continued, comes before it on its page.
    const onPage = all.filter((t) => t.page === all[i].page);
    expect(onPage.indexOf(all[i])).toBe(1);
    expect(onPage[0].text).toBe("GCSE Physics (continued)");
  });

  it("the full and hard cases each have a line that runs on, titled (continued)", async () => {
    for (const data of [fullCase(), hardCase()]) {
      expect((await report(data)).texts.some((t) => t.size === SIZE.heading && t.text.endsWith("(continued)"))).toBe(true);
    }
  });

  it("a line with one result gives its grade once on its summary card", async () => {
    const read = await report(fullCase());
    const firstLinePage = read.texts.find((t) => t.size === SIZE.title && t.text === LINES[0])!.page;
    const summary = read.texts.filter((t) => t.page < firstLinePage);
    expect(summary.filter((t) => t.text === "Grade B")).toHaveLength(1);
    expect(joined(body(summary))).toContain("A level Chemistry 1 result, on 24 Nov 2026");
    // A line with more than one result keeps its trend.
    expect(joined(body(summary))).toContain("GCSE Physics Grade 5 6 7 5 results");
    const hard = joined(body((await report(hardCase())).texts.filter((t) => t.page === 1)));
    expect(hard).toContain("Further Mathematics with Statistics and Mechanics 1 result, on 26 Nov 2026");
  });

  it("a note with nothing readable left (only emoji, or a script the fonts lack) says it can only be read on the website", async () => {
    const data = fullCase();
    const physics = (noteId: string, body: string, authorName: string): Note => ({ ...data.notes[2], noteId, body, authorName, edited: false });
    data.notes = [...data.notes, physics("emoji", "🎉👍🏽", "Emoji Writer"), physics("cjk", "数学很好", "Script Writer"), physics("mixed", "Great work 🎉", "Mixed Writer")];
    const text = joined(body((await report(data)).texts));
    expect(text.split(UNREADABLE_NOTE)).toHaveLength(3);
    expect(text).toContain(`${UNREADABLE_NOTE} Emoji Writer, Physics teacher`);
    expect(text).toContain(`${UNREADABLE_NOTE} Script Writer, Physics teacher`);
    expect(text).toContain("Great work Mixed Writer, Physics teacher");
  });

  it("the header's name and index lines stay inside the right margin, bold ink included, however long the name", async () => {
    const doc = await PDFDocument.create();
    const regular = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const unbroken = `${"Wolfeschlegelsteinhausen".repeat(5)}`;
    for (const firstName of [HARD_NAME, unbroken]) {
      const data = hardCase();
      data.student = { ...data.student, firstName };
      const page1 = (await report(data)).texts.filter((t) => t.page === 1);
      const header = page1.slice(0, page1.findIndex((t) => t.text.startsWith("4 published results")));
      expect(header.map((t) => t.text)).toContain("Index number SE-2026-0999");
      for (const t of header) {
        const ink = (t.bold ? bold : regular).widthOfTextAtSize(t.text, t.size) + (t.bold ? 0.06 * t.size : 0);
        expect(t.x + ink, t.text).toBeLessThanOrEqual(CONTENT.right + 0.001);
      }
      // Every letter of the name is there, in order, however it was broken.
      const name = header.filter((t) => t.size === SIZE.heading).map((t) => t.text);
      expect(name.join("").replace(/\s/g, "")).toBe(firstName.replace("Ł", "?").replace(/\s/g, ""));
      // A double-barrelled name breaks after its hyphen, not between two letters.
      if (firstName === HARD_NAME) expect(name).toContain("Featherstonehaugh-");
    }
  });
});
