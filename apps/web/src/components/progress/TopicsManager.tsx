"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { EXAM_LEVELS, levelLabel, type ExamLevel } from "@stem/shared";
import { Badge, Card } from "@/components/AppShell";
import { inputClass, labelClass } from "@/components/AuthLayout";
import type { ProgressResult } from "@/lib/levels-series";
import { moveId, TOPIC_NAME_MAX, topicNameProblem, type Topic } from "@/lib/topics";

export type TopicsActions = {
  save: (subject: number, level: string, id: string | null, name: string) => Promise<ProgressResult>;
  reorder: (subject: number, level: string, ids: string[]) => Promise<ProgressResult>;
  retire: (id: string, retired: boolean) => Promise<ProgressResult>;
};

const button = "min-h-11 rounded border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-50";

/**
 * The topics page (admin: every subject; teacher: their own): choose a subject and a level, then add, rename, move up and
 * down, retire and restore topics. Retired topics show after the others, greyed.
 */
export function TopicsManager({
  basePath,
  subjects,
  subjectId,
  level,
  topics,
  problem,
  actions,
}: {
  basePath: string;
  subjects: { id: number; name: string }[];
  subjectId: number | null;
  level: ExamLevel | null;
  /** Null until a subject and a level are chosen. */
  topics: Topic[] | null;
  problem: string | null;
  actions: TopicsActions;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [notice, setNotice] = useState<ProgressResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  function choose(next: { subject?: string; level?: string }) {
    const s = next.subject ?? (subjectId === null ? "" : String(subjectId));
    const l = next.level ?? level ?? "";
    const q = new URLSearchParams();
    if (s) q.set("subject", s);
    if (l) q.set("level", l);
    router.push(q.size > 0 ? `${basePath}?${q.toString()}` : basePath);
  }

  function run(fn: () => Promise<ProgressResult>, done?: () => void) {
    setBusy(true);
    setNotice(null);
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

  const ready = subjectId !== null && level !== null && topics !== null;
  const active = (topics ?? []).filter((t) => !t.retired);
  const retired = (topics ?? []).filter((t) => t.retired);

  function add() {
    if (!ready) return;
    const p = topicNameProblem(name);
    if (p) return setNotice({ ok: false, message: p });
    run(() => actions.save(subjectId, level, null, name), () => setName(""));
  }

  function rename() {
    if (!ready || !editing) return;
    const p = topicNameProblem(editing.name);
    if (p) return setNotice({ ok: false, message: p });
    run(() => actions.save(subjectId, level, editing.id, editing.name), () => setEditing(null));
  }

  // The whole list goes to the database in its new order: the active topics first, the retired ones after them.
  function move(index: number, dir: "up" | "down") {
    if (!ready) return;
    const ids = [...moveId(active.map((t) => t.id), index, dir), ...retired.map((t) => t.id)];
    run(() => actions.reorder(subjectId, level, ids));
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

      <Card title="Subject and level">
        {subjects.length === 0 ? (
          <p className="text-sm text-slate-600">You are not assigned to any subjects yet. Ask an admin to assign them.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="topics-subject" className={labelClass}>Subject</label>
              <select id="topics-subject" value={subjectId ?? ""} onChange={(e) => choose({ subject: e.target.value })} className={inputClass}>
                <option value="">Choose a subject</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="topics-level" className={labelClass}>Level</label>
              <select id="topics-level" value={level ?? ""} onChange={(e) => choose({ level: e.target.value })} className={inputClass}>
                <option value="">Choose a level</option>
                {EXAM_LEVELS.map((l) => (
                  <option key={l.value} value={l.value}>{l.label}</option>
                ))}
              </select>
            </div>
          </div>
        )}
      </Card>

      {subjects.length > 0 && !ready && !problem && <p className="text-sm text-slate-600">Choose a subject and a level to see its topics.</p>}
      {problem && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {problem}
        </p>
      )}

      {ready && (
        <>
          <Card title="Add a topic">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                add();
              }}
              className="flex flex-wrap items-end gap-3"
            >
              <div className="min-w-0 flex-1 basis-64">
                <label htmlFor="topic-new" className={labelClass}>Name</label>
                <input id="topic-new" value={name} onChange={(e) => setName(e.target.value)} maxLength={TOPIC_NAME_MAX} className={inputClass} />
              </div>
              <button type="submit" disabled={busy} className="min-h-11 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60">
                Add topic
              </button>
            </form>
            <p className="mt-2 text-xs text-slate-500">
              Topics are 1 to 60 characters, and a subject and level can have up to 200. A name cannot repeat, even a retired one.
            </p>
          </Card>

          <Card title={`Topics: ${subjects.find((s) => s.id === subjectId)?.name ?? ""}, ${levelLabel(level)}`}>
            {topics.length === 0 ? (
              <p className="text-sm text-slate-500">No topics yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {[...active, ...retired].map((t) => {
                  const index = active.findIndex((a) => a.id === t.id);
                  return (
                    <li key={t.id} className={`flex flex-wrap items-center justify-between gap-3 py-3 ${t.retired ? "text-slate-500" : ""}`}>
                      {editing?.id === t.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            rename();
                          }}
                          className="flex min-w-0 flex-1 basis-72 flex-wrap items-end gap-2"
                        >
                          <div className="min-w-0 flex-1 basis-48">
                            <label htmlFor={`topic-${t.id}`} className="sr-only">
                              New name of {t.name}
                            </label>
                            <input
                              id={`topic-${t.id}`}
                              value={editing.name}
                              onChange={(e) => setEditing({ id: t.id, name: e.target.value })}
                              maxLength={TOPIC_NAME_MAX}
                              className={inputClass}
                              autoFocus
                            />
                          </div>
                          <button type="submit" disabled={busy} className="min-h-11 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60">
                            Save name
                          </button>
                          <button type="button" onClick={() => setEditing(null)} disabled={busy} className={button}>
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`font-medium [overflow-wrap:anywhere] ${t.retired ? "text-slate-500" : "text-slate-900"}`}>{t.name}</span>
                              {t.retired && <Badge tone="slate">Retired</Badge>}
                            </div>
                            <div className="text-xs tabular-nums text-slate-500">
                              {t.questions} {t.questions === 1 ? "question" : "questions"}
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {!t.retired && (
                              <>
                                <button type="button" onClick={() => move(index, "up")} disabled={busy || index === 0} className={button} aria-label={`Move ${t.name} up`}>
                                  Move up
                                </button>
                                <button
                                  type="button"
                                  onClick={() => move(index, "down")}
                                  disabled={busy || index === active.length - 1}
                                  className={button}
                                  aria-label={`Move ${t.name} down`}
                                >
                                  Move down
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setNotice(null);
                                setEditing({ id: t.id, name: t.name });
                              }}
                              disabled={busy}
                              className={button}
                              aria-label={`Rename ${t.name}`}
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              onClick={() => run(() => actions.retire(t.id, !t.retired))}
                              disabled={busy}
                              className={button}
                              aria-label={`${t.retired ? "Restore" : "Retire"} ${t.name}`}
                            >
                              {t.retired ? "Restore" : "Retire"}
                            </button>
                          </div>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-3 text-xs text-slate-500">A retired topic stays on the questions that already carry it, but cannot be added to another question.</p>
          </Card>
        </>
      )}
    </div>
  );
}
