// Test-only helpers for the results and progress browser tests (results-family.spec.ts, progress-family.spec.ts): an exam with
// marked scripts, approved, prepared with grade boundaries and published, and the calls that run it as a signed-in person.
// They run in the Playwright (Node) process against the local stack only (marking.ts refuses any other host). Published
// results are frozen by the database, so what they make stays in the local database (rebuilt with
// "npx supabase db reset --local"). Moved here from results-family.spec.ts (Phase 4B, Task 6), unchanged in what they do.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ANON_KEY, SUPABASE_URL, createAccount, svc, type TestAccount } from "./admin";
import { makeLead, nextAs, seedMarkingExam, type Login } from "./marking";

export const LEAD_NOTE = `LEADNOTE-${crypto.randomUUID().slice(0, 8)}`;
export const REASON = `REASON-${crypto.randomUUID().slice(0, 8)}`;
export const GRADES = [{ grade: "A", min_mark: 18 }, { grade: "B", min_mark: 10 }, { grade: "C", min_mark: 0 }];
/** The paper has three questions out of 5, 4 and 15. null is "No response". */
export const MARKS: (number | null)[][] = [[5, null, 12], [5, 4, 8], [4, 3, 10], [3, 3, 9], [2, 2, 5]];

export async function as<T>(who: Login, fn: (c: SupabaseClient) => Promise<T>): Promise<T> {
  const client = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const r = await client.auth.signInWithPassword({ email: who.email, password: who.password });
  if (r.error) throw new Error(`sign-in failed: ${r.error.message}`);
  try {
    return await fn(client);
  } finally {
    await client.auth.signOut();
  }
}
export async function call(who: Login, fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  return as(who, async (c) => {
    const r = await c.rpc(fn, args);
    if (r.error || r.data?.ok !== true) throw new Error(`${fn} failed: ${r.error?.message ?? JSON.stringify(r.data)}`);
    return r.data as Record<string, unknown>;
  });
}

/** The marker takes the next script and submits marks for its three questions (null: No response), with a tick on the
 * first page, a note written on the page, and a private note to the lead marker. */
export async function mark(marker: Login, examId: string, marks: (number | null)[]): Promise<string> {
  const unitId = await nextAs(marker, examId);
  await markUnit(marker, unitId, marks);
  return unitId;
}

/** The marker opens the piece, saves marks for its three questions and submits it (a re-mark is submitted the same way). */
export async function markUnit(marker: Login, unitId: string, marks: (number | null)[]): Promise<void> {
  await as(marker, async (c) => {
    const opened = await c.rpc("marking_unit_open", { p_unit: unitId });
    const o = opened.data as { marking: { id: string; rev: number }; structure: { questions: { id: string; parent_id: string | null }[] }; pages: { page_id: string }[] };
    const parents = new Set(o.structure.questions.flatMap((q) => (q.parent_id ? [q.parent_id] : [])));
    const leaves = o.structure.questions.filter((q) => !parents.has(q.id));
    const ops: Record<string, unknown>[] = leaves.map((q, i) => ({ op: "mark", question_id: q.id, mark: marks[i], na: marks[i] === null }));
    ops.push({ op: "ann_put", id: crypto.randomUUID(), page_id: o.pages[0].page_id, kind: "tick", x: 0.3, y: 0.2, question_id: leaves[0].id });
    ops.push({ op: "ann_put", id: crypto.randomUUID(), page_id: o.pages[1].page_id, kind: "text", x: 0.4, y: 0.3, text: "Well set out" });
    ops.push({ op: "note", text: LEAD_NOTE });
    const saved = await c.rpc("marking_save", { p_marking: o.marking.id, p_rev: o.marking.rev, p_ops: ops });
    if (saved.error || saved.data?.ok !== true) throw new Error(`marking_save failed: ${saved.error?.message ?? JSON.stringify(saved.data)}`);
    const sent = await c.rpc("marking_submit", { p_marking: o.marking.id, p_rev: saved.data.rev });
    if (sent.error || sent.data?.ok !== true) throw new Error(`marking_submit failed: ${sent.error?.message ?? JSON.stringify(sent.data)}`);
  });
}

