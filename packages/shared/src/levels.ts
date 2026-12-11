import type { Database } from "./database.types";

/** The level an exam is pitched at (the exam_level enum), in the order the pages list them. */
export type ExamLevel = Database["public"]["Enums"]["exam_level"];

export const EXAM_LEVELS: readonly { value: ExamLevel; label: string }[] = [
  { value: "year_8", label: "Year 8" },
  { value: "year_9", label: "Year 9" },
  { value: "gcse", label: "GCSE" },
  { value: "a_level", label: "A level" },
  { value: "entrance", label: "Entrance" },
];

export function levelLabel(v: ExamLevel): string {
  return EXAM_LEVELS.find((l) => l.value === v)?.label ?? v;
}

export function isExamLevel(v: unknown): v is ExamLevel {
  return typeof v === "string" && EXAM_LEVELS.some((l) => l.value === v);
}
