/**
 * Phase 4B, Task 12: the progress report a family downloads from the dashboard (design §7). Made in the browser from the
 * same ProgressData the pages show, in the shared document style (lib/document-style): a summary page (the child, the
 * dates covered, a card per progress line with its latest grade or percentage, its trend and its labelled forecast, the
 * results of the most recently finished series marked "New", and results with no level), then a page per line (the
 * chart, every result, topic strengths, the latest "Topics to revise" and the notes, signed). With no published results,
 * one page that says so.
 *
 * Every figure comes from @stem/shared, as on the pages. It draws only what it reads by name from ProgressData, which
 * holds nothing a family may not see; notes are drawn only when live (a family is never sent another kind, and a note
 * marked withdrawn or hidden is still left out). Nothing about marking, money or re-marks is drawn.
 */

import { LineCapStyle, LineJoinStyle, popGraphicsState, pushGraphicsState, setLineJoin, type PDFPage, type RGB } from "pdf-lib";
import {
  CHART_NOTE,
  DIFFERENT_PAPER,
  FORECAST_LABEL,
  NO_TOPICS_TO_REVISE,
  buildLines,
  forecast,
  levelLabel,
  lineStrengths,
  lineSummary,
  samePaper,
  topicScores,
  topicsToRevise,
  type ProgressLine,
  type ProgressPoint,
  type TopicScore,
} from "@stem/shared";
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
  londonDate,
  londonDay,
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
import { signature, type Note } from "@/lib/notes";
import { CHART_PADDING, chartGeometry } from "@/lib/progress-chart";
import { examLabel, pointMeta, seriesName, type Child, type ProgressData, type SeriesRef } from "@/lib/progress-data";
import { STATUS_TEXT, figure, rankText, totalText, type ResultStatus } from "@/lib/results-family";

const DOCUMENT_NAME = "Progress report";
/** The words of the family pages (FamilyResults' NO_RESULTS, ProgressCards' estimate and limit notes). */
const NO_RESULTS = "No results yet.";
const ESTIMATE = " (estimate)";
const RESULT_LIMIT_NOTE = "Only the latest 500 results are shown.";
/** What a note says in place of its text when none of it can be drawn (only emoji, or a script the fonts do not have). */
export const UNREADABLE_NOTE = "This note can only be read on the website.";
const NEW: Pill = { text: "New", tone: "green" };
const EDITED: Pill = { text: "edited", tone: "neutral" };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const lineName = (line: ProgressLine) => `${levelLabel(line.level)} ${line.subject}`;
const statusText = (p: ProgressPoint) => STATUS_TEXT[p.status as ResultStatus] ?? p.status;
const percentText = (p: ProgressPoint) => (p.percentage === null ? "–" : `${figure(p.percentage)}%`);
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" });
/** A day in running text: London's, never split over two lines. */
const day = (iso: string) => unbreakable(londonDate(iso));

/** The series that finished most recently, of those the child's results are in: its results are the new ones. */
function latestFinished(series: SeriesRef[]): SeriesRef | null {
  return series.reduce<SeriesRef | null>((best, s) => (s.finishedAt !== null && (best === null || s.finishedAt > (best.finishedAt as string)) ? s : best), null);
}

/** "from 5 Dec 2025 to 24 Nov 2026", or "on 5 Dec 2025" for one day. */
function dateRange(points: ProgressPoint[]): string {
  const days = points.map((p) => p.startsAt).sort();
  const first = day(days[0]);
  const last = day(days[days.length - 1]);
  return first === last ? `on ${first}` : `from ${first} to ${last}`;
}

const blocksHeight = (blocks: Block[]) => blocks.reduce((sum, b) => sum + b.height, 0);
/** A letter or a digit: text with none, once cleaned, has nothing left to read. */
const READABLE = new RegExp("[\\p{L}\\p{N}]", "u");

// ---------------------------------------------------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------------------------------------------------

const ARROW_GAP = 5;
const ARROW_LENGTH = 9;

/**
 * A trend such as lineSummary's "Grade 5 → 6 → 7", with each arrow drawn as a small muted line (neither the brand font nor
 * Helvetica has an arrow), wrapped to `width` between steps.
 */
