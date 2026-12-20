/**
 * Phase 4A, Task 7, redrawn in the house style in Phase 4B, Task 12b: the results statement a family downloads from a
 * result's page. Made in the browser from the MyResult the page shows, in the shared document style (lib/document-style),
 * so it reads as the progress report does: the header (the logo, "Results statement", the child's first name and index
 * number), a card for the exam (its title, then subject · code · date · where it was sat), a card for the result (the
 * total, percentage, grade and rank as large figures, the percentage with its performance colour and word, everyone's
 * figures under them, and when it was published, with "Re-marked" where it was; or, for a candidate without marks, the
 * status in place of the figures), and each question's mark in a table that repeats its header row on every page.
 *
 * It draws only what it reads by name from MyResult, which holds nothing a family cannot see. Of a re-mark it says only
 * "Re-marked": the `remark` itself (its state, fee and dates) is never read. No marker, no note, no other candidate.
 */

import {
  COLOR,
  CONTENT,
  DocumentWriter,
  SIZE,
  SPACE,
  drawDocumentHeader,
  drawFooters,
  drawRoundedRect,
  embedLogo,
  lineHeight,
  performanceOf,
  sideBySide,
  spacer,
  unbreakable,
  type Block,
  type Pill,
  type PreparedTable,
  type TableCell,
  type TextStyle,
} from "@/lib/document-style";
import { SITTING_MODE_LABEL } from "@/lib/exam-form";
import { formatLondon } from "@/lib/money";
import { CHANGED_ON_REVIEW, REMARKED, STATUS_TEXT, figure, markText, rankText, totalText, type MyResult } from "@/lib/results-family";

const DOCUMENT_NAME = "Results statement";
const QUESTIONS = "Marks by question";
/** As the family page's badges: "Re-marked" in blue; "Changed on review" in the neutral tone of the report's "edited". */
const RE_MARKED: Pill = { text: REMARKED, tone: "blue" };
const CHANGED: Pill = { text: CHANGED_ON_REVIEW, tone: "neutral" };

