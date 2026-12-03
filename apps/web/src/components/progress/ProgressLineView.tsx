import Link from "next/link";
import { Badge } from "@/components/AppShell";
import {
  CHART_NOTE,
  DIFFERENT_PAPER,
  FORECAST_LABEL,
  forecast,
  levelLabel,
  lineStrengths,
  lineSummary,
  samePaper,
  type ProgressLine,
  type ProgressPoint,
} from "@stem/shared";
import { FORECAST_ESTIMATE, FORECAST_TEXT } from "@/components/progress/ProgressCards";
import { ProgressChart } from "@/components/progress/ProgressChart";
import { TopicStrengths } from "@/components/progress/TopicStrengths";
import { SITTING_MODE_LABEL } from "@/lib/exam-form";
import { formatLondon } from "@/lib/money";
import { examLabel, pointMeta, seriesName, type ProgressData } from "@/lib/progress-data";
import { REMARKED, STATUS_TEXT, figure, rankText, totalText, type ResultStatus } from "@/lib/results-family";

function Point({ point, line, series, resultHref, prefetch }: { point: ProgressPoint; line: ProgressLine; series: ProgressData["series"]; resultHref: (bookingId: string) => string; prefetch: boolean | undefined }) {
  // Raw marks compare only between sittings of the same paper: shown only beside a point that has such a twin on the line.
  const hasTwin = line.points.some((o) => o !== point && samePaper(point, o));
  const c = point.cohort;
  return (
    <li data-testid="progress-point" className="space-y-1 p-4 text-sm">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <Link href={resultHref(point.bookingId)} prefetch={prefetch} className="text-base font-semibold text-blue-800 underline">
          {examLabel(point.examTitle, point.paper)}
        </Link>
        {point.remarked && <Badge tone="blue">{REMARKED}</Badge>}
      </span>
      <span data-testid="point-meta" className="block text-slate-600">
        {pointMeta(seriesName(series, point.seriesId), formatLondon(point.startsAt), SITTING_MODE_LABEL[point.sitting])}
      </span>
      <span className="block font-medium tabular-nums text-slate-900">
        {point.percentage === null ? "–" : `${figure(point.percentage)}%`}
        {" · "}
        {point.grade !== null ? `Grade ${point.grade}` : point.grades === null ? DIFFERENT_PAPER : "No grade"}
        {hasTwin && point.total !== null && <span data-testid="point-marks" className="ml-2 font-normal text-slate-700">{totalText(point.total, point.maxTotal)}</span>}
      </span>
      {c && (
        <span data-testid="point-cohort" className="block tabular-nums text-slate-700">
          Everyone who sat ({c.present}): average {figure(c.average)}, middle half {figure(c.lowerQuartile)} to {figure(c.upperQuartile)}.
        </span>
      )}
      {(point.rank !== null || !c) && (
        <span data-testid="point-rank" className="block tabular-nums text-slate-700">
          {rankText(point.rank, point.rankCohort, point.sitting)}
        </span>
      )}
    </li>
  );
}

function Others({ others, resultHref, prefetch }: { others: ProgressPoint[]; resultHref: (bookingId: string) => string; prefetch: boolean | undefined }) {
  if (others.length === 0) return null;
  return (
    <section aria-label="Other results">
      <h2 className="mb-2 font-semibold">Other results</h2>
      <ul data-testid="progress-others" className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {others.map((p) => (
          <li key={p.bookingId} className="p-4 text-sm">
            <Link href={resultHref(p.bookingId)} prefetch={prefetch} className="font-semibold text-blue-800 underline">
              {examLabel(p.examTitle, p.paper)}
            </Link>
            <span className="block text-slate-600">{formatLondon(p.startsAt)}</span>
            <span className="block font-medium text-slate-900">{STATUS_TEXT[p.status as ResultStatus] ?? p.status}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * One subject and level for one child: the chart and its note, the forecast, each result on the line (paper, date, where
 * it was sat, percentage, grade or "different paper", the exam's published figures and a link to its page), the
 * strongest and weakest topics, and the results with no mark listed under it. Every figure comes from @stem/shared.
 */
export function ProgressLineView({ data, line, resultHref, noPrefetch = false }: { data: ProgressData; line: ProgressLine; resultHref: (bookingId: string) => string; /** Staff: a result page records that its script was opened, so its links are never prefetched. */ noPrefetch?: boolean }) {
  const prefetch = noPrefetch ? false : undefined;
  const summary = lineSummary(line);
  const estimate = forecast(line);
  const { strongest, weakest } = lineStrengths(line, data.topics, data.optionGroups);
  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold">
          {levelLabel(line.level)} {line.subject}
        </h1>
        {summary && <p data-testid="progress-summary" className="mt-1 text-lg font-medium tabular-nums text-slate-900">{summary}</p>}
      </header>

      {line.points.length > 0 && (
        <section aria-label="Progress" className="space-y-3">
          <ProgressChart points={line.points} />
          <p data-testid="chart-note" className="text-sm text-slate-600">{CHART_NOTE}</p>
          {estimate && (
            <div data-testid="progress-forecast" className="rounded-lg border border-[#ee9330] bg-[#fdf0e1] p-4">
              <p className={`text-lg font-semibold ${FORECAST_TEXT}`}>
                {estimate.text}
                {FORECAST_ESTIMATE}
              </p>
              <p className={`mt-1 text-sm ${FORECAST_TEXT}`}>{FORECAST_LABEL}</p>
            </div>
          )}
        </section>
      )}

      {line.points.length > 0 && (
        <section aria-label="Results on this line">
          <h2 className="mb-2 font-semibold">Results</h2>
          <ol className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {line.points.map((p) => (
              <Point key={p.bookingId} point={p} line={line} series={data.series} resultHref={resultHref} prefetch={prefetch} />
            ))}
          </ol>
        </section>
      )}

      <TopicStrengths strongest={strongest} weakest={weakest} />
      <Others others={line.others} resultHref={resultHref} prefetch={prefetch} />
    </div>
  );
}