function trendBlocks(w: DocumentWriter, summary: string, width: number, size: number): Block[] {
  const steps = summary.split("→").map((s) => w.fonts.clean(s.trim()));
  const font = w.fonts.bold;
  const lead = 2 * ARROW_GAP + ARROW_LENGTH;
  // Each step after the first has an arrow before it; a step that wraps takes its arrow to the start of the new row. A row
  // keeps the font's overhang clear of the edge, as wrapped text does.
  const rows: { text: string; x: number; arrow: boolean }[][] = [[]];
  let x = 0;
  steps.forEach((text, i) => {
    const before = i === 0 ? 0 : lead;
    const textWidth = font.widthOfTextAtSize(text, size);
    if (rows[rows.length - 1].length > 0 && x + before + textWidth > width - font.overhang * size) {
      rows.push([]);
      x = 0;
    }
    rows[rows.length - 1].push({ text, x: x + before, arrow: i > 0 });
    x += before + textWidth;
  });
  const height = lineHeight(size);
  return rows.map((row) => ({
    height,
    draw: (page, left, top) => {
      const y = w.baseline(top, height, size);
      for (const step of row) {
        // Each arrow at the middle of the figures, which stand as tall as capitals.
        if (step.arrow) drawArrow(page, left + step.x - ARROW_GAP - ARROW_LENGTH, y + (w.fonts.capHeight / 2) * size);
        font.draw(page, step.text, { x: left + step.x, y, size, color: COLOR.ink });
      }
    },
  }));
}

function drawArrow(page: PDFPage, x: number, y: number): void {
  const end = x + ARROW_LENGTH;
  const stroke = { thickness: 1, color: COLOR.muted };
  page.drawLine({ start: { x, y }, end: { x: end, y }, ...stroke });
  page.drawLine({ start: { x: end - 3, y: y + 2.6 }, end: { x: end, y }, ...stroke });
  page.drawLine({ start: { x: end - 3, y: y - 2.6 }, end: { x: end, y }, ...stroke });
}

/** One topic of a line's strengths: its name, a bar in the performance colour, its percentage and the band's word. */
function topicRow(w: DocumentWriter, score: TopicScore, width: number): Block {
  const barWidth = 120;
  const figureWidth = 42;
  const wordWidth = 62;
  const nameWidth = width - barWidth - figureWidth - wordWidth - 3 * 12;
  const name = w.text(score.name, nameWidth, { color: COLOR.ink });
  const band = performanceOf(score.percent);
  const first = lineHeight(SIZE.body);
  const pad = 5;
  const height = name.reduce((sum, b) => sum + b.height, 0) + 2 * pad;
  return {
    height,
    draw: (page, left, top) => {
      let y = top - pad;
      for (const b of name) {
        b.draw(page, left, y);
        y -= b.height;
      }
      const middle = top - pad - first / 2;
      const barLeft = left + nameWidth + 12;
      drawRoundedRect(page, barLeft, middle + 3, barWidth, 6, 3, { fill: COLOR.barTrack });
      const filled = Math.max(6, (barWidth * Math.min(100, Math.max(0, score.percent))) / 100);
      drawRoundedRect(page, barLeft, middle + 3, filled, 6, 3, { fill: band.solid });
      const text = `${figure(score.percent)}%`;
      const figureRight = barLeft + barWidth + 12 + figureWidth;
      const textY = w.baseline(top - pad, first, SIZE.body);
      w.fonts.bold.draw(page, text, { x: figureRight - w.measure(text, { bold: true }), y: textY, size: SIZE.body, color: COLOR.ink });
      w.fonts.bold.draw(page, band.word, { x: figureRight + 12, y: w.baseline(top - pad, first, SIZE.caption), size: SIZE.caption, color: band.deep });
    },
  };
}

/** One of the "Topics to revise": its name, and its marks and percentage on the paper, as the result page gives them. These
 * are all under 80%, but some can be strong by the bands, so they take no colour. */
function reviseRow(w: DocumentWriter, score: TopicScore, width: number): Block {
  const figureWidth = 170;
  const pad = 5;
  const row = sideBySide(
    [
      { width: width - figureWidth - 12, blocks: w.text(score.name, width - figureWidth - 12, { color: COLOR.ink }) },
      {
        width: figureWidth,
        blocks: w.text(`${figure(score.gained)} out of ${figure(score.available)} marks (${figure(score.percent)}%)`, figureWidth, { align: "right" }),
      },
    ],
    12,
  );
  return { height: row.height + 2 * pad, draw: (page, left, top) => row.draw(page, left, top - pad) };
}

// ---------------------------------------------------------------------------------------------------------------------
// The chart
// ---------------------------------------------------------------------------------------------------------------------

