import { FORECAST_LABEL, buildLines, levelLabel } from "@stem/shared";
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadFonts } from "@/lib/document-fonts";
import { CONTENT, PAGE, SIZE } from "@/lib/document-style";
import type { Note } from "@/lib/notes";
import { brandFontFile, fetchFromPublic, joined, readBack, type DrawnText, type ReadBack } from "@/lib/pdf-test-support";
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
    // Made safe: what the brand font draws stays (Polish letters among it), an emoji goes, and a character it has no glyph
    // for (Chinese) becomes a question mark.
    expect(text).toContain("Łukasz Ørsted");
    expect(text).toContain("?? Paper 1");
    expect(text).toContain("Łucja’s “best” paper yet – keep going…");
    expect(text).toContain("Zoë Ørsted-Łapińska, tutor");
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
    const fonts = await loadFonts(await PDFDocument.create());
    for (const t of read.texts) {
      // Ink may reach past the advance width (the font's overhang, in em); it must still end inside the margin.
      const width = t.width + (t.bold ? fonts.bold : fonts.regular).overhang * t.size;
      expect(t.x, t.text).toBeGreaterThanOrEqual(CONTENT.left - 0.01);
      expect(t.x + width, t.text).toBeLessThanOrEqual(CONTENT.right + 0.01);
      expect(t.y, t.text).toBeGreaterThanOrEqual(PAGE.margin - 0.01);
      expect(t.y, t.text).toBeLessThanOrEqual(CONTENT.top);
      // A wrapped meta line keeps each " · " with the item before it.
      expect(t.text.startsWith("·"), t.text).toBe(false);
    }
    // The link's lines are the note's body text; where its card runs on to the next page, that page's running head (in
    // heading type) comes between them.
    expect(body(read.texts).filter((t) => t.size === SIZE.body && !t.bold).map((t) => t.text).join("")).toContain(HARD_LINK);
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
  }, 60_000); // 22 reports, each embedding the brand font: about 11 s alone, 21 s beside the other test files (30 Nov)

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
    const fonts = await loadFonts(await PDFDocument.create());
    const unbroken = `${"Wolfeschlegelsteinhausen".repeat(5)}`;
    for (const firstName of [HARD_NAME, unbroken]) {
      const data = hardCase();
      data.student = { ...data.student, firstName };
      const page1 = (await report(data)).texts.filter((t) => t.page === 1);
      const header = page1.slice(0, page1.findIndex((t) => t.text.startsWith("4 published results")));
      expect(header.map((t) => t.text)).toContain("Index number SE-2026-0999");
      for (const t of header) {
        const ink = t.width + (t.bold ? fonts.bold : fonts.regular).overhang * t.size;
        expect(t.x + ink, t.text).toBeLessThanOrEqual(CONTENT.right + 0.001);
      }
      // Every letter of the name is there, in order, however it was broken: its "Ł" too.
      const name = header.filter((t) => t.size === SIZE.heading).map((t) => t.text);
      expect(name.join("").replace(/\s/g, "")).toBe(firstName.replace(/\s/g, ""));
      // A double-barrelled name breaks after its hyphen, not between two letters.
      if (firstName === HARD_NAME) expect(name).toContain("Featherstonehaugh-");
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Task 12f: documents use the brand font, Plus Jakarta Sans.
// ---------------------------------------------------------------------------------------------------------------------

/** What the header draws on the first page, above the first paragraph. */
function headerOf(read: ReadBack): DrawnText[] {
  const page1 = read.texts.filter((t) => t.page === 1);
  return page1.slice(0, page1.findIndex((t) => /^\d+ published results?,/.test(t.text) || t.text === "No results yet."));
}
/** The child's name as the header draws it: its lines, in order. */
const headerName = (read: ReadBack) => headerOf(read).filter((t) => t.size === SIZE.heading && t.bold).map((t) => t.text);
const withName = (data: ProgressData, firstName: string): ProgressData => ({ ...data, student: { ...data.student, firstName } });
const FONT_FILES = ["latin", "latin-ext", "vietnamese"].flatMap((subset) => ["400", "700"].map((weight) => `/fonts/plus-jakarta-sans-${subset}-${weight}-normal.woff`));
/** A fetch that notes what it is asked for, and finds no font file when `fonts` is false. */
function fetchNoting(asked: string[], fonts = true) {
  return async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    return !fonts && url.startsWith("/fonts/") ? new Response(null, { status: 404 }) : fetchFromPublic(input);
  };
}
/** The report builder as a page that has made no report yet has it: no font file fetched. */
async function freshBuilder(): Promise<typeof buildProgressReport> {
  vi.resetModules();
  return (await import("@/lib/progress-report-pdf")).buildProgressReport;
}

