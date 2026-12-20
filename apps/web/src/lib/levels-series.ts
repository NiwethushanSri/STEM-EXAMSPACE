import { isUuid } from "@/lib/uuid";

/** What a progress action sends back; the progress actions never throw for expected failures. */
export type ProgressResult = { ok: true; message: string } | { ok: false; message: string };

/** A series of exams (for example "Summer mocks 2027"), as the pages hold it. */
export type SeriesOption = { id: string; name: string; finished: boolean; exams: number };

export const SERIES_NAME_MIN = 3;
export const SERIES_NAME_MAX = 80;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** exam_series_list's answer as the pages hold it; null for anything but the shape the database sends. */
export function parseSeriesList(raw: unknown): { series: SeriesOption[]; more: boolean } | null {
  if (!isRecord(raw) || raw.ok !== true || !Array.isArray(raw.series) || typeof raw.more !== "boolean") return null;
  const series: SeriesOption[] = [];
  for (const row of raw.series) {
    if (!isRecord(row)) return null;
    const { id, name, finished_at: finishedAt, exams } = row;
    if (typeof id !== "string" || !isUuid(id) || typeof name !== "string") return null;
    if (typeof exams !== "number" || !Number.isInteger(exams) || exams < 0) return null;
    if (finishedAt !== null && typeof finishedAt !== "string") return null;
    series.push({ id, name, finished: finishedAt !== null, exams });
  }
  return { series, more: raw.more };
}

/** Open series first, finished ones after (a finished series can still be chosen for an exam); each group keeps its order. */
export function orderSeries<T extends { finished: boolean }>(series: readonly T[]): T[] {
  return [...series.filter((s) => !s.finished), ...series.filter((s) => s.finished)];
}

/** A sentence when the name is not 3 to 80 characters after trimming; the database repeats the rule. */
export function seriesNameProblem(name: string): string | null {
  const n = name.trim().length;
  return n >= SERIES_NAME_MIN && n <= SERIES_NAME_MAX ? null : `Give the series a name of ${SERIES_NAME_MIN} to ${SERIES_NAME_MAX} characters.`;
}

/** series_tell_parents_preview's answer: the children the next press would tell, their distinct parents, and the children
 * told before. */
export type TellPreview = { children: number; parents: number; alreadyTold: number };

const count = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** The preview as the page holds it; null for anything but the shape the database sends. */
export function parseTellPreview(raw: unknown): TellPreview | null {
  if (!isRecord(raw) || raw.ok !== true) return null;
  const { children, parents, already_told: alreadyTold } = raw;
  return count(children) && count(parents) && count(alreadyTold) ? { children, parents, alreadyTold } : null;
}

const childrenText = (n: number) => `${n} ${n === 1 ? "child" : "children"}`;

/** What the admin is asked before the emails go: "This will email the parents of 12 children." */
export function tellParentsQuestion(children: number): string {
  return `This will email the parents of ${childrenText(children)}.`;
}

/** When nobody is left to tell (all told before, or no parent linked). */
export const NOBODY_TO_TELL = "There are no parents to email for this series.";

/** What the admin is told once the emails are queued (one email per child, to that child's parents). */
export function tellParentsDone(queued: number): string {
  return queued === 0 ? NOBODY_TO_TELL : `Queued emails to the parents of ${childrenText(queued)}.`;
}

/** "The parents of 3 children were told before." */
export function alreadyToldText(n: number): string {
  return `The parents of ${childrenText(n)} were told before and are not emailed again.`;
}