const CHART_HEIGHT = 152;
const FORECAST_COLUMN = 86;
const FORECAST_GAP = 14;

function legendItem(kind: "marks" | "cohort" | "paper" | "forecast", text: string) {
  return { kind, text };
}

/** The key under the chart: a swatch drawn as on the chart, then its words, wrapped to `width`. */
function legendBlocks(w: DocumentWriter, items: ReturnType<typeof legendItem>[], width: number): Block[] {
  const swatch = 18;
  const size = SIZE.caption;
  const rows: { item: ReturnType<typeof legendItem>; x: number }[][] = [[]];
  let x = 0;
  for (const item of items) {
    const itemWidth = swatch + 6 + w.measure(item.text, { size });
    if (x > 0 && x + itemWidth > width) {
      rows.push([]);
      x = 0;
    }
    rows[rows.length - 1].push({ item, x });
    x += itemWidth + 16;
  }
  const height = lineHeight(size) + 2;
  return rows.map((row) => ({
    height,
    draw: (page, left, top) => {
      const middle = top - height / 2;
      for (const { item, x: at } of row) {
        const sx = left + at;
        if (item.kind === "marks") {
          page.drawLine({ start: { x: sx, y: middle }, end: { x: sx + swatch, y: middle }, thickness: 2, color: COLOR.primary });
          page.drawCircle({ x: sx + swatch / 2, y: middle, size: 3, color: COLOR.primary });
        } else if (item.kind === "cohort") {
          page.drawLine({ start: { x: sx + 1, y: middle }, end: { x: sx + swatch, y: middle }, thickness: 1.5, color: COLOR.muted, dashArray: [0.01, 3.2], lineCap: LineCapStyle.Round });
        } else if (item.kind === "paper") {
          diamond(page, sx + swatch / 2, middle, 3.6, COLOR.primary);
        } else {
          drawRoundedRect(page, sx + 1, middle + 4.5, swatch - 2, 9, 3, { fill: COLOR.orangeTint, border: COLOR.orange, dash: [2, 1.6] });
        }
        w.fonts.regular.draw(page, item.text, { x: sx + swatch + 6, y: w.baseline(top, height, size), size, color: COLOR.muted });
      }
    },
  }));
}

function diamond(page: PDFPage, x: number, y: number, r: number, color: RGB, ring?: number): void {
  if (ring) page.drawSvgPath(`M 0 ${-r - ring} L ${r + ring} 0 L 0 ${r + ring} L ${-r - ring} 0 Z`, { x, y, color: COLOR.white });
  page.drawSvgPath(`M 0 ${-r} L ${r} 0 L 0 ${r} L ${-r} 0 Z`, { x, y, color });
}

/** Shows every `step`-th label, counting back from the last so the newest is always labelled, so labels never collide. */
function labelStep(count: number, spacing: number, labelWidth: number): number {
  return count < 2 ? 1 : Math.max(1, Math.ceil((labelWidth + 6) / spacing));
}

/**
 * The line's chart in a card: percentage on the upright scale (0 to 100, Hairline gridlines, muted axis), the marks as a
 * solid Logo Blue line through filled points (a diamond for a paper with no grade boundaries), each labelled with its
 * grade or percentage, the exam's published average as a dotted muted line, and, when there is a forecast, a dashed
 * orange column after the last point holding it. The forecast is a grade range, which has no percentage, so it is not
 * put on the scale. Positions come from lib/progress-chart, as the page's chart.
 */
