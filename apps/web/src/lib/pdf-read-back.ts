/**
 * Reads back what a document made with lib/document-style drew on its pages: each piece of text (its baseline position,
 * size, weight, font and width) and the images. Test support for the unit tests, the sample writer and the e2e specs;
 * nothing in the app imports it. It needs pdf-lib only, so a Playwright spec can load it as it is.
 *
 * It reads the two kinds of font a document can have:
 *   - the brand font, embedded (Type0, Identity-H). Text is written as 2-byte glyph ids, decoded to Unicode through the
 *     font's /ToUnicode CMap and measured with its descendant font's /W widths. The document font draws one string as
 *     runs, one per subset font, each starting where the last ended. A run is shown with TJ: its glyph ids, with a number
 *     between two of them where the font kerns the pair (thousandths of an em, taken off the pen's advance); a combining
 *     mark set over its letter is moved by such numbers and raised by the text rise (Ts). The pen is followed through
 *     all of it, so each glyph's position is where it is drawn. A piece on the same page, baseline, size and weight that
 *     starts within 0.05 pt of where the last one ended is joined back on to it, so each string reads back whole;
 *   - Helvetica and Helvetica-Bold, the standard fonts the documents fall back to, written in WinAnsi (Windows-1252)
 *     with Tj, unkerned.
 */

import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFStream, StandardFonts, decodePDFRawStream, type PDFObject } from "pdf-lib";

/** A glyph drawn in an embedded font: its id in that font, its width in thousandths of an em (from /W), and where its
 * origin is on the page (its baseline raised by any text rise). */
export type DrawnGlyph = { font: string; id: number; width: number; x: number; y: number };
/** A piece of text as drawn. `width` is how far the pen moved: its glyphs' widths less the kerning between them.
 * `glyphs` is there for the embedded font only (Helvetica writes character codes). */
export type DrawnText = { page: number; x: number; y: number; size: number; bold: boolean; text: string; font: string; width: number; glyphs?: DrawnGlyph[] };
/** An image drawn, with its size in pixels. */
export type DrawnImage = { page: number; pixelWidth: number; pixelHeight: number };
export type ReadBack = { pageCount: number; texts: DrawnText[]; imagesPerPage: number[]; images: DrawnImage[]; fonts: string[] };

/** How far apart, in points, the end of one run and the start of the next may be and still be one string. */
const JOIN = 0.05;

// The standard fonts write text in WinAnsi (Windows-1252): these are the bytes that differ from Latin-1.
const WIN_ANSI: Record<number, string> = {
  0x80: "€", 0x82: "‚", 0x83: "ƒ", 0x84: "„", 0x85: "…", 0x86: "†", 0x87: "‡", 0x88: "ˆ", 0x89: "‰", 0x8a: "Š", 0x8b: "‹",
  0x8c: "Œ", 0x8e: "Ž", 0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—", 0x98: "˜", 0x99: "™",
  0x9a: "š", 0x9b: "›", 0x9c: "œ", 0x9e: "ž", 0x9f: "Ÿ",
};

function decodeWinAnsi(hex: string): string {
  let out = "";
  for (let i = 0; i < hex.length; i += 2) {
    const byte = parseInt(hex.slice(i, i + 2), 16);
    out += WIN_ANSI[byte] ?? String.fromCharCode(byte);
  }
  return out;
}

/** UTF-16BE code units, written as hex, as a string. */
const utf16 = (hex: string) => String.fromCharCode(...(hex.match(/[0-9A-Fa-f]{4}/g) ?? []).map((unit) => parseInt(unit, 16)));

/** A font as the read-back needs it: what its strings say, how wide they are, whether its runs join, and (embedded) which
 * glyphs they draw. */
type FontReader = {
  name: string;
  bold: boolean;
  joins: boolean;
  decode: (hex: string) => string;
  width: (hex: string, size: number) => number;
  glyphs?: (hex: string) => Omit<DrawnGlyph, "x" | "y">[];
};

function streamText(stream: PDFObject | undefined): string {
  if (!(stream instanceof PDFRawStream)) throw new Error("expected a stream");
  return Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");
}

