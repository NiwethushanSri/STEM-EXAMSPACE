/**
 * The fonts of the documents made with lib/document-style (Phase 4B, Task 12f): Plus Jakarta Sans, the website's typeface.
 * The font files are from @fontsource/plus-jakarta-sans 5.3.0, served by the site from apps/web/public/fonts, and are used
 * under the SIL Open Font License 1.1, which is with them at public/fonts/OFL.txt.
 *
 * Fontsource ships no full font file, only one file per Unicode subset, so each weight (regular is 400, bold is 700) is a
 * stack of three fonts, in this order: latin, latin-ext, vietnamese. A `DocumentFont` is one weight's stack. It draws a
 * string run by run: each character goes to the first font in the stack that has it, the characters next to each other
 * in one font are one run, and each run starts where the last one ended. It measures a string the same way, as the sum
 * of its runs. The fonts are embedded as subsets, so a document carries only the glyphs of the text it measures or draws.
 *
 * Kerning (R38): fontkit lays each run out as the font says, with the font's pair kerning, and the run is measured and
 * drawn as laid out. A string is drawn as one PDF text object: each run is shown with TJ, its glyph ids with a number
 * between two of them wherever the font kerns the pair, so the text copies out of a viewer as it was written, with no
 * stray spaces. Where the font sets a combining mark over its letter (an "m" with a grave accent, which no letter holds),
 * the mark is moved over by such numbers and raised with the text rise. There is no kerning between two runs, as they are
 * in different fonts. Helvetica is drawn unkerned, as before. So is a run that fontkit lays out as more or fewer glyphs
 * than pdf-lib encodes for it (which should never happen): it is measured and drawn as its glyphs' own widths, with Tj.
 *
 * The files are fetched from the site once a page, when the first document is made, and read once; fontkit (which
 * pdf-lib needs to embed them) is loaded only then. A file that has not come within 15 s is given up. If any file cannot
 * be fetched, read or embedded, the documents are made in the standard Helvetica and Helvetica-Bold instead, which draw
 * Windows Latin-1 (WinAnsi) only, and the browser's console says so.
 *
 * How text is made drawable (`clean`):
 *   - it is normalised to NFC first, so a name typed with combining accents (an "s" then an acute) becomes the letters
 *     the fonts have ("ś");
 *   - every character the fonts can draw is kept: the Latin letters of Europe ("Ł" among them), Vietnamese, and the
 *     punctuation people type on phones and iPads (’ ‘ “ ” – — … • €), which print-pack's `safe()` would turn into "?";
 *   - an emoji, and the joiners, variation selectors, skin tones and flag letters that build one, is left out: it is
 *     decoration with no words in it, and a "?" in its place reads as a fault;
 *   - any other character (Chinese, say, which the font does not have; or, with Helvetica, a "Ł") becomes one "?", as
 *     `safe()` does, so a name still shows where a letter is missing;
 *   - a tab becomes a space, and line breaks are kept for the wrapping to read.
 */

import {
  PDFArray,
  PDFHexString,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  StandardFonts,
  beginText,
  endText,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setFillingColor,
  setFontAndSize,
  setTextMatrix,
  setTextRise,
  showText,
  type PDFDocument,
  type PDFFont,
  type PDFName,
  type PDFPage,
  type RGB,
} from "pdf-lib";

/** The fontkit pdf-lib registers to embed a font file. */
type Fontkit = Parameters<PDFDocument["registerFontkit"]>[0];
/** A font file as fontkit reads it: what lays a run out, kerning and all. */
type LayoutFont = ReturnType<Fontkit["create"]>;

/** The font's own features (its pair kerning among them) less its contextual alternates, which draw a hyphen after a digit
 * as a minus sign: index numbers and exam codes print exactly as typed ("SE-2026-0042"), for people who read them off the
 * paper and type them in (R36). Used both to embed the fonts and to lay their runs out. fontkit writes into the features it
 * is given (every feature it used, set to true), so each `layout` and each `embedFont` gets its own copy and this one never
 * changes: what a run measures cannot depend on what was laid out before it. Exported for the test that checks this. */
export const FEATURES = { calt: false };

/** How far, in em, a letter's ink can reach past its advance width, by weight. Plus Jakarta Sans: î, ĩ, ĭ, ȋ and the
 * Vietnamese Ư reach 0.063 em in regular and 0.087 em in bold (its bold "f" stays inside its advance), measured from
 * the glyphs' bounding boxes with fontkit. Left out: the combining marks, which have no width of their own (one is only
 * drawn where NFC finds no letter that holds it), and the fraction slash "⁄" (0.17 em), which no keyboard types. */