function chartCard(w: DocumentWriter, line: ProgressLine, estimate: ReturnType<typeof forecast>): void {
  const inner = w.cardInnerWidth();
  const plotWidth = inner - (estimate ? FORECAST_COLUMN + FORECAST_GAP : 0);
  const g = chartGeometry(line.points, plotWidth, CHART_HEIGHT);
  const plotted = line.points.filter((p) => p.percentage !== null);
  const fonts = w.fonts;
  const size = SIZE.caption;
  const gridLeft = CHART_PADDING.left;
  const gridRight = plotWidth - CHART_PADDING.right;
  const scaleY = (percent: number) => CHART_HEIGHT - CHART_PADDING.bottom - (percent / 100) * (CHART_HEIGHT - CHART_PADDING.bottom - CHART_PADDING.top);
  const spacing = g.dots.length > 1 ? g.dots[1].x - g.dots[0].x : Infinity;
  const dateStep = labelStep(g.dots.length, spacing, w.measure("30 Sept", { size }));
  const valueStep = labelStep(g.dots.length, spacing, Math.max(0, ...g.dots.map((d) => w.measure(fonts.clean(d.label), { size, bold: true }))));

  const chart: Block = {
    height: CHART_HEIGHT,
    draw: (page, left, top) => {
      const X = (x: number) => left + x;
      const Y = (y: number) => top - y;
      for (const tick of g.yTicks) {
        const y = Y(scaleY(tick));
        page.drawLine({ start: { x: X(gridLeft), y }, end: { x: X(gridRight), y }, thickness: tick === 0 ? 0.9 : 0.6, color: COLOR.border });
        const label = `${tick}%`;
        fonts.regular.draw(page, label, { x: X(gridLeft - 6) - fonts.regular.widthOfTextAtSize(label, size), y: w.baseline(y, 0, size), size, color: COLOR.muted });
      }
      if (g.cohort.length > 1) {
        const path = g.cohort.map((c, i) => `${i ? "L" : "M"} ${c.x} ${c.y}`).join(" ");
        page.drawSvgPath(path, { x: left, y: top, borderColor: COLOR.muted, borderWidth: 1.5, borderDashArray: [0.01, 3.4], borderLineCap: LineCapStyle.Round });
      } else if (g.cohort.length === 1) {
        page.drawCircle({ x: X(g.cohort[0].x), y: Y(g.cohort[0].y), size: 1.8, color: COLOR.muted });
      }
      if (g.dots.length > 1) {
        const path = g.dots.map((d, i) => `${i ? "L" : "M"} ${d.x} ${d.y}`).join(" ");
        // Round joins, so the line turns smoothly at each point.
        page.pushOperators(pushGraphicsState(), setLineJoin(LineJoinStyle.Round));
        page.drawSvgPath(path, { x: left, y: top, borderColor: COLOR.primary, borderWidth: 2, borderLineCap: LineCapStyle.Round });
        page.pushOperators(popGraphicsState());
      }
      g.dots.forEach((d, i) => {
        const x = X(d.x);
        const y = Y(d.y);
        if (d.differentPaper) {
          diamond(page, x, y, 4.2, COLOR.primary, 1.4);
        } else {
          page.drawCircle({ x, y, size: 4.8, color: COLOR.white });
          page.drawCircle({ x, y, size: 3.6, color: COLOR.primary });
        }
        const shown = (g.dots.length - 1 - i) % valueStep === 0;
        if (shown) {
          // Centred over its point, but kept between the axis numbers and the end of the plot, so a label never touches an
          // axis number and a long grade name never reaches the forecast or the edge.
          const label = fonts.clean(d.label);
          const width = fonts.bold.widthOfTextAtSize(label, size);
          const at = Math.min(Math.max(x - width / 2, X(gridLeft - 2)), left + plotWidth - width);
          fonts.bold.draw(page, label, { x: at, y: y + 8, size, color: COLOR.ink });
        }
        if ((g.dots.length - 1 - i) % dateStep === 0) {
          const date = shortDate(plotted[i].startsAt);
          fonts.regular.draw(page, date, { x: x - fonts.regular.widthOfTextAtSize(date, size) / 2, y: Y(CHART_HEIGHT - 8), size, color: COLOR.muted });
        }
      });
      if (estimate) {
        const columnLeft = X(plotWidth + FORECAST_GAP);
        const columnTop = Y(scaleY(100)) + 6;
        const columnHeight = columnTop - Y(scaleY(0));
        drawRoundedRect(page, columnLeft, columnTop, FORECAST_COLUMN, columnHeight, 8, { fill: COLOR.orangeTint, border: COLOR.orange, borderWidth: 1, dash: [3, 2.5] });
        const words = w.text(estimate.text, FORECAST_COLUMN - 12, { bold: true, color: COLOR.orangeDeep, align: "center" });
        const wordsHeight = words.reduce((sum, b) => sum + b.height, 0);
        let y = columnTop - (columnHeight - wordsHeight) / 2;
        for (const b of words) {
          b.draw(page, columnLeft + 6, y);
          y -= b.height;
        }
        const caption = "Forecast";
        fonts.regular.draw(page, caption, {
          x: columnLeft + (FORECAST_COLUMN - fonts.regular.widthOfTextAtSize(caption, size)) / 2,
          y: Y(CHART_HEIGHT - 8),
          size,
          color: COLOR.orangeDeep,
        });
      }
    },
  };

  const items = [legendItem("marks", "Marks (percentage)")];
  if (g.cohort.length > 0) items.push(legendItem("cohort", "Average of everyone who sat"));
  if (g.dots.some((d) => d.differentPaper)) items.push(legendItem("paper", "Different paper (no grades)"));
  if (estimate) items.push(legendItem("forecast", "Forecast (estimate)"));
  w.card([chart, spacer(6), ...legendBlocks(w, items, inner)], { keepTogether: true });
}

