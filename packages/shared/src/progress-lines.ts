import { EXAM_LEVELS, type ExamLevel } from "./levels";

/**
 * The maths behind the family and staff progress pages and the progress report PDF: topic scores, "Topics to revise",
 * progress lines, strongest and weakest topics, "same paper" and the forecast. Plain types, no database: the pages
 * parse what the database returns into these types and call these functions. Nothing here is worked out twice.
 */

export type ProgressQuestion = {
  questionId: string;
  parentId: string | null;
  position: number;
  /** Null on a question with parts: its parts carry the marks. */
  maxMark: number | null;
  optionGroupId: string | null;
  /** The published mark; null when none was given. */
  mark: number | null;
  /** "No response": counts as 0 whatever `mark` says. */
  notAttempted: boolean;
  topicIds: string[];
};

export type ProgressPoint = {
  bookingId: string;
  examId: string;
  examTitle: string;
  paper: string;
  subjectId: number;
  subject: string;
  level: ExamLevel | null;
  seriesId: string | null;
  startsAt: string;
  sitting: "centre" | "home";
  /** The result status as published: present, absent, withdrawn, incomplete or disqualified. */
  status: string;
  total: number | null;
  maxTotal: number;
  percentage: number | null;
  grade: string | null;
  /** The exam's grade names, best first. Null when the exam had no grade boundaries. */
  grades: string[] | null;
  rank: number | null;
  rankCohort: number | null;
  cohort: { present: number; average: number; lowerQuartile: number; upperQuartile: number } | null;
  publishedAt: string;
  version: number;
  remarked: boolean;
  questions: ProgressQuestion[];
};

export type Topic = {
  id: string;
  name: string;
  subjectId: number;
  level: ExamLevel;
  position: number;
  retired: boolean;
};

export type OptionGroup = { id: string; choose: number };

export type TopicScore = {
  topicId: string;
  name: string;
  gained: number;
  available: number;
  questions: number;
  percent: number;
};

export type ProgressLine = {
  subjectId: number;
  subject: string;
  level: ExamLevel;
  points: ProgressPoint[];
  others: ProgressPoint[];
};

export const FORECAST_LABEL = "An estimate from mock results, not a prediction of the real exam";
export const CHART_NOTE = "Papers differ in difficulty. Grades allow for that; percentages do not.";
export const DIFFERENT_PAPER = "different paper";
export const NO_TOPICS_TO_REVISE = "No topics to revise on this paper.";
export const REVISE_MIN_AVAILABLE = 3;
export const REVISE_MAX_PERCENT = 80;
export const REVISE_COUNT = 3;
export const FORECAST_POINTS = 3;

const STATUS_PRESENT = "present";
const SUMMARY_POINTS = 3;
const STRENGTH_COUNT = 3;
const ARROW = " → ";

/** `value` as a percentage of `of`, to `places` decimal places, half up, immune to binary floating error. */
function percentOf(value: number, of: number, places: number): number {
  const scale = 10 ** places;
  return Math.floor((value / of) * 100 * scale + 0.5 + 1e-7) / scale;
}

function markOf(question: ProgressQuestion): number {
  return question.notAttempted || question.mark === null ? 0 : question.mark;
}

function childrenOf(questions: ProgressQuestion[]): Map<string | null, ProgressQuestion[]> {
  const byParent = new Map<string | null, ProgressQuestion[]>();
  for (const question of questions) {
    const list = byParent.get(question.parentId) ?? [];
    list.push(question);
    byParent.set(question.parentId, list);
  }
  return byParent;
}

/** The leaves under (and including) a question: those with no children. */
function leavesUnder(question: ProgressQuestion, byParent: Map<string | null, ProgressQuestion[]>): ProgressQuestion[] {
  const kids = byParent.get(question.questionId);
  if (!kids || kids.length === 0) return [question];
  return kids.flatMap((kid) => leavesUnder(kid, byParent));
}

/**
 * The leaf questions that count. As `script_final_total`: in each option group the best `choose` top-level questions
 * by mark count (a top-level question's mark is the sum of its leaves, a "No response" is 0), ties to the earlier
 * question; the rest count for nothing. Top-level questions with no group always count, and parts count with their
 * top-level question.
 */
