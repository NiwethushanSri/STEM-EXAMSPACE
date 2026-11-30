/**
 * The Stem Examspace look for documents made in the browser with pdf-lib (Phase 4B, Task 12; document-style-brief.md).
 * The progress report uses it first; the 4A results statement moves onto it next. It holds the brand (the colour tokens
 * of apps/web/DESIGN.md, named in the comments), the one place fonts are chosen, the logo, and the pieces every document
 * shares: the first page's header, the footer on every page, text wrapped to its box, cards, tables and pills. Nothing
 * here knows about any one document.
 *
 * How it works: pdf-lib measures up from the bottom of the page. A `DocumentWriter` keeps a cursor `y` that moves down
 * the page as it draws. Everything is built from blocks (a fixed height and a way to draw itself); the writer places them
 * one after another and starts a new page when the next one does not fit, so nothing is drawn off the edge. A paragraph
 * is one block per line, so long text carries on over the page break; a card is redrawn round the part on each page; a
 * table repeats its header row on each page it reaches.
 *
 * Page breaks are only ever made for something that is about to be drawn, so there is never an empty page: a gap that
 * does not fit leaves the cursor at the foot of the page (the next block then starts the next page), and `pageBreak()`
 * does nothing on a page with nothing on it yet. What must stay together does: a heading is placed only where what
 * follows it fits too (`cardLead`, a prepared table's `lead`); a short card (a third of a page or less) is never split;
 * a longer card that splits leaves at least three lines on each page; and a running head (a section's "(continued)"
 * title) opens every page the section runs on to.
 *
 * How text is made drawable (`clean`, from `loadFonts`). The standard fonts draw Windows Latin-1 (WinAnsi) only, so:
 *   - every character the font can draw is kept, including the punctuation people type on phones and iPads (’ ‘ “ ” – —
 *     … • €), which print-pack's `safe()` would turn into "?";
 *   - an emoji, and the joiners, variation selectors, skin tones and flag letters that build one, is left out: it is
 *     decoration with no words in it, and a "?" in its place reads as a fault;
 *   - any other character (a letter such as "Ł", or Chinese) becomes one "?", as `safe()` does, so a name still shows
 *     where a letter is missing;
 *   - a tab becomes a space, and line breaks are kept for the wrapping to read.
 * Embedding the brand font would widen what is kept; the rules stay the same.
 */

import {
  LineCapStyle,
  PDFDocument,
  StandardFonts,
  clip,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type RGB,
} from "pdf-lib";

const hex = (value: string): RGB =>
  rgb(parseInt(value.slice(1, 3), 16) / 255, parseInt(value.slice(3, 5), 16) / 255, parseInt(value.slice(5, 7), 16) / 255);

/** The brand colours, by their DESIGN.md token. */
export const COLOR = {
  /** ink (Logo Navy): headings, titles and figures. */
  ink: hex("#10224f"),
  /** text (Slate Text): body text. */
  text: hex("#2b3550"),
  /** muted (Muted Slate): captions, chart axes and footers. */
  muted: hex("#5a6382"),
  /** primary (Logo Blue): links, the marks line and points in charts, and the header rule. */
  primary: hex("#1f64ae"),
  /** primary-hover (Pressed Blue): blue text on a Blue Mist wash. */
  primaryDeep: hex("#17508d"),
  /** primary-tint (Blue Mist): washes. */
  primaryTint: hex("#eaf1fb"),
  /** border (Hairline): every card edge, rule and chart gridline. */
  border: hex("#e3e6ec"),
  /** bar-track: the empty part of a bar. */
  barTrack: hex("#edf0f5"),
  /** bg-soft (Soft Grey): quiet panels. */
  soft: hex("#f7f8fa"),
  white: hex("#ffffff"),
  green: hex("#1e8f62"),
  greenTint: hex("#e3f4ec"),
  greenDeep: hex("#13623f"),
  teal: hex("#2c9a97"),
  tealTint: hex("#e3f4f3"),
  tealDeep: hex("#16605e"),
  orange: hex("#ee9330"),
  orangeTint: hex("#fdf0e1"),
  orangeDeep: hex("#8a4a0b"),
} as const;