// ---------------------------------------------------------------------------------------------------------------------
// Tables of results
// ---------------------------------------------------------------------------------------------------------------------

const FIGURE_COLUMN = 78;
const GRADE_COLUMN = 92;

/** What the exam's published figures say beside a result, as the line page: the raw marks when the same paper is on the
 * line more than once, the average and middle half of everyone who sat (or too few to compare), and the rank. */
function comparison(point: ProgressPoint, line: ProgressLine | null): string {
  const twin = line !== null && line.points.some((o) => o !== point && samePaper(point, o));
  const c = point.cohort;
  const sentence = (s: string) => (s.endsWith(".") ? s : `${s}.`);
  return [
    twin && point.total !== null ? `${totalText(point.total, point.maxTotal)} marks.` : null,
    c ? `Everyone who sat (${c.present}): average ${figure(c.average)}, middle half ${figure(c.lowerQuartile)} to ${figure(c.upperQuartile)}.` : null,
    point.rank !== null || !c ? sentence(rankText(point.rank, point.rankCohort, point.sitting)) : null,
  ]
    .filter((s): s is string => s !== null)
    .join(" ");
}

/**
 * Results in a table: the exam (with "New" when it is a result of the series that finished last), the series, date and
 * where it was sat, and for a result with marks its published comparison; then the percentage and the grade ("different
 * paper" when the exam had no grade boundaries). A result without marks shows its status. `line` names each result's
 * line under it when the table mixes lines (the summary's).
 */
function resultsTable(w: DocumentWriter, data: ProgressData, points: ProgressPoint[], fresh: SeriesRef | null, line: ProgressLine | null): PreparedTable {
  const lines = line ? [line] : buildLines(data.points).lines;
  const lineOf = (p: ProgressPoint) => lines.find((l) => l.subjectId === p.subjectId && l.level === p.level) ?? null;
  const statusOnly = points.every((p) => p.status !== "present");
  const rows: TableCell[][] = points.map((p) => {
    const present = p.status === "present";
    const where = pointMeta(seriesName(data.series, p.seriesId), day(p.startsAt), SITTING_MODE_LABEL[p.sitting]);
    const own = lineOf(p);
    const meta = line === null && own ? `${lineName(own)} · ${where}` : line === null && p.level === null ? `${p.subject} · ${where}` : where;
    const first: TableCell = [
      { text: examLabel(p.examTitle, p.paper), style: { bold: true, color: COLOR.ink, ...(fresh && p.seriesId === fresh.id ? { pill: NEW } : {}) } },
      { text: meta, style: { size: SIZE.caption, color: COLOR.muted } },
    ];
    if (present) first.push({ text: comparison(p, own), style: { size: SIZE.caption } });
    const figureCell: TableCell = [{ text: present ? percentText(p) : statusText(p), style: { bold: true, color: COLOR.ink } }];
    if (statusOnly) return [first, figureCell];
    const gradeCell: TableCell = !present
      ? []
      : p.grade !== null
        ? [{ text: p.grade, style: { bold: true, color: COLOR.ink } }]
        : [{ text: p.grades === null ? DIFFERENT_PAPER : "No grade", style: { color: COLOR.muted } }];
    return [first, figureCell, gradeCell];
  });
  return w.prepareTable(
    statusOnly
      ? [
          { header: "Result", width: CONTENT.width - GRADE_COLUMN },
          { header: "Status", width: GRADE_COLUMN, align: "right" },
        ]
      : [
          { header: "Result", width: CONTENT.width - FIGURE_COLUMN - GRADE_COLUMN },
          { header: "Percentage", width: FIGURE_COLUMN, align: "right" },
          { header: "Grade", width: GRADE_COLUMN, align: "right" },
        ],
    rows,
  );
}

/** A section heading, an optional intro line, then a prepared table: the heading stays with the intro, the table's header
 * row and its first row. */
