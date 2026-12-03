import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { levelLabel } from "@stem/shared";
import { AppShell, Card } from "@/components/AppShell";
import { NO_RESULTS } from "@/components/results/FamilyResults";
import { SITTING_MODE_LABEL } from "@/lib/exam-form";
import { formatLondon } from "@/lib/money";
import { STATUS_TEXT, figure, totalText } from "@/lib/results-family";
import { isUuid, parseTeacherResults, staffResultHref, staffStudentHref, type TeacherResultRow } from "@/lib/staff-progress";
import { requireStaff } from "@/lib/staff-gate";
import { createClient } from "@/lib/supabase/server";

const LIMIT_NOTE = "Only the first 2,000 candidates are shown.";

/** What a row says of the result: the marks, percentage and grade, or the status when there are no marks. */
function figures(r: TeacherResultRow): string {
  if (r.status !== null && r.status !== "present") return STATUS_TEXT[r.status];
  const parts = [r.total === null ? null : totalText(r.total, r.maxTotal), r.percentage === null ? null : `${figure(r.percentage)}%`, r.grade ? `Grade ${r.grade}` : null];
  return parts.filter(Boolean).join(" · ") || "Published";
}

async function Body({ params }: { params: Promise<{ examId: string }> }) {
  const { examId } = await params;
  await requireStaff(["teacher"]);
  if (!isUuid(examId)) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("teacher_results", { p_exam: examId });
  const got = error ? ({ ok: false, code: "internal" } as const) : parseTeacherResults(data);
  // An exam the teacher may not read answers as one that does not exist.
  if (!got.ok && got.code === "not_found") notFound();
  if (!got.ok) {
    return (
      <div className="space-y-4">
        <Link href="/teacher/results" className="text-sm text-blue-700 hover:underline">Back to results</Link>
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          These results could not be loaded. Please try again.
        </p>
      </div>
    );
  }
  const { exam, rows, more } = got;
  return (
    <div className="space-y-4">
      <Link href="/teacher/results" className="text-sm text-blue-700 hover:underline">Back to results</Link>
      <header>
        <h1 className="text-2xl font-semibold">{exam.title}</h1>
        <p className="mt-1 text-sm text-slate-600">{[exam.level ? levelLabel(exam.level) : null, exam.subject, formatLondon(exam.startsAt)].filter(Boolean).join(" · ")}</p>
      </header>
      <Card title={`Candidates (${rows.length})`}>
        {rows.length === 0 ? (
          <p className="text-sm text-slate-500">{NO_RESULTS}</p>
        ) : (
          <div className="overflow-x-auto">
            <table data-testid="results-table" className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-medium">Name</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Index number</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Sat</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Result</th>
                  <th scope="col" className="py-2 font-medium"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.bookingId} data-testid="results-row">
                    <th scope="row" className="py-2.5 pr-4 font-medium text-slate-900">{`${r.firstName} ${r.lastName}`.trim()}</th>
                    <td className="py-2.5 pr-4 tabular-nums">{r.indexNumber ?? "—"}</td>
                    <td className="py-2.5 pr-4">{SITTING_MODE_LABEL[r.sitting]}</td>
                    <td className="py-2.5 pr-4 tabular-nums">{figures(r)}</td>
                    <td className="py-2.5">
                      <span className="flex flex-wrap gap-x-4 gap-y-1">
                        <Link href={staffResultHref(r.bookingId)} prefetch={false} className="font-medium text-blue-800 underline">
                          Result
                        </Link>
                        <Link href={staffStudentHref(r.studentId)} className="font-medium text-blue-800 underline">
                          Progress
                        </Link>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {more && <p className="mt-3 text-xs text-slate-500">{LIMIT_NOTE}</p>}
      </Card>
    </div>
  );
}

export default function TeacherExamResultsPage({ params }: { params: Promise<{ examId: string }> }) {
  return (
    <AppShell role="teacher" title="Results">
      <Suspense fallback={<p className="text-sm text-slate-500">Loading results...</p>}>
        <Body params={params} />
      </Suspense>
    </AppShell>
  );
}