/** A /ToUnicode CMap, from glyph id to text: its bfchar and bfrange entries. */
function parseToUnicode(cmap: string): Map<number, string> {
  const map = new Map<number, string>();
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g)) map.set(parseInt(m[1], 16), utf16(m[2]));
  }
  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([^\]]*)\])/g)) {
      const low = parseInt(m[1], 16);
      const high = parseInt(m[2], 16);
      if (m[3] !== undefined) {
        // One destination for the range: each glyph after the first adds one to its last code unit.
        const units = (m[3].match(/[0-9A-Fa-f]{4}/g) ?? []).map((unit) => parseInt(unit, 16));
        for (let id = low; id <= high; id++) map.set(id, String.fromCharCode(...units.slice(0, -1), units[units.length - 1] + id - low));
      } else {
        [...m[4].matchAll(/<([0-9A-Fa-f]*)>/g)].forEach((d, i) => map.set(low + i, utf16(d[1])));
      }
    }
  }
  return map;
}

/** A CIDFont's /W array, from glyph id to width in thousandths of an em: "c [w1 w2 ...]" and "c-first c-last w" entries. */
function parseWidths(doc: PDFDocument, w: PDFArray | undefined): Map<number, number> {
  const widths = new Map<number, number>();
  const items = w ? w.asArray().map((item) => doc.context.lookup(item)) : [];
  const num = (item: PDFObject | undefined) => (item as PDFNumber).asNumber();
  for (let i = 0; i < items.length; ) {
    const first = num(items[i]);
    const next = items[i + 1];
    if (next instanceof PDFArray) {
      next.asArray().forEach((width, k) => widths.set(first + k, num(doc.context.lookup(width))));
      i += 2;
    } else {
      for (let id = first; id <= num(next); id++) widths.set(id, num(items[i + 2]));
      i += 3;
    }
  }
  return widths;
}

/** Glyph ids, two bytes each, from the hex of an Identity-H string. */
const glyphIds = (hex: string) => (hex.match(/[0-9A-Fa-f]{4}/g) ?? []).map((id) => parseInt(id, 16));

async function fontReader(doc: PDFDocument, dict: PDFDict): Promise<FontReader> {
  const name = dict.lookup(PDFName.of("BaseFont"), PDFName).decodeText();
  const subtype = dict.lookup(PDFName.of("Subtype"), PDFName).decodeText();
  const bold = /Bold/.test(name);
  if (subtype === "Type0") {
    const toUnicode = parseToUnicode(streamText(dict.lookup(PDFName.of("ToUnicode"))));
    const descendant = dict.lookup(PDFName.of("DescendantFonts"), PDFArray).lookup(0, PDFDict);
    const widths = parseWidths(doc, descendant.lookup(PDFName.of("W")) as PDFArray | undefined);
    const dw = descendant.lookup(PDFName.of("DW"));
    const defaultWidth = dw instanceof PDFNumber ? dw.asNumber() : 1000;
    return {
      name,
      bold,
      joins: true,
      decode: (hex) => glyphIds(hex).map((id) => toUnicode.get(id) ?? "�").join(""),
      width: (hex, size) => (glyphIds(hex).reduce((sum, id) => sum + (widths.get(id) ?? defaultWidth), 0) * size) / 1000,
      glyphs: (hex) => glyphIds(hex).map((id) => ({ font: name, id, width: widths.get(id) ?? defaultWidth })),
    };
  }
  if (subtype === "Type1" && (name === StandardFonts.Helvetica || name === StandardFonts.HelveticaBold)) {
    const metrics = await (await PDFDocument.create()).embedFont(name);
    return { name, bold, joins: false, decode: decodeWinAnsi, width: (hex, size) => metrics.widthOfTextAtSize(decodeWinAnsi(hex), size) };
  }
  throw new Error(`a font the documents never use: ${subtype} ${name}`);
}

/** The text and adjustments of a TJ array: hex strings, and numbers in thousandths of an em. */
const shown = (array: string) => [...array.matchAll(/<([0-9A-Fa-f]*)>|(-?[\d.]+)/g)].map((m) => (m[1] !== undefined ? m[1] : Number(m[2])));

/** Every piece of text drawn, page by page in drawing order, with its baseline position, size, weight, font and width; the
 * images on each page; and the name (/BaseFont) of every font in the file. */