const BRAND_OVERHANG = { regular: 0.07, bold: 0.09 };
/** Helvetica: Helvetica-Bold's "f" reaches 0.056 em past its advance; no regular letter reaches past. */
const HELVETICA_OVERHANG = { regular: 0, bold: 0.06 };
/** Helvetica's capital height, in em (718 of 1000). */
const HELVETICA_CAP_HEIGHT = 0.718;

/** Characters next to each other drawn in one font of a stack. */
type Run = { font: PDFFont; text: string };

/** A glyph of a run as the font lays it out, in thousandths of an em (the unit of a PDF font's widths): its own width
 * (its /W width in the PDF), how far it moves the pen on (that width with the font's kerning before the next glyph), and
 * how far it is moved from the pen (a combining mark, set over the letter before it). */
type PlacedGlyph = { width: number; advance: number; dx: number; dy: number };

/** A run measured: its width at 1 pt (a width is in proportion to the size) and, in a font that kerns, its glyphs as
 * laid out. */
type Layout = { width: number; glyphs?: PlacedGlyph[] };

/** A run as fontkit lays it out, with the documents' features (the font's kerning among them). */
function layOut(font: LayoutFont, text: string): Layout {
  const { glyphs, positions } = font.layout(text, { ...FEATURES });
  const em = 1000 / font.unitsPerEm;
  const placed = glyphs.map((glyph, i) => ({
    width: glyph.advanceWidth * em,
    advance: positions[i].xAdvance * em,
    dx: positions[i].xOffset * em,
    dy: positions[i].yOffset * em,
  }));
  return { width: placed.reduce((sum, g) => sum + g.advance, 0) / 1000, glyphs: placed };
}

/** TJ: shows glyph ids (hex) with adjustments between them (numbers, in thousandths of an em, taken off the pen). */
function showAdjusted(page: PDFPage, items: (string | number)[]): PDFOperator {
  const array = PDFArray.withContext(page.doc.context);
  for (const item of items) array.push(typeof item === "string" ? PDFHexString.of(item) : PDFNumber.of(item));
  return PDFOperator.of(PDFOperatorNames.ShowTextAdjusted, [array]);
}

/** A run's glyph ids in its embedded font, four hex digits each. Encoding a run also puts its glyphs in the subset. */
function glyphIds(run: Run): string[] {
  return run.font.encodeText(run.text).asString().match(/.{4}/g) ?? [];
}

const BLACK = rgb(0, 0, 0);

/** One weight of the document font: a stack of fonts that measures and draws text run by run (the top of this file). */
export class DocumentFont {
  private readonly characters: ReadonlySet<number>[];
  /** Each run measured, by its font and text: wrapping and drawing measure the same text again and again. */
  private readonly layouts = new Map<string, Layout>();
  /** The name each font goes by on each page it is drawn on. */
  private readonly names = new WeakMap<PDFPage, Map<PDFFont, PDFName>>();

  constructor(
    private readonly stack: PDFFont[],
    /** How far, in em, a glyph's ink can reach past its advance width: text keeps that much from the right edge of its
     * box, so its ink never crosses a margin. */
    readonly overhang: number,
    /** The fonts that lay out the stack's runs, kerned, one for each font of the stack; none for Helvetica, which is
     * drawn unkerned. */
    private readonly layoutFonts: LayoutFont[] = [],
  ) {
    this.characters = stack.map((font) => new Set(font.getCharacterSet()));
  }

  /** Whether some font of the stack has a glyph for the character. */
  canDraw(code: number): boolean {
    return this.characters.some((set) => set.has(code));
  }

  /** Clean text as runs, each in the first font of the stack that has its characters. */
  private runs(text: string): Run[] {
    const runs: Run[] = [];
    for (const ch of text) {
      const code = ch.codePointAt(0) as number;
      const font = this.stack[Math.max(0, this.characters.findIndex((set) => set.has(code)))];
      const last = runs[runs.length - 1];
      if (last?.font === font) last.text += ch;
      else runs.push({ font, text: ch });
    }
    return runs;
  }

  /**
   * A run measured, kerned in a font that has a layout font; Helvetica's as pdf-lib measures it. A kerned run is drawn by
   * pairing its glyph ids with its laid-out glyphs, one for one, so it is kerned only when the two are as many. Should they
   * ever differ, it is measured as pdf-lib measures it, unkerned, and `show` draws it so: the measure and the drawing agree.
   */
  private layout(run: Run): Layout {
    const index = this.stack.indexOf(run.font);
    const key = `${index}:${run.text}`;
    let layout = this.layouts.get(key);
    if (!layout) {
      const font = this.layoutFonts[index];
      const kerned = font ? layOut(font, run.text) : null;
      layout = kerned && kerned.glyphs?.length === glyphIds(run).length ? kerned : { width: run.font.widthOfTextAtSize(run.text, 1) };
      this.layouts.set(key, layout);
    }
    return layout;
  }

