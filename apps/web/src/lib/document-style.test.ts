import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentFont, FEATURES, loadFonts } from "@/lib/document-fonts";
import {
  CONTENT,
  DocumentWriter,
  LOGO_URL,
  SIZE,
  SPACE,
  drawDocumentHeader,
  drawFooters,
  embedLogo,
  lineHeight,
  londonDate,
  londonDay,
  spacer,
  wrapText,
} from "@/lib/document-style";
import { brandFontFile, fetchFromPublic, joined, readBack } from "@/lib/pdf-test-support";

async function fonts() {
  return loadFonts(await PDFDocument.create());
}

// The font files and the logo come from apps/web/public, as the site serves them.
beforeEach(() => {
  vi.stubGlobal("fetch", fetchFromPublic);
});
afterEach(() => {
  vi.unstubAllGlobals();
  // pdf-lib waits on real timers as it saves: a test that fails with fake timers must not leave them for the next.
  vi.useRealTimers();
});

describe("wrapText", () => {
  it("wraps at spaces, each line within the width, losing no word", async () => {
    const { regular } = await fonts();
    const text = "The quick brown fox jumps over the lazy dog and keeps on running.".repeat(4);
    const lines = wrapText(text, regular, 10, 200);
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines) expect(regular.widthOfTextAtSize(line, 10)).toBeLessThanOrEqual(200);
    expect(lines.join(" ")).toBe(text);
  });

  it("breaks one unbroken 300-character word over as many lines as it needs, losing no letter", async () => {
    const { regular } = await fonts();
    const word = `https://example.org/${"abcdefghij".repeat(28)}`;
    expect(word).toHaveLength(300);
    const lines = wrapText(`See ${word} today`, regular, 10, 180);
    expect(lines.length).toBeGreaterThan(5);
    for (const line of lines) expect(regular.widthOfTextAtSize(line, 10)).toBeLessThanOrEqual(180);
    expect(lines[0]).toBe("See");
    // The pieces of the word, in order, then "today" (on the last piece's line when it fits there).
    expect(lines.slice(1).join("").replace(/ ?today$/, "")).toBe(word);
  });

  it("breaks a word longer than the line after a hyphen or a slash when there is one, else between letters", async () => {
    const { bold } = await fonts();
    const name = "Featherstonehaugh-Wolfeschlegelsteinhausenbergerdorff";
    const width = bold.widthOfTextAtSize(name, 13) - 2;
    expect(wrapText(name, bold, 13, width)).toEqual(["Featherstonehaugh-", "Wolfeschlegelsteinhausenbergerdorff"]);
    const { regular } = await fonts();
    const link = "https://example.org/revision/physics-paper-2";
    for (const line of wrapText(link, regular, 10, 90)) {
      expect(regular.widthOfTextAtSize(line, 10)).toBeLessThanOrEqual(90);
      expect(line === "https://example.org/" || /[-/]$/.test(line) || link.endsWith(line), line).toBe(true);
    }
    expect(wrapText(link, regular, 10, 90).join("")).toBe(link);
  });

  it("keeps a · separator with the item before it, so no wrapped meta line starts with one", async () => {
    const { regular } = await fonts();
    const meta = "Autumn term combined science and mathematics mock examinations in Year 11 (2026) · 25 Nov 2026 · At home";
    let wrappedAtSeparator = 0;
    for (let width = 80; width <= 420; width += 2) {
      const lines = wrapText(meta, regular, SIZE.caption, width);
      for (const line of lines) {
        expect(line.startsWith("·"), `${width} pt: "${line}"`).toBe(false);
        expect(regular.widthOfTextAtSize(line, SIZE.caption), `${width} pt: "${line}"`).toBeLessThanOrEqual(width);
      }
      expect(lines.join(" ")).toBe(meta);
      if (lines.slice(0, -1).some((line) => line.endsWith(" ·"))) wrappedAtSeparator++;
    }
    // The widths tried do break the line at a separator, many times over.
    expect(wrappedAtSeparator).toBeGreaterThan(10);
    // A word too long for any line still never leaves the separator to start the next one.
    for (let width = 20; width <= 160; width += 1) {
      const lines = wrapText("Supercalifragilisticexpialidocious · next", regular, SIZE.body, width);
      for (const line of lines) expect(line.trimStart().startsWith("·"), `${width} pt: "${line}"`).toBe(false);
      expect(lines.join("").replace(/\s/g, "")).toBe("Supercalifragilisticexpialidocious·next");
    }
  });

  it("moves a word whole to the next line with its · when the two fit there, and breaks it between letters only when they do not", async () => {
    const { regular } = await fonts();
    const size = SIZE.body;
    const width = (s: string) => regular.widthOfTextAtSize(s, size);
    const word = "Supercalifragilisticexpialidocious";
    // The word fits after "Before" on its own, but not with its " ·": it goes down whole, its " ·" with it.
    const roomForWord = width(`Before ${word}`) + 0.5;
    expect(width(`Before ${word} ·`)).toBeGreaterThan(roomForWord);
    const moved = wrapText(`Before ${word} · next`, regular, size, roomForWord);
    expect(moved[0]).toBe("Before");
    expect(moved[1].startsWith(`${word} ·`)).toBe(true);
    // A line too narrow for the word with its " ·", though the word alone fits: only then is it broken between letters,
    // and a letter goes down with the " ·", so that no line starts with it.
    const tooNarrow = (width(word) + width(`${word} ·`)) / 2;
    expect(wrapText(`${word} · next`, regular, size, tooNarrow)).toEqual([word.slice(0, -1), `${word.slice(-1)} · next`]);
  });

  it("keeps the writer's line breaks and blank lines, and makes runs of space one", async () => {
    const { regular } = await fonts();
    expect(wrapText("One  two\r\n\nThree\rFour", regular, 10, 400)).toEqual(["One two", "", "Three", "Four"]);
    expect(wrapText("", regular, 10, 400)).toEqual([""]);
  });
});