/** The lead marker changes the final marks of some questions of a checked piece (by position among the questions), with a
 * reason: those questions then read "Changed on review". Written with the service key, as the lead's own review writes
 * them (source "lead", their id, a reason): a piece that is already checked has no screen a lead can open it on. */
export async function review(lead: Login, unitId: string, changes: Record<number, number>): Promise<void> {
  const unit = (await svc().from("marking_units").select("exam_id").eq("id", unitId).single()).data!;
  const leaves = (await svc().from("exam_questions").select("id, position").eq("exam_id", unit.exam_id).is("parent_id", null).order("position")).data ?? [];
  const rows = Object.entries(changes).map(([i, mark]) => ({ unit_id: unitId, question_id: leaves[Number(i)].id, mark, not_attempted: false, source: "lead", set_by: lead.id, reason: REASON }));
  const written = await svc().from("final_marks").upsert(rows, { onConflict: "unit_id,question_id" });
  if (written.error) throw new Error(`final mark change failed: ${written.error.message}`);
}

export type Exam = { examId: string; title: string; admin: Login; markers: Login[]; students: { firstName: string; lastName: string; indexNumber: string }[]; studentIds: string[]; units: string[] };

/** What a progress history changes about an exam; each is off when not given, and then `resultsExam` is as it always was. */
export type ExamExtras = {
  /** The marks of each candidate's three questions, in place of MARKS (null is "No response"). */
  marks?: (number | null)[][];
  /** The grade boundaries; null leaves the exam without any ("different paper"). The default is GRADES. */
  grades?: { grade: string; min_mark: number }[] | null;
  /** An existing student who is the one candidate (n must be 1): their results are the ones a family reads. */
  owner?: { id: string; firstName: string; lastName: string; indexNumber: string };
  /** Moves the exam to this subject and level before its results are prepared (the exam's own subject is new each time). */
  subjectId?: number;
  level?: "year_8" | "year_9" | "gcse" | "a_level" | "entrance";
  /** The topics each of the three questions carries, saved by the admin once the exam has its subject and level. */
  tags?: string[][];
};

