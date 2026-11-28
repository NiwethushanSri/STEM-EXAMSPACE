import { inflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildResultStatement, statementFileName } from "@/lib/result-statement-pdf";
import type { MyResult } from "@/lib/results-family";

const result = (o: Partial<MyResult> = {}): MyResult => ({
  bookingId: "11111111-1111-4111-8111-111111111111",
  firstName: "Asha",
  indexNumber: "SE-2026-0042",
  examTitle: "Maths Paper 1",
  examCode: "MATHS-P1-2026",
  subject: "Maths",
  startsAt: "2026-11-20T09:00:00Z",
  sitting: "centre",
  state: "published",
  status: "present",
  total: 61.5,
  maxTotal: 80,
  percentage: 76.9,
  grade: "7",
  rank: 3,
  rankCohort: 42,
  cohort: { present: 42, average: 50, lowerQuartile: 40, upperQuartile: 60 },
  questions: [
    { questionId: "q1", label: "1(a)", maxMark: 4, mark: 3.5, notAttempted: false, changedOnReview: true, cohortAverage: 2.1 },
    { questionId: "q2", label: "1(b)", maxMark: 2, mark: null, notAttempted: true, changedOnReview: false, cohortAverage: null },
    { questionId: "q3", label: "2", maxMark: 6, mark: 6, notAttempted: false, changedOnReview: false, cohortAverage: 4 },
  ],
  publishedAt: "2026-11-25T10:00:00Z",
  version: 1,
  remarked: false,
  remark: null,
  ...o,
});

/** All page content as text: every flate stream in the file, inflated. */
function content(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes).toString("latin1");
  const out: string[] = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    try {
      out.push(inflateSync(Buffer.from(m[1], "latin1")).toString("latin1"));
    } catch {
      /* not a flate stream */
    }
  }
  return out.join("\n");
}
const hex = (s: string) => Buffer.from(s, "latin1").toString("hex").toUpperCase();
/** Whether the text was drawn as one string (the standard fonts write each string as hex). */
const has = (text: string, s: string) => text.includes(`<${hex(s)}>`);

describe("result statement pdf", () => {
  it("statement_pdf_has_the_marks_and_no_note", async () => {
    const bytes = await buildResultStatement(result());
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    const t = content(bytes);
    for (const s of ["Asha", "SE-2026-0042", "61.5 out of 80", "7", "1(a)", "3.5", "No response", "1(b)", "2", "6", "Changed on review", "3rd of 42 who sat at a centre"]) {
      expect(has(t, s), s).toBe(true);
    }
    // Nothing a family may not see.
    for (const s of ["lead", "Lead", "marker", "Marker", "note", "Note"]) expect(t.includes(hex(s)), s).toBe(false);
  });

  it("says too few to compare when there is no rank, and the status when there are no marks", async () => {
    const few = content(await buildResultStatement(result({ rank: null, rankCohort: null, cohort: null })));
    expect(has(few, "Too few candidates to compare.")).toBe(true);
    const absent = content(
      await buildResultStatement(result({ status: "absent", total: null, maxTotal: null, percentage: null, grade: null, rank: null, rankCohort: null, cohort: null, questions: [] })),
    );
    expect(has(absent, "Absent")).toBe(true);
    expect(has(absent, "Total")).toBe(false);
  });

  it("statement_pdf_survives_non_latin_names", async () => {
    const bytes = await buildResultStatement(result({ firstName: "Łukasz 😀 Ørsted", examTitle: "数学 Paper 1" }));
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    const t = content(bytes);
    // Made safe: what the standard fonts cannot draw becomes a question mark; what they can is kept.
    expect(has(t, "?ukasz ?? Ørsted")).toBe(true);
    expect(has(t, "?? Paper 1")).toBe(true);
  });

  it("carries on over more pages when there are many questions", async () => {
    const questions = Array.from({ length: 80 }, (_, i) => ({ questionId: `q${i}`, label: String(i + 1), maxMark: 2, mark: 1, notAttempted: false, changedOnReview: false, cohortAverage: null }));
    const bytes = await buildResultStatement(result({ questions }));
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
  });

  it("makes no statement while results are being checked", async () => {
    await expect(buildResultStatement(result({ state: "being_checked" }))).rejects.toThrow();
  });

  it("names the file in plain letters", () => {
    expect(statementFileName({ examCode: "MATHS-P1/2026", examTitle: "x" })).toBe("results-statement-MATHS-P1-2026.pdf");
    expect(statementFileName({ examCode: null, examTitle: "数学" })).toBe("results-statement-exam.pdf");
  });
});
