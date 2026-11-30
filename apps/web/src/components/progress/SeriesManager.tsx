"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge, Card } from "@/components/AppShell";
import { inputClass, labelClass } from "@/components/AuthLayout";
import {
  NOBODY_TO_TELL,
  SERIES_NAME_MAX,
  alreadyToldText,
  seriesNameProblem,
  tellParentsQuestion,
  type ProgressResult,
  type SeriesOption,
  type TellPreview,
} from "@/lib/levels-series";

const GENERIC = "Something went wrong. Please try again.";

type TellResult = { ok: true; message: string } | { ok: false; message: string; preview?: TellPreview };
/** "Tell parents" open on one finished series: the count the admin is asked about, and why it was asked again. */
type Telling = { id: string; preview: TellPreview; changed?: string };

/** The admin series page: add a series, rename one, mark one finished or reopen it, and on a finished series tell the
 * parents that the progress report now includes it (after seeing how many children's parents will be emailed). */
export function SeriesManager({
  series,
  more,
  failed,
  save,
  finish,
  preview,
  tell,
}: {
  series: SeriesOption[];
  more: boolean;
  failed: boolean;
  save: (id: string | null, name: string) => Promise<ProgressResult>;
  finish: (id: string, finished: boolean) => Promise<ProgressResult>;
  preview: (id: string) => Promise<{ ok: true; preview: TellPreview } | { ok: false; message: string }>;
  tell: (id: string, children: number) => Promise<TellResult>;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [notice, setNotice] = useState<ProgressResult | null>(null);
  const [telling, setTelling] = useState<Telling | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  /** Opens "Tell parents" on a series with the count the database gives now. */
  function askTell(id: string) {
    setBusy(true);
    setNotice(null);
    setTelling(null);
    startTransition(async () => {
      try {
        const res = await preview(id);
        if (res.ok) setTelling({ id, preview: res.preview });
        else setNotice(res);
      } catch {
        setNotice({ ok: false, message: GENERIC });
      }
      setBusy(false);
    });
  }

  /** Tells the parents with the count shown; a changed count is shown with its sentence, to be confirmed again. */
  function confirmTell(t: Telling) {
    setBusy(true);
    setNotice(null);
    startTransition(async () => {
      let res: TellResult;
      try {
        res = await tell(t.id, t.preview.children);
      } catch {
        res = { ok: false, message: GENERIC };
      }
      setBusy(false);
      if (!res.ok && res.preview) {
        setTelling({ id: t.id, preview: res.preview, changed: res.message });
        return;
      }
      setTelling(null);
      setNotice(res.ok ? { ok: true, message: res.message } : { ok: false, message: res.message });
    });
  }

  function run(fn: () => Promise<ProgressResult>, done?: () => void) {
    setBusy(true);
    setNotice(null);
    setTelling(null);
    startTransition(async () => {
      let res: ProgressResult;
      try {
        res = await fn();
      } catch {
        res = { ok: false, message: "Something went wrong. Please try again." };
      }
      setBusy(false);
      setNotice(res);
      if (res.ok) {
        done?.();
        router.refresh();
      }
    });
  }

  function add() {
    const problem = seriesNameProblem(name);
    if (problem) return setNotice({ ok: false, message: problem });
    run(() => save(null, name), () => setName(""));
  }

  function rename() {
    if (!editing) return;
    const problem = seriesNameProblem(editing.name);
    if (problem) return setNotice({ ok: false, message: problem });
    run(() => save(editing.id, editing.name), () => setEditing(null));
  }

  return (
    <div className="space-y-5">
      {notice && (
        <p
          role={notice.ok ? "status" : "alert"}
          className={`rounded-lg border p-3 text-sm ${notice.ok ? "border-green-200 bg-green-50 text-green-900" : "border-red-200 bg-red-50 text-red-800"}`}
        >
          {notice.message}
        </p>
      )}
      {failed && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          The series could not be loaded. Refresh the page.
        </p>
      )}

      <Card title="Add a series">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="min-w-0 flex-1 basis-64">
            <label htmlFor="series-new" className={labelClass}>Name</label>
            <input
              id="series-new"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={SERIES_NAME_MAX}
              placeholder="Summer mocks 2027"
              className={inputClass}
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
          >
            Add series
          </button>
        </form>
        <p className="mt-2 text-xs text-slate-500">
          A series groups the exams of one round of mocks. Names are 3 to 80 characters and cannot repeat.
        </p>
      </Card>

      <Card title="All series">
        {more && <p className="mb-3 text-xs text-slate-500">Showing the newest 500 series.</p>}
        {series.length === 0 ? (
          <p className="text-sm text-slate-500">No series yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {series.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                {editing?.id === s.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      rename();
                    }}
                    className="flex min-w-0 flex-1 basis-72 flex-wrap items-end gap-2"
                  >
                    <div className="min-w-0 flex-1 basis-48">
                      <label htmlFor={`series-${s.id}`} className="sr-only">
                        New name of {s.name}
                      </label>
                      <input
                        id={`series-${s.id}`}
                        value={editing.name}
                        onChange={(e) => setEditing({ id: s.id, name: e.target.value })}
                        maxLength={SERIES_NAME_MAX}
                        className={inputClass}
                        autoFocus
                      />
                    </div>
                    <button type="submit" disabled={busy} className="min-h-11 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60">
                      Save name
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(null)}
                      disabled={busy}
                      className="min-h-11 rounded border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-60"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-slate-900 [overflow-wrap:anywhere]">{s.name}</span>
                        {s.finished && <Badge tone="slate">Finished</Badge>}
                      </div>
                      <div className="text-xs tabular-nums text-slate-500">
                        {s.exams} {s.exams === 1 ? "exam" : "exams"}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setNotice(null);
                          setEditing({ id: s.id, name: s.name });
                        }}
                        disabled={busy}
                        className="min-h-11 rounded border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-60"
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        onClick={() => run(() => finish(s.id, !s.finished))}
                        disabled={busy}
                        className="min-h-11 rounded border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-60"
                      >
                        {s.finished ? "Reopen" : "Finished"}
                      </button>
                      {s.finished && telling?.id !== s.id && (
                        <button
                          type="button"
                          onClick={() => askTell(s.id)}
                          disabled={busy}
                          className="min-h-11 rounded border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-60"
                        >
                          Tell parents
                        </button>
                      )}
                    </div>
                    {telling?.id === s.id && (
                      <TellPanel telling={telling} busy={busy} onConfirm={() => confirmTell(telling)} onCancel={() => setTelling(null)} />
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/** The question before the emails go: how many children's parents will be emailed (and how many were told before), then
 * "Tell parents" or Cancel. When the count changed since it was shown, the sentence says so above the new count. */
function TellPanel({ telling, busy, onConfirm, onCancel }: { telling: Telling; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  const { children, alreadyTold } = telling.preview;
  return (
    <div data-testid="tell-parents" className="basis-full space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
      {telling.changed && (
        <p role="alert" className="rounded border border-amber-200 bg-amber-50 p-2 text-amber-900">
          {telling.changed}
        </p>
      )}
      <p data-testid="tell-parents-question" className="font-medium text-slate-900">
        {children > 0 ? tellParentsQuestion(children) : NOBODY_TO_TELL}
      </p>
      {alreadyTold > 0 && <p className="text-slate-600">{alreadyToldText(alreadyTold)}</p>}
      <div className="flex flex-wrap gap-2">
        {children > 0 && (
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="min-h-11 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
          >
            Tell parents
          </button>
        )}
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="min-h-11 rounded border border-slate-300 bg-white px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-60"
        >
          {children > 0 ? "Cancel" : "Close"}
        </button>
      </div>
    </div>
  );
}
