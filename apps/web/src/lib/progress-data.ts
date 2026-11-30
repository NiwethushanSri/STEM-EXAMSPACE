/** Phase 4B, Task 6: what a family reads of its children's progress. The parsers read exactly the keys my_children,
 * my_progress and my_result_extras answer with and keep nothing else, so nothing unexpected (a marker, a note) can reach
 * a page. They work nothing out: the maths is in @stem/shared (progress-lines). A shape that is not right refuses the
 * whole answer rather than dropping a point, so the progress view always matches the published results. */

import { isExamLevel, type ExamLevel, type OptionGroup, type ProgressPoint, type ProgressQuestion, type Topic } from "@stem/shared";
import type { Note } from "@/lib/notes";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
/** One ISO format, so the strings order the same way the times do (buildLines compares them). */
const iso = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};

export type Child = { studentId: string; firstName: string; indexNumber: string | null };
export type SeriesRef = { id: string; name: string; finishedAt: string | null };
export type ProgressData = {
  student: Child;
  points: ProgressPoint[];
  optionGroups: OptionGroup[];
  topics: Topic[];
  series: SeriesRef[];
  notes: Note[];
  more: boolean;
};

const BAD = { ok: false, code: "internal" } as const;

function parseChild(raw: unknown): Child | null {
  const c = obj(raw);
  const studentId = str(c?.student_id);
  if (!c || !studentId) return null;
  return { studentId, firstName: typeof c.first_name === "string" ? c.first_name : "", indexNumber: str(c.index_number) };
}

/** my_children's answer: the family's children, or null for an answer that is not one. */
export function parseChildren(raw: unknown): Child[] | null {
  const d = obj(raw);
  if (!d || d.ok !== true || !Array.isArray(d.children)) return null;
  const children = d.children.map(parseChild);
  return children.every((c): c is Child => c !== null) ? (children as Child[]) : null;
}

function list<T>(raw: unknown, one: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw)) return null;
  const out = raw.map(one);
  return out.every((x): x is T => x !== null) ? (out as T[]) : null;
}

function parseQuestion(raw: unknown): ProgressQuestion | null {
  const q = obj(raw);
  const questionId = str(q?.question_id);
  const position = num(q?.position);
  if (!q || !questionId || position === null) return null;
  if (q.parent_id !== null && q.parent_id !== undefined && str(q.parent_id) === null) return null;
  if (q.max_mark !== null && q.max_mark !== undefined && num(q.max_mark) === null) return null;
  if (q.mark !== null && q.mark !== undefined && num(q.mark) === null) return null;
  if (!Array.isArray(q.topic_ids) || !q.topic_ids.every((t) => typeof t === "string")) return null;
  return {
    questionId,
    parentId: str(q.parent_id),
    position,
    maxMark: num(q.max_mark),
    optionGroupId: str(q.option_group_id),
    mark: num(q.mark),
    notAttempted: q.not_attempted === true,
    topicIds: q.topic_ids as string[],
  };
}

function parseOptionGroup(raw: unknown): OptionGroup | null {
  const g = obj(raw);
  const id = str(g?.id);
  const choose = num(g?.choose);
  return id && choose !== null ? { id, choose } : null;
}

function parseTopic(raw: unknown): Topic | null {
  const t = obj(raw);
  const id = str(t?.id);
  const name = str(t?.name);
  const subjectId = num(t?.subject_id);
  const position = num(t?.position);
  if (!t || !id || !name || subjectId === null || position === null || !isExamLevel(t.level)) return null;
  return { id, name, subjectId, level: t.level, position, retired: t.retired === true };
}

function parseSeries(raw: unknown): SeriesRef | null {
  const s = obj(raw);
  const id = str(s?.id);
  const name = str(s?.name);
  if (!s || !id || !name) return null;
  return { id, name, finishedAt: iso(s.finished_at) };
}