describe("loadFonts", () => {
  it("keeps everything the brand font can draw, marks a character it cannot and drops emoji", async () => {
    const { clean } = await fonts();
    expect(clean("Zoë’s “best” – Ørsted… © 2026")).toBe("Zoë’s “best” – Ørsted… © 2026");
    expect(clean("Łukasz Wiśniewska-Nguyễn 😀 数学 🇬🇧 👍🏽")).toBe("Łukasz Wiśniewska-Nguyễn  ??  ");
    expect(clean("a\tb\nc")).toBe("a b\nc");
  });

  it("makes a name typed with combining accents into the letters the font has (NFC)", async () => {
    const { clean } = await fonts();
    expect(clean("Wiśniewska Nguyễn")).toBe("Wiśniewska Nguyễn");
  });
});

describe("loading the fonts (Task 12k)", () => {
  it("font_fetch_times_out: a font file that never comes is given up after 15 s, the document is made in Helvetica, and the next one tries again", async () => {
    // A page that has made no document yet, so the font files are fetched.
    vi.resetModules();
    const fresh = (await import("@/lib/document-fonts")).loadFonts;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const doc = await PDFDocument.create();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      vi.stubGlobal("fetch", () => new Promise<Response>(() => {}));
      let made = false;
      const loading = fresh(doc).then((f) => {
        made = true;
        return f;
      });
      await vi.advanceTimersByTimeAsync(14_900);
      expect(made).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      expect((await loading).clean("Łucja")).toBe("?ucja");
    } finally {
      vi.useRealTimers();
    }
    // One warning, with nothing in it but what happened.
    expect(warn.mock.calls).toEqual([["The brand font could not be loaded, so this document uses Helvetica."]]);
    warn.mockRestore();
    // The stalled fetch is not kept: once the files can be had, the next document is in the brand font.
    vi.stubGlobal("fetch", fetchFromPublic);
    expect((await fresh(await PDFDocument.create())).clean("Łucja")).toBe("Łucja");
  });
});

