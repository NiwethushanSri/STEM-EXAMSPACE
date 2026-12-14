/** Phase 4B, Task 10: notes from teachers and tutors, as the pages use them. Pure: no React and no Supabase. A note is
 * trimmed and counted exactly as the database does it (note_body), so the box, the action and the database agree. */

import { notesMessageFor, type ExamLevel } from "@stem/shared";

/** The longest a note may be, in characters (code points) after trimming. */
export const NOTE_MAX = 1000;
/** A note is "New note" on the family's dashboard for this many days. */
export const NOTE_NEW_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

/** One note as a page reads it. `mine`, `withdrawn`, `hidden` and `hiddenReason` come with the staff reads only (the last
 * three for admins and owners only); a family is only ever sent live notes. */
export type Note = {
  noteId: string;
  subjectId: number;
  level: ExamLevel;
  bookingId: string | null;
  authorName: string;
  authorRole: "teacher" | "tutor";
  body: string;
  createdAt: string;
  updatedAt: string;
  edited: boolean;
  mine?: boolean;
  withdrawn?: boolean;
  hidden?: boolean;
  hiddenReason?: string | null;
};

/** The trim the database applies (note_body): spaces, tabs, CR and LF at both ends. Not String.trim, which also strips
 * no-break and other Unicode spaces. */
export function trimNote(body: string): string {
  return body.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
}

/** The length the limit applies to: code points of the trimmed text (an emoji counts once). */
export function noteLength(body: string): number {
  return [...trimNote(body)].length;
}

/** A note to send: the trimmed text, or the message to show. */
export function validateNote(body: unknown): { ok: true; body: string } | { ok: false; message: string } {
  if (typeof body !== "string") return { ok: false, message: notesMessageFor("invalid_input") };
  const trimmed = trimNote(body);
  const length = [...trimmed].length;
  return length >= 1 && length <= NOTE_MAX ? { ok: true, body: trimmed } : { ok: false, message: notesMessageFor("invalid_input") };
}

/** Is a note written less than 14 days before `now`? A time that cannot be read is not new. */
export function isNewNote(createdAt: string, now: Date): boolean {
  const made = Date.parse(createdAt);
  return !Number.isNaN(made) && now.getTime() - made < NOTE_NEW_DAYS * DAY_MS;
}

/** The new notes among these, in the order given. */
export function newNotes(notes: Note[], now: Date): Note[] {
  return notes.filter((n) => isNewNote(n.createdAt, now));
}

/** Who wrote it: "Raj Patel, Physics teacher", or "Raj Patel, tutor". The name is as it was when the note was written. */
export function signature(note: { authorName: string; authorRole: "teacher" | "tutor"; subject: string | null }): string {
  if (note.authorRole === "tutor") return `${note.authorName}, tutor`;
  const subject = (note.subject ?? "").trim();
  return `${note.authorName}, ${subject ? `${subject} ` : ""}teacher`;
}

const FIRST_LINE_MAX = 120;

/** The first line of a note that has text, cut short for a list. */
export function firstLine(body: string): string {
  const line = body.split(/\r\n|\r|\n/).map((l) => l.trim()).find((l) => l !== "") ?? "";
  const chars = [...line];
  return chars.length > FIRST_LINE_MAX ? `${chars.slice(0, FIRST_LINE_MAX - 1).join("")}…` : line;
}

/** A note carries a subject id only: its name comes from the points already read on the page. */
export function subjectNames(points: { subjectId: number; subject: string }[]): Record<number, string> {
  const names: Record<number, string> = {};
  for (const p of points) names[p.subjectId] = p.subject;
  return names;
}
