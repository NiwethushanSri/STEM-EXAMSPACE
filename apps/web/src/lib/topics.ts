import { isExamLevel, type ExamLevel } from "@stem/shared";
import { isUuid } from "@/lib/uuid";

/** A topic of one subject and level, as topics_list sends it. `questions` is how many questions carry it. */
export type Topic = { id: string; name: string; position: number; retired: boolean; questions: number };

/** The topics an exam's questions can carry, and the questions that carry marks, as exam_topics_get sends them. */
export type ExamTopics = {
  subjectId: number;
  level: ExamLevel;
  topics: { id: string; name: string; retired: boolean }[];
  questions: { questionId: string; label: string; maxMark: number; topicIds: string[] }[];
};

/** One question in the tagger: the topics it carries now (`saved`) and the topics picked on the page (`chosen`). */
export type TagDraft = { questionId: string; saved: string[]; chosen: string[] }[];

export const TOPIC_NAME_MAX = 60;
export const MAX_TOPICS_PER_QUESTION = 5;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const isUuidText = (v: unknown): v is string => typeof v === "string" && isUuid(v);

/** topics_list's answer, in the order sent; null for anything but the shape the database sends. */
export function parseTopicsList(raw: unknown): Topic[] | null {
  if (!isRecord(raw) || raw.ok !== true || !Array.isArray(raw.topics)) return null;
  const out: Topic[] = [];
  for (const t of raw.topics) {
    if (!isRecord(t)) return null;
    if (!isUuidText(t.id) || typeof t.name !== "string" || !isWhole(t.position) || typeof t.retired !== "boolean" || !isWhole(t.questions)) return null;
    out.push({ id: t.id, name: t.name, position: t.position, retired: t.retired, questions: t.questions });
  }
  return out;
}

/** exam_topics_get's answer; null for anything but the shape the database sends. */
export function parseExamTopics(raw: unknown): ExamTopics | null {
  if (!isRecord(raw) || raw.ok !== true || !Array.isArray(raw.topics) || !Array.isArray(raw.questions)) return null;
  if (typeof raw.subject_id !== "number" || !Number.isInteger(raw.subject_id) || !isExamLevel(raw.level)) return null;
  const topics: ExamTopics["topics"] = [];
  for (const t of raw.topics) {
    if (!isRecord(t) || !isUuidText(t.id) || typeof t.name !== "string" || typeof t.retired !== "boolean") return null;
    topics.push({ id: t.id, name: t.name, retired: t.retired });
  }
  const questions: ExamTopics["questions"] = [];
  for (const q of raw.questions) {
    if (!isRecord(q) || !isUuidText(q.question_id) || typeof q.label !== "string" || typeof q.max_mark !== "number") return null;
    if (!Array.isArray(q.topic_ids) || !q.topic_ids.every(isUuidText)) return null;
    questions.push({ questionId: q.question_id, label: q.label, maxMark: q.max_mark, topicIds: q.topic_ids });
  }
  return { subjectId: raw.subject_id, level: raw.level, topics, questions };
}

/** What exam_topics_save takes: only the questions whose topics changed (the same topics in another order is no change). */
export function tagsPayload(draft: TagDraft): { question_id: string; topic_ids: string[] }[] {
  return draft
    .filter((q) => q.saved.length !== q.chosen.length || q.chosen.some((id) => !q.saved.includes(id)))
    .map((q) => ({ question_id: q.questionId, topic_ids: q.chosen }));
}

/** A sentence when the name is not 1 to 60 characters after trimming; the database repeats the rule. */
export function topicNameProblem(name: string): string | null {
  const n = name.trim().length;
  return n >= 1 && n <= TOPIC_NAME_MAX ? null : `Give the topic a name of 1 to ${TOPIC_NAME_MAX} characters.`;
}

/** The ids with the one at `index` moved a place up or down; unchanged at either end. */
export function moveId(ids: readonly string[], index: number, dir: "up" | "down"): string[] {
  const to = dir === "up" ? index - 1 : index + 1;
  if (index < 0 || index >= ids.length || to < 0 || to >= ids.length) return [...ids];
  const out = [...ids];
  [out[index], out[to]] = [out[to], out[index]];
  return out;
}