/** An exam with `n` marked scripts, approved, prepared with grade boundaries and, with `publish`, published. */
export async function resultsExam(n: number, tag: string, publish: boolean, change = false, markers = 1, extra: ExamExtras = {}): Promise<Exam> {
  const s = await seedMarkingExam({ scripts: n, markers });
  const marks = extra.marks ?? MARKS;
  if (extra.owner) {
    // The seeded candidate's booking goes to the student given, so one child can have many exams.
    if (n !== 1) throw new Error("an owner is the one candidate of the exam");
    const moved = await svc().from("bookings").update({ student_id: extra.owner.id }).eq("exam_id", s.examId);
    if (moved.error) throw new Error(`moving the booking failed: ${moved.error.message}`);
  }
  const units: string[] = [];
  for (let i = 0; i < n; i++) units.push(await mark(s.marker, s.examId, marks[i]));
  // The lead marker changes the first candidate's first and last questions (the second stays "No response").
  if (change) await review(await makeLead(s.examId), units[0], { 0: 4, 2: 12 });
  // The students get names no other page may show. Candidate i + 1 is the one whose piece was marked with MARKS[i]: the
  // next script a marker is given is not always the first student's, so the candidates are found through their pieces.
  const ids = (await svc().from("student_details").select("profile_id, index_number").in("index_number", s.students.map((x) => x.indexNumber))).data ?? [];
  const studentIds: string[] = [];
  for (const u of units) {
    const piece = (await svc().from("marking_units").select("scripts(bookings(student_id))").eq("id", u).single()).data as unknown as { scripts: { bookings: { student_id: string } } };
    studentIds.push(piece.scripts.bookings.student_id);
  }
  const owner = extra.owner;
  const students = owner
    ? [{ firstName: owner.firstName, lastName: owner.lastName, indexNumber: owner.indexNumber }]
    : studentIds.map((id) => s.students.find((x) => x.indexNumber === ids.find((r) => r.profile_id === id)!.index_number)!);
  if (!owner) for (const [i, id] of studentIds.entries()) await svc().from("profiles").update({ first_name: `${tag}${i + 1}First`, last_name: `${tag}${i + 1}Last` }).eq("id", id);
  await call(s.admin, "marking_approve", { p_exam: s.examId });
  if (extra.subjectId !== undefined || extra.level !== undefined) {
    const moved = await svc().from("exams").update({ ...(extra.subjectId !== undefined ? { subject_id: extra.subjectId } : {}), ...(extra.level ? { level: extra.level } : {}) }).eq("id", s.examId);
    if (moved.error) throw new Error(`setting the subject and level failed: ${moved.error.message}`);
  }
  if (extra.tags) {
    const questions = (await svc().from("exam_questions").select("id").eq("exam_id", s.examId).is("parent_id", null).order("position")).data ?? [];
    await call(s.admin, "exam_topics_save", { p_exam: s.examId, p_tags: questions.map((q, i) => ({ question_id: q.id, topic_ids: extra.tags![i] ?? [] })) });
  }
  await call(s.admin, "results_prepare", { p_exam: s.examId });
  if (extra.grades !== null) await call(s.admin, "grade_boundaries_set", { p_exam: s.examId, p_grades: extra.grades ?? GRADES });
  if (publish) {
    const v = (await svc().from("exam_results").select("version").eq("exam_id", s.examId).single()).data!.version as number;
    await call(s.admin, "results_publish", { p_exam: s.examId, p_version: v });
  }
  return {
    examId: s.examId,
    title: s.title,
    admin: s.admin,
    markers: s.markers,
    students: students.map((x, i) => (owner ? x : { ...x, firstName: `${tag}${i + 1}First`, lastName: `${tag}${i + 1}Last` })),
    studentIds: owner ? [owner.id] : studentIds,
    units,
  };
}

export const bookingOf = async (examId: string, studentId: string) => (await svc().from("bookings").select("id").eq("exam_id", examId).eq("student_id", studentId).single()).data!.id as string;
export async function link(parent: TestAccount, studentId: string) {
  const r = await svc().from("parent_children").insert({ parent_id: parent.id, student_id: studentId });
  if (r.error) throw new Error(`link failed: ${r.error.message}`);
}

// ---------------------------------------------------------------------------------------------------------------------
// A child's progress history (Phase 4B, Task 6): many published results for one child, on the same subject and level.
// ---------------------------------------------------------------------------------------------------------------------

const GRADE_NAMES = ["9", "8", "7", "6", "5", "4", "3", "2", "1"];

/** Grade boundaries, one mark apart, that give a candidate with `total` marks exactly `grade` (names 9 to 1, best first). */
export function boundariesFor(grade: string, total: number): { grade: string; min_mark: number }[] {
  const at = GRADE_NAMES.indexOf(grade);
  if (at < 0) throw new Error(`not a grade: ${grade}`);
  return GRADE_NAMES.map((name, i) => ({ grade: name, min_mark: total + (at - i) }));
}

const sum = (marks: (number | null)[]) => marks.reduce<number>((t, m) => t + (m ?? 0), 0);

export type History = {
  admin: Login;
  physicsId: number;
  mathsId: number;
  topics: { forces: string; electricity: string; waves: string };
  /** The series the first Physics exam is in (the others have none). */
  seriesName: string;
  /** The first child: four GCSE Physics results graded 5, 6, 6, 7 with topics tagged, and two GCSE Maths with no boundaries. */
  first: { account: TestAccount; firstName: string; physics: Exam[]; maths: Exam[] };
  /** The second child: one GCSE Physics result (graded 4, no topics tagged). */
  second: { account: TestAccount; firstName: string; physics: Exam };
};

async function subject(name: string): Promise<number> {
  const r = await svc().from("subjects").insert({ name, kind: "school" }).select("id").single();
  if (r.error || !r.data) throw new Error(`subject insert failed: ${r.error?.message}`);
  return r.data.id as number;
}