describe("kerning (Task 12k)", () => {
  it("kerned_pair_width: the brand font measures 'To' as the font lays it out, kerned, narrower than its two glyphs", async () => {
    const { regular } = await fonts();
    const latin = await brandFontFile("latin", 400);
    const run = latin.layout("To", { calt: false });
    const kerned = (run.positions.reduce((sum, p) => sum + p.xAdvance, 0) * 20) / latin.unitsPerEm;
    const plain = (run.glyphs.reduce((sum, g) => sum + g.advanceWidth, 0) * 20) / latin.unitsPerEm;
    expect(kerned).toBeLessThan(plain);
    expect(regular.widthOfTextAtSize("To", 20)).toBeCloseTo(kerned, 6);
  });

  it("combining_marks_placed: a mark with no letter that holds it is drawn where the font sets it over its letter", async () => {
    const w = await DocumentWriter.create("Test");
    // No letter holds an M or an m with a grave accent, so NFC keeps each mark after its letter, in the same font.
    const text = w.fonts.clean("M̀m̀");
    expect(Array.from(text)).toHaveLength(4);
    w.fonts.regular.draw(w.page, text, { x: 100, y: 400, size: 20 });
    const [drawn] = (await readBack(await w.doc.save())).texts;
    expect(drawn.text).toBe(text);
    const latin = await brandFontFile("latin", 400);
    const { positions } = latin.layout(text, { calt: false });
    expect(positions.some((p) => p.yOffset !== 0)).toBe(true); // the capital's mark is raised, not only moved over
    const em = 20 / latin.unitsPerEm;
    let pen = 100;
    positions.forEach((p, i) => {
      expect(drawn.glyphs![i].x, `glyph ${i}`).toBeCloseTo(pen + p.xOffset * em, 3);
      expect(drawn.glyphs![i].y, `glyph ${i}`).toBeCloseTo(400 + p.yOffset * em, 3);
      pen += p.xAdvance * em;
    });
    expect(drawn.width).toBeCloseTo(pen - 100, 3);
  });
});

/** The operators written on a PDF's pages, as its content streams hold them. */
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

/** A font that lays a run out for a DocumentFont. */
type LayoutFont = NonNullable<ConstructorParameters<typeof DocumentFont>[2]>[number];

describe("font guards (final review)", () => {
  // Kerned pairs ("To", "Av", "y."), letters from the other two font files ("Ł", "ś", "ễ"), an index number, and marks
  // that no letter holds.
  const SAMPLE = "To Ava, Łukasz Wiśniewska-Nguyễn: SE-2026-0042, M̀m̀ y.";

  it("features_unchanged: fontkit is given its own copy of the features, so they are the same after a document is made", async () => {
    const w = await DocumentWriter.create("Test");
    const text = w.fonts.clean(SAMPLE);
    w.fonts.regular.widthOfTextAtSize(text, 12);
    w.fonts.bold.draw(w.page, text, { x: 50, y: 500, size: 12 });
    w.fonts.regular.draw(w.page, text, { x: 50, y: 400, size: 12 });
    await w.doc.save();
    expect(FEATURES).toEqual({ calt: false });
  });

  it("measure_and_draw_in_either_order: measuring then drawing, or drawing then measuring, give the same widths", async () => {
    const made = async (measureFirst: boolean) => {
      // A page that has made no document yet: nothing is laid out or embedded before this one.
      vi.resetModules();
      const fresh = await import("@/lib/document-fonts");
      const doc = await PDFDocument.create();
      const { regular, bold, clean } = await fresh.loadFonts(doc);
      const page = doc.addPage();
      const text = clean(SAMPLE);
      const widths: number[] = [];
      const measure = () => widths.push(regular.widthOfTextAtSize(text, 20), bold.widthOfTextAtSize(text, 20));
      if (measureFirst) measure();
      regular.draw(page, text, { x: 40, y: 500, size: 20 });
      bold.draw(page, text, { x: 40, y: 400, size: 20 });
      if (!measureFirst) measure();
      const read = await readBack(await doc.save());
      return { text, widths, features: { ...fresh.FEATURES }, drawn: read.texts.map((t) => t.width), texts: read.texts.map((t) => t.text) };
    };
    const first = await made(true);
    const last = await made(false);
    expect([first.features, last.features]).toEqual([{ calt: false }, { calt: false }]);
    expect(first.widths).toHaveLength(2);
    last.widths.forEach((width, i) => expect(width, `width ${i}`).toBeCloseTo(first.widths[i], 6));
    for (const run of [first, last]) {
      expect(run.texts).toEqual([run.text, run.text]);
      run.drawn.forEach((width, i) => expect(width, `drawn ${i}`).toBeCloseTo(run.widths[i], 3));
    }
  });

  it("glyphs_paired_only_when_as_many: a run laid out as more or fewer glyphs than its ids is measured and drawn unkerned, whole", async () => {
    type Fontkit = Parameters<PDFDocument["registerFontkit"]>[0];
    const fontkit = ((await import("@pdf-lib/fontkit")) as unknown as { default: Fontkit }).default;
    const bytes = new Uint8Array(await (await fetchFromPublic("/fonts/plus-jakarta-sans-latin-400-normal.woff")).arrayBuffer());
    const real = fontkit.create(bytes);
    const text = "To Ava";
    for (const extra of [1, -1]) {
      const doc = await PDFDocument.create();
      doc.registerFontkit(fontkit);
      const embedded = await doc.embedFont(bytes, { subset: true, features: { calt: false } });
      // fontkit's layout with one glyph more (the last one twice) or one fewer than the ids pdf-lib encodes for the run.
      function wrong<T>(list: T[]): T[] {
        return extra > 0 ? [...list, list[list.length - 1]] : list.slice(0, list.length - 1);
      }
      const stub = {
        unitsPerEm: real.unitsPerEm,
        layout: (s: string, features?: Record<string, boolean>) => {
          const run = real.layout(s, features);
          return { glyphs: wrong(run.glyphs), positions: wrong(run.positions) };
        },
      };
      const font = new DocumentFont([embedded], 0, [stub as unknown as LayoutFont]);
      // Measured unkerned: the glyphs' own widths, as pdf-lib measures the run.
      expect(font.widthOfTextAtSize(text, 20), `${extra}`).toBeCloseTo(embedded.widthOfTextAtSize(text, 20), 6);
      font.draw(doc.addPage(), text, { x: 100, y: 400, size: 20 });
      const saved = await doc.save();
      const content = await contentStreams(saved);
      expect(content, `${extra}`).not.toContain("undefined");
      expect(content, `${extra}`).toMatch(/> Tj/);
      expect(content, `${extra}`).not.toMatch(/\] TJ/);
      const [drawn] = (await readBack(saved)).texts;
      expect(drawn.text, `${extra}`).toBe(text);
      expect(drawn.width, `${extra}`).toBeCloseTo(font.widthOfTextAtSize(text, 20), 3);
    }
  });
});

