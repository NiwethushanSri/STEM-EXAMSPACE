/** Phase 4B, Task 8: what teachers, tutors and admins read of a child's progress and results. The parsers read exactly the
 * keys staff_progress, staff_result, tutor_students_list, teacher_results_exams and teacher_results answer with and keep
 * nothing else. Like progress-data they work nothing out, and an answer that is not in the shape refuses the whole of it
 * ({ ok: false, code: "internal" }), so a page never shows part of a list. A refusal the database gives ("not_found",
 * "forbidden") passes through by its code. */

import { isExamLevel, type ExamLevel } from "@stem/shared";
import { parseProgress, parseResultExtras, type ProgressData, type ResultExtras } from "@/lib/progress-data";
import { RESULT_STATUSES, parseMyResult, type MyResult, type ResultStatus, type Sitting } from "@/lib/results-family";

type Obj = Record<string, unknown>;
type Refused = { ok: false; code: string };
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const iso = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};
/** A key that may be null or missing but must be of the kind when it is there: the value, null for none, undefined for a wrong kind. */
function optional<T>(v: unknown, kind: (x: unknown) => T | null): T | null | undefined {
  return v === null || v === undefined ? null : (kind(v) ?? undefined);
}

const BAD: Refused = { ok: false, code: "internal" };
/** A refusal the database gave, or an answer that is not one. */
const refusal = (d: Obj): Refused => (d.ok === false ? { ok: false, code: str(d.code) ?? "internal" } : BAD);

function rows<T>(raw: unknown, one: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw)) return null;
  const out = raw.map(one);
  return out.every((x): x is T => x !== null) ? (out as T[]) : null;
}

export type StaffRole = "owner" | "admin" | "teacher" | "tutor";
const STAFF_ROLES: readonly StaffRole[] = ["owner", "admin", "teacher", "tutor"];
export type StaffViewer = { role: StaffRole; canWriteNotes: boolean };

export type StaffProgress = ProgressData & { lastName: string; viewer: StaffViewer };

/** staff_progress's answer: my_progress's, with the child's surname and who is looking. */
export function parseStaffProgress(raw: unknown): { ok: true; data: StaffProgress } | Refused {
  const d = obj(raw);
  if (!d) return BAD;
  if (d.ok !== true) return refusal(d);
  const got = parseProgress(raw, true);
  if (!got.ok) return got;
  const lastName = obj(d.student)?.last_name;
  const v = obj(d.viewer);
  const role = STAFF_ROLES.find((r) => r === v?.role);
  if (typeof lastName !== "string" || !role || typeof v?.can_write_notes !== "boolean") return BAD;
  return { ok: true, data: { ...got.data, lastName, viewer: { role, canWriteNotes: v.can_write_notes } } };
}

export type StaffResultExtras = ResultExtras & { viewer: StaffViewer };

/** staff_result_extras' answer: the questions, option groups and topics of one published result, with its notes (in their
 * staff form) and who is looking. */
export function parseStaffResultExtras(raw: unknown): ({ ok: true } & StaffResultExtras) | Refused {
  const d = obj(raw);
  if (!d) return BAD;
  if (d.ok !== true) return refusal(d);
  const got = parseResultExtras(raw, true);
  if (!got.ok) return got;
  const v = obj(d.viewer);
  const role = STAFF_ROLES.find((r) => r === v?.role);
  if (!role || typeof v?.can_write_notes !== "boolean") return BAD;
  return { ...got, viewer: { role, canWriteNotes: v.can_write_notes } };
}

export type StaffResult = { result: MyResult; studentId: string; lastName: string };