  /** How wide clean text is drawn at a size: the sum of its runs, each with its kerning. */
  widthOfTextAtSize(text: string, size: number): number {
    return this.runs(text).reduce((sum, run) => sum + this.layout(run).width * size, 0);
  }

  /** Draws clean text with its baseline starting at (`x`, `y`): one text object, each run shown where the last one ended. */
  draw(page: PDFPage, text: string, options: { x: number; y: number; size: number; color?: RGB }): void {
    const { x, y, size } = options;
    const operators = [pushGraphicsState(), beginText(), setFillingColor(options.color ?? BLACK), setTextMatrix(1, 0, 0, 1, x, y)];
    for (const run of this.runs(text)) operators.push(setFontAndSize(this.nameOn(page, run.font), size), ...this.show(page, run, size));
    page.pushOperators(...operators, endText(), popGraphicsState());
  }

  /** The name a font goes by on a page, added to the page's fonts the first time it is drawn there. */
  private nameOn(page: PDFPage, font: PDFFont): PDFName {
    let names = this.names.get(page);
    if (!names) this.names.set(page, (names = new Map()));
    let name = names.get(font);
    if (!name) names.set(font, (name = page.node.newFontDictionary(font.name, font.ref)));
    return name;
  }

  /**
   * Shows a run from the pen and leaves the pen at its end. A kerned run is shown with TJ: its glyph ids, with a number
   * wherever the pen must move other than by a glyph's own width (the kerning after it, or a mark moved over its letter);
   * a mark the font raises is shown with the text rise. Helvetica's run is shown whole with Tj, and so is a run whose
   * laid-out glyphs are not as many as its glyph ids (see `layout`), so no glyph is ever paired with nothing.
   */
  private show(page: PDFPage, run: Run, size: number): PDFOperator[] {
    // The run's glyph ids in the embedded font, four hex digits each; encoding it also puts its glyphs in the subset.
    const hex = run.font.encodeText(run.text);
    const { glyphs } = this.layout(run);
    const ids = hex.asString().match(/.{4}/g) ?? [];
    if (!glyphs || glyphs.length !== ids.length) return [showText(hex)];
    const operators: PDFOperator[] = [];
    let items: (string | number)[] = [];
    let rise = 0;
    // How far the pen must still move before the next glyph, beyond the last glyph's own width.
    let move = 0;
    const flush = () => {
      if (items.length > 0) operators.push(showAdjusted(page, items));
      items = [];
    };
    glyphs.forEach((glyph, i) => {
      move += glyph.dx;
      if (glyph.dy !== rise) {
        flush();
        operators.push(setTextRise((glyph.dy * size) / 1000));
        rise = glyph.dy;
      }
      if (move !== 0) items.push(-move);
      const last = items[items.length - 1];
      if (typeof last === "string") items[items.length - 1] = last + ids[i];
      else items.push(ids[i]);
      move = glyph.advance - glyph.width - glyph.dx;
    });
    if (move !== 0) items.push(-move);
    flush();
    if (rise !== 0) operators.push(setTextRise(0));
    return operators;
  }
}

export type DocumentFonts = {
  regular: DocumentFont;
  bold: DocumentFont;
  /** Text made drawable in these fonts (the rules are at the top of this file). Every piece of text passes through it
   * before it is measured or drawn. */
  clean: (text: string) => string;
  /** The height of capital letters, in em: what a writer's `baseline` centres in a box. */
  capHeight: number;
};

/** Emoji and the joiners and modifiers that build them: decoration with no words in it, so it is left out (a "??" in its
 * place would read as a fault). Built with the RegExp constructor so the compiler's target does not limit it. */
const DECORATION = new RegExp("[\\p{Extended_Pictographic}\\u{1F1E6}-\\u{1F1FF}\\u{1F3FB}-\\u{1F3FF}\\u200D\\uFE0E\\uFE0F\\u20E3\\u{E0020}-\\u{E007F}]", "u");

/**
 * Like print-pack's `safe`, but against the fonts' own characters rather than Latin-1 alone: everything they can draw is
 * kept (so a teacher's curly apostrophe, a dash or a "Ł" survive), an emoji is left out, and any other character becomes
 * "?". Tabs become spaces; line breaks are kept for the wrapping to read.
 */
