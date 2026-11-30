import { PDFDocument } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONTENT,
  DocumentWriter,
  SIZE,
  drawDocumentHeader,
  drawFooters,
  embedLogo,
  loadFonts,
  londonDate,
  londonDay,
  wrapText,
} from "@/lib/document-style";
import { fetchFromPublic, joined, readBack } from "@/lib/pdf-test-support";

async function fonts() {
  return loadFonts(await PDFDocument.create());
}

afterEach(() => {
  vi.unstubAllGlobals();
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

  it("keeps the writer's line breaks and blank lines, and makes runs of space one", async () => {
    const { regular } = await fonts();
    expect(wrapText("One  two\r\n\nThree\rFour", regular, 10, 400)).toEqual(["One two", "", "Three", "Four"]);
    expect(wrapText("", regular, 10, 400)).toEqual([""]);
  });
});

describe("loadFonts", () => {
  it("keeps everything Helvetica can draw, marks a letter it cannot and drops emoji", async () => {
    const { clean } = await fonts();
    expect(clean("Zoë’s “best” – Ørsted… © 2026")).toBe("Zoë’s “best” – Ørsted… © 2026");
    expect(clean("Łukasz 😀 数学 🇬🇧 👍🏽")).toBe("?ukasz  ??  ");
    expect(clean("a\tb\nc")).toBe("a b\nc");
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
    const bare = await DocumentWriter.create("Test");
    const logo = await embedLogo(bare.doc);
    expect(logo).toBeNull();
    drawDocumentHeader(bare, { logo, title: "Progress report", lines: [] });
    const plain = await readBack(await bare.doc.save());
    expect(plain.imagesPerPage).toEqual([0]);
    expect(plain.texts.map((t) => t.text)).toEqual(["Stem Examspace", "Progress report"]);
  });
});
