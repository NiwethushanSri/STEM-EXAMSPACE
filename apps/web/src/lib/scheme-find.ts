/**
 * Finding a question in a mark scheme PDF by its printed number, so the Scheme panel can open at it without anyone
 * setting a page. Works on the PDF's text (a scheme typed or exported as PDF); a scanned scheme has no text, and then
 * nothing is found. A question is found where a line starts with its label ("2(b)(i)", "2 (b) (i)", "2bi", "Question 2",
 * "Q2"); a part not found falls back to its question ("2(b)(i)", then "2(b)", then "2").
 */

/** A line of a page's text, top to bottom; `y` is how far down the page it is (0 top, 1 bottom). */
export type SchemeLine = { text: string; y: number };
export type SchemePageText = { page: number; lines: SchemeLine[] };
export type SchemeSpot = { page: number; y: number; label: string };

/** pdf.js text items (a string and its transform, whose [4], [5] are x and y from the page's bottom) as lines. */
export function linesOf(items: { str: string; transform: number[] }[], pageHeight: number): SchemeLine[] {
  const rows: { y: number; parts: { x: number; s: string }[] }[] = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const x = it.transform[4] ?? 0;
    const y = it.transform[5] ?? 0;
    const row = rows.find((r) => Math.abs(r.y - y) < 3);
    if (row) row.parts.push({ x, s: it.str });
    else rows.push({ y, parts: [{ x, s: it.str }] });
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map((r) => ({
      text: r.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(" ").replace(/\s+/g, " ").trim(),
      y: pageHeight > 0 ? Math.min(1, Math.max(0, 1 - r.y / pageHeight)) : 0,
    }));
}

/** The parts of a printed label: "2(b)(i)" is ["2", "b", "i"]. */
function partsOf(label: string): string[] {
  return label.split(/[()\s]+/).filter(Boolean);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A pattern for a line that starts with the label: optional "Question"/"Q", the number (leading zeros allowed), then
 * each part with or without brackets. "2" matches "2 Explains", "2(a)" and "Question 2", not "21", "2.5" or "2 marks". */
export function labelPattern(label: string): RegExp | null {
  const parts = partsOf(label);
  if (parts.length === 0) return null;
  const [first, ...rest] = parts;
  const head = /^\d+$/.test(first) ? `0*${Number(first)}` : escape(first);
  const tail = rest.map((p) => `\\s*\\(?\\s*${escape(p)}\\s*\\)?`).join("");
  // Not followed by more of a longer label ("21", "2.5", "2b" for "2") or by "mark" ("1 mark for ...").
  return new RegExp(`^(?:question\\s*|q\\.?\\s*)?${head}${tail}(?![0-9a-z.])(?!\\s*marks?\\b)`, "i");
}

/** Lines that only hold a mark or a total ("2", "[2]", "(2 marks)") are not question labels when they stand alone. */
const MARK_ONLY = /^[[(]?\s*\d+(\.\d+)?\s*(marks?)?\s*[\])]?$/i;

function findLabel(pages: SchemePageText[], label: string, only: number | null): SchemeSpot | null {
  const re = labelPattern(label);
  if (!re) return null;
  for (const p of pages) {
    if (only !== null && p.page !== only) continue;
    for (const line of p.lines) {
      if (MARK_ONLY.test(line.text)) continue;
      if (re.test(line.text)) return { page: p.page, y: line.y, label };
    }
  }
  return null;
}

/**
 * Where the question's scheme is. With a page given (by the admin), that page, at the question's line when it is on
 * it. Without one, the first line in the PDF that starts with the question's label, or (for a part) its question's.
 * Null when it is not found.
 */
export function findScheme(pages: SchemePageText[], label: string, page: number | null): SchemeSpot | null {
  const parts = partsOf(label);
  for (let n = parts.length; n >= 1; n--) {
    const l = parts[0] + parts.slice(1, n).map((p) => `(${p})`).join("");
    const spot = findLabel(pages, l, page);
    if (spot) return spot;
  }
  return null;
}
