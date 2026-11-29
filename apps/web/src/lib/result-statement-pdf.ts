import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { safe } from "@/lib/print-pack";
import { formatLondon } from "@/lib/money";
import {
  CHANGED_ON_REVIEW,
  REMARKED,
  STATUS_TEXT,
  figure,
  markText,
  rankText,
  totalText,
  type MyResult,
} from "@/lib/results-family";

const A4: [number, number] = [595.28, 841.89];
const LEFT = 56;
const RIGHT = 595.28 - 56;
const TOP = 790;
const BOTTOM = 70;
const ROW = 20;
const ink = rgb(0.1, 0.1, 0.1);
const grey = rgb(0.35, 0.35, 0.35);
const rule = rgb(0.85, 0.87, 0.9);

/** A file name for the statement that is safe to save: the exam's code or title, in plain letters and digits. */
export function statementFileName(r: Pick<MyResult, "examCode" | "examTitle">): string {
  const base = (r.examCode ?? r.examTitle).replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `results-statement-${base || "exam"}.pdf`;
}

/**
 * The results statement a family downloads: who it is for, the exam, the total and grade, the rank and the figures to
 * compare with, and each question's mark. It is made in the browser from what the family's own page already shows, so
 * it holds nothing a family cannot see (no marker, no note, no other candidate). Text goes through `safe`, as the
 * other PDFs do, because the standard fonts only draw Latin-1.
 */
export async function buildResultStatement(r: MyResult): Promise<Uint8Array> {
  if (r.state !== "published") throw new Error("There is no statement while results are being checked.");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let page: PDFPage = doc.addPage(A4);
  let y = TOP;
  const text = (s: string, x: number, size: number, f: PDFFont, color = ink, maxWidth?: number) =>
    page.drawText(safe(s), { x, y, size, font: f, color, ...(maxWidth ? { maxWidth } : {}) });
  const line = () => page.drawLine({ start: { x: LEFT, y }, end: { x: RIGHT, y }, thickness: 0.5, color: rule });

  text("Results statement", LEFT, 22, bold);
  y -= 24;
  text(r.examTitle, LEFT, 13, font, grey, RIGHT - LEFT);
  y -= 34;

  const facts: [string, string][] = [
    ["Candidate", r.firstName],
    ["Index number", r.indexNumber ?? ""],
    ["Subject", r.subject ?? ""],
    ["Exam code", r.examCode ?? ""],
    ["Date", formatLondon(r.startsAt)],
    ["Sat", r.sitting === "home" ? "At home" : "At a centre"],
  ];
  for (const [label, value] of facts) {
    if (!value) continue;
    text(label, LEFT, 11, font, grey);
    text(value, LEFT + 120, 12, bold, ink, RIGHT - LEFT - 120);
    y -= ROW;
  }
  y -= 10;
  line();
  y -= 28;

  if (r.status && r.status !== "present") {
    text("Result", LEFT, 11, font, grey);
    text(STATUS_TEXT[r.status], LEFT + 120, 14, bold);
    y -= ROW;
  } else {
    const figures: [string, string][] = [
      ["Total", totalText(r.total, r.maxTotal)],
      ["Percentage", r.percentage === null ? "" : `${figure(r.percentage)}%`],
      ["Grade", r.grade ?? ""],
      ["Rank", rankText(r.rank, r.rankCohort, r.sitting)],
    ];
    for (const [label, value] of figures) {
      if (!value) continue;
      text(label, LEFT, 11, font, grey);
      text(value, LEFT + 120, 14, bold, ink, RIGHT - LEFT - 120);
      y -= 24;
    }
    if (r.remarked) {
      text(REMARKED, LEFT, 11, font, grey);
      y -= ROW;
    }
    if (r.cohort) {
      y -= 6;
      const c = r.cohort;
      text(
        `Everyone who sat (${c.present}): average ${figure(c.average)}, middle half ${figure(c.lowerQuartile)} to ${figure(c.upperQuartile)}.`,
        LEFT,
        10,
        font,
        grey,
        RIGHT - LEFT,
      );
      y -= ROW;
    }

    if (r.questions.length) {
      y -= 14;
      const head = () => {
        text("Question", LEFT, 10, bold, grey);
        text("Mark", LEFT + 110, 10, bold, grey);
        text("Out of", LEFT + 180, 10, bold, grey);
        text("Everyone's average", LEFT + 250, 10, bold, grey);
        y -= 6;
        line();
        y -= 16;
      };
      head();
      for (const q of r.questions) {
        if (y < BOTTOM) {
          page = doc.addPage(A4);
          y = TOP;
          head();
        }
        text(q.label, LEFT, 11, font);
        text(markText(q.mark, q.notAttempted), LEFT + 110, 11, bold);
        text(q.maxMark === null ? "" : figure(q.maxMark), LEFT + 180, 11, font);
        text(q.cohortAverage === null ? "" : figure(q.cohortAverage), LEFT + 250, 11, font);
        if (q.changedOnReview) text(CHANGED_ON_REVIEW, LEFT + 350, 10, font, grey);
        y -= ROW;
      }
    }
  }

  if (r.publishedAt) {
    if (y < BOTTOM + 30) {
      page = doc.addPage(A4);
      y = TOP;
    }
    y -= 14;
    text(`Published ${formatLondon(r.publishedAt)}`, LEFT, 9, font, grey);
  }
  return doc.save();
}