async function child(firstName: string, indexNumber: string): Promise<{ account: TestAccount; owner: NonNullable<ExamExtras["owner"]> }> {
  const account = await createAccount({ status: "active", firstName, indexNumber });
  return { account, owner: { id: account.id, firstName, lastName: "Tester", indexNumber } };
}

/**
 * Two children's published results, in the order made (the oldest first, as the exams start in the order they are made).
 * The first child's Physics results end "Grade 6 → 6 → 7" with "Likely 6 to 7"; the topics to revise on the latest paper
 * are Electricity and Waves. `tag` is unique to the run and goes into the subjects, topics and index numbers.
 */
export async function progressHistory(tag: string, firstNames: { first: string; second: string }): Promise<History> {
  const admin = await createAccount({ role: "admin" });
  const physicsId = await subject(`Physics ${tag}`);
  const mathsId = await subject(`Maths ${tag}`);
  const topic = async (name: string) => (await call(admin, "topic_save", { p_id: null, p_subject: physicsId, p_level: "gcse", p_name: name })).id as string;
  const topics = { forces: await topic("Forces"), electricity: await topic("Electricity"), waves: await topic("Waves") };
  const tags = [[topics.forces], [topics.electricity], [topics.waves]];
  const first = await child(firstNames.first, `E2EP-${tag.toUpperCase()}-1`);
  const second = await child(firstNames.second, `E2EP-${tag.toUpperCase()}-2`);

  const physicsRuns: { marks: (number | null)[]; grade: string }[] = [
    { marks: [3, 2, 9], grade: "5" },
    { marks: [4, 3, 10], grade: "6" },
    { marks: [4, 4, 11], grade: "6" },
    { marks: [5, 2, 11], grade: "7" },
  ];
  const physics: Exam[] = [];
  for (const [i, run] of physicsRuns.entries()) {
    physics.push(
      await resultsExam(1, `${tag}P${i + 1}`, true, false, 1, {
        owner: first.owner, marks: [run.marks], grades: boundariesFor(run.grade, sum(run.marks)), subjectId: physicsId, level: "gcse", tags,
      }),
    );
  }
  // The first Physics exam is in a series, so its point carries the series name and the others do not.
  const seriesName = `Autumn ${tag} mocks`;
  const saved = await call(admin, "exam_series_save", { p_id: null, p_name: seriesName });
  const put = await svc().from("exams").update({ series_id: saved.id as string }).eq("id", physics[0].examId);
  if (put.error) throw new Error(`setting the series failed: ${put.error.message}`);
  const maths: Exam[] = [];
  for (const [i, marks] of ([[3, 2, 5], [5, null, 12]] as (number | null)[][]).entries()) {
    maths.push(await resultsExam(1, `${tag}M${i + 1}`, true, false, 1, { owner: first.owner, marks: [marks], grades: null, subjectId: mathsId, level: "gcse" }));
  }
  const other = await resultsExam(1, `${tag}O1`, true, false, 1, {
    owner: second.owner, marks: [[3, 3, 9]], grades: boundariesFor("4", 15), subjectId: physicsId, level: "gcse",
  });
  return {
    admin,
    physicsId,
    mathsId,
    topics,
    seriesName,
    first: { account: first.account, firstName: firstNames.first, physics, maths },
    second: { account: second.account, firstName: firstNames.second, physics: other },
  };
}

/** The admin withdraws an exam's published results, with a reason. */
export async function withdrawResults(exam: Exam, reason: string): Promise<void> {
  await call(exam.admin, "results_withdraw", { p_exam: exam.examId, p_reason: reason });
}

/** The admin publishes withdrawn results again: they are prepared again (a withdrawn exam counts as prepared), then published. */
export async function publishAgain(exam: Exam): Promise<void> {
  await call(exam.admin, "results_prepare", { p_exam: exam.examId });
  const v = (await svc().from("exam_results").select("version").eq("exam_id", exam.examId).single()).data!.version as number;
  await call(exam.admin, "results_publish", { p_exam: exam.examId, p_version: v });
}
