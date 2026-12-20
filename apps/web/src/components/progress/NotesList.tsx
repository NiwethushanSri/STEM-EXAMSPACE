"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { editNote, hideNote, withdrawNote, type NoteResult } from "@/app/staff/notes-actions";
import { Badge } from "@/components/AppShell";
import { inputClass, labelClass } from "@/components/AuthLayout";
import { NoteEditor } from "@/components/progress/NoteComposer";
import { formatLondon } from "@/lib/money";
import { signature, type Note } from "@/lib/notes";
import type { StaffRole } from "@/lib/staff-progress";

const GENERIC = "Something went wrong. Please try again.";
export const WITHDRAWN_LABEL = "Withdrawn by the writer";
export const hiddenLabel = (reason: string | null | undefined) => `Hidden: ${reason ?? ""}`.trim();

const small = "min-h-11 rounded border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-50";
const primary = "min-h-11 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60";

type Mode = "view" | "edit" | "withdraw" | "hide";

/** Edit and Withdraw note for the writer; Hide note for admins and owners. Each failure shows the database's message. */
function NoteControls({ note, role }: { note: Note; role: StaffRole }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("view");
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  const live = !note.withdrawn && !note.hidden;
  const canChange = live && note.mine === true && (role === "teacher" || role === "tutor");
  const canHide = live && (role === "admin" || role === "owner");
  if (!canChange && !canHide) return null;

  function run(fn: () => Promise<NoteResult>) {
    setBusy(true);
    setProblem(null);
    startTransition(async () => {
      let res: NoteResult;
      try {
        res = await fn();
      } catch {
        res = { ok: false, message: GENERIC };
      }
      setBusy(false);
      if (res.ok) {
        setMode("view");
        router.refresh();
      } else {
        setProblem(res.message);
      }
    });
  }

  const cancel = () => {
    setMode("view");
    setProblem(null);
  };

  return (
    <div className="mt-3 space-y-2">
      {mode === "edit" && (
        <NoteEditor label="Edit your note" initial={note.body} submitLabel="Save changes" save={(body) => editNote(note.noteId, body)} onSaved={() => setMode("view")} onCancel={cancel} />
      )}
      {mode === "withdraw" && (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
          <p>Withdraw this note? Families will stop seeing it.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => run(() => withdrawNote(note.noteId))} className={primary}>
              Yes, withdraw it
            </button>
            <button type="button" disabled={busy} onClick={cancel} className={small}>Cancel</button>
          </div>
        </div>
      )}
      {mode === "hide" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(() => hideNote(note.noteId, reason));
          }}
          className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3"
        >
          <label htmlFor={`hide-${note.noteId}`} className={labelClass}>Reason (3 to 300 characters)</label>
          <textarea id={`hide-${note.noteId}`} data-testid="hide-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className={inputClass} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className={primary}>Hide note</button>
            <button type="button" disabled={busy} onClick={cancel} className={small}>Cancel</button>
          </div>
        </form>
      )}
      {mode === "view" && (
        <div className="flex flex-wrap gap-2">
          {canChange && (
            <>
              <button type="button" onClick={() => setMode("edit")} className={small}>Edit</button>
              <button type="button" onClick={() => setMode("withdraw")} className={small}>Withdraw note</button>
            </>
          )}
          {canHide && (
            <button type="button" onClick={() => setMode("hide")} className={small}>Hide note</button>
          )}
        </div>
      )}
      {problem && (
        <p role="alert" data-testid="note-error" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {problem}
        </p>
      )}
    </div>
  );
}

/**
 * Notes, newest first, each signed and marked "edited" where it was. The text is shown as text (never as HTML) with the
 * writer's line breaks kept. A family (no `role`) only ever has live notes. Staff see Edit and Withdraw note on their own;
 * admins also see withdrawn and hidden notes, labelled, and Hide note on the live ones.
 */
export function NotesList({ notes, subjects, role }: { notes: Note[]; subjects: Record<number, string>; role?: StaffRole }) {
  if (notes.length === 0) return null;
  return (
    <ul className="space-y-3">
      {notes.map((n) => {
        const off = n.withdrawn === true || n.hidden === true;
        return (
          <li key={n.noteId} data-testid="note" className={`rounded-lg border p-4 ${off ? "border-slate-200 bg-slate-50 text-slate-600" : "border-slate-200 bg-white"}`}>
            {n.withdrawn && <p data-testid="note-withdrawn" className="mb-1 text-sm font-medium text-slate-700">{WITHDRAWN_LABEL}</p>}
            {n.hidden && <p data-testid="note-hidden" className="mb-1 break-words text-sm font-medium text-slate-700">{hiddenLabel(n.hiddenReason)}</p>}
            <p data-testid="note-body" className="whitespace-pre-line break-words text-sm text-slate-900">{n.body}</p>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
              <span data-testid="note-signature">{signature({ authorName: n.authorName, authorRole: n.authorRole, subject: subjects[n.subjectId] ?? null })}</span>
              <span>{formatLondon(n.createdAt)}</span>
              {n.edited && <Badge tone="slate">edited</Badge>}
            </p>
            {role && <NoteControls note={n} role={role} />}
          </li>
        );
      })}
    </ul>
  );
}

/** A "Notes" section: the notes, then whatever is given to write a note (the composer, for staff who may). Nothing shows
 * when there is neither. */
export function NotesSection({ notes, subjects, role, children }: { notes: Note[]; subjects: Record<number, string>; role?: StaffRole; children?: ReactNode }) {
  if (notes.length === 0 && !children) return null;
  return (
    <section aria-label="Notes" data-testid="notes" className="space-y-3">
      <h2 className="font-semibold">Notes</h2>
      <NotesList notes={notes} subjects={subjects} role={role} />
      {children}
    </section>
  );
}
