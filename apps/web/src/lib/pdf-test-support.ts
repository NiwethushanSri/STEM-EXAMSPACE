/** Test support for the documents made with lib/document-style (Phase 4B, Task 12): reads back what was drawn on each page
 * (the text, where and how big, and the images), and serves the logo from apps/web/public in place of the browser's
 * fetch. Used by the unit tests and the sample writer only; nothing in the app imports it. */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { LOGO_URL } from "@/lib/document-style";

export type DrawnText = { page: number; x: number; y: number; size: number; bold: boolean; text: string };
export type ReadBack = { pageCount: number; texts: DrawnText[]; imagesPerPage: number[] };

// The standard fonts write text in WinAnsi (Windows-1252): these are the bytes that differ from Latin-1.
const WIN_ANSI: Record<number, string> = {
  0x80: "€", 0x82: "‚", 0x83: "ƒ", 0x84: "„", 0x85: "…", 0x86: "†", 0x87: "‡", 0x88: "ˆ", 0x89: "‰", 0x8a: "Š", 0x8b: "‹",
  0x8c: "Œ", 0x8e: "Ž", 0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—", 0x98: "˜", 0x99: "™",
  0x9a: "š", 0x9b: "›", 0x9c: "œ", 0x9e: "ž", 0x9f: "Ÿ",
};

function decodeHex(hex: string): string {
  let out = "";
  for (let i = 0; i < hex.length; i += 2) {
    const byte = parseInt(hex.slice(i, i + 2), 16);
    out += WIN_ANSI[byte] ?? String.fromCharCode(byte);
  }
  return out;
}

/** Every piece of text drawn, page by page in drawing order, with its baseline position, size and weight. */
export async function readBack(bytes: Uint8Array): Promise<ReadBack> {
  const doc = await PDFDocument.load(bytes);
  const texts: DrawnText[] = [];
  const imagesPerPage: number[] = [];
  doc.getPages().forEach((page, index) => {
    const contents = page.node.Contents();
    const parts = contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents];
    let source = "";
    for (const part of parts) {
      if (part instanceof PDFRawStream) source += `${Buffer.from(decodePDFRawStream(part).decode()).toString("latin1")}\n`;
    }
    let font = "";
    let size = 0;
    let x = 0;
    let y = 0;
    let images = 0;
    for (const m of source.matchAll(/\/(\S+) ([\d.]+) Tf|(-?[\d.]+) (-?[\d.]+) Tm|<([0-9A-Fa-f]*)> Tj|\/\S+ Do/g)) {
      if (m[1] !== undefined) {
        font = m[1];
        size = Number(m[2]);
      } else if (m[3] !== undefined) {
        x = Number(m[3]);
        y = Number(m[4]);
      } else if (m[5] !== undefined) {
        texts.push({ page: index + 1, x, y, size, bold: /Bold/.test(font), text: decodeHex(m[5]) });
      } else {
        images++;
      }
    }
    imagesPerPage.push(images);
  });
  return { pageCount: doc.getPageCount(), texts, imagesPerPage };
}

/** All the text of some pieces as one string, pieces joined by a space and runs of space made one, so a sentence that was
 * wrapped over several lines can still be found whole. */
export function joined(texts: DrawnText[]): string {
  return texts.map((t) => t.text).join(" ").replace(/\s+/g, " ");
}

const PUBLIC = fileURLToPath(new URL("../../public/", import.meta.url));

/** A stand-in for the browser's fetch: the logo comes from apps/web/public, anything else is not found. */
export async function fetchFromPublic(input: string | URL | Request): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : new URL(input.url).pathname;
  if (url !== LOGO_URL) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(await readFile(`${PUBLIC}${LOGO_URL.slice(1)}`)));
}
