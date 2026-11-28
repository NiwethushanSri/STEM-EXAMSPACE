/** Phase 4A, Task 7: what a family reads of its results. The parsers read exactly the keys my_results, my_result and
 * result_script_get answer with (Task 6) and keep nothing else, so nothing unexpected reaches a page. The database has
 * already decided what a family may see; these only shape it and give the words. */

import { fromServer } from "@/lib/marking-model";
import type { SavedAnnotation } from "@/lib/marking-model";
import { parseAnnotations } from "@/lib/marking-screen";
import { parseFamilyRemark, type FamilyRemark } from "@/lib/remarks";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const time = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);
const rows = (v: unknown): Obj[] => (Array.isArray(v) ? v.flatMap((x) => (obj(x) ? [obj(x)!] : [])) : []);

export const RESULT_STATUSES = ["present", "absent", "withdrawn", "incomplete", "disqualified"] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];
export type Sitting = "centre" | "home";
/** published: the marks show; being_checked: the results were published once and are being checked again. */
export type ResultState = "published" | "being_checked";

const status = (v: unknown): ResultStatus | null => (RESULT_STATUSES.includes(v as ResultStatus) ? (v as ResultStatus) : null);
const sitting = (v: unknown): Sitting | null => (v === "centre" || v === "home" ? v : null);
const state = (v: unknown): ResultState | null => (v === "published" || v === "being_checked" ? v : null);

export const BEING_CHECKED = "These results are being checked again.";
export const TOO_FEW = "Too few candidates to compare.";
export const NO_RESPONSE = "No response";
export const CHANGED_ON_REVIEW = "Changed on review";
export const REMARKED = "Re-marked";

export const STATUS_TEXT: Record<ResultStatus, string> = {
  present: "Present",
  absent: "Absent",
  withdrawn: "Withdrawn",
  incomplete: "Incomplete",
  disqualified: "Disqualified",
};

export type ResultListRow = {
  bookingId: string;
  firstName: string;
  examId: string;
  examTitle: string;
  subject: string | null;
  startsAt: string;
  sitting: Sitting;
  state: ResultState;
  status: ResultStatus | null;
  total: number | null;
  maxTotal: number | null;
  percentage: number | null;
  grade: string | null;
  publishedAt: string | null;
  version: number;
  remarked: boolean;
};

/** my_results' answer: the list, newest first as the database orders it, or null for an answer that is not one. */
export function parseMyResults(data: unknown): { results: ResultListRow[]; more: boolean } | null {
  const d = obj(data);
  if (!d || d.ok !== true || !Array.isArray(d.results)) return null;
  const results = rows(d.results).flatMap((r): ResultListRow[] => {
    const bookingId = str(r.booking_id);
    const examId = str(r.exam_id);
    const examTitle = str(r.exam_title);
    const startsAt = time(r.starts_at);
    const sit = sitting(r.sitting);
    const st = state(r.state);
    if (!bookingId || !examId || !examTitle || !startsAt || !sit || !st) return [];
    return [
      {
        bookingId,
        firstName: str(r.first_name) ?? "",
        examId,
        examTitle,
        subject: str(r.subject),
        startsAt,
        sitting: sit,
        state: st,
        status: status(r.status),
        total: num(r.total),
        maxTotal: num(r.max_total),
        percentage: num(r.percentage),
        grade: str(r.grade),
        publishedAt: time(r.published_at),
        version: num(r.version) ?? 0,
        remarked: r.remarked === true,
      },
    ];
  });
  return { results, more: d.more === true };
}

export type QuestionResult = {
  questionId: string;
  label: string;
  maxMark: number | null;
  mark: number | null;
  notAttempted: boolean;
  changedOnReview: boolean;
  cohortAverage: number | null;
};
export type CohortFigures = { present: number; average: number | null; lowerQuartile: number | null; upperQuartile: number | null };

export type MyResult = {
  bookingId: string;
  firstName: string;
  indexNumber: string | null;
  examTitle: string;
  examCode: string | null;
  subject: string | null;
  startsAt: string;
  sitting: Sitting;
  state: ResultState;
  status: ResultStatus | null;
  total: number | null;
  maxTotal: number | null;
  percentage: number | null;
  grade: string | null;
  rank: number | null;
  rankCohort: number | null;
  cohort: CohortFigures | null;
  questions: QuestionResult[];
  publishedAt: string | null;
  version: number;
  remarked: boolean;
  /** The re-mark: null when re-marks were never opened for the exam. */
  remark: FamilyRemark | null;
};

/** my_result's answer: the result, or the code it was refused with ("not_found" for a booking that is not the caller's
 * and for one that does not exist alike; "internal" for an answer that makes no sense). */
