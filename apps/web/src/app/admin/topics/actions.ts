"use server";

import type { ProgressResult } from "@/lib/levels-series";
import { reorderTopics, retireTopic, saveTopic } from "@/lib/topics-server";
import { requireStaff } from "@/lib/staff-gate";

/** Admins add a topic (id null) or rename one. The database checks the teacher teaches the subject. */
export async function saveTopicAction(subject: number, level: string, id: string | null, name: string): Promise<ProgressResult> {
  await requireStaff(["admin", "owner"]);
  return saveTopic(subject, level, id, name);
}

/** Admins put the topics of a subject and level in a new order. */
export async function reorderTopicsAction(subject: number, level: string, ids: string[]): Promise<ProgressResult> {
  await requireStaff(["admin", "owner"]);
  return reorderTopics(subject, level, ids);
}

/** Admins retire a topic or restore it. */
export async function retireTopicAction(id: string, retired: boolean): Promise<ProgressResult> {
  await requireStaff(["admin", "owner"]);
  return retireTopic(id, retired);
}