function parsePoint(raw: unknown): ProgressPoint | null {
  const p = obj(raw);
  if (!p) return null;
  const bookingId = str(p.booking_id);
  const examId = str(p.exam_id);
  const examTitle = str(p.exam_title);
  const subjectId = num(p.subject_id);
  const subject = str(p.subject);
  const startsAt = iso(p.starts_at);
  const publishedAt = iso(p.published_at);
  const status = str(p.status);
  const maxTotal = num(p.max_total);
  const version = num(p.version);
  if (!bookingId || !examId || !examTitle || subjectId === null || !subject || !startsAt || !publishedAt || !status || maxTotal === null || version === null) return null;
  if (p.sitting !== "centre" && p.sitting !== "home") return null;
  if (p.level !== null && p.level !== undefined && !isExamLevel(p.level)) return null;
  for (const key of ["total", "percentage", "rank", "rank_cohort"] as const) {
    if (p[key] !== null && p[key] !== undefined && num(p[key]) === null) return null;
  }
  if (p.grade !== null && p.grade !== undefined && str(p.grade) === null) return null;
  let grades: string[] | null = null;
  if (p.grades !== null && p.grades !== undefined) {
    if (!Array.isArray(p.grades) || !p.grades.every((g) => str(g) !== null)) return null;
    grades = p.grades as string[];
  }
  let cohort: ProgressPoint["cohort"] = null;
  if (p.cohort !== null && p.cohort !== undefined) {
    const c = obj(p.cohort);
    const present = num(c?.present);
    const average = num(c?.average);
    const lower = num(c?.lower_quartile);
    const upper = num(c?.upper_quartile);
    if (present === null || average === null || lower === null || upper === null) return null;
    cohort = { present, average, lowerQuartile: lower, upperQuartile: upper };
  }
  const questions = list(p.questions, parseQuestion);
  if (!questions) return null;
  return {
    bookingId,
    examId,
    examTitle,
    paper: typeof p.paper === "string" ? p.paper : "",
    subjectId,
    subject,
    level: (p.level ?? null) as ExamLevel | null,
    seriesId: str(p.series_id),
    startsAt,
    sitting: p.sitting,
    status,
    total: num(p.total),
    maxTotal,
    percentage: num(p.percentage),
    grade: str(p.grade),
    grades,
    rank: num(p.rank),
    rankCohort: num(p.rank_cohort),
    cohort,
    publishedAt,
    version,
    remarked: p.remarked === true,
    questions,
  };
}

/** The notes of an answer. A family is sent live notes and nothing else, so only those keys are read. With `staff` each
 * note must say whether it is the caller's (`mine`); `withdrawn`, `hidden` and `hidden_reason` come for admins only and are
 * read when they are there. A note that is not in the shape refuses the list. */
export function parseNotes(raw: unknown, staff = false): Note[] | null {
  const one = (x: unknown): Note | null => {
    const n = obj(x);
    const noteId = str(n?.note_id);
    const subjectId = num(n?.subject_id);
    // Text a person wrote is kept as the database holds it: the database trims only space, tab, CR and LF, so a body of
    // no-break spaces is a note. It must not refuse the whole answer.
    const text = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
    const authorName = text(n?.author_name);
    const body = text(n?.body);
    const createdAt = iso(n?.created_at);
    const updatedAt = iso(n?.updated_at);
    if (!n || !noteId || subjectId === null || !authorName || !body || !createdAt || !updatedAt) return null;
    if (!isExamLevel(n.level) || (n.author_role !== "teacher" && n.author_role !== "tutor") || typeof n.edited !== "boolean") return null;
    if (n.booking_id !== null && n.booking_id !== undefined && str(n.booking_id) === null) return null;
    const note: Note = {
      noteId, subjectId, level: n.level, bookingId: str(n.booking_id), authorName, authorRole: n.author_role, body, createdAt, updatedAt, edited: n.edited,
    };
    if (!staff) return note;
    if (typeof n.mine !== "boolean") return null;
    note.mine = n.mine;
    for (const key of ["withdrawn", "hidden"] as const) {
      if (n[key] === undefined) continue;
      if (typeof n[key] !== "boolean") return null;
      note[key] = n[key];
    }
    if (n.hidden_reason !== undefined) {
      if (n.hidden_reason !== null && typeof n.hidden_reason !== "string") return null;
      note.hiddenReason = n.hidden_reason;
    }
    return note;
  };
  return list(raw, one);
}

