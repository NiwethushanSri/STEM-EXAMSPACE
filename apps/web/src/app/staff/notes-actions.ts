"use server";

import { isExamLevel, notesMessageFor } from "@stem/shared";
import { validateNote } from "@/lib/notes";
import { requireStaff } from "@/lib/staff-gate";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/uuid";

/**
 * Notes from teachers and tutors (Phase 4B Task 10). Writing, editing and withdrawing are for teachers and tutors; hiding is
 * for admins and owners. The database decides who may write for which child and re-checks every rule; each action checks the
 * caller's role first, then the input, then asks. A failure comes back as a message from notesMessageFor.
 */

export type NoteResult = { ok: true } | { ok: false; message: string };

const TEACHING = ["teacher", "tutor"] as const;
const ADMINS = ["admin", "owner"] as const;
const REASON_MAX = 300;

const refused = (code?: string): NoteResult => ({ ok: false, message: notesMessageFor(code) });

/** What an RPC answered: ok, or the failure code it gave (undefined for an answer that is not one). */
function outcome(data: unknown, error: unknown): NoteResult {
  if (error || !data || typeof data !== "object" || Array.isArray(data)) return refused();
  const d = data as { ok?: unknown; code?: unknown };
  if (d.ok === true) return { ok: true };
  return refused(typeof d.code === "string" ? d.code : undefined);
}

/** Writes a note about a child, on a subject and level, and on one of their results when `bookingId` is given. */
export async function writeNote(input: { studentId: string; subjectId: number; level: string; bookingId: string | null; body: string }): Promise<NoteResult> {
  await requireStaff([...TEACHING]);
  const { studentId, subjectId, level, bookingId } = input ?? {};
  const note = validateNote(input?.body);
  if (!note.ok) return note;
  if (!isUuid(studentId) || !Number.isSafeInteger(subjectId) || !isExamLevel(level) || (bookingId !== null && !isUuid(bookingId))) return refused("not_found");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("note_write", {
    p_student: studentId,
    p_subject: subjectId,
    p_level: level,
    p_booking: bookingId as unknown as string,
    p_body: note.body,
  });
  return outcome(data, error);
}

/** Replaces the text of the caller's own note (the old text is kept by the database). */
export async function editNote(noteId: string, body: string): Promise<NoteResult> {
  await requireStaff([...TEACHING]);
  const note = validateNote(body);
  if (!note.ok) return note;
  if (!isUuid(noteId)) return refused("not_found");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("note_edit", { p_note: noteId, p_body: note.body });
  return outcome(data, error);
}

/** Withdraws the caller's own note: families stop seeing it. */
export async function withdrawNote(noteId: string): Promise<NoteResult> {
  await requireStaff([...TEACHING]);
  if (!isUuid(noteId)) return refused("not_found");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("note_withdraw", { p_note: noteId });
  return outcome(data, error);
}

/** Hides any note, with a reason of 3 to 300 characters (the reason is kept in the audit log). */
export async function hideNote(noteId: string, reason: string): Promise<NoteResult> {
  await requireStaff([...ADMINS]);
  if (!isUuid(noteId)) return refused("not_found");
  const why = typeof reason === "string" ? reason.trim() : "";
  if (why.length < 3 || [...why].length > REASON_MAX) return refused("reason_required");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("note_hide", { p_note: noteId, p_reason: why });
  return outcome(data, error);
}