/** A4 portrait, in points, with the same margin all round. */
export const PAGE = { width: 595.28, height: 841.89, margin: 48 } as const;
const FOOTER_BAND = 30;
/** Where content may go: inside the margins, above the footer band. */
export const CONTENT = {
  left: PAGE.margin,
  right: PAGE.width - PAGE.margin,
  width: PAGE.width - 2 * PAGE.margin,
  top: PAGE.height - PAGE.margin,
  bottom: PAGE.margin + FOOTER_BAND,
} as const;

/** The type scale: four sizes in all. Pills, chart labels and footers are captions. */
export const SIZE = { title: 20, heading: 13, body: 10, caption: 8 } as const;
const LEADING = 1.45;
/** The height of one line of text at a size. */
export const lineHeight = (size: number) => size * LEADING;
/** Where the baseline goes so that capitals sit in the middle of a box `height` tall whose top is at `top`. */
export const baseline = (top: number, height: number, size: number) => top - height / 2 - 0.359 * size;

/** Space between things: before a section heading, under it, and between cards. */
export const SPACE = { section: 20, underHeading: 8, between: 10 } as const;

// ---------------------------------------------------------------------------------------------------------------------
// Fonts
// ---------------------------------------------------------------------------------------------------------------------

export type DocumentFonts = {
  regular: PDFFont;
  bold: PDFFont;
  /** Text made drawable in these fonts (the rules are at the top of this file). Every piece of text passes through it
   * before it is measured or drawn. */
  clean: (text: string) => string;
  /** How far, in em, a bold glyph's ink can reach past its advance width (Helvetica-Bold's "f" reaches 0.056 em), so
   * bold text keeps that much from the edge of its box and its ink never crosses a margin. */
  boldOverhang: number;
};

/** Emoji and the joiners and modifiers that build them: decoration with no words in it, so it is left out (a "??" in its
 * place would read as a fault). Built with the RegExp constructor so the compiler's target does not limit it. */
const DECORATION = new RegExp("[\\p{Extended_Pictographic}\\u{1F1E6}-\\u{1F1FF}\\u{1F3FB}-\\u{1F3FF}\\u200D\\uFE0E\\uFE0F\\u20E3\\u{E0020}-\\u{E007F}]", "u");

/**
 * Like print-pack's `safe`, but against the font's own character set rather than Latin-1 alone: everything the font can
 * draw is kept (so a teacher's curly apostrophe, a dash or an ellipsis survive), an emoji is left out, and any other
 * character becomes "?" (a name in "Ł" shows as "?", as the 4A statement does today). Tabs become spaces; line breaks are
 * kept for the wrapping to read.
 */
function cleanText(text: string, drawable: ReadonlySet<number>): string {
  let out = "";
  for (const ch of Array.from(text.replace(/\r\n?/g, "\n"))) {
    const code = ch.codePointAt(0) as number;
    if (ch === "\n") out += ch;
    else if (ch === "\t") out += " ";
    else if (drawable.has(code)) out += ch;
    else if (!DECORATION.test(ch)) out += "?";
  }
  return out;
}

/**
 * The one place a document's fonts are chosen. Today the standard Helvetica and Helvetica-Bold (nothing to download or
 * embed), whose characters are Windows Latin-1. Embedding the brand font (Plus Jakarta Sans) would change this function
 * only: the fonts it returns, and the character set `clean` keeps to.
 */
export async function loadFonts(doc: PDFDocument): Promise<DocumentFonts> {
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const drawable = new Set(regular.getCharacterSet());
  return { regular, bold, clean: (text) => cleanText(text, drawable), boldOverhang: 0.06 };
}

/**
 * Breaks clean text into lines no wider than `width`: at spaces, and inside any word longer than a line (a long link or
 * name), so nothing runs past its box. A line break in the text starts a new line and a blank line is kept; runs of
 * spaces become one.
 */