describe("the brand font (Task 12f)", () => {
  it("brand_font_embedded: every font in the full sample is Plus Jakarta Sans, and none is Helvetica", async () => {
    const read = await report(fullCase());
    expect(read.fonts.length).toBeGreaterThan(0);
    for (const name of read.fonts) expect(name).toMatch(/^PlusJakartaSans-(Regular|Bold)-\d+$/);
    expect(read.fonts.join(" ")).not.toContain("Helvetica");
    // Both weights are drawn, and a piece reads as bold exactly when its font is the bold one.
    expect(new Set(read.texts.map((t) => t.font.replace(/-\d+$/, "")))).toEqual(new Set(["PlusJakartaSans-Regular", "PlusJakartaSans-Bold"]));
    for (const t of read.texts) expect(t.bold, t.text).toBe(t.font.startsWith("PlusJakartaSans-Bold"));
  });

  it("polish_name_prints: the hard case's header reads back with its Ł name exactly", async () => {
    const read = await report(hardCase());
    const name = headerName(read);
    expect(name[0]).toMatch(/^Łucja-/);
    expect(name.join("").replace(/\s/g, "")).toBe(HARD_NAME.replace(/\s/g, ""));
    expect(joined(headerOf(read))).not.toContain("?");
  });

  it("vietnamese_name_prints: a name with Nguyễn reads back exactly", async () => {
    expect(headerName(await report(withName(fullCase(), "Nguyễn Thị Minh")))).toEqual(["Nguyễn Thị Minh"]);
  });

  it("nfc_name_prints: a name typed with a combining accent reads back as the letter it makes", async () => {
    expect(headerName(await report(withName(fullCase(), "Zofia Wiśniewska")))).toEqual(["Zofia Wiśniewska"]);
  });

  it("unsupported_characters: emoji are left out, a CJK name prints ? for each character, and an emoji-only note says it can only be read on the website", async () => {
    const data = withName(fullCase(), "王小明 😀");
    const physics = (noteId: string, body: string, authorName: string): Note => ({ ...data.notes[2], noteId, body, authorName, edited: false });
    data.notes = [...data.notes, physics("emoji", "🎉👍🏽🇬🇧", "Emoji Writer"), physics("cjk", "数学很好", "Script Writer"), physics("mixed", "Great work 🎉 Łucja", "Mixed Writer")];
    const read = await report(data);
    expect(headerName(read)).toEqual(["???"]);
    const text = joined(body(read.texts));
    expect(text).toContain(`${UNREADABLE_NOTE} Emoji Writer, Physics teacher`);
    expect(text).toContain(`${UNREADABLE_NOTE} Script Writer, Physics teacher`);
    expect(text).toContain("Great work Łucja Mixed Writer, Physics teacher");
    for (const t of read.texts) expect(t.text, t.text).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{1F1E6}-\u{1F1FF}‍️�]/u);
  });

  it("an index number prints as typed: a hyphen between digits reads back as U+002D and is drawn with the hyphen glyph, not the minus", async () => {
    const line = headerOf(await report(fullCase())).find((t) => t.text.startsWith("Index number"));
    expect(line?.text).toBe("Index number SE-2026-0042");
    const text = Array.from(line!.text);
    const glyphs = line!.glyphs!;
    expect(glyphs).toHaveLength(text.length);
    const [afterLetter, betweenDigits] = text.flatMap((ch, i) => (ch === "-" ? [i] : []));
    expect(text[betweenDigits].codePointAt(0)).toBe(0x2d);
    expect([text[betweenDigits - 1], text[betweenDigits + 1]]).toEqual(["6", "0"]);
    // The same glyph as the hyphen after "SE" (the font's contextual alternates would have drawn a minus there)...
    expect([glyphs[betweenDigits].font, glyphs[betweenDigits].id]).toEqual([glyphs[afterLetter].font, glyphs[afterLetter].id]);
    // ...and it is the font's hyphen, by its width, not its minus sign.
    type Fontkit = typeof import("@pdf-lib/fontkit");
    const fontkit = ((await import("@pdf-lib/fontkit")) as unknown as { default: Fontkit }).default;
    const latin = fontkit.create(new Uint8Array(await (await fetchFromPublic("/fonts/plus-jakarta-sans-latin-400-normal.woff")).arrayBuffer()));
    const em = (codePoint: number) => (latin.glyphForCodePoint(codePoint).advanceWidth * 1000) / latin.unitsPerEm;
    expect(em(0x2d)).not.toBe(em(0x2212));
    expect(glyphs[betweenDigits].width).toBe(em(0x2d));
  });

  it("font_fetch_fails_falls_back: with no font file to be had the report is still made, in Helvetica, and Łucja reads ?ucja", async () => {
    const build = await freshBuilder();
    const asked: string[] = [];
    vi.stubGlobal("fetch", fetchNoting(asked, false));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const read = await readBack(await build({ data: hardCase(), now: SAMPLE_NOW }));
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
    expect(asked.some((url) => url.startsWith("/fonts/"))).toBe(true);
    expect(read.fonts).toEqual(["Helvetica", "Helvetica-Bold"]);
    expect(read.imagesPerPage[0]).toBe(1);
    expect(headerName(read)[0]).toMatch(/^\?ucja-/);
    expect(joined(read.texts)).toContain("?ucja’s “best” paper yet – keep going…");
    // A failed fetch is not kept: once the files can be had, the next report is in the brand font.
    vi.stubGlobal("fetch", fetchNoting(asked));
    const again = await readBack(await build({ data: hardCase(), now: SAMPLE_NOW }));
    expect(again.fonts.every((name) => name.startsWith("PlusJakartaSans-"))).toBe(true);
    expect(headerName(again)[0]).toMatch(/^Łucja-/);
  });

  it("fonts_fetched_once: making two reports fetches each font file once", async () => {
    const build = await freshBuilder();
    const asked: string[] = [];
    vi.stubGlobal("fetch", fetchNoting(asked));
    await build({ data: fullCase(), now: SAMPLE_NOW });
    await build({ data: hardCase(), now: SAMPLE_NOW });
    expect(asked.filter((url) => url.startsWith("/fonts/")).sort()).toEqual([...FONT_FILES].sort());
  });

  it("a latest figure that fits its column only by crossing the bold overhang steps down a size rather than break", async () => {
    const fonts = await loadFonts(await PDFDocument.create());
    // The summary card's right column is 128 pt wide; bold text at title size wraps 128 pt less its overhang.
    const column = 128;
    const wraps = column - fonts.bold.overhang * SIZE.title;
    const width = (grade: string) => fonts.bold.widthOfTextAtSize(`Grade ${grade}`, SIZE.title);
    let grade = "";
    for (let a = 0; a <= 8 && !grade; a++) {
      for (let b = 0; b <= 12 && !grade; b++) {
        for (let c = 0; c <= 12 && !grade; c++) {
          const candidate = `${"W".repeat(a)}${"1".repeat(b)}${"i".repeat(c)}`;
          if (width(candidate) > wraps && width(candidate) <= column) grade = candidate;
        }
      }
    }
    expect(grade, "a grade whose figure is wider than the wrap but no wider than the column").not.toBe("");
    const data = fullCase();
    data.points = data.points.map((p) => (p.subjectId === 3 ? { ...p, grade } : p));
    const read = await report(data);
    const firstLinePage = read.texts.find((t) => t.size === SIZE.title && t.text === LINES[0])!.page;
    // At title size it would have wrapped to "Grade" over the grade; a size down it is one line.
    const figure = read.texts.filter((t) => t.page < firstLinePage && t.size >= SIZE.heading && [`Grade ${grade}`, "Grade", grade].includes(t.text));
    expect(figure.map((t) => [t.text, t.size])).toEqual([[`Grade ${grade}`, SIZE.heading]]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Task 12k: kerning in the brand font, and a document-sized logo.
// ---------------------------------------------------------------------------------------------------------------------

/** How wide a piece's glyphs are without the kerning between them: their /W widths added up. */
const plainWidth = (t: DrawnText) => t.glyphs!.reduce((sum, g) => sum + (g.width * t.size) / 1000, 0);

/** The text drawn on a PDF's pages, as written in its content streams. */
async function contentStreams(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  return doc
    .getPages()
    .flatMap((page) => {
      const contents = page.node.Contents();
      return contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents];
    })
    .map((part) => (part instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(part).decode()).toString("latin1") : ""))
    .join("\n");
}

describe("kerning and the document logo (Task 12k)", () => {
  it("kerned_drawing: in the hard case, a bold 'y,' is drawn with its comma where the font's kerning puts it", async () => {
    const read = await report(hardCase());
    const piece = read.texts.find((t) => t.bold && t.text.includes("y,"));
    expect(piece, "a bold 'y,'").toBeDefined();
    const chars = Array.from(piece!.text);
    expect(piece!.glyphs).toHaveLength(chars.length);
    const y = chars.findIndex((ch, i) => ch === "y" && chars[i + 1] === ",");
    const bold = await brandFontFile("latin", 700);
    const { glyphs, positions } = bold.layout("y,", { calt: false });
    const kerned = (positions[0].xAdvance * piece!.size) / bold.unitsPerEm;
    expect(kerned).toBeLessThan((glyphs[0].advanceWidth * piece!.size) / bold.unitsPerEm);
    expect(Math.abs(piece!.glyphs![y + 1].x - piece!.glyphs![y].x - kerned)).toBeLessThanOrEqual(0.05);
  });

  it("kerned_text_rejoins: 'Topics to revise' and 'Combined Science Trilogy, Higher Tier' each read back as one piece, drawn kerned", async () => {
    const fonts = await loadFonts(await PDFDocument.create());
    const topics = (await report(fullCase())).texts.find((t) => t.text === "Topics to revise" && t.size === SIZE.heading);
    const trilogy = (await report(hardCase())).texts.find((t) => t.bold && t.text.startsWith("Combined Science Trilogy, Higher Tier"));
    for (const [name, piece] of [["Topics to revise", topics], ["Trilogy", trilogy]] as const) {
      expect(piece, name).toBeDefined();
      // As wide as the font measures it, which is its kerned width: narrower than its glyphs side by side.
      expect(piece!.width, name).toBeCloseTo(fonts.bold.widthOfTextAtSize(piece!.text, piece!.size), 3);
      expect(piece!.width, name).toBeLessThan(plainWidth(piece!) - 0.1);
    }
  });

  it("right_aligned_kerned: right-aligned dates and page numbers with kerned pairs end at their right edge", async () => {
    const fonts = await loadFonts(await PDFDocument.create());
    const read = await report(fullCase());
    const caption = fonts.regular.overhang * SIZE.caption;
    // The footer's page numbers end short of the margin by the font's overhang; the summary cards' dates end there too,
    // in from the card's edge by its padding (14 pt).
    const firstLinePage = read.texts.find((t) => t.size === SIZE.title && t.text === LINES[0])!.page;
    const pageNumbers = read.texts.filter((t) => /^Page \d+ of \d+$/.test(t.text));
    const dates = read.texts.filter((t) => t.page < firstLinePage && t.size === SIZE.caption && /^\d+\s\w+\s\d{4}$/.test(t.text) && t.x > CONTENT.left + 300);
    expect(pageNumbers.length).toBe(read.pageCount);
    expect(dates.length).toBe(LINES.length);
    for (const [pieces, edge] of [[pageNumbers, CONTENT.right - caption], [dates, CONTENT.right - 14 - caption]] as const) {
      for (const t of pieces) expect(Math.abs(t.x + t.width - edge), t.text).toBeLessThanOrEqual(0.05);
      // Drawn kerned: narrower than their glyphs side by side.
      expect(pieces.filter((t) => t.width < plainWidth(t) - 0.05).length).toBeGreaterThan(0);
    }
  });

  it("fallback_unkerned: with no font file to be had, the report is made in Helvetica, drawn unkerned as before, and the console says so once", async () => {
    const build = await freshBuilder();
    vi.stubGlobal("fetch", fetchNoting([], false));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const bytes = await build({ data: hardCase(), now: SAMPLE_NOW });
    expect(warn.mock.calls).toEqual([["The brand font could not be loaded, so this document uses Helvetica."]]);
    warn.mockRestore();
    const read = await readBack(bytes);
    expect(read.fonts).toEqual(["Helvetica", "Helvetica-Bold"]);
    // Each string is shown whole with Tj, as before: no kerning (TJ) and no raised marks (Ts).
    const content = await contentStreams(bytes);
    expect(content).toMatch(/> Tj/);
    expect(content).not.toMatch(/\] TJ|Ts\b/);
    expect(read.texts.every((t) => t.glyphs === undefined)).toBe(true);
    expect(joined(read.texts)).toContain("?ucja’s “best” paper yet – keep going…");
  });

  it("document_logo: the report's logo is the document copy, 500 to 700 pixels wide", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", fetchNoting(asked));
    const read = await report(fullCase());
    expect(asked).toContain("/images/stem-examspace-logo-document.png");
    expect(asked).not.toContain("/images/stem-examspace-logo.png");
    expect(read.images).toHaveLength(1);
    expect(read.images[0].page).toBe(1);
    expect(read.images[0].pixelWidth).toBeGreaterThanOrEqual(500);
    expect(read.images[0].pixelWidth).toBeLessThanOrEqual(700);
  });
});
