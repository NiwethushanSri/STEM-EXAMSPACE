import "server-only";
import { revalidatePath } from "next/cache";
import { isExamLevel, topicsMessageFor } from "@stem/shared";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/staff-gate";
import { isUuid } from "@/lib/uuid";
import type { ProgressResult } from "@/lib/levels-series";
import { parseExamTopics, parseTopicsList, topicNameProblem, type ExamTopics, type Topic } from "@/lib/topics";

/**
 * The topics pages and the tagger: what they load and what their actions do. The database decides who may change topics
 * (an admin, or a teacher of the subject) and tags (structure_can_edit) and re-checks every rule; the actions in the two
 * areas call these after their own requireStaff.
 */

const GENERIC = "Something went wrong. Please try again.";

export type SubjectOption = { id: number; name: string };

function codeOf(data: unknown): string | undefined {
  return data && typeof data === "object" && !Array.isArray(data) && typeof (data as { code?: unknown }).code === "string"
    ? (data as { code: string }).code
    : undefined;
}

function answered(data: unknown, error: unknown): boolean {
  return !error && !!data && typeof data === "object" && !Array.isArray(data) && (data as { ok?: unknown }).ok === true;
}

/** The subjects a topics page offers: every active subject for an admin, only the teacher's own for a teacher. */
export async function loadTopicSubjects(area: "admin" | "teacher"): Promise<SubjectOption[]> {
  const me = await requireStaff(area === "admin" ? ["admin", "owner"] : ["teacher"]);
  const supabase = await createClient();
  let ids: number[] | null = null;
  if (area === "teacher") {
    const { data } = await supabase.from("teacher_subjects").select("subject_id").eq("teacher_id", me.id);
    ids = (data ?? []).map((l) => l.subject_id);
    if (ids.length === 0) return [];
  }
  let q = supabase.from("subjects").select("id, name").eq("active", true).order("name");
  if (ids) q = q.in("id", ids);
  const { data } = await q;
  return (data ?? []).map((s) => ({ id: s.id, name: s.name }));
}

/** The topics of one subject and level, in order; `problem` says why they could not be read. */
export async function loadTopics(subject: number, level: string): Promise<{ topics: Topic[]; problem: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("topics_list", { p_subject: subject, p_level: level });
  const topics = error ? null : parseTopicsList(data);
  return topics ? { topics, problem: null } : { topics: [], problem: topicsMessageFor(error ? undefined : codeOf(data)) };
}

/** An exam's topics and the questions that carry marks, for the tagger. `levelRequired` when the exam has no level yet. */
export async function loadExamTopics(examId: string): Promise<{ view: ExamTopics | null; levelRequired: boolean; problem: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("exam_topics_get", { p_exam: examId });
  const code = error ? undefined : codeOf(data);
  if (code === "level_required") return { view: null, levelRequired: true, problem: null };
  const view = error ? null : parseExamTopics(data);
  return { view, levelRequired: false, problem: view ? null : topicsMessageFor(code, "tags") };
}

function refresh() {
  revalidatePath("/admin/topics");
  revalidatePath("/teacher/topics");
}

function validScope(subject: unknown, level: unknown): boolean {
  return typeof subject === "number" && Number.isSafeInteger(subject) && isExamLevel(level);
}

/** Adds a topic (id null) or renames one. */
export async function saveTopic(subject: number, level: string, id: string | null, name: string): Promise<ProgressResult> {
  if (!validScope(subject, level) || (id !== null && !isUuid(id)) || typeof name !== "string") return { ok: false, message: GENERIC };
  const problem = topicNameProblem(name);
  if (problem) return { ok: false, message: problem };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("topic_save", {
    p_id: id as unknown as string,
    p_subject: subject,
    p_level: level,
    p_name: name.trim(),
  });
  if (!answered(data, error)) return { ok: false, message: topicsMessageFor(error ? undefined : codeOf(data)) };
  refresh();
  return { ok: true, message: id ? "Topic renamed." : "Topic added." };
}

/** Puts the topics of a subject and level in a new order (`ids` is every one of them, retired included). */
export async function reorderTopics(subject: number, level: string, ids: string[]): Promise<ProgressResult> {
  if (!validScope(subject, level) || !Array.isArray(ids) || !ids.every(isUuid)) return { ok: false, message: GENERIC };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("topics_reorder", { p_subject: subject, p_level: level, p_ids: ids });
  if (!answered(data, error)) return { ok: false, message: topicsMessageFor(error ? undefined : codeOf(data)) };
  refresh();
  return { ok: true, message: "Order saved." };
}

/** Retires a topic (it stays on the questions that carry it) or restores it. */
export async function retireTopic(id: string, retired: boolean): Promise<ProgressResult> {
  if (!isUuid(id) || typeof retired !== "boolean") return { ok: false, message: GENERIC };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("topic_retire", { p_id: id, p_retired: retired });
  if (!answered(data, error)) return { ok: false, message: topicsMessageFor(error ? undefined : codeOf(data)) };
  refresh();
  return { ok: true, message: retired ? "Topic retired." : "Topic restored." };
}

/** Saves the topics of the questions that changed. Allowed at any time, also once the paper is marked and published. */
export async function saveExamTags(examId: string, tags: { question_id: string; topic_ids: string[] }[]): Promise<ProgressResult> {
  const shaped =
    Array.isArray(tags) &&
    tags.every((t) => t && typeof t === "object" && isUuid(t.question_id) && Array.isArray(t.topic_ids) && t.topic_ids.every(isUuid));
  if (!isUuid(examId) || !shaped) return { ok: false, message: GENERIC };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("exam_topics_save", { p_exam: examId, p_tags: tags });
  if (!answered(data, error)) return { ok: false, message: topicsMessageFor(error ? undefined : codeOf(data), "tags") };
  revalidatePath(`/admin/exams/${examId}/structure`);
  revalidatePath(`/teacher/exams/${examId}/structure`);
  refresh();
  return { ok: true, message: "Topics saved." };
}
