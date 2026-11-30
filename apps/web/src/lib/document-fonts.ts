/**
 * The fonts of the documents made with lib/document-style (Phase 4B, Task 12f): Plus Jakarta Sans, the website's typeface.
 * The font files are from @fontsource/plus-jakarta-sans 5.3.0, served by the site from apps/web/public/fonts, and are used
 * under the SIL Open Font License 1.1, which is with them at public/fonts/OFL.txt.
 *
 * Fontsource ships no full font file, only one file per Unicode subset, so each weight (regular is 400, bold is 700) is a
 * stack of three fonts, in this order: latin, latin-ext, vietnamese. A `DocumentFont` is one weight's stack. It draws a
 * string run by run: each character goes to the first font in the stack that has it, the characters next to each other
 * in one font are one run, and each run starts where the last one ended. It measures a string the same way, as the sum
 * of its runs. The fonts are embedded as subsets, so a document carries only the glyphs it draws.
 *
 * The files are fetched from the site once a page, when the first document is made, and fontkit (which pdf-lib needs to
 * embed them) is loaded only then. If any file cannot be fetched or embedded, the documents are made in the standard
 * Helvetica and Helvetica-Bold instead, which draw Windows Latin-1 (WinAnsi) only.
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

import { StandardFonts, type PDFDocument, type PDFFont, type PDFPage, type RGB } from "pdf-lib";

/** The fontkit pdf-lib registers to embed a font file. */
type Fontkit = Parameters<PDFDocument["registerFontkit"]>[0];

/** How far, in em, a letter's ink can reach past its advance width, by weight. Plus Jakarta Sans: î, ĩ, ĭ, ȋ and the
 * Vietnamese Ư reach 0.063 em in regular and 0.087 em in bold (its bold "f" stays inside its advance), measured from
 * the glyphs' bounding boxes with fontkit. Left out: the combining marks, which have no width of their own (one is only
 * drawn where NFC finds no letter that holds it), and the fraction slash "⁄" (0.17 em), which no keyboard types. */
const BRAND_OVERHANG = { regular: 0.07, bold: 0.09 };
/** Helvetica: Helvetica-Bold's "f" reaches 0.056 em past its advance; no regular letter reaches past. */
const HELVETICA_OVERHANG = { regular: 0, bold: 0.06 };
/** Helvetica's capital height, in em (718 of 1000). */
const HELVETICA_CAP_HEIGHT = 0.718;

/** One weight of the document font: a stack of fonts that measures and draws text run by run (the top of this file). */
export class DocumentFont {
  private readonly characters: ReadonlySet<number>[];

  constructor(
    private readonly stack: PDFFont[],
    /** How far, in em, a glyph's ink can reach past its advance width: text keeps that much from the right edge of its
     * box, so its ink never crosses a margin. */
    readonly overhang: number,
  ) {
    this.characters = stack.map((font) => new Set(font.getCharacterSet()));
  }

  /** Whether some font of the stack has a glyph for the character. */
  canDraw(code: number): boolean {
    return this.characters.some((set) => set.has(code));
  }

  /** Clean text as runs, each in the first font of the stack that has its characters. */
  private runs(text: string): { font: PDFFont; text: string }[] {
    const runs: { font: PDFFont; text: string }[] = [];
    for (const ch of text) {
      const code = ch.codePointAt(0) as number;
      const font = this.stack[Math.max(0, this.characters.findIndex((set) => set.has(code)))];
      const last = runs[runs.length - 1];
      if (last?.font === font) last.text += ch;
      else runs.push({ font, text: ch });
    }
    return runs;
  }

  /** A run's width at 1 pt (a width is in proportion to the size). Kept, as wrapping and drawing measure the same text
   * again and again, and pdf-lib lays a run out with fontkit each time it measures one. */
  private runWidth(run: { font: PDFFont; text: string }): number {
    const key = `${this.stack.indexOf(run.font)}:${run.text}`;
    let width = this.widths.get(key);
    if (width === undefined) {
      width = run.font.widthOfTextAtSize(run.text, 1);
      this.widths.set(key, width);
    }
    return width;
  }
  private readonly widths = new Map<string, number>();

  /** How wide clean text is drawn at a size: the sum of its runs. */
  widthOfTextAtSize(text: string, size: number): number {
    return this.runs(text).reduce((sum, run) => sum + this.runWidth(run) * size, 0);
  }

  /** Draws clean text with its baseline starting at (`x`, `y`), run after run. */
  draw(page: PDFPage, text: string, options: { x: number; y: number; size: number; color?: RGB }): void {
    let x = options.x;
    for (const run of this.runs(text)) {
      page.drawText(run.text, { ...options, x, font: run.font });
      x += this.runWidth(run) * options.size;
    }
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

type FontFiles = { regular: Uint8Array[]; bold: Uint8Array[] };
/** The font files, fetched once a page and shared by every document made on it; forgotten if a fetch fails, so the next
 * document tries again. */
let fontFiles: Promise<FontFiles> | null = null;

async function fetchFile(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function fetchFontFiles(): Promise<FontFiles> {
  if (!fontFiles) {
    const pending = Promise.all([Promise.all(fontUrls(400).map(fetchFile)), Promise.all(fontUrls(700).map(fetchFile))]).then(([regular, bold]) => ({ regular, bold }));
    fontFiles = pending;
    pending.catch(() => {
      if (fontFiles === pending) fontFiles = null;
    });
  }
  return fontFiles;
}

/** fontkit, loaded when a document is made rather than with the page. Its builds export it as the default. */
const loadFontkit = async () => ((await import("@pdf-lib/fontkit")) as unknown as { default: Fontkit }).default;

/**
 * The one place a document's fonts are chosen: Plus Jakarta Sans, regular and bold, embedded in `doc`; or, when its
 * files cannot be fetched or embedded, Helvetica and Helvetica-Bold, so the document is still made.
 */
export async function loadFonts(doc: PDFDocument): Promise<DocumentFonts> {
  try {
    const [files, fontkit] = await Promise.all([fetchFontFiles(), loadFontkit()]);
    doc.registerFontkit(fontkit);
    // Without the font's contextual alternates, which draw a hyphen after a digit as a minus sign: index numbers and exam
    // codes print exactly as typed ("SE-2026-0042"), for people who read them off the paper and type them in.
    const embed = (stack: Uint8Array[]) => Promise.all(stack.map((bytes) => doc.embedFont(bytes, { subset: true, features: { calt: false } })));
    const [regular, bold] = await Promise.all([embed(files.regular), embed(files.bold)]);
    // The capital height from the font's own metrics (the same in every subset and both weights).
    const metrics = fontkit.create(files.regular[0]);
    return documentFonts(new DocumentFont(regular, BRAND_OVERHANG.regular), new DocumentFont(bold, BRAND_OVERHANG.bold), metrics.capHeight / metrics.unitsPerEm);
  } catch {
    const [regular, bold] = await Promise.all([doc.embedFont(StandardFonts.Helvetica), doc.embedFont(StandardFonts.HelveticaBold)]);
    return documentFonts(new DocumentFont([regular], HELVETICA_OVERHANG.regular), new DocumentFont([bold], HELVETICA_OVERHANG.bold), HELVETICA_CAP_HEIGHT);
  }
}