function tableSection(w: DocumentWriter, title: string, table: PreparedTable, intro?: string): void {
  const lead = intro ? w.text(intro, CONTENT.width, { size: SIZE.caption, color: COLOR.muted }) : [];
  const introGap = lead.length > 0 ? 8 : 0;
  w.heading(title, blocksHeight(lead) + introGap + table.lead);
  if (lead.length > 0) {
    w.place(lead);
    w.gap(introGap);
  }
  w.placeTable(table);
}

// ---------------------------------------------------------------------------------------------------------------------
// The summary page
// ---------------------------------------------------------------------------------------------------------------------

/** "Topics to revise" on a line's latest result: the names, lowest first (empty when that paper has no topics). */
function reviseOf(line: ProgressLine, data: ProgressData): { latest: ProgressPoint; scores: TopicScore[]; revise: TopicScore[] } | null {
  const latest = line.points[line.points.length - 1];
  if (!latest) return null;
  const scores = topicScores(latest.questions, data.topics, data.optionGroups);
  return { latest, scores, revise: topicsToRevise(scores) };
}

/** A line's card on the summary: its name, trend and count, its forecast with the label, the topics to revise, and on the
 * right its latest grade (or percentage, or status) and when. A line with one result has no trend to show, only that
 * result, so its figure is given once, on the right. */
function lineCardBlocks(w: DocumentWriter, data: ProgressData, line: ProgressLine): Block[] {
  const inner = w.cardInnerWidth();
  const rightWidth = 128;
  const gap = 18;
  const leftWidth = inner - rightWidth - gap;
  const summary = lineSummary(line);
  const estimate = forecast(line);
  const revise = reviseOf(line, data)?.revise ?? [];
  const all = [...line.points, ...line.others];
  const counted = line.points.length > 0 ? plural(line.points.length, "result") : `${plural(line.others.length, "result")} without marks`;

  const left: Block[] = [
    ...w.text(lineName(line), leftWidth, { size: SIZE.heading, bold: true, color: COLOR.ink }),
    ...(summary && line.points.length > 1 ? trendBlocks(w, summary, leftWidth, SIZE.body) : []),
    ...w.text(`${counted}, ${dateRange(all)}`, leftWidth, { size: SIZE.caption, color: COLOR.muted }),
  ];
  if (estimate) {
    left.push(
      spacer(6),
      ...w.text(`${estimate.text}${ESTIMATE}`, leftWidth, { bold: true, color: COLOR.orangeDeep }),
      ...w.text(FORECAST_LABEL, leftWidth, { size: SIZE.caption, color: COLOR.orangeDeep }),
    );
  }
  if (revise.length > 0) left.push(spacer(6), ...w.text(`Topics to revise: ${revise.map((t) => t.name).join(", ")}`, leftWidth));

  const latest = line.points[line.points.length - 1] ?? line.others[line.others.length - 1];
  const value = latest.status !== "present" ? statusText(latest) : latest.grade !== null ? `Grade ${latest.grade}` : percentText(latest);
  // The figure at title size when it fits on one line (a long grade name steps down a size rather than break): measured
  // against the width bold text wraps to, the column less the font's overhang.
  const size = w.measure(w.fonts.clean(value), { size: SIZE.title, bold: true }) <= rightWidth - w.fonts.bold.overhang * SIZE.title ? SIZE.title : SIZE.heading;
  const right: Block[] = [
    ...w.text("Latest", rightWidth, { size: SIZE.caption, color: COLOR.muted, align: "right" }),
    ...w.text(value, rightWidth, { size, bold: true, color: COLOR.ink, align: "right" }),
    ...w.text(day(latest.startsAt), rightWidth, { size: SIZE.caption, color: COLOR.muted, align: "right" }),
  ];
  return [sideBySide([{ width: leftWidth, blocks: left }, { width: rightWidth, blocks: right }], gap)];
}

function summaryPage(w: DocumentWriter, data: ProgressData, lines: ProgressLine[], singles: ProgressPoint[], fresh: SeriesRef | null, notes: Note[]): void {
  const count = data.points.length;
  w.paragraph(`${plural(count, "published result")}, ${dateRange(data.points)}.`);
  if (data.more) w.paragraph(RESULT_LIMIT_NOTE, { size: SIZE.caption, color: COLOR.muted });

  if (lines.length > 0) {
    const cards = lines.map((line) => lineCardBlocks(w, data, line));
    w.heading("Subjects", w.cardLead(cards[0]));
    for (const card of cards) {
      w.card(card, { keepTogether: true });
      w.gap(SPACE.between);
    }
  }

  const newResults = fresh ? data.points.filter((p) => p.seriesId === fresh.id).sort((a, b) => (a.startsAt < b.startsAt ? -1 : 1)) : [];
  if (fresh && newResults.length > 0) {
    tableSection(w, `New in ${fresh.name}`, resultsTable(w, data, newResults, fresh, null), "Results from the series that finished most recently.");
  }

  if (singles.length > 0) tableSection(w, "Other results", resultsTable(w, data, singles, fresh, null));

  // A note on a subject and level with no results yet has no page of its own.
  const lineKeys = new Set(lines.map((l) => `${l.subjectId}:${l.level}`));
  const stray = notes.filter((n) => !lineKeys.has(`${n.subjectId}:${n.level}`));
  notesSection(w, "Other notes", stray, data, null);
}