export function countedQuestions(questions: ProgressQuestion[], optionGroups: OptionGroup[]): Set<string> {
  const byParent = childrenOf(questions);
  const tops = (byParent.get(null) ?? []).map((top) => {
    const leaves = leavesUnder(top, byParent);
    return { top, leaves, total: leaves.reduce((sum, leaf) => sum + markOf(leaf), 0) };
  });
  const choose = new Map(optionGroups.map((g) => [g.id, g.choose]));
  const dropped = new Set<string>();
  const groups = new Map<string, typeof tops>();
  for (const entry of tops) {
    const id = entry.top.optionGroupId;
    if (id === null || !choose.has(id)) continue;
    groups.set(id, [...(groups.get(id) ?? []), entry]);
  }
  for (const [id, members] of groups) {
    const ranked = [...members].sort((a, b) => b.total - a.total || a.top.position - b.top.position);
    for (const loser of ranked.slice(choose.get(id) ?? 0)) dropped.add(loser.top.questionId);
  }
  const counted = new Set<string>();
  for (const entry of tops) {
    if (dropped.has(entry.top.questionId)) continue;
    for (const leaf of entry.leaves) counted.add(leaf.questionId);
  }
  return counted;
}

type Tally = { gained: number; available: number; questions: number };

/** Gained, available and question count per topic id, from the counted, tagged leaves of one paper. */
function tallyTopics(questions: ProgressQuestion[], optionGroups: OptionGroup[], known: Set<string>): Map<string, Tally> {
  const counted = countedQuestions(questions, optionGroups);
  const tally = new Map<string, Tally>();
  for (const question of questions) {
    if (!counted.has(question.questionId)) continue;
    for (const topicId of new Set(question.topicIds)) {
      if (!known.has(topicId)) continue;
      const t = tally.get(topicId) ?? { gained: 0, available: 0, questions: 0 };
      t.gained += markOf(question);
      t.available += question.maxMark ?? 0;
      t.questions += 1;
      tally.set(topicId, t);
    }
  }
  return tally;
}

function toScores(tally: Map<string, Tally>, topics: Topic[]): TopicScore[] {
  return [...topics]
    .sort((a, b) => a.position - b.position)
    .flatMap((topic) => {
      const t = tally.get(topic.id);
      if (!t || t.available <= 0) return [];
      return [
        {
          topicId: topic.id,
          name: topic.name,
          gained: t.gained,
          available: t.available,
          questions: t.questions,
          percent: percentOf(t.gained, t.available, 1),
        },
      ];
    });
}

/**
 * One paper's score per topic, in topic order. Topics with nothing counted are left out, so a paper with no
 * topic tags gives an empty list (the page then hides the section).
 */
export function topicScores(questions: ProgressQuestion[], topics: Topic[], optionGroups: OptionGroup[]): TopicScore[] {
  return toScores(tallyTopics(questions, optionGroups, new Set(topics.map((t) => t.id))), topics);
}

/**
 * Up to three topics to revise: at least 3 marks available, under 80%, lowest first, ties to more marks available,
 * then topic order (the order `topicScores` returns; the sort is stable).
 */
export function topicsToRevise(scores: TopicScore[]): TopicScore[] {
  return scores
    .filter((s) => s.available >= REVISE_MIN_AVAILABLE && s.percent < REVISE_MAX_PERCENT)
    .sort((a, b) => a.percent - b.percent || b.available - a.available)
    .slice(0, REVISE_COUNT);
}

/** Strongest and weakest topics across a line's points (not `others`), three of each; no topic in both. */
export function lineStrengths(
  line: ProgressLine,
  topics: Topic[],
  optionGroups: OptionGroup[],
): { strongest: TopicScore[]; weakest: TopicScore[] } {
  const known = new Set(topics.map((t) => t.id));
  const total = new Map<string, Tally>();
  for (const point of line.points) {
    for (const [id, t] of tallyTopics(point.questions, optionGroups, known)) {
      const sum = total.get(id) ?? { gained: 0, available: 0, questions: 0 };
      sum.gained += t.gained;
      sum.available += t.available;
      sum.questions += t.questions;
      total.set(id, sum);
    }
  }
  const scores = toScores(total, topics); // topic order, so a stable sort breaks the last tie by position
  const strongest = [...scores]
    .sort((a, b) => b.percent - a.percent || b.available - a.available)
    .slice(0, STRENGTH_COUNT);
  const chosen = new Set(strongest.map((s) => s.topicId));
  const weakest = [...scores]
    .filter((s) => !chosen.has(s.topicId))
    .sort((a, b) => a.percent - b.percent || b.available - a.available)
    .slice(0, STRENGTH_COUNT);
  return { strongest, weakest };
}