export function wrapText(text: string, font: PDFFont, size: number, width: number): string[] {
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= width;
  const lines: string[] = [];
  for (const paragraph of text.split(/\r\n|\r|\n/)) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      if (word === "") continue;
      const joined = line ? `${line} ${word}` : word;
      if (fits(joined)) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      if (fits(word)) {
        line = word;
        continue;
      }
      // A word longer than the line: as much as fits on each line, broken after its last hyphen or slash when that keeps
      // at least a quarter of the line (a double-barrelled name, a link), else between letters.
      let rest = Array.from(word);
      while (!fits(rest.join(""))) {
        let cut = 1;
        while (cut < rest.length && fits(rest.slice(0, cut + 1).join(""))) cut++;
        const soft = cut < 2 ? -1 : Math.max(rest.lastIndexOf("-", cut - 2), rest.lastIndexOf("/", cut - 2));
        if (soft + 1 >= cut / 4) cut = soft + 1;
        lines.push(rest.slice(0, cut).join(""));
        rest = rest.slice(cut);
      }
      line = rest.join("");
    }
    lines.push(line);
  }
  return lines;
}

// ---------------------------------------------------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------------------------------------------------

const LONDON_DATE = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" });
const LONDON_PARTS = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "2-digit", month: "2-digit", year: "numeric" });

/** A day as London has it: "30 Nov 2026". */
export function londonDate(when: string | Date): string {
  return LONDON_DATE.format(typeof when === "string" ? new Date(when) : when);
}

/** Joins words with no-break spaces, so the wrapping keeps them on one line: a date in running text, for example. */
export const unbreakable = (text: string) => text.replace(/ /g, " ");

