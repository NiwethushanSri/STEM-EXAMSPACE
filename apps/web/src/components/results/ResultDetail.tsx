import type { ReactNode } from "react";
import type { TopicScore } from "@stem/shared";
import { Badge } from "@/components/AppShell";
import { TopicsToRevise } from "@/components/progress/TopicsToRevise";
import { RemarkBox } from "@/components/results/RemarkBox";
import { ResultScript } from "@/components/results/ResultScript";
import { StatementButton } from "@/components/results/StatementButton";
import { remarkBoxShown } from "@/lib/remarks";
import { SITTING_MODE_LABEL } from "@/lib/exam-form";
import { formatLondon } from "@/lib/money";
import {
  BEING_CHECKED,
  CHANGED_ON_REVIEW,
  REMARKED,
  STATUS_TEXT,
  figure,
  markText,
  rankText,
  totalText,
  type MyResult,
  type ScriptPage,
} from "@/lib/results-family";
import type { SavedAnnotation } from "@/lib/marking-model";

export const NO_SCRIPT = "The annotated script is not available for these results.";

/** The script for the page: its pages and marks, or null when there is none to show. */
export type ScriptForPage = { pages: ScriptPage[]; annotations: SavedAnnotation[] } | null;

function Figure({ label, children, testId }: { label: string; children: ReactNode; testId: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd data-testid={testId} className="mt-1 text-2xl font-semibold text-slate-900">{children}</dd>
    </div>
  );
}

/**
 * One result: the figures, the marks table, the figures of everyone who sat, the statement and the annotated script.
 * For staff (`viewer` "staff", Phase 4B Task 8) the child is named in full with their index number, and the statement and
 * the re-mark box are not there: they belong to the family.
 */
export function ResultDetail({
  result: r,
  script,
  forChild,
  viewer = "family",
  lastName = "",
  topicScores = [],
  topicsFailed = false,
  notesSection = null,
}: {
  result: MyResult;
  script: ScriptForPage;
  forChild: boolean;
  viewer?: "family" | "staff";
  /** The child's surname, for staff (the family pages do not show it). */
  lastName?: string;
  /** This paper's score per topic (empty when it is not tagged: the section then does not show). */
  topicScores?: TopicScore[];
  /** The topics could not be read: say so, rather than hide the section as for an untagged paper. */
  topicsFailed?: boolean;
  /** The notes on this result, and the box to write one (for staff who may): the page builds it, the result only places it. */
  notesSection?: ReactNode;
}) {
  const staff = viewer === "staff";
  const title = (
    <header>
      <h1 className="text-2xl font-semibold">{r.examTitle}</h1>
      {staff && (
        <p data-testid="result-student" className="mt-1 text-slate-700">
          {`${r.firstName} ${lastName}`.trim()}
          {r.indexNumber && <span className="ml-2 tabular-nums text-slate-600">{r.indexNumber}</span>}
        </p>
      )}
      {!staff && forChild && <p className="mt-1 text-slate-700">For {r.firstName || "your child"}</p>}
      <p className="mt-1 text-sm text-slate-600">
        {r.subject ? `${r.subject} · ` : ""}
        {formatLondon(r.startsAt)} · {SITTING_MODE_LABEL[r.sitting]}
      </p>
    </header>
  );

  if (r.state === "being_checked") {
    return (
      <div className="space-y-6">
        {title}
        <p role="status" data-testid="being-checked" className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-800">{BEING_CHECKED}</p>
      </div>
    );
  }

  if (r.status && r.status !== "present") {
    return (
      <div className="space-y-6">
        {title}
        <p data-testid="result-status" className="rounded-lg border border-slate-200 bg-white p-4 text-lg font-semibold text-slate-900">{STATUS_TEXT[r.status]}</p>
      </div>
    );
  }

  const showAverage = r.questions.some((q) => q.cohortAverage !== null);
  return (
    <div className="space-y-8">
      {title}

      <section aria-label={staff ? "Result" : "Your result"} className="space-y-3">
        <dl className="grid gap-3 sm:grid-cols-3">
          <Figure label="Total" testId="result-total">{totalText(r.total, r.maxTotal)}</Figure>
          <Figure label="Grade" testId="result-grade">{r.grade ?? "–"}</Figure>
          <Figure label="Percentage" testId="result-percentage">{r.percentage === null ? "–" : `${figure(r.percentage)}%`}</Figure>
        </dl>
        <p data-testid="result-rank" className="text-sm text-slate-800">{rankText(r.rank, r.rankCohort, r.sitting)}</p>
        {r.cohort && (
          <p data-testid="result-cohort" className="text-sm text-slate-700">
            Everyone who sat ({r.cohort.present}): average {figure(r.cohort.average)}, middle half {figure(r.cohort.lowerQuartile)} to{" "}
            {figure(r.cohort.upperQuartile)}.
          </p>
        )}
        {r.remarked && (
          <p>
            <Badge tone="blue">{REMARKED}</Badge>
          </p>
        )}
      </section>

      {r.questions.length > 0 && (
        <section aria-label="Marks by question">
          <h2 className="mb-2 font-semibold">Marks by question</h2>
          <div className="relative overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table data-testid="marks-table" className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-3 py-2">Question</th>
                  <th scope="col" className="px-3 py-2">Mark</th>
                  <th scope="col" className="px-3 py-2">Out of</th>
                  {showAverage && <th scope="col" className="px-3 py-2">Everyone&apos;s average</th>}
                  <th scope="col" className="px-3 py-2"><span className="sr-only">Notes</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {r.questions.map((q) => (
                  <tr key={q.questionId}>
                    <th scope="row" className="px-3 py-2 font-medium">{q.label}</th>
                    <td className="px-3 py-2 font-semibold tabular-nums">{markText(q.mark, q.notAttempted)}</td>
                    <td className="px-3 py-2 tabular-nums text-slate-600">{q.maxMark === null ? "" : figure(q.maxMark)}</td>
                    {showAverage && <td className="px-3 py-2 tabular-nums text-slate-600">{q.cohortAverage === null ? "" : figure(q.cohortAverage)}</td>}
                    <td className="px-3 py-2">{q.changedOnReview && <Badge tone="amber">{CHANGED_ON_REVIEW}</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {topicsFailed ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Topics to revise could not be loaded. Please try again.</p>
      ) : (
        <TopicsToRevise scores={topicScores} />
      )}

      {notesSection}

      {!staff && <StatementButton result={r} />}

      {!staff && remarkBoxShown(r.state, r.remark) && <RemarkBox bookingId={r.bookingId} remark={r.remark} />}

      <section aria-label={staff ? "Marked script" : "Your script"}>
        <h2 className="mb-2 font-semibold">{staff ? "Marked script" : "Your script"}</h2>
        {script && script.pages.length > 0 ? (
          <ResultScript bookingId={r.bookingId} pages={script.pages} annotations={script.annotations} />
        ) : (
          <p data-testid="no-script" className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700">{NO_SCRIPT}</p>
        )}
      </section>
    </div>
  );
}