function cleanText(text: string, drawable: (code: number) => boolean): string {
  let out = "";
  for (const ch of Array.from(text.normalize("NFC").replace(/\r\n?/g, "\n"))) {
    const code = ch.codePointAt(0) as number;
    if (ch === "\n") out += ch;
    else if (ch === "\t") out += " ";
    else if (drawable(code)) out += ch;
    else if (!DECORATION.test(ch)) out += "?";
  }
  return out;
}

function documentFonts(regular: DocumentFont, bold: DocumentFont, capHeight: number): DocumentFonts {
  const drawable = (code: number) => regular.canDraw(code) && bold.canDraw(code);
  return { regular, bold, capHeight, clean: (text) => cleanText(text, drawable) };
}

const SUBSETS = ["latin", "latin-ext", "vietnamese"] as const;
/** Where the site serves a weight's font files, in stack order. */
const fontUrls = (weight: 400 | 700) => SUBSETS.map((subset) => `/fonts/plus-jakarta-sans-${subset}-${weight}-normal.woff`);
/** How long a file the documents need (a font file, the logo) may take to come before it is given up, in milliseconds. */
const FETCH_TIMEOUT = 15_000;

/** The brand font as every document on a page uses it: fontkit, each weight's files, and the same files read by fontkit
 * to lay out their runs; and the capital height, from the font's own metrics (the same in every subset and both weights). */
type BrandFont = { fontkit: Fontkit; files: { regular: Uint8Array[]; bold: Uint8Array[] }; layouts: { regular: LayoutFont[]; bold: LayoutFont[] }; capHeight: number };
/** The brand font, fetched and read once a page and shared by every document made on it; forgotten if anything fails,
 * so the next document tries again. */
let brandFont: Promise<BrandFont> | null = null;

/** A file the documents need from the site (a font file here, the logo in lib/document-style), given up (and its request
 * cancelled) if it has not all come within 15 s: a stalled fetch must not keep this document, or any later one, waiting. */
export async function fetchSiteFile(url: string): Promise<Uint8Array> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abort.abort();
      reject(new Error(`${url} took more than ${FETCH_TIMEOUT / 1000} s`));
    }, FETCH_TIMEOUT);
  });
  const download = async () => {
    const response = await fetch(url, { signal: abort.signal });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  };
  try {
    return await Promise.race([download(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** fontkit, loaded when a document is made rather than with the page. Its builds export it as the default. */
const loadFontkit = async () => ((await import("@pdf-lib/fontkit")) as unknown as { default: Fontkit }).default;

async function readBrandFont(): Promise<BrandFont> {
  const [regular, bold, fontkit] = await Promise.all([Promise.all(fontUrls(400).map(fetchSiteFile)), Promise.all(fontUrls(700).map(fetchSiteFile)), loadFontkit()]);
  const read = (files: Uint8Array[]) => files.map((bytes) => fontkit.create(bytes));
  const layouts = { regular: read(regular), bold: read(bold) };
  const latin = layouts.regular[0];
  return { fontkit, files: { regular, bold }, layouts, capHeight: latin.capHeight / latin.unitsPerEm };
}

function loadBrandFont(): Promise<BrandFont> {
  if (!brandFont) {
    const pending = readBrandFont();
    brandFont = pending;
    pending.catch(() => {
      if (brandFont === pending) brandFont = null;
    });
  }
  return brandFont;
}

/**
 * The one place a document's fonts are chosen: Plus Jakarta Sans, regular and bold, embedded in `doc`; or, when its
 * files cannot be fetched, read or embedded, Helvetica and Helvetica-Bold, so the document is still made.
 */
export async function loadFonts(doc: PDFDocument): Promise<DocumentFonts> {
  try {
    const { fontkit, files, layouts, capHeight } = await loadBrandFont();
    doc.registerFontkit(fontkit);
    const embed = (stack: Uint8Array[]) => Promise.all(stack.map((bytes) => doc.embedFont(bytes, { subset: true, features: { ...FEATURES } })));
    const [regular, bold] = await Promise.all([embed(files.regular), embed(files.bold)]);
    return documentFonts(new DocumentFont(regular, BRAND_OVERHANG.regular, layouts.regular), new DocumentFont(bold, BRAND_OVERHANG.bold, layouts.bold), capHeight);
  } catch {
    // A trace that the brand font was not used, and nothing else: no file names or addresses in a family's console.
    console.warn("The brand font could not be loaded, so this document uses Helvetica.");
    const [regular, bold] = await Promise.all([doc.embedFont(StandardFonts.Helvetica), doc.embedFont(StandardFonts.HelveticaBold)]);
    return documentFonts(new DocumentFont([regular], HELVETICA_OVERHANG.regular), new DocumentFont([bold], HELVETICA_OVERHANG.bold), HELVETICA_CAP_HEIGHT);
  }
}