/** A day as London has it, for a file name: "2026-11-30". */
export function londonDay(when: Date): string {
  const p = Object.fromEntries(LONDON_PARTS.formatToParts(when).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------------------------------

type ShapeStyle = { fill?: RGB; border?: RGB | null; borderWidth?: number; dash?: number[] };

/** A rectangle with rounded corners, its top-left corner at (`x`, `top`). Drawn with curves, as pdf-lib's SVG paths run
 * downwards from their origin. */
export function drawRoundedRect(page: PDFPage, x: number, top: number, width: number, height: number, radius: number, style: ShapeStyle): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const k = 0.5523 * r;
  const w = width;
  const h = height;
  const path =
    `M ${r} 0 H ${w - r} C ${w - r + k} 0 ${w} ${r - k} ${w} ${r} V ${h - r} C ${w} ${h - r + k} ${w - r + k} ${h} ${w - r} ${h} ` +
    `H ${r} C ${r - k} ${h} 0 ${h - r + k} 0 ${h - r} V ${r} C 0 ${r - k} ${r - k} 0 ${r} 0 Z`;
  page.drawSvgPath(path, {
    x,
    y: top,
    ...(style.fill ? { color: style.fill } : {}),
    ...(style.border ? { borderColor: style.border, borderWidth: style.borderWidth ?? 0.75 } : { borderWidth: 0 }),
    ...(style.dash ? { borderDashArray: style.dash, borderLineCap: LineCapStyle.Round } : {}),
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Blocks, pills and the writer
// ---------------------------------------------------------------------------------------------------------------------

/** A piece of a page with a fixed height that draws itself with its top-left corner at (`left`, `top`). A writer places
 * blocks down the page and never splits one. */
export type Block = {
  height: number;
  draw: (page: PDFPage, left: number, top: number) => void;
  /** Empty space, not a line: it does not count towards the lines a split card keeps on each page. */
  space?: boolean;
};

/** Empty space of a height. */
export const spacer = (height: number): Block => ({ height, draw: () => {}, space: true });

/** Blocks side by side (each column a width and its own blocks, drawn from the same top), as one block as tall as the
 * tallest column. */
export function sideBySide(columns: { width: number; blocks: Block[] }[], gap: number): Block {
  const heights = columns.map((c) => c.blocks.reduce((sum, b) => sum + b.height, 0));
  return {
    height: Math.max(0, ...heights),
    draw: (page, left, top) => {
      let x = left;
      for (const column of columns) {
        let y = top;
        for (const block of column.blocks) {
          block.draw(page, x, y);
          y -= block.height;
        }
        x += column.width + gap;
      }
    },
  };
}

/** The tones of a pill: a tint behind deep text, as DESIGN.md's status pills. */
export type PillTone = "green" | "teal" | "orange" | "blue" | "neutral";
const PILL_TONES: Record<PillTone, { fill: RGB; text: RGB }> = {
  green: { fill: COLOR.greenTint, text: COLOR.greenDeep },
  teal: { fill: COLOR.tealTint, text: COLOR.tealDeep },
  orange: { fill: COLOR.orangeTint, text: COLOR.orangeDeep },
  blue: { fill: COLOR.primaryTint, text: COLOR.primaryDeep },
  neutral: { fill: COLOR.barTrack, text: COLOR.text },
};
/** A small fully rounded label, such as "New" or "edited". */
export type Pill = { text: string; tone: PillTone };
const PILL_HEIGHT = 13;
const PILL_PAD = 6;
const PILL_GAP = 6;

export type Align = "left" | "right" | "center";
/** How a piece of text looks: body text in Slate Text unless told otherwise. A pill goes after its last line. */
export type TextStyle = { size?: number; bold?: boolean; color?: RGB; align?: Align; pill?: Pill };

/** A table cell: its paragraphs, top to bottom. A row is one cell per column. */
export type TableCell = { text: string; style?: TextStyle }[];
export type TableColumn = { header: string; width: number; align?: "left" | "right" };
const TABLE_GUTTER = 12;
const TABLE_ROW_PAD = 6;

export type CardStyle = {
  /** The wash; white unless given. */
  fill?: RGB;
  /** The edge; a Hairline unless given, none with null. */
  border?: RGB | null;
  /** A dashed edge (the forecast's). */
  dashed?: boolean;
  padding?: number;
  radius?: number;
  /** Start the card on a new page rather than split it, when it fits on one. Short cards (a third of a page or less) are
   * always kept together, so a split never strands a line or two; give false to let one split anyway. */
  keepTogether?: boolean;
};
const CARD_PADDING = 14;
const CARD_RADIUS = 9;
const SHORT_CARD = (CONTENT.top - CONTENT.bottom) / 3;
/** The fewest lines a split card leaves on each page. */
const MIN_PART_LINES = 3;

/** A table built and measured, not yet placed. `lead` is its header row and first row: what a heading must stay with. */
export type PreparedTable = { header: Block; rows: Block[]; lead: number };

/** Draws a document down its pages: see the top of this file. */
export class DocumentWriter {
  page: PDFPage;
  /** The cursor: where the next block's top goes. */
  y: number = CONTENT.top;
  /** Where content starts on this page: under the running head, when there is one. */
  private pageTop: number = CONTENT.top;
  private runningHead: Block[] = [];

  private constructor(
    readonly doc: PDFDocument,
    readonly fonts: DocumentFonts,
  ) {
    this.page = doc.addPage([PAGE.width, PAGE.height]);
  }

  /** A new A4 document with its first page open. `title` names it in the file's properties. */
  static async create(title: string): Promise<DocumentWriter> {
    const doc = await PDFDocument.create();
    doc.setTitle(title);
    doc.setAuthor("Stem Examspace");
    doc.setCreator("Stem Examspace");
    doc.setLanguage("en-GB");
    return new DocumentWriter(doc, await loadFonts(doc));
  }

  /** Opens a new page, with the running head at its top. Called when something is about to be drawn on it. */
  newPage(): void {
    this.page = this.doc.addPage([PAGE.width, PAGE.height]);
    this.y = CONTENT.top;
    for (const block of this.runningHead) {
      block.draw(this.page, CONTENT.left, this.y);
      this.y -= block.height;
    }
    this.pageTop = this.y;
  }

  /** Starts a new page, unless this one has nothing on it yet: two breaks in a row never leave an empty page. */
  pageBreak(): void {
    if (!this.atTop) this.newPage();
  }

  /** Blocks drawn at the top of every page opened from now on (a section's "(continued)" title); empty for none. */
  setRunningHead(blocks: Block[]): void {
    this.runningHead = blocks;
  }

  /** The height left on this page. */
  get room(): number {
    return this.y - CONTENT.bottom;
  }

  /** Nothing is on this page yet (other than its running head). */
  private get atTop(): boolean {
    return this.y >= this.pageTop - 0.001;
  }

  /** Moves down by `height`. It never opens a page itself: at the top of a page it does nothing, and a gap that does not
   * fit leaves the cursor at the foot, so whatever comes next starts the next page (and if nothing does, no page is
   * left empty). */
  gap(height: number): void {
    if (this.atTop) return;
    this.y = Math.max(CONTENT.bottom, this.y - height);
  }

  /** Starts a new page unless `height` fits on this one. */
  need(height: number): void {
    if (!this.atTop && height > this.room) this.newPage();
  }

  font(style: { bold?: boolean } = {}): PDFFont {
    return style.bold ? this.fonts.bold : this.fonts.regular;
  }

  /** How wide clean text is drawn. */
  measure(text: string, style: { size?: number; bold?: boolean } = {}): number {
    return this.font(style).widthOfTextAtSize(text, style.size ?? SIZE.body);
  }

  pillWidth(text: string): number {
    return this.fonts.bold.widthOfTextAtSize(this.fonts.clean(text), SIZE.caption) + 2 * PILL_PAD;
  }

  /** Draws a pill with its left edge at `x`, centred on `centreY`. Returns its width. */
  drawPill(page: PDFPage, x: number, centreY: number, pill: Pill): number {
    const width = this.pillWidth(pill.text);
    const tone = PILL_TONES[pill.tone];
    drawRoundedRect(page, x, centreY + PILL_HEIGHT / 2, width, PILL_HEIGHT, PILL_HEIGHT / 2, { fill: tone.fill });
    page.drawText(this.fonts.clean(pill.text), {
      x: x + PILL_PAD,
      y: centreY - 0.359 * SIZE.caption,
      size: SIZE.caption,
      font: this.fonts.bold,
      color: tone.text,
    });
    return width;
  }

  /** Text wrapped to `width`, one block per line, with its pill after the last line (or under it, when it does not fit). */
  text(text: string, width: number, style: TextStyle = {}): Block[] {
    const size = style.size ?? SIZE.body;
    const font = this.font(style);
    const color = style.color ?? COLOR.text;
    const align = style.align ?? "left";
    const height = lineHeight(size);
    // Bold ink can reach a little past the last glyph's advance width: wrap and right-align short of the edge by that much.
    const inset = style.bold ? this.fonts.boldOverhang * size : 0;
    const lines = wrapText(this.fonts.clean(text), font, size, width - inset);
    const blocks: Block[] = lines.map((line) => ({
      height,
      draw: (page, left, top) => {
        if (!line) return;
        const w = font.widthOfTextAtSize(line, size);
        const x = align === "right" ? left + width - inset - w : align === "center" ? left + (width - w) / 2 : left;
        page.drawText(line, { x, y: baseline(top, height, size), size, font, color });
      },
    }));
    const pill = style.pill;
    if (pill) {
      const last = lines[lines.length - 1];
      const lastWidth = font.widthOfTextAtSize(last, size);
      const pillWidth = this.pillWidth(pill.text);
      if (align === "left" && lastWidth + PILL_GAP + pillWidth <= width - inset) {
        const drawLine = blocks[blocks.length - 1].draw;
        blocks[blocks.length - 1] = {
          height,
          draw: (page, left, top) => {
            drawLine(page, left, top);
            this.drawPill(page, left + (last ? lastWidth + PILL_GAP : 0), top - height / 2, pill);
          },
        };
      } else {
        const own = PILL_HEIGHT + 4;
        blocks.push({ height: own, draw: (page, left, top) => void this.drawPill(page, align === "right" ? left + width - pillWidth : left, top - own / 2, pill) });
      }
    }
    return blocks;
  }

  /** Places blocks down the page from the left edge (plus `indent`), each on the next page when it does not fit here. */
  place(blocks: Block[], options: { indent?: number; keepTogether?: boolean } = {}): void {
    if (options.keepTogether) this.need(blocks.reduce((sum, b) => sum + b.height, 0));
    for (const block of blocks) {
      if (block.height > this.room) this.need(block.height);
      block.draw(this.page, CONTENT.left + (options.indent ?? 0), this.y);
      this.y -= block.height;
    }
  }

  /** A paragraph the full width of the page. */
  paragraph(text: string, style: TextStyle = {}): void {
    this.place(this.text(text, CONTENT.width, style));
  }

  /** A section heading, kept on the same page as at least `keepWith` points of what follows it. */
  heading(text: string, keepWith = 72): void {
    const blocks = this.text(text, CONTENT.width, { size: SIZE.heading, bold: true, color: COLOR.ink });
    this.gap(SPACE.section);
    this.need(blocks.reduce((sum, b) => sum + b.height, 0) + SPACE.underHeading + keepWith);
    this.place(blocks);
    this.y -= SPACE.underHeading;
  }

  /** The width inside a card the full width of the page. */
  cardInnerWidth(padding = CARD_PADDING): number {
    return CONTENT.width - 2 * padding;
  }

  /** How tall a card round these blocks is. */
  cardHeight(blocks: Block[], padding = CARD_PADDING): number {
    return blocks.reduce((sum, b) => sum + b.height, 0) + 2 * padding;
  }

  /** How much of a card a heading must stay on the page with: the whole card when it is never split (a third of a page
   * or less), else its padding and first three lines, the least a split leaves on a page. */
  cardLead(blocks: Block[], padding = CARD_PADDING): number {
    const total = this.cardHeight(blocks, padding);
    if (total <= SHORT_CARD) return total;
    let height = 2 * padding;
    let lines = 0;
    for (const block of blocks) {
      height += block.height;
      if (!block.space) lines++;
      if (lines >= MIN_PART_LINES) break;
    }
    return height;
  }

  /**
   * A card the full width of the page round the blocks: gently rounded, a Hairline edge, no shadow. When it runs past the
   * bottom of a page, the part that fits is closed off there and the rest carries on in a card at the top of the next,
   * with at least three lines on each page (else it starts on the next page).
   */
  card(blocks: Block[], style: CardStyle = {}): void {
    const pad = style.padding ?? CARD_PADDING;
    const radius = style.radius ?? CARD_RADIUS;
    const shape: ShapeStyle = {
      fill: style.fill ?? COLOR.white,
      border: style.border === undefined ? COLOR.border : style.border,
      ...(style.dashed ? { dash: [3, 2.5] } : {}),
    };
    const total = this.cardHeight(blocks, pad);
    if (style.keepTogether ?? total <= SHORT_CARD) this.need(total);
    const lines = (from: number, to: number) => blocks.slice(from, to).filter((b) => !b.space).length;
    let i = 0;
    while (i < blocks.length) {
      // How many of the blocks left fit on this page inside the card's padding.
      let fit = 0;
      let used = 2 * pad;
      while (i + fit < blocks.length && used + blocks[i + fit].height <= this.room) {
        used += blocks[i + fit].height;
        fit++;
      }
      let take = fit;
      if (i + fit < blocks.length) {
        // A split: the most that leaves at least three lines here and three for the next page.
        take = 0;
        for (let t = fit; t >= 1; t--) {
          if (lines(i, i + t) >= MIN_PART_LINES && lines(i + t, blocks.length) >= MIN_PART_LINES) {
            take = t;
            break;
          }
        }
        if (take === 0) {
          if (!this.atTop) {
            this.newPage();
            continue;
          }
          take = Math.max(1, fit); // a fresh page can do no better
        }
      }
      const part = blocks.slice(i, i + take);
      i += take;
      const height = this.cardHeight(part, pad);
      const top = this.y;
      drawRoundedRect(this.page, CONTENT.left, top, CONTENT.width, height, radius, shape);
      let y = top - pad;
      for (const block of part) {
        block.draw(this.page, CONTENT.left + pad, y);
        y -= block.height;
      }
      this.y = top - height;
      if (i < blocks.length) this.newPage();
    }
  }

  /**
   * A table the full width of the page: a header row in muted captions over a Hairline, then the rows, each cell's
   * paragraphs wrapped to its column, rows parted by Hairlines. A row is never split; when the next one does not fit, the
   * table carries on at the top of the next page under its header row again. Column widths should add up to the page's
   * content width; every column after the first keeps a gutter on its left.
   */
  table(columns: TableColumn[], rows: TableCell[][]): void {
    this.placeTable(this.prepareTable(columns, rows));
  }

  /** A table built and measured but not placed, so a heading can be kept with its header row and first row (`lead`). */
  prepareTable(columns: TableColumn[], rows: TableCell[][]): PreparedTable {
    const lefts = columns.map((_, i) => columns.slice(0, i).reduce((sum, c) => sum + c.width, 0));
    const inner = (i: number) => ({ x: lefts[i] + (i > 0 ? TABLE_GUTTER : 0), width: columns[i].width - (i > 0 ? TABLE_GUTTER : 0) });
    const rule = (page: PDFPage, left: number, y: number) =>
      page.drawLine({ start: { x: left, y }, end: { x: left + CONTENT.width, y }, thickness: 0.6, color: COLOR.border });

    const headerCells = columns.map((c, i) => this.text(c.header, inner(i).width, { size: SIZE.caption, bold: true, color: COLOR.muted, align: c.align ?? "left" }));
    const headerHeight = Math.max(...headerCells.map((b) => b.reduce((sum, x) => sum + x.height, 0))) + 6;
    const header: Block = {
      height: headerHeight,
      draw: (page, left, top) => {
        headerCells.forEach((blocks, i) => {
          let y = top;
          for (const b of blocks) {
            b.draw(page, left + inner(i).x, y);
            y -= b.height;
          }
        });
        rule(page, left, top - headerHeight);
      },
    };
    const rowBlocks: Block[] = rows.map((cells, r) => {
      const content = cells.map((parts, i) =>
        parts.flatMap((p) => this.text(p.text, inner(i).width, { ...p.style, align: p.style?.align ?? columns[i].align ?? "left" })),
      );
      const height = Math.max(0, ...content.map((b) => b.reduce((sum, x) => sum + x.height, 0))) + 2 * TABLE_ROW_PAD;
      return {
        height,
        draw: (page, left, top) => {
          content.forEach((blocks, i) => {
            let y = top - TABLE_ROW_PAD;
            for (const b of blocks) {
              b.draw(page, left + inner(i).x, y);
              y -= b.height;
            }
          });
          if (r < rows.length - 1) rule(page, left, top - height);
        },
      };
    });

    return { header, rows: rowBlocks, lead: header.height + (rowBlocks[0]?.height ?? 0) };
  }

  /** Places a prepared table: its header row with its first row, then each row, the header again on each new page. */
  placeTable(table: PreparedTable): void {
    this.need(table.lead);
    this.place([table.header]);
    for (const row of table.rows) {
      if (row.height > this.room) {
        this.newPage();
        this.place([table.header]);
      }
      this.place([row]);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The logo, the header and the footer
// ---------------------------------------------------------------------------------------------------------------------

/** The logo, as the site serves it (apps/web/public). */
export const LOGO_URL = "/images/stem-examspace-logo.png";
/** Where the mark sits inside the logo file, as fractions of its width and height: the rest is a white margin. */
const LOGO_MARK = { left: 98 / 1062, top: 34 / 369, right: 964 / 1062, bottom: 343 / 369 };
/** How tall the mark is drawn. */
const LOGO_HEIGHT = 42;

/** The logo, fetched from the site and embedded; null when it cannot be had (the header then sets the name in type). */
export async function embedLogo(doc: PDFDocument): Promise<PDFImage | null> {
  try {
    const response = await fetch(LOGO_URL);
    if (!response.ok) return null;
    return await doc.embedPng(new Uint8Array(await response.arrayBuffer()));
  } catch {
    return null;
  }
}

/**
 * The first page's header: the logo top left (its white margin trimmed, so the mark lines up with the text), the
 * document's title and then `lines` (the child's name, their index number) set right beside it, then a thin Logo Blue
 * rule across the page. Whichever side is shorter is centred against the other. The cursor ends under the rule.
 */
export function drawDocumentHeader(w: DocumentWriter, header: { logo: PDFImage | null; title: string; lines: { text: string; style?: TextStyle }[] }): void {
  const top = w.y;
  const { logo } = header;
  const wordmark = "Stem Examspace";
  const markWidth = logo
    ? (LOGO_HEIGHT / ((LOGO_MARK.bottom - LOGO_MARK.top) * logo.height)) * (LOGO_MARK.right - LOGO_MARK.left) * logo.width
    : w.measure(wordmark, { size: SIZE.heading, bold: true });
  const markHeight = logo ? LOGO_HEIGHT : lineHeight(SIZE.heading);

  const columnLeft = CONTENT.left + markWidth + 24;
  const columnWidth = CONTENT.right - columnLeft;
  const blocks = [
    ...w.text(header.title, columnWidth, { size: SIZE.title, bold: true, color: COLOR.ink, align: "right" }),
    ...header.lines.flatMap((line) => w.text(line.text, columnWidth, { ...line.style, align: "right" })),
  ];
  const columnHeight = blocks.reduce((sum, b) => sum + b.height, 0);
  const height = Math.max(markHeight, columnHeight);

  const markTop = top - (height - markHeight) / 2;
  if (logo) {
    const scale = LOGO_HEIGHT / ((LOGO_MARK.bottom - LOGO_MARK.top) * logo.height);
    const width = logo.width * scale;
    const imageHeight = logo.height * scale;
    const imageTop = markTop + LOGO_MARK.top * imageHeight;
    w.page.pushOperators(pushGraphicsState(), rectangle(CONTENT.left, markTop - LOGO_HEIGHT, markWidth, LOGO_HEIGHT), clip(), endPath());
    w.page.drawImage(logo, { x: CONTENT.left - LOGO_MARK.left * width, y: imageTop - imageHeight, width, height: imageHeight });
    w.page.pushOperators(popGraphicsState());
  } else {
    w.page.drawText(wordmark, { x: CONTENT.left, y: baseline(markTop, markHeight, SIZE.heading), size: SIZE.heading, font: w.fonts.bold, color: COLOR.ink });
  }

  let y = top - (height - columnHeight) / 2;
  for (const block of blocks) {
    block.draw(w.page, columnLeft, y);
    y -= block.height;
  }

  const ruleY = top - height - 14;
  w.page.drawLine({ start: { x: CONTENT.left, y: ruleY }, end: { x: CONTENT.right, y: ruleY }, thickness: 1.25, color: COLOR.primary });
  w.y = ruleY - 20;
}

/** The footer on every page, in muted captions over a Hairline: "Stem Examspace · {document} · Made {day}" on the left and
 * "Page n of m" on the right. Drawn last, once the number of pages is known. `madeAt` is given as London has it. */
export function drawFooters(w: DocumentWriter, footer: { documentName: string; madeAt: Date }): void {
  const pages = w.doc.getPages();
  const font = w.fonts.regular;
  const left = w.fonts.clean(`Stem Examspace  ·  ${footer.documentName}  ·  Made ${londonDate(footer.madeAt)}`);
  const ruleY = PAGE.margin + 14;
  pages.forEach((page, i) => {
    const right = `Page ${i + 1} of ${pages.length}`;
    page.drawLine({ start: { x: CONTENT.left, y: ruleY }, end: { x: CONTENT.right, y: ruleY }, thickness: 0.6, color: COLOR.border });
    page.drawText(left, { x: CONTENT.left, y: PAGE.margin, size: SIZE.caption, font, color: COLOR.muted });
    page.drawText(right, { x: CONTENT.right - font.widthOfTextAtSize(right, SIZE.caption), y: PAGE.margin, size: SIZE.caption, font, color: COLOR.muted });
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Performance
// ---------------------------------------------------------------------------------------------------------------------

/** The performance code of charts and bars (DESIGN.md, the Emblem Code Rule's bands; document-style-brief.md's colours):
 * strong from 70%, secure from 55%, else to work on. Each colour is always drawn beside its word or figure. */
export type Performance = { word: string; solid: RGB; deep: RGB };
export function performanceOf(percent: number): Performance {
  if (percent >= 70) return { word: "Strong", solid: COLOR.green, deep: COLOR.greenDeep };
  if (percent >= 55) return { word: "Secure", solid: COLOR.teal, deep: COLOR.tealDeep };
  return { word: "To work on", solid: COLOR.orange, deep: COLOR.orangeDeep };
}