export function parseMyResult(data: unknown): { ok: true; result: MyResult } | { ok: false; code: string } {
  const d = obj(data);
  if (!d) return { ok: false, code: "internal" };
  if (d.ok !== true) return { ok: false, code: str(d.code) ?? "internal" };
  const bookingId = str(d.booking_id);
  const examTitle = str(d.exam_title);
  const startsAt = time(d.starts_at);
  const sit = sitting(d.sitting);
  const st = state(d.state);
  if (!bookingId || !examTitle || !startsAt || !sit || !st) return { ok: false, code: "internal" };
  const c = obj(d.cohort);
  const cohortPresent = num(c?.present);
  return {
    ok: true,
    result: {
      bookingId,
      firstName: str(d.first_name) ?? "",
      indexNumber: str(d.index_number),
      examTitle,
      examCode: str(d.exam_code),
      subject: str(d.subject),
      startsAt,
      sitting: sit,
      state: st,
      status: status(d.status),
      total: num(d.total),
      maxTotal: num(d.max_total),
      percentage: num(d.percentage),
      grade: str(d.grade),
      rank: num(d.rank),
      rankCohort: num(d.rank_cohort),
      cohort:
        c && cohortPresent !== null
          ? { present: cohortPresent, average: num(c.average), lowerQuartile: num(c.lower_quartile), upperQuartile: num(c.upper_quartile) }
          : null,
      questions: rows(d.questions).flatMap((q): QuestionResult[] => {
        const questionId = str(q.question_id);
        if (!questionId) return [];
        return [
          {
            questionId,
            label: str(q.label) ?? "",
            maxMark: num(q.max_mark),
            mark: num(q.mark),
            notAttempted: q.not_attempted === true,
            changedOnReview: q.changed_on_review === true,
            cohortAverage: num(q.cohort_average),
          },
        ];
      }),
      publishedAt: time(d.published_at),
      version: num(d.version) ?? 0,
      remarked: d.remarked === true,
      remark: parseFamilyRemark(d.remark),
    },
  };
}

export type ScriptPage = { page_id: string; n: number; has_picture: boolean };

/** result_script_get's answer: the pages, and the marks drawn on them. The database gives an annotation no id; each one
 * gets a stable one from its page and its place in the list (Ruling R14), as the layer that draws it needs. A refusal
 * gives its code ("not_available" when there is no script to show). */
export function parseScript(data: unknown): { ok: true; pages: ScriptPage[]; annotations: SavedAnnotation[] } | { ok: false; code: string } {
  const d = obj(data);
  if (!d) return { ok: false, code: "internal" };
  if (d.ok !== true) return { ok: false, code: str(d.code) ?? "internal" };
  if (!Array.isArray(d.pages) || !Array.isArray(d.annotations)) return { ok: false, code: "internal" };
  const pages = rows(d.pages).flatMap((p): ScriptPage[] => {
    const pageId = str(p.page_id);
    const n = num(p.number);
    return pageId && n !== null ? [{ page_id: pageId, n, has_picture: p.has_picture === true }] : [];
  });
  const withIds = rows(d.annotations).map((a, i) => ({ ...a, id: `${str(a.page_id) ?? "page"}-${i}` }));
  return { ok: true, pages, annotations: fromServer({ annotations: parseAnnotations(withIds) }).annotations };
}

const ORDINAL_END: Record<number, string> = { 1: "st", 2: "nd", 3: "rd" };
/** 1 gives "1st", 12 gives "12th", 23 gives "23rd". */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? "th" : (ORDINAL_END[n % 10] ?? "th")}`;
}

/** The rank in words: "3rd of 42 who sat at a centre", "1st of 5 who sat at home". No rank (the cohort is too small to
 * compare) says so. */
export function rankText(rank: number | null, cohort: number | null, sit: Sitting): string {
  if (rank === null || cohort === null) return TOO_FEW;
  return `${ordinal(rank)} of ${cohort} who sat ${sit === "home" ? "at home" : "at a centre"}`;
}

/** A question's mark in words: "No response" when the candidate did not attempt it, else the mark ("3.5"). */
export function markText(mark: number | null, notAttempted: boolean): string {
  if (notAttempted) return NO_RESPONSE;
  if (mark === null) return "–";
  return String(mark);
}

/** A mark or average to one decimal place at most, without a trailing ".0": 61.5, 12. */
export function figure(n: number | null): string {
  if (n === null) return "–";
  return String(Math.round(n * 10) / 10);
}

/** "62 out of 80" for a result with marks. */
export function totalText(total: number | null, maxTotal: number | null): string {
  if (total === null) return "–";
  return maxTotal === null ? figure(total) : `${figure(total)} out of ${figure(maxTotal)}`;
}

/** The one line a row of the list or a home gives for a result: its words while being checked or without marks, else
 * the total and grade. */
export function resultSummary(r: Pick<ResultListRow, "state" | "status" | "total" | "maxTotal" | "grade">): string {
  if (r.state === "being_checked") return BEING_CHECKED;
  if (r.status && r.status !== "present") return STATUS_TEXT[r.status];
  const total = r.total === null ? "" : totalText(r.total, r.maxTotal);
  return [total, r.grade ? `Grade ${r.grade}` : ""].filter(Boolean).join(", ") || "Published";
}