// ---------------------------------------------------------------------------------------------------------------------
// A line's page
// ---------------------------------------------------------------------------------------------------------------------

/** A note as a card: the text as written (its line breaks kept), then the signature with "edited" where it was, and the
 * day, plus the result it is about (and, away from its line's page, the subject and level). */
function noteBlocks(w: DocumentWriter, n: Note, data: ProgressData, line: ProgressLine | null): Block[] {
  const inner = w.cardInnerWidth();
  const subject = data.points.find((p) => p.subjectId === n.subjectId)?.subject ?? null;
  const about = n.bookingId ? data.points.find((p) => p.bookingId === n.bookingId) : undefined;
  const when = [day(n.createdAt), line === null ? `${levelLabel(n.level)}${subject ? ` ${subject}` : ""}` : null, about ? `On ${examLabel(about.examTitle, about.paper)}` : null]
    .filter((s): s is string => s !== null)
    .join(" · ");
  const readable = READABLE.test(w.fonts.clean(n.body));
  return [
    ...(readable ? w.text(n.body, inner, { color: COLOR.text }) : w.text(UNREADABLE_NOTE, inner, { color: COLOR.muted })),
    spacer(8),
    ...w.text(signature({ authorName: n.authorName, authorRole: n.authorRole, subject }), inner, {
      size: SIZE.caption,
      bold: true,
      color: COLOR.ink,
      ...(n.edited ? { pill: EDITED } : {}),
    }),
    ...w.text(when, inner, { size: SIZE.caption, color: COLOR.muted }),
  ];
}

/** A heading and a card per note; the heading stays with the whole first note when that note is never split, else with
 * the start of it (its first three lines). */
function notesSection(w: DocumentWriter, title: string, notes: Note[], data: ProgressData, line: ProgressLine | null): void {
  if (notes.length === 0) return;
  const cards = notes.map((n) => noteBlocks(w, n, data, line));
  w.heading(title, w.cardLead(cards[0]));
  for (const blocks of cards) {
    w.card(blocks);
    w.gap(SPACE.between);
  }
}

