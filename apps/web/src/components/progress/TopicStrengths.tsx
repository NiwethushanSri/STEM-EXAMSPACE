import type { TopicScore } from "@stem/shared";
import { figure } from "@/lib/results-family";

function List({ title, scores, testId }: { title: string; scores: TopicScore[]; testId: string }) {
  return (
    <div>
      <h3 className="mb-1 text-sm font-medium text-slate-600">{title}</h3>
      <ul data-testid={testId} className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
        {scores.map((t) => (
          <li key={t.topicId} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2 text-sm">
            <span className="font-medium text-slate-900">{t.name}</span>
            <span className="tabular-nums text-slate-600">{figure(t.percent)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A line's strongest and weakest topics across its points (from lineStrengths). Nothing shows for a line with no tagged topics. */
export function TopicStrengths({ strongest, weakest }: { strongest: TopicScore[]; weakest: TopicScore[] }) {
  if (strongest.length === 0 && weakest.length === 0) return null;
  return (
    <section aria-label="Topics" data-testid="topic-strengths">
      <h2 className="mb-2 font-semibold">Topics</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {strongest.length > 0 && <List title="Strongest" scores={strongest} testId="topics-strongest" />}
        {weakest.length > 0 && <List title="Weakest" scores={weakest} testId="topics-weakest" />}
      </div>
    </section>
  );
}