/** my_progress's answer: one child's published points with the option groups, topics (retired ones too, so old tags still
 * score) and series they need; or the code it was refused with ("not_found" for a child that is not the caller's). */
export function parseProgress(raw: unknown, staff = false): { ok: true; data: ProgressData } | { ok: false; code: string } {
  const d = obj(raw);
  if (!d) return BAD;
  if (d.ok !== true) return { ok: false, code: str(d.code) ?? "internal" };
  const student = parseChild(d.student);
  const points = list(d.points, parsePoint);
  const optionGroups = list(d.option_groups, parseOptionGroup);
  const topics = list(d.topics, parseTopic);
  const series = list(d.series, parseSeries);
  const notes = parseNotes(d.notes, staff);
  if (!student || !points || !optionGroups || !topics || !series || !notes) return BAD;
  return { ok: true, data: { student, points, optionGroups, topics, series, notes, more: d.more === true } };
}

export type ResultExtras = { questions: ProgressQuestion[]; optionGroups: OptionGroup[]; topics: Topic[]; notes: Note[] };

/** my_result_extras' answer: the questions, option groups, topics and notes of one published result. `staff` reads the staff
 * form of the notes (staff_result_extras). */
export function parseResultExtras(raw: unknown, staff = false): ({ ok: true } & ResultExtras) | { ok: false; code: string } {
  const d = obj(raw);
  if (!d) return BAD;
  if (d.ok !== true) return { ok: false, code: str(d.code) ?? "internal" };
  const questions = list(d.questions, parseQuestion);
  const optionGroups = list(d.option_groups, parseOptionGroup);
  const topics = list(d.topics, parseTopic);
  const notes = parseNotes(d.notes, staff);
  if (!questions || !optionGroups || !topics || !notes) return BAD;
  return { ok: true, questions, optionGroups, topics, notes };
}

const YOUR_CHILD = "Your child";
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** What the switch calls each child: the first name, plus " (index number)" when two children share a first name. */
export function childLabels(children: Child[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const child of children) {
    const name = child.firstName.trim() || YOUR_CHILD;
    const clash = children.some((o) => o !== child && same(o.firstName, child.firstName));
    labels.set(child.studentId, clash && child.indexNumber ? `${name} (${child.indexNumber})` : name);
  }
  return labels;
}

/** The address of one subject and level's progress page. */
export function progressHref(base: string, studentId: string, subjectId: number, level: ExamLevel): string {
  return `${base}/${studentId}/${subjectId}/${level}`;
}

/**
 * The name of an exam as its result page gives it (my_result): the title, plus the paper when there is one that the
 * title does not already hold (ignoring case). A point on a line and the result it links to read the same.
 */
export function examLabel(title: string, paper: string): string {
  const p = paper.trim();
  return p !== "" && !title.toLowerCase().includes(p.toLowerCase()) ? `${title} ${p}` : title;
}

/** The name of the series a point belongs to, or null when it has none (or the series is not in the list). */
export function seriesName(series: SeriesRef[], seriesId: string | null): string | null {
  return seriesId === null ? null : (series.find((s) => s.id === seriesId)?.name ?? null);
}

/** The line under a point's title: its series (when it has one), the date and where it was sat, "Autumn mocks · Fri 20 Nov 2026, 09:00 · At home". */
export function pointMeta(series: string | null, when: string, where: string): string {
  return [series, when, where].filter((x): x is string => x !== null && x !== "").join(" · ");
}
