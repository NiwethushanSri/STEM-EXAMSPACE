import Link from "next/link";
import { buildLines, forecast, levelLabel, lineSummary, topicScores, topicsToRevise, type ProgressLine, type ProgressPoint } from "@stem/shared";
import { NO_RESULTS } from "@/components/results/FamilyResults";
import { formatLondon } from "@/lib/money";
import { examLabel, progressHref, type ProgressData } from "@/lib/progress-data";
import { figure, STATUS_TEXT, type ResultStatus } from "@/lib/results-family";

/** The text colour of anything forecast (DESIGN.md, "Forecast Is Orange"). */
export const FORECAST_TEXT = "text-[#8a4a0b]";
export const FORECAST_ESTIMATE = " (estimate)";
const RESULT_LIMIT_NOTE = "Only the latest 500 results are shown.";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "Topics to revise" for a line's latest present point: the names, lowest first. Empty when the paper has none. */
function reviseNames(line: ProgressLine, data: ProgressData): string[] {
  const latest = line.points[line.points.length - 1];
  if (!latest) return [];
  return topicsToRevise(topicScores(latest.questions, data.topics, data.optionGroups)).map((t) => t.name);
}

function Card({ line, data, hrefBase }: { line: ProgressLine; data: ProgressData; hrefBase: string }) {
  const summary = lineSummary(line);
  const estimate = forecast(line);
  const revise = reviseNames(line, data);
  const counted = line.points.length > 0 ? plural(line.points.length, "result") : plural(line.others.length, "result") + " without marks";
  return (
    <li data-testid="progress-card" className="rounded-lg border border-slate-200 bg-white">
      <Link
        href={progressHref(hrefBase, data.student.studentId, line.subjectId, line.level)}
        className="block space-y-1 p-4 text-sm hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700"
      >
        <span className="text-base font-semibold text-blue-800">
          {levelLabel(line.level)} {line.subject}
        </span>
        {summary && (
          <span data-testid="progress-summary" className="block font-medium tabular-nums text-slate-900">
            {summary}
          </span>
        )}
        {estimate && (
          <span data-testid="progress-forecast" className={`block font-medium ${FORECAST_TEXT}`}>
            {estimate.text}
            {FORECAST_ESTIMATE}
          </span>
        )}
        {revise.length > 0 && (
          <span data-testid="progress-revise" className="block text-slate-700">
            Topics to revise: {revise.join(", ")}
          </span>
        )}
        <span className="block text-slate-500">{counted}</span>
      </Link>
    </li>
  );
}

function statusOf(p: ProgressPoint): string {
  if (p.status === "present") return p.percentage === null ? "Published" : `${figure(p.percentage)}%`;
  return STATUS_TEXT[p.status as ResultStatus] ?? p.status;
}

/** Results of an exam with no level: they join no line, so they are listed as plain results. */
function Singles({ points, resultHref, prefetch }: { points: ProgressPoint[]; resultHref: (bookingId: string) => string; prefetch: boolean | undefined }) {
  if (points.length === 0) return null;
  return (
    <ul data-testid="progress-singles" className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
      {points.map((p) => (
        <li key={p.bookingId}>
          <Link href={resultHref(p.bookingId)} prefetch={prefetch} className="block space-y-1 p-4 text-sm hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700">
            <span className="text-base font-semibold text-blue-800">{examLabel(p.examTitle, p.paper)}</span>
            <span className="block text-slate-600">{formatLondon(p.startsAt)}</span>
            <span className="block font-medium tabular-nums text-slate-900">{statusOf(p)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * One card per progress line (a subject at a level), in the order buildLines gives: the summary, the forecast with
 * "(estimate)" and the topics to revise on the latest paper. Each opens that line's page. Results of exams with no level
 * follow as plain results. `hrefBase` and `resultHref` say where the lines and the results open (a family's pages or the staff's).
 */
export function ProgressCards({ data, hrefBase, resultHref, noPrefetch = false }: { data: ProgressData; hrefBase: string; resultHref: (bookingId: string) => string; /** Staff: result links are never prefetched (opening a script is recorded). */ noPrefetch?: boolean }) {
  const { lines, singles } = buildLines(data.points);
  if (lines.length === 0 && singles.length === 0) {
    return <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-500">{NO_RESULTS}</p>;
  }
  return (
    <div className="space-y-4">
      {lines.length > 0 && (
        <ul className="space-y-3">
          {lines.map((line) => (
            <Card key={`${line.subjectId}:${line.level}`} line={line} data={data} hrefBase={hrefBase} />
          ))}
        </ul>
      )}
      <Singles points={singles} resultHref={resultHref} prefetch={noPrefetch ? false : undefined} />
      {data.more && <p className="text-sm text-slate-500">{RESULT_LIMIT_NOTE}</p>}
    </div>
  );
}