/** A file name for the statement that is safe to save: the exam's code or title, in plain letters and digits. */
export function statementFileName(r: Pick<MyResult, "examCode" | "examTitle">): string {
  const base = (r.examCode ?? r.examTitle).replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `results-statement-${base || "exam"}.pdf`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The exam
// ---------------------------------------------------------------------------------------------------------------------

/** The exam's card: its title, wrapped, then subject · code · date · where it was sat, in the site's own words ("At the
 * centre", R41); a date or a place is never split. */
function examBlocks(w: DocumentWriter, r: MyResult): Block[] {
  const inner = w.cardInnerWidth();
  const meta = [r.subject, r.examCode, unbreakable(formatLondon(r.startsAt)), unbreakable(SITTING_MODE_LABEL[r.sitting])].filter(Boolean).join(" · ");
  return [...w.text(r.examTitle, inner, { size: SIZE.heading, bold: true, color: COLOR.ink }), spacer(2), ...w.text(meta, inner, { color: COLOR.muted })];
}

// ---------------------------------------------------------------------------------------------------------------------
// The result
// ---------------------------------------------------------------------------------------------------------------------

/** Four figures to a row, whichever of them a result has. */
const FIGURE_COLUMNS = 4;
const FIGURE_GAP = 16;
const BAR_WIDTH = 56;
const BAR_GAP = 6;

/** A figure and the words after it, which the result page gives as one: "61.5" and "out of 80"; "3rd" and "of 42 who sat
 * at a centre". */
function figureAndRest(text: string): [string, string] {
  const space = text.indexOf(" ");
  return space < 0 ? [text, ""] : [text.slice(0, space), text.slice(space + 1)];
}

/** A figure in ink on the baseline every figure of the row shares: at title size, or a size down when that is too wide for
 * its column (a long grade); wrapped only when even that is too wide. */
function figureBlocks(w: DocumentWriter, value: string, width: number): Block[] {
  const text = w.fonts.clean(value);
  const height = lineHeight(SIZE.title);
  for (const size of [SIZE.title, SIZE.heading]) {
    if (w.measure(text, { size, bold: true }) <= width - w.fonts.bold.overhang * size) {
      return [{ height, draw: (page, left, top) => w.fonts.bold.draw(page, text, { x: left, y: w.baseline(top, height, SIZE.title), size, color: COLOR.ink }) }];
    }
  }
  return w.text(value, width, { size: SIZE.heading, bold: true, color: COLOR.ink });
}

/** The percentage's performance (the report's bands): a bar in its colour and, beside it, its word, so the colour is never
 * alone. One caption line tall, so the word sits on the baseline of the captions beside it. */
function performanceBlock(w: DocumentWriter, percent: number, width: number): Block {
  const band = performanceOf(percent);
  const size = SIZE.caption;
  const height = lineHeight(size);
  const bar = Math.min(BAR_WIDTH, width - BAR_GAP - w.measure(band.word, { size, bold: true }) - w.fonts.bold.overhang * size);
  return {
    height,
    draw: (page, left, top) => {
      const middle = top - height / 2;
      drawRoundedRect(page, left, middle + 3, bar, 6, 3, { fill: COLOR.barTrack });
      drawRoundedRect(page, left, middle + 3, Math.max(6, (bar * Math.min(100, Math.max(0, percent))) / 100), 6, 3, { fill: band.solid });
      w.fonts.bold.draw(page, band.word, { x: left + bar + BAR_GAP, y: w.baseline(top, height, size), size, color: band.deep });
    },
  };
}

/**
 * The result's card. With marks: the total, percentage, grade and rank side by side, each a muted caption over a large
 * figure (with what the figure is out of, its performance, or whom it ranks among under it); a figure the result does
 * not have is left out, as before. Then everyone's figures and when it was published, as muted captions, with
 * "Re-marked" after the date. Without marks: the status in place of the figures, and when it was published.
 */
function resultBlocks(w: DocumentWriter, r: MyResult): Block[] {
  const inner = w.cardInnerWidth();
  const caption = (text: string, width: number, pill?: Pill) => w.text(text, width, { size: SIZE.caption, color: COLOR.muted, ...(pill ? { pill } : {}) });
  const published = r.publishedAt ? `Published ${formatLondon(r.publishedAt)}` : "";

  if (r.status && r.status !== "present") {
    return [...caption("Result", inner), ...figureBlocks(w, STATUS_TEXT[r.status], inner), ...(published ? [spacer(8), ...caption(published, inner)] : [])];
  }

  const width = (inner - (FIGURE_COLUMNS - 1) * FIGURE_GAP) / FIGURE_COLUMNS;
  const [total, outOf] = figureAndRest(totalText(r.total, r.maxTotal));
  const rank = rankText(r.rank, r.rankCohort, r.sitting);
  // With no rank, the rank's words say why ("Too few candidates to compare.") under a dash.
  const [place, among] = r.rank === null || r.rankCohort === null ? ["–", rank] : figureAndRest(rank);
  const figures: { label: string; value: string; under: Block[] }[] = [
    { label: "Total", value: total, under: outOf ? caption(outOf, width) : [] },
    ...(r.percentage === null ? [] : [{ label: "Percentage", value: `${figure(r.percentage)}%`, under: [performanceBlock(w, r.percentage, width)] }]),
    ...(r.grade === null ? [] : [{ label: "Grade", value: r.grade, under: [] }]),
    { label: "Rank", value: place, under: caption(among, width) },
  ];
  const blocks: Block[] = [sideBySide(figures.map((f) => ({ width, blocks: [...caption(f.label, width), ...figureBlocks(w, f.value, width), ...f.under] })), FIGURE_GAP)];

  const c = r.cohort;
  if (c) {
    blocks.push(spacer(10), ...caption(`Everyone who sat (${c.present}): average ${figure(c.average)}, middle half ${figure(c.lowerQuartile)} to ${figure(c.upperQuartile)}.`, inner));
  }
  // With no date (which a published result always has), the pill stands alone: w.text puts a pill after an empty line at
  // the line's left edge, and draws no text for the line itself.
  if (published || r.remarked) blocks.push(spacer(c ? 2 : 10), ...caption(published, inner, r.remarked ? RE_MARKED : undefined));
  return blocks;
}

// ---------------------------------------------------------------------------------------------------------------------
// The questions
// ---------------------------------------------------------------------------------------------------------------------

const MARK_COLUMN = 84;
const OUT_OF_COLUMN = 64;
const AVERAGE_COLUMN = 104;

/** Each question: its label (with "Changed on review" after it, or under it when the label is long), its mark (in ink, or
 * muted words with no response), the marks available and everyone's average. */
function questionsTable(w: DocumentWriter, r: MyResult): PreparedTable {
  const rows: TableCell[][] = r.questions.map((q) => {
    const marked = !q.notAttempted && q.mark !== null;
    return [
      [{ text: q.label, style: { bold: true, color: COLOR.ink, ...(q.changedOnReview ? { pill: CHANGED } : {}) } }],
      [{ text: markText(q.mark, q.notAttempted), style: marked ? { bold: true, color: COLOR.ink } : { color: COLOR.muted } }],
      [{ text: q.maxMark === null ? "" : figure(q.maxMark) }],
      [{ text: q.cohortAverage === null ? "" : figure(q.cohortAverage) }],
    ];
  });
  return w.prepareTable(
    [
      { header: "Question", width: CONTENT.width - MARK_COLUMN - OUT_OF_COLUMN - AVERAGE_COLUMN },
      { header: "Mark", width: MARK_COLUMN, align: "right" },
      { header: "Out of", width: OUT_OF_COLUMN, align: "right" },
      { header: "Everyone's average", width: AVERAGE_COLUMN, align: "right" },
    ],
    rows,
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The statement
// ---------------------------------------------------------------------------------------------------------------------

/** Builds the statement for one published result. While the results are being checked there is none. */
export async function buildResultStatement(r: MyResult): Promise<Uint8Array> {
  if (r.state !== "published") throw new Error("There is no statement while results are being checked.");
  const name = r.firstName.trim();
  const w = await DocumentWriter.create(name ? `${DOCUMENT_NAME}: ${name}` : DOCUMENT_NAME);
  const lines: { text: string; style?: TextStyle }[] = [];
  if (w.fonts.clean(r.firstName).trim()) lines.push({ text: r.firstName, style: { size: SIZE.heading, bold: true, color: COLOR.ink } });
  if (r.indexNumber) lines.push({ text: `Index number ${r.indexNumber}`, style: { color: COLOR.text } });
  drawDocumentHeader(w, { logo: await embedLogo(w.doc), title: DOCUMENT_NAME, lines });

  w.card(examBlocks(w, r));
  w.gap(SPACE.between);
  w.card(resultBlocks(w, r));

  const marks = !r.status || r.status === "present";
  if (marks && r.questions.length > 0) {
    const table = questionsTable(w, r);
    w.heading(QUESTIONS, table.lead);
    w.setRunningHead([...w.text(`${QUESTIONS} (continued)`, CONTENT.width, { size: SIZE.heading, bold: true, color: COLOR.ink }), spacer(14)]);
    w.placeTable(table);
  }
  drawFooters(w, { documentName: DOCUMENT_NAME, madeAt: new Date() });
  return w.doc.save();
}
