"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Card } from "@/components/AppShell";
import type { ProgressResult } from "@/lib/levels-series";
import { MAX_TOPICS_PER_QUESTION, tagsPayload, type ExamTopics } from "@/lib/topics";

/**
 * The "Topics" box under the structure editor: each question that carries marks, with the topics it can take as toggle
 * chips. Each chip is at least 44 by 44 pixels (a Pencil on an iPad, a thumb on a phone). "Save topics" sends the
 * questions that changed. A retired topic shows only on a question that already carries it.
 */
export function TopicTagger({
  examId,
  view,
  levelRequired,
  problem,
  examHref,
  topicsHref,
  save,
}: {
  examId: string;
  view: ExamTopics | null;
  levelRequired: boolean;
  problem: string | null;
  /** Where the exam's level is set. */
  examHref: string;
  /** Where topics are added. */
  topicsHref: string;
  save: (examId: string, tags: { question_id: string; topic_ids: string[] }[]) => Promise<ProgressResult>;
}) {
  // Kept here, outside the editor that starts again after a save, so "Topics saved." is still on the page.
  const [notice, setNotice] = useState<ProgressResult | null>(null);
  if (levelRequired) {
    return (
      <Card title="Topics">
        <p className="text-sm text-slate-700">
          Set this exam&apos;s level first.{" "}
          <Link href={examHref} className="text-blue-700 underline">
            Open the exam
          </Link>
        </p>
      </Card>
    );
  }
  if (!view) {
    return (
      <Card title="Topics">
        <p role="alert" className="text-sm text-red-700">
          {problem}
        </p>
      </Card>
    );
  }
  // The saved topics key the editor, so it starts again from what is saved after a save or a change elsewhere.
  const key = view.questions.map((q) => `${q.questionId}:${[...q.topicIds].sort().join(",")}`).join("|");
  return <Editor key={key} examId={examId} view={view} topicsHref={topicsHref} save={save} notice={notice} setNotice={setNotice} />;
}

function Editor({
  examId,
  view,
  topicsHref,
  save,
  notice,
  setNotice,
}: {
  examId: string;
  view: ExamTopics;
  topicsHref: string;
  save: (examId: string, tags: { question_id: string; topic_ids: string[] }[]) => Promise<ProgressResult>;
  notice: ProgressResult | null;
  setNotice: (n: ProgressResult | null) => void;
}) {
  const [chosen, setChosen] = useState<Record<string, string[]>>(() => Object.fromEntries(view.questions.map((q) => [q.questionId, q.topicIds])));
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  const draft = view.questions.map((q) => ({ questionId: q.questionId, saved: q.topicIds, chosen: chosen[q.questionId] ?? [] }));
  const changes = tagsPayload(draft);

  function toggle(questionId: string, topicId: string) {
    setNotice(null);
    setChosen((c) => {
      const now = c[questionId] ?? [];
      if (now.includes(topicId)) return { ...c, [questionId]: now.filter((t) => t !== topicId) };
      if (now.length >= MAX_TOPICS_PER_QUESTION) return c;
      return { ...c, [questionId]: [...now, topicId] };
    });
  }

  function submit() {
    if (changes.length === 0) return;
    setBusy(true);
    setNotice(null);
    startTransition(async () => {
      let res: ProgressResult;
      try {
        res = await save(examId, changes);
      } catch {
        res = { ok: false, message: "Something went wrong. Please try again." };
      }
      setBusy(false);
      setNotice(res);
    });
  }

  if (view.questions.length === 0) {
    return (
      <Card title="Topics">
        <p className="text-sm text-slate-600">No question carries marks yet. Add questions and marks above, then tag them here.</p>
      </Card>
    );
  }

  return (
    <Card title="Topics">
      {view.topics.length === 0 && (
        <p className="mb-3 text-sm text-slate-600">
          This subject and level has no topics yet.{" "}
          <Link href={topicsHref} className="text-blue-700 underline">
            Add topics
          </Link>
        </p>
      )}
      <p className="mb-3 text-xs text-slate-500">
        Choose up to {MAX_TOPICS_PER_QUESTION} topics for each question that carries marks. A question with parts takes topics on its parts. You can
        change topics at any time, also after the results are published.
      </p>
      <ul className="space-y-4">
        {view.questions.map((q) => {
          const picked = chosen[q.questionId] ?? [];
          const full = picked.length >= MAX_TOPICS_PER_QUESTION;
          // A retired topic stays on a question that already carries it; it cannot be added to another.
          const offered = view.topics.filter((t) => !t.retired || q.topicIds.includes(t.id));
          return (
            <li key={q.questionId} className="border-b border-slate-100 pb-4 last:border-0 last:pb-0">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold text-slate-800">Question {q.label}</h3>
                <span className="text-xs tabular-nums text-slate-500">
                  {q.maxMark} {q.maxMark === 1 ? "mark" : "marks"}
                </span>
              </div>
              {offered.length === 0 ? (
                <p className="text-xs text-slate-500">No topics to choose from.</p>
              ) : (
                <div className="flex flex-wrap gap-2" role="group" aria-label={`Topics for question ${q.label}`}>
                  {offered.map((t) => {
                    const on = picked.includes(t.id);
                    const blocked = !on && full;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={on}
                        disabled={blocked || busy}
                        onClick={() => toggle(q.questionId, t.id)}
                        className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                          on
                            ? "border-blue-900 bg-blue-900 text-white"
                            : "border-slate-300 bg-white text-slate-800 hover:border-blue-600 hover:bg-blue-50"
                        } ${t.retired ? "italic" : ""}`}
                      >
                        {on && <span aria-hidden="true">✓</span>}
                        {t.name}
                        {t.retired && <span className="text-xs font-normal"> (retired)</span>}
                      </button>
                    );
                  })}
                </div>
              )}
              {full && <p className="mt-1 text-xs text-slate-500">That is {MAX_TOPICS_PER_QUESTION} topics, the most a question can carry.</p>}
            </li>
          );
        })}
      </ul>
      {notice && (
        <p
          role={notice.ok ? "status" : "alert"}
          className={`mt-4 rounded-lg border px-3 py-2 text-sm ${notice.ok ? "border-green-200 bg-green-50 text-green-900" : "border-red-200 bg-red-50 text-red-800"}`}
        >
          {notice.message}
        </p>
      )}
      <div className="mt-4 flex items-center justify-end gap-3">
        {changes.length > 0 && (
          <span className="text-xs text-slate-500">
            {changes.length} {changes.length === 1 ? "question" : "questions"} changed
          </span>
        )}
        <button
          type="button"
          onClick={submit}
          disabled={busy || changes.length === 0}
          className="min-h-11 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {busy ? "Saving..." : "Save topics"}
        </button>
      </div>
    </Card>
  );
}