function byDate(a: ProgressPoint, b: ProgressPoint): number {
  if (a.startsAt !== b.startsAt) return a.startsAt < b.startsAt ? -1 : 1;
  return a.bookingId < b.bookingId ? -1 : a.bookingId > b.bookingId ? 1 : 0;
}

/**
 * Lines of present points for the same subject and level, oldest first; other statuses go under the line. A point
 * with no level is a single result. A line needs at least one present point.
 */
export function buildLines(points: ProgressPoint[]): { lines: ProgressLine[]; singles: ProgressPoint[] } {
  const singles = points.filter((p) => p.level === null).sort(byDate);
  const lines = new Map<string, ProgressLine>();
  for (const point of [...points].sort(byDate)) {
    if (point.level === null) continue;
    const key = `${point.subjectId}:${point.level}`;
    let line = lines.get(key);
    if (!line) {
      line = { subjectId: point.subjectId, subject: point.subject, level: point.level, points: [], others: [] };
      lines.set(key, line);
    }
    (point.status === STATUS_PRESENT ? line.points : line.others).push(point);
  }
  const levelOrder = (level: ExamLevel) => EXAM_LEVELS.findIndex((l) => l.value === level);
  return {
    lines: [...lines.values()]
      .filter((line) => line.points.length > 0)
      .sort((a, b) => a.subject.localeCompare(b.subject) || levelOrder(a.level) - levelOrder(b.level)),
    singles,
  };
}

/** Raw marks compare only between sittings of the same paper: subject, level, paper name and maximum mark. */
export function samePaper(a: ProgressPoint, b: ProgressPoint): boolean {
  return (
    a.subjectId === b.subjectId &&
    a.level === b.level &&
    a.paper.trim().toLowerCase() === b.paper.trim().toLowerCase() &&
    a.maxTotal === b.maxTotal
  );
}

/** An exam with no grade boundaries is marked "different paper". */
export function isDifferentPaper(point: ProgressPoint): boolean {
  return point.grades === null;
}

/**
 * The forecast: from the last three graded points of a line, all graded on the same grade names, the lowest to the
 * highest of their grades. "U" ranks below the lowest listed grade. Null otherwise.
 */
export function forecast(line: ProgressLine): { low: string; high: string; text: string } | null {
  const graded = line.points.filter((p) => p.grade !== null && p.grades !== null);
  if (graded.length < FORECAST_POINTS) return null;
  const last = graded.slice(-FORECAST_POINTS);
  const names = last[0].grades as string[];
  if (!last.every((p) => (p.grades as string[]).length === names.length && (p.grades as string[]).every((g, i) => g === names[i]))) {
    return null;
  }
  // Best first in the list, so a bigger index is a lower grade; anything not listed (U) is below them all.
  const depth = (grade: string) => {
    const i = names.indexOf(grade);
    return i === -1 ? names.length : i;
  };
  const ordered = last.map((p) => p.grade as string).sort((a, b) => depth(a) - depth(b));
  const high = ordered[0];
  const low = ordered[ordered.length - 1];
  return { low, high, text: low === high ? `Likely ${low}` : `Likely ${low} to ${high}` };
}

/** "Grade 5 → 6 → 6" when each of the last three points has a grade, else "62% → 71%". */
export function lineSummary(line: ProgressLine): string {
  const last = line.points.slice(-SUMMARY_POINTS);
  const grades = last.map((p) => p.grade);
  if (last.length > 0 && grades.every((g): g is string => g !== null)) return `Grade ${grades.join(ARROW)}`;
  return last
    .filter((p) => p.percentage !== null)
    .map((p) => `${percentOf(p.percentage as number, 100, 0)}%`)
    .join(ARROW);
}
