"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { inputClass, labelClass } from "@/components/AuthLayout";
import { writeNote, type NoteResult } from "@/app/staff/notes-actions";
import { NOTE_MAX, noteLength, validateNote } from "@/lib/notes";

const GENERIC = "Something went wrong. Please try again.";
const primary = "min-h-11 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60";
const secondary = "min-h-11 rounded border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-50";

/**
 * A box for a note's text with a live count (code points of the trimmed text, as the database counts them). Saving sends
 * the text through `save`; when that fails the text stays in the box and the message shows under it.
 */
export function NoteEditor({
  label,
  initial = "",
  submitLabel,
  save,
  onSaved,
  onCancel,
}: {
  label: string;
  initial?: string;
  submitLabel: string;
  save: (body: string) => Promise<NoteResult>;
  /** Called after a successful save, once the page has been asked to refresh. */
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const id = useId();
  const [text, setText] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();
  const count = noteLength(text);
  const over = count > NOTE_MAX;

  function submit() {
    const checked = validateNote(text);
    if (!checked.ok) return setProblem(checked.message);
    setBusy(true);
    setProblem(null);
    startTransition(async () => {
      let res: NoteResult;
      try {
        res = await save(checked.body);
      } catch {
        res = { ok: false, message: GENERIC };
      }
      setBusy(false);
      if (res.ok) {
        onSaved();
        router.refresh();
      } else {
        setProblem(res.message);
      }
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-2"
    >
      <label htmlFor={id} className={labelClass}>{label}</label>
      <textarea
        id={id}
        data-testid="note-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        aria-describedby={`${id}-count`}
        className={`${inputClass} whitespace-pre-wrap`}
      />
      <p id={`${id}-count`} data-testid="note-count" className={`text-xs tabular-nums ${over ? "font-medium text-red-700" : "text-slate-600"}`}>
        {count.toLocaleString("en-GB")} / {NOTE_MAX.toLocaleString("en-GB")}
      </p>
      {problem && (
        <p role="alert" data-testid="note-error" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={primary}>{submitLabel}</button>
        {onCancel && (
          <button type="button" disabled={busy} onClick={onCancel} className={secondary}>Cancel</button>
        )}
      </div>
    </form>
  );
}

/** "Write a note" for a child on one subject and level, and on one result when `bookingId` is given. */
export function NoteComposer({
  studentId,
  subjectId,
  level,
  bookingId,
}: {
  studentId: string;
  subjectId: number;
  level: string;
  bookingId: string | null;
}) {
  // A new box (and so an empty one) after each saved note.
  const [round, setRound] = useState(0);
  return (
    <section aria-label="Write a note" data-testid="note-composer" className="rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="mb-2 font-semibold">Write a note</h3>
      <NoteEditor
        key={round}
        label="Your note"
        submitLabel="Save note"
        save={(body) => writeNote({ studentId, subjectId, level, bookingId, body })}
        onSaved={() => setRound((r) => r + 1)}
      />
    </section>
  );
}