describe("fetchFromPublic", () => {
  it("serves the font files from apps/web/public, as it serves the logo", async () => {
    for (const url of ["/fonts/plus-jakarta-sans-latin-400-normal.woff", "/fonts/plus-jakarta-sans-vietnamese-700-normal.woff"]) {
      const response = await fetchFromPublic(url);
      expect(response.ok, url).toBe(true);
      expect(Buffer.from(await response.arrayBuffer()).subarray(0, 4).toString("latin1"), url).toBe("wOFF");
    }
    expect((await fetchFromPublic(LOGO_URL)).ok).toBe(true);
    for (const url of ["/fonts/missing.woff", "/fonts/OFL.txt", "/fonts/../../package.json"]) expect((await fetchFromPublic(url)).status, url).toBe(404);
  });
});

describe("dates in London", () => {
  it("gives the day as London has it", () => {
    expect(londonDate(new Date("2026-11-30T23:30:00Z"))).toBe("30 Nov 2026");
    expect(londonDate("2026-06-30T23:30:00Z")).toBe("1 Jul 2026");
    expect(londonDay(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01");
    expect(londonDay(new Date("2026-01-05T08:00:00Z"))).toBe("2026-01-05");
  });
});

describe("DocumentWriter", () => {
  it("text that runs past the page bottom carries on at the top of the next page", async () => {
    const w = await DocumentWriter.create("Test");
    const want = Array.from({ length: 120 }, (_, i) => `Line ${i + 1} of a long note.`);
    w.paragraph(want.join("\n"));
    const read = await readBack(await w.doc.save());
    expect(read.pageCount).toBe(3);
    const drawn = read.texts.filter((t) => t.text.startsWith("Line "));
    expect(drawn.map((t) => t.text)).toEqual(want);
    for (const t of drawn) {
      expect(t.y).toBeGreaterThanOrEqual(CONTENT.bottom);
      expect(t.y).toBeLessThanOrEqual(CONTENT.top);
    }
    // Each page is filled to the bottom before the next starts at its top.
    const lastOnOne = drawn.filter((t) => t.page === 1).at(-1)!;
    const firstOnTwo = drawn.find((t) => t.page === 2)!;
    expect(lastOnOne.y).toBeLessThan(CONTENT.bottom + 2 * SIZE.body * 1.5);
    expect(firstOnTwo.y).toBeGreaterThan(CONTENT.top - 2 * SIZE.body * 1.5);
  });

  it("a card that runs past the page bottom carries on, every line inside the page", async () => {
    const w = await DocumentWriter.create("Test");
    w.paragraph("Above the card.");
    const width = w.cardInnerWidth();
    const lines = Array.from({ length: 90 }, (_, i) => `Card line ${i + 1}`);
    w.card(w.text(lines.join("\n"), width));
    const read = await readBack(await w.doc.save());
    expect(read.pageCount).toBe(2);
    const drawn = read.texts.filter((t) => t.text.startsWith("Card line"));
    expect(drawn.map((t) => t.text)).toEqual(lines);
    for (const t of drawn) {
      expect(t.y).toBeGreaterThanOrEqual(CONTENT.bottom);
      expect(t.x).toBeGreaterThan(CONTENT.left);
    }
  });

  it("a table that splits across pages repeats its header row on each page", async () => {
    const w = await DocumentWriter.create("Test");
    const rows = Array.from({ length: 70 }, (_, i) => [[{ text: `Question ${i + 1}` }], [{ text: String(i) }]]);
    w.table([{ header: "Question", width: CONTENT.width - 80 }, { header: "Mark", width: 80, align: "right" }], rows);
    const read = await readBack(await w.doc.save());
    expect(read.pageCount).toBeGreaterThan(1);
    for (let page = 1; page <= read.pageCount; page++) {
      const onPage = read.texts.filter((t) => t.page === page);
      expect(onPage[0].text, `page ${page}`).toBe("Question");
      expect(onPage[1].text, `page ${page}`).toBe("Mark");
    }
    expect(read.texts.filter((t) => t.text.startsWith("Question ")).map((t) => t.text)).toEqual(rows.map((r) => r[0][0].text));
  });

  it("centres a pill's label: the middle of its capitals is the middle of the pill, within 0.25 pt", async () => {
    const w = await DocumentWriter.create("Test");
    const centre = 400;
    w.drawPill(w.page, 100, centre, { text: "New", tone: "green" });
    const label = (await readBack(await w.doc.save())).texts.find((t) => t.text === "New")!;
    // The capital's ink, from the font's own glyph.
    const bold = await brandFontFile("latin", 700);
    const n = bold.glyphForCodePoint("N".codePointAt(0)!).bbox;
    const middle = label.y + (((n.minY + n.maxY) / 2) * label.size) / bold.unitsPerEm;
    expect(Math.abs(middle - centre)).toBeLessThanOrEqual(0.25);
  });
});

describe("drawFooters", () => {
  it("every page says Page n of m, with the document's name and the day it was made", async () => {
    const w = await DocumentWriter.create("Test");
    w.paragraph("One");
    w.newPage();
    w.paragraph("Two");
    w.newPage();
    w.paragraph("Three");
    drawFooters(w, { documentName: "Progress report", madeAt: new Date("2026-06-30T23:30:00Z") });
    const read = await readBack(await w.doc.save());
    expect(read.pageCount).toBe(3);
    for (const n of [1, 2, 3]) {
      const onPage = read.texts.filter((t) => t.page === n);
      expect(onPage.map((t) => t.text)).toContain(`Page ${n} of 3`);
      expect(joined(onPage)).toContain("Stem Examspace · Progress report · Made 1 Jul 2026");
      for (const t of onPage.filter((x) => x.text !== ["One", "Two", "Three"][n - 1])) expect(t.y).toBeLessThan(CONTENT.bottom);
    }
  });
});

describe("drawDocumentHeader", () => {
  it("draws the logo, the title and the child's lines; a wordmark stands in when the logo cannot load", async () => {
    vi.stubGlobal("fetch", fetchFromPublic);
    const w = await DocumentWriter.create("Test");
    drawDocumentHeader(w, { logo: await embedLogo(w.doc), title: "Progress report", lines: [{ text: "Amara", style: { bold: true } }, { text: "Index number SE-1" }] });
    const read = await readBack(await w.doc.save());
    expect(read.imagesPerPage).toEqual([1]);
    expect(read.texts.map((t) => t.text)).toEqual(["Progress report", "Amara", "Index number SE-1"]);
    expect(w.y).toBeLessThan(CONTENT.top - 50);

    vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const bare = await DocumentWriter.create("Test");
    const logo = await embedLogo(bare.doc);
    expect(logo).toBeNull();
    // One warning, with nothing in it but what happened.
    expect(warn.mock.calls).toEqual([["The logo could not be loaded, so this document sets the name in type."]]);
    warn.mockRestore();
    drawDocumentHeader(bare, { logo, title: "Progress report", lines: [] });
    const plain = await readBack(await bare.doc.save());
    expect(plain.imagesPerPage).toEqual([0]);
    expect(plain.texts.map((t) => t.text)).toEqual(["Stem Examspace", "Progress report"]);
  });

  it("logo_fetch_times_out: a logo that never comes is given up after 15 s, and the header sets the name in type", async () => {
    const w = await DocumentWriter.create("Test");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let logo;
    try {
      vi.stubGlobal("fetch", () => new Promise<Response>(() => {}));
      let given = false;
      const loading = embedLogo(w.doc).then((l) => {
        given = true;
        return l;
      });
      await vi.advanceTimersByTimeAsync(14_900);
      expect(given).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      logo = await loading;
    } finally {
      vi.useRealTimers();
    }
    expect(logo).toBeNull();
    // One warning, with nothing in it but what happened.
    expect(warn.mock.calls).toEqual([["The logo could not be loaded, so this document sets the name in type."]]);
    warn.mockRestore();
    drawDocumentHeader(w, { logo, title: "Progress report", lines: [] });
    const read = await readBack(await w.doc.save());
    expect(read.imagesPerPage).toEqual([0]);
    expect(read.texts.map((t) => t.text)).toEqual(["Stem Examspace", "Progress report"]);
  });
});

/** Fills the page down to `room` points above the content's foot, with a block that says "Filler". */
function fillTo(w: DocumentWriter, room: number): void {
  w.place([{ height: w.room - room, draw: (page, left, top) => w.fonts.regular.draw(page, "Filler", { x: left, y: top - 10, size: 8 }) }]);
}

/** Room for a section heading's gap, its line and the space under it. */
const HEADING = SPACE.section + lineHeight(SIZE.heading) + SPACE.underHeading;
const numbered = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`).join("\n");

describe("page breaks (fix round 1)", () => {
  it("a gap at the foot of a page and then a page break make one new page, not two", async () => {
    const w = await DocumentWriter.create("Test");
    fillTo(w, 8);
    w.gap(10);
    w.pageBreak();
    w.pageBreak();
    w.paragraph("Next");
    const read = await readBack(await w.doc.save());
    expect(read.pageCount).toBe(2);
    expect(read.texts.find((t) => t.text === "Next")?.page).toBe(2);
  });

  it("a gap at the foot with nothing after it leaves no empty page", async () => {
    const w = await DocumentWriter.create("Test");
    fillTo(w, 8);
    w.gap(10);
    w.gap(SPACE.section);
    expect((await readBack(await w.doc.save())).pageCount).toBe(1);
  });

  it("a running head opens every page a section runs on to, and only those", async () => {
    const w = await DocumentWriter.create("Test");
    w.paragraph("Before");
    w.setRunningHead([...w.text("Section (continued)", CONTENT.width, { size: SIZE.heading, bold: true }), spacer(10)]);
    w.paragraph(numbered("Line", 120));
    const read = await readBack(await w.doc.save());
    expect(read.pageCount).toBe(3);
    expect(read.texts.filter((t) => t.page === 1)[0].text).toBe("Before");
    for (const page of [2, 3]) {
      const onPage = read.texts.filter((t) => t.page === page);
      expect(onPage[0].text).toBe("Section (continued)");
      expect(onPage[1].text).toMatch(/^Line \d+$/);
    }
    expect(read.texts.filter((t) => t.text.startsWith("Line ")).map((t) => t.text)).toEqual(numbered("Line", 120).split("\n"));
  });
});

describe("keeping things together (fix round 1)", () => {
  it("a heading stays with the whole of a first card that is never split", async () => {
    const w = await DocumentWriter.create("Test");
    const card = w.text(numbered("Note line", 12), w.cardInnerWidth());
    expect(w.cardLead(card)).toBe(w.cardHeight(card));
    // Room for the heading and 170 pt: a 160 pt keep would have left the heading alone at the foot.
    fillTo(w, HEADING + 170);
    w.heading("Notes", w.cardLead(card));
    w.card(card);
    const read = await readBack(await w.doc.save());
    expect(read.texts.find((t) => t.text === "Notes")!.page).toBe(2);
    expect(read.texts.find((t) => t.text === "Note line 1")!.page).toBe(2);
  });

  it("a heading stays with the first three lines of a card long enough to split", async () => {
    const lines = (w: DocumentWriter) => w.text(numbered("Long line", 40), w.cardInnerWidth());
    // Just short of the heading and three lines: both go to the next page.
    const short = await DocumentWriter.create("Test");
    const card = lines(short);
    expect(short.cardLead(card)).toBeCloseTo(2 * 14 + 3 * lineHeight(SIZE.body));
    fillTo(short, HEADING + short.cardLead(card) - 1);
    short.heading("Notes", short.cardLead(card));
    short.card(card);
    const moved = await readBack(await short.doc.save());
    expect(moved.texts.find((t) => t.text === "Notes")!.page).toBe(2);
    expect(moved.texts.find((t) => t.text === "Long line 1")!.page).toBe(2);
    // Exactly enough: the heading and three lines stay; the rest carries on.
    const exact = await DocumentWriter.create("Test");
    fillTo(exact, HEADING + exact.cardLead(lines(exact)) + 0.5);
    exact.heading("Notes", exact.cardLead(lines(exact)));
    exact.card(lines(exact));
    const kept = await readBack(await exact.doc.save());
    expect(kept.texts.find((t) => t.text === "Notes")!.page).toBe(1);
    expect(kept.texts.filter((t) => t.page === 1 && t.text.startsWith("Long line")).map((t) => t.text)).toEqual(["Long line 1", "Long line 2", "Long line 3"]);
  });

  it("a heading stays with a table's header row and its first row, however long that row is", async () => {
    const w = await DocumentWriter.create("Test");
    const columns = [
      { header: "Result", width: CONTENT.width - 80 },
      { header: "Mark", width: 80, align: "right" as const },
    ];
    const table = w.prepareTable(columns, [
      [[{ text: "A very long exam name that wraps. ".repeat(14) }], [{ text: "61%" }]],
      [[{ text: "Second" }], [{ text: "40%" }]],
    ]);
    expect(table.lead).toBeGreaterThan(100);
    // Room for the heading and 100 pt: a 90 pt keep would have placed the heading here and the table on the next page.
    fillTo(w, HEADING + 100);
    w.heading("Results", table.lead);
    w.placeTable(table);
    const read = await readBack(await w.doc.save());
    for (const text of ["Results", "Result", "61%"]) expect(read.texts.find((t) => t.text === text)!.page, text).toBe(2);
  });

  it("a card that splits leaves at least three lines on each page", async () => {
    // Room for two lines: none is left alone; the card starts on the next page.
    const two = await DocumentWriter.create("Test");
    fillTo(two, 2 * 14 + 2 * lineHeight(SIZE.body) + 1);
    two.card(two.text(numbered("Card line", 30), two.cardInnerWidth()));
    const a = await readBack(await two.doc.save());
    expect(a.texts.filter((t) => t.text.startsWith("Card line") && t.page === 1)).toHaveLength(0);
    expect(a.texts.filter((t) => t.text.startsWith("Card line") && t.page === 2)).toHaveLength(30);
    // Room for 28 lines: 27 stay, so three carry on rather than two.
    const most = await DocumentWriter.create("Test");
    fillTo(most, 2 * 14 + 28 * lineHeight(SIZE.body) + 1);
    most.card(most.text(numbered("Card line", 30), most.cardInnerWidth()));
    const b = await readBack(await most.doc.save());
    expect(b.texts.filter((t) => t.text.startsWith("Card line") && t.page === 1)).toHaveLength(27);
    expect(b.texts.filter((t) => t.text.startsWith("Card line") && t.page === 2)).toHaveLength(3);
  });
});
