import { NO_TOPICS_TO_REVISE, topicsToRevise, type TopicScore } from "@stem/shared";
import { figure } from "@/lib/results-family";

/**
 * "Topics to revise" for one paper, from its topic scores: at most three, lowest first. Hidden when the paper has no
 * topic scores (it was not tagged); a sentence when it has scores and none needs revising.
 */
export function TopicsToRevise({ scores }: { scores: TopicScore[] }) {
  if (scores.length === 0) return null;
  const revise = topicsToRevise(scores);
  return (
    <section aria-label="Topics to revise" data-testid="topics-to-revise">
      <h2 className="mb-2 font-semibold">Topics to revise</h2>
      {revise.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700">{NO_TOPICS_TO_REVISE}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {revise.map((t) => (
            <li key={t.topicId} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 text-sm">
              <span className="font-medium text-slate-900">{t.name}</span>
              <span className="tabular-nums text-slate-600">
                {figure(t.gained)} out of {figure(t.available)} ({figure(t.percent)}%)
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