export const isUuid = (v: string) => UUID.test(v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** staff_result's answer: the published result as a family reads it (without a re-mark block), with the child it belongs to. */
export function parseStaffResult(raw: unknown): ({ ok: true } & StaffResult) | Refused {
  const d = obj(raw);
  if (!d) return BAD;
  if (d.ok !== true) return refusal(d);
  const got = parseMyResult(raw);
  if (!got.ok) return got;
  // parseMyResult drops a question it cannot read; here that refuses the answer instead.
  if (!Array.isArray(d.questions) || d.questions.length !== got.result.questions.length) return BAD;
  const studentId = str(d.student_id);
  if (!studentId || !UUID.test(studentId) || typeof d.last_name !== "string") return BAD;
  return { ok: true, result: { ...got.result, remark: null }, studentId, lastName: d.last_name };
}

export type TutorStudent = { studentId: string; firstName: string; lastName: string; indexNumber: string | null; results: number };

/** tutor_students_list's answer: the tutor's students with how many published results each has. */
export function parseTutorStudents(raw: unknown): { ok: true; students: TutorStudent[]; more: boolean } | Refused {
  const d = obj(raw);
  if (!d) return BAD;
  if (d.ok !== true) return refusal(d);
  const one = (x: unknown): TutorStudent | null => {
    const s = obj(x);
    const studentId = str(s?.student_id);
    const results = num(s?.results);
    const indexNumber = optional(s?.index_number, str);
    if (!s || !studentId || results === null || indexNumber === undefined) return null;
    if (typeof s.first_name !== "string" || typeof s.last_name !== "string") return null;
    return { studentId, firstName: s.first_name, lastName: s.last_name, indexNumber, results };
  };
  const students = rows(d.students, one);
  return students && typeof d.more === "boolean" ? { ok: true, students, more: d.more } : BAD;
}

export type TeacherExam = { examId: string; title: string; subject: string | null; level: ExamLevel | null; startsAt: string; publishedAt: string; candidates: number };

function level(v: unknown): ExamLevel | null | undefined {
  return v === null || v === undefined ? null : isExamLevel(v) ? v : undefined;
}

/** teacher_results_exams' answer: the exams with published results that the caller may read. */
export function parseTeacherExams(raw: unknown): { ok: true; exams: TeacherExam[]; more: boolean } | Refused {
  const d = obj(raw);
  if (!d) return BAD;
  if (d.ok !== true) return refusal(d);
  const one = (x: unknown): TeacherExam | null => {
    const e = obj(x);
    const examId = str(e?.exam_id);
    const title = str(e?.title);
    const startsAt = iso(e?.starts_at);
    const publishedAt = iso(e?.published_at);
    const candidates = num(e?.candidates);
    const subject = optional(e?.subject, str);
    const lvl = level(e?.level);
    if (!e || !examId || !title || !startsAt || !publishedAt || candidates === null || subject === undefined || lvl === undefined) return null;
    return { examId, title, subject, level: lvl, startsAt, publishedAt, candidates };
  };
  const exams = rows(d.exams, one);
  return exams && typeof d.more === "boolean" ? { ok: true, exams, more: d.more } : BAD;
}

export type TeacherResultRow = {
  bookingId: string;
  studentId: string;
  firstName: string;
  lastName: string;
  indexNumber: string | null;
  sitting: Sitting;
  status: ResultStatus | null;
  total: number | null;
  maxTotal: number | null;
  percentage: number | null;
  grade: string | null;
};
export type TeacherResultsExam = { examId: string; title: string; subject: string | null; level: ExamLevel | null; startsAt: string };

/** teacher_results' answer: one exam and a row for each candidate with a published result (names, index numbers and the figures). */
export function parseTeacherResults(raw: unknown): { ok: true; exam: TeacherResultsExam; rows: TeacherResultRow[]; more: boolean } | Refused {
  const d = obj(raw);
  if (!d) return BAD;
  if (d.ok !== true) return refusal(d);
  const e = obj(d.exam);
  const examId = str(e?.exam_id);
  const title = str(e?.title);
  const startsAt = iso(e?.starts_at);
  const subject = optional(e?.subject, str);
  const lvl = level(e?.level);
  if (!e || !examId || !title || !startsAt || subject === undefined || lvl === undefined) return BAD;
  const one = (x: unknown): TeacherResultRow | null => {
    const r = obj(x);
    const bookingId = str(r?.booking_id);
    const studentId = str(r?.student_id);
    const indexNumber = optional(r?.index_number, str);
    const grade = optional(r?.grade, str);
    if (!r || !bookingId || !studentId || indexNumber === undefined || grade === undefined) return null;
    if (typeof r.first_name !== "string" || typeof r.last_name !== "string") return null;
    if (r.sitting !== "centre" && r.sitting !== "home") return null;
    const status = r.status === null || r.status === undefined ? null : RESULT_STATUSES.find((s) => s === r.status);
    if (status === undefined) return null;
    const figures = [r.total, r.max_total, r.percentage].map((v) => optional(v, num));
    if (figures.some((v) => v === undefined)) return null;
    const [total, maxTotal, percentage] = figures as (number | null)[];
    return { bookingId, studentId, firstName: r.first_name, lastName: r.last_name, indexNumber, sitting: r.sitting, status, total, maxTotal, percentage, grade };
  };
  const list = rows(d.rows, one);
  if (!list || typeof d.more !== "boolean") return BAD;
  return { ok: true, exam: { examId, title, subject, level: lvl, startsAt }, rows: list, more: d.more };
}

/** The address of a child's staff page and of a published result's staff page. */
export const staffStudentHref = (studentId: string) => `/staff/students/${studentId}`;
export const staffResultHref = (bookingId: string) => `/staff/results/${bookingId}`;

/** Where a staff member's list of children is, for the link back from a child's page. */
export function staffListLink(role: StaffRole): { href: string; label: string } {
  switch (role) {
    case "tutor":
      return { href: "/tutor", label: "Back to my students" };
    case "teacher":
      return { href: "/teacher/results", label: "Back to results" };
    case "admin":
      return { href: "/admin/accounts", label: "Back to accounts" };
    case "owner":
      return { href: "/owner/accounts", label: "Back to accounts" };
  }
}

/** The four roles that open the /staff pages. */
export const STAFF_PAGE_ROLES: readonly StaffRole[] = STAFF_ROLES;