function linePage(w: DocumentWriter, data: ProgressData, line: ProgressLine, fresh: SeriesRef | null, notes: Note[]): void {
  w.setRunningHead([]);
  w.pageBreak();
  w.setRunningHead([...w.text(`${lineName(line)} (continued)`, CONTENT.width, { size: SIZE.heading, bold: true, color: COLOR.ink }), spacer(14)]);
  const summary = lineSummary(line);
  const estimate = forecast(line);
  // The page opens as its summary card does: the line, its trend, its forecast, how many results and when.
  w.place(w.text(lineName(line), CONTENT.width, { size: SIZE.title, bold: true, color: COLOR.ink }));
  if (summary) {
    w.y -= 2;
    w.place(trendBlocks(w, summary, CONTENT.width, SIZE.heading));
  }
  if (estimate) w.paragraph(`${estimate.text}${ESTIMATE}`, { bold: true, color: COLOR.orangeDeep });
  const all = [...line.points, ...line.others];
  w.paragraph(`${plural(all.length, "result")}, ${dateRange(all)}.`, { size: SIZE.caption, color: COLOR.muted });

  if (line.points.length > 0) {
    w.gap(14);
    chartCard(w, line, estimate);
    w.gap(6);
    w.paragraph(CHART_NOTE, { size: SIZE.caption, color: COLOR.muted });
    if (estimate) w.paragraph(FORECAST_LABEL, { size: SIZE.caption, color: COLOR.orangeDeep });
    tableSection(w, "Results", resultsTable(w, data, line.points, fresh, line));
  }

  if (line.others.length > 0) tableSection(w, "Other results", resultsTable(w, data, line.others, fresh, line));

  const { strongest, weakest } = lineStrengths(line, data.topics, data.optionGroups);
  if (strongest.length > 0 || weakest.length > 0) {
    const inner = w.cardInnerWidth();
    const label = (text: string) => w.text(text, inner, { size: SIZE.caption, bold: true, color: COLOR.muted });
    // With three topics or fewer every one is among the strongest and none is left for the weakest: they are then simply
    // the line's topics, best first, rather than "Strongest" over a topic that is still to work on.
    const blocks: Block[] =
      weakest.length === 0
        ? strongest.map((t) => topicRow(w, t, inner))
        : [...label("Strongest"), ...strongest.map((t) => topicRow(w, t, inner)), spacer(8), ...label("Weakest"), ...weakest.map((t) => topicRow(w, t, inner))];
    w.heading("Topics", w.cardLead(blocks));
    w.card(blocks);
  }

  const revise = reviseOf(line, data);
  if (revise && revise.scores.length > 0) {
    const inner = w.cardInnerWidth();
    const from = w.text(`From the latest result: ${examLabel(revise.latest.examTitle, revise.latest.paper)}, ${day(revise.latest.startsAt)}.`, CONTENT.width, {
      size: SIZE.caption,
      color: COLOR.muted,
    });
    const none = revise.revise.length === 0;
    const blocks = none ? w.text(NO_TOPICS_TO_REVISE, inner) : revise.revise.map((t) => reviseRow(w, t, inner));
    w.heading("Topics to revise", blocksHeight(from) + 6 + w.cardLead(blocks));
    w.place(from);
    w.gap(6);
    w.card(blocks, none ? { fill: COLOR.soft, border: null } : {});
  }

  notesSection(
    w,
    "Notes",
    notes.filter((n) => n.subjectId === line.subjectId && n.level === line.level),
    data,
    line,
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The report and its file name
// ---------------------------------------------------------------------------------------------------------------------

/** Builds the progress report for one child from their ProgressData. `now` is when it is made (the footer's day). */
export async function buildProgressReport(input: { data: ProgressData; now: Date }): Promise<Uint8Array> {
  const { data, now } = input;
  const child = data.student;
  const w = await DocumentWriter.create(child.firstName.trim() ? `${DOCUMENT_NAME}: ${child.firstName.trim()}` : DOCUMENT_NAME);
  const lines: { text: string; style?: TextStyle }[] = [];
  if (w.fonts.clean(child.firstName).trim()) lines.push({ text: child.firstName, style: { size: SIZE.heading, bold: true, color: COLOR.ink } });
  if (child.indexNumber) lines.push({ text: `Index number ${child.indexNumber}`, style: { color: COLOR.text } });
  drawDocumentHeader(w, { logo: await embedLogo(w.doc), title: DOCUMENT_NAME, lines });

  const notes = data.notes.filter((n) => n.withdrawn !== true && n.hidden !== true);
  if (data.points.length === 0) {
    w.card(w.text(NO_RESULTS, w.cardInnerWidth()), { fill: COLOR.soft, border: null });
  } else {
    const { lines: progressLines, singles } = buildLines(data.points);
    const fresh = latestFinished(data.series);
    summaryPage(w, data, progressLines, singles, fresh, notes);
    for (const line of progressLines) linePage(w, data, line, fresh, notes);
  }
  drawFooters(w, { documentName: DOCUMENT_NAME, madeAt: now });
  return w.doc.save();
}

const FOLD: Record<string, string> = { Ł: "L", ł: "l", Ø: "O", ø: "o", Đ: "D", đ: "d", Þ: "Th", þ: "th", ß: "ss", Æ: "AE", æ: "ae", Œ: "OE", œ: "oe", ı: "i" };

/** Letters and digits only: accents dropped, a few letters folded by hand, anything else a single dash. */
function filePart(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[ŁłØøĐđÞþßÆæŒœı]/g, (c) => FOLD[c])
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** "progress-report-{first name}-{index number}-{yyyy-mm-dd}.pdf", safe to save anywhere: the day is London's, the name
 * is cut to 40 characters, and a name with nothing left in plain letters becomes "child". */
export function progressReportFileName(child: Pick<Child, "firstName" | "indexNumber">, now: Date): string {
  const name = filePart(child.firstName).slice(0, 40).replace(/-+$/, "") || "child";
  const index = child.indexNumber ? filePart(child.indexNumber) : "";
  return `${["progress-report", name, index, londonDay(now)].filter(Boolean).join("-")}.pdf`;
}