export async function readBack(bytes: Uint8Array): Promise<ReadBack> {
  const doc = await PDFDocument.load(bytes);
  const texts: DrawnText[] = [];
  const imagesPerPage: number[] = [];
  const images: DrawnImage[] = [];
  const readers = new Map<PDFObject, Promise<FontReader>>();
  const pages = doc.getPages();
  for (const [index, page] of pages.entries()) {
    const contents = page.node.Contents();
    const parts = contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents];
    let source = "";
    for (const part of parts) {
      if (part instanceof PDFRawStream) source += `${Buffer.from(decodePDFRawStream(part).decode()).toString("latin1")}\n`;
    }
    const resources = page.node.Resources();
    const fontOf = async (key: string): Promise<FontReader> => {
      const fontDicts = resources?.lookup(PDFName.of("Font"));
      if (!(fontDicts instanceof PDFDict)) throw new Error(`page ${index + 1} has no fonts`);
      const dict = fontDicts.lookup(PDFName.of(key), PDFDict);
      if (!readers.has(dict)) readers.set(dict, fontReader(doc, dict));
      return readers.get(dict) as Promise<FontReader>;
    };
    let font: FontReader | null = null;
    let size = 0;
    // The pen: where the next glyph is drawn. Tm puts it at the start of a string; each glyph and adjustment moves it on.
    let x = 0;
    let y = 0;
    let rise = 0;
    let count = 0;
    let last: { text: DrawnText; joins: boolean } | null = null;
    /** Shows hex strings and adjustments from the pen, as Tj and TJ do, and keeps what was drawn as a piece of text. */
    const show = (items: (string | number)[]) => {
      if (!font) throw new Error(`text with no font on page ${index + 1}`);
      const start = x;
      let text = "";
      const glyphs: DrawnGlyph[] | undefined = font.glyphs ? [] : undefined;
      for (const item of items) {
        if (typeof item === "number") {
          x -= (item * size) / 1000;
        } else if (font.glyphs && glyphs) {
          for (const glyph of font.glyphs(item)) {
            glyphs.push({ ...glyph, x, y: y + rise });
            x += (glyph.width * size) / 1000;
          }
          text += font.decode(item);
        } else {
          text += font.decode(item);
          x += font.width(item, size);
        }
      }
      const width = x - start;
      const prev: DrawnText | undefined = last?.text;
      if (
        last?.joins &&
        font.joins &&
        prev &&
        prev.size === size &&
        prev.bold === font.bold &&
        Math.abs(prev.y - y) < 0.001 &&
        Math.abs(prev.x + prev.width - start) <= JOIN
      ) {
        prev.text += text;
        prev.width += width;
        if (prev.glyphs && glyphs) prev.glyphs.push(...glyphs);
      } else {
        const drawn: DrawnText = { page: index + 1, x: start, y, size, bold: font.bold, text, font: font.name, width, ...(glyphs ? { glyphs } : {}) };
        texts.push(drawn);
        last = { text: drawn, joins: font.joins };
      }
    };
    for (const m of source.matchAll(/\/(\S+) ([\d.]+) Tf|(-?[\d.]+) (-?[\d.]+) Tm|(-?[\d.]+) Ts|<([0-9A-Fa-f]*)> Tj|\[([^\]]*)\] TJ|\/(\S+) Do/g)) {
      if (m[1] !== undefined) {
        font = await fontOf(m[1]);
        size = Number(m[2]);
      } else if (m[3] !== undefined) {
        x = Number(m[3]);
        y = Number(m[4]);
      } else if (m[5] !== undefined) {
        rise = Number(m[5]);
      } else if (m[6] !== undefined) {
        show([m[6]]);
      } else if (m[7] !== undefined) {
        show(shown(m[7]));
      } else {
        const image = resources?.lookup(PDFName.of("XObject"), PDFDict).lookup(PDFName.of(m[8]), PDFStream);
        if (!image) throw new Error(`page ${index + 1} draws an image it does not have`);
        const pixels = (key: string) => image.dict.lookup(PDFName.of(key), PDFNumber).asNumber();
        images.push({ page: index + 1, pixelWidth: pixels("Width"), pixelHeight: pixels("Height") });
        count++;
      }
    }
    imagesPerPage.push(count);
  }
  const fonts = new Set<string>();
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && object.get(PDFName.of("Type")) === PDFName.of("Font")) {
      fonts.add(object.lookup(PDFName.of("BaseFont"), PDFName).decodeText());
    }
  }
  return { pageCount: doc.getPageCount(), texts, imagesPerPage, images, fonts: [...fonts].sort() };
}

/** All the text of some pieces as one string, pieces joined by a space and runs of space made one, so a sentence that was
 * wrapped over several lines can still be found whole. */
export function joined(texts: DrawnText[]): string {
  return texts.map((t) => t.text).join(" ").replace(/\s+/g, " ");
}
