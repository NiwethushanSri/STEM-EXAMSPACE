import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { levelLabel } from "@stem/shared";
import { AppShell, Card } from "@/components/AppShell";
import { NO_RESULTS } from "@/components/results/FamilyResults";
import { formatLondon } from "@/lib/money";
import { parseTeacherExams } from "@/lib/staff-progress";
import { requireStaff } from "@/lib/staff-gate";
import { createClient } from "@/lib/supabase/server";

const LIMIT_NOTE = "Only the latest 500 exams are shown.";

async function Body() {
  await requireStaff(["teacher"]);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("teacher_results_exams");
  const got = error ? ({ ok: false, code: "internal" } as const) : parseTeacherExams(data);
  // A role this list does not serve gets the page it would get for anything that is not there.
  if (!got.ok && got.code === "forbidden") notFound();
  if (!got.ok) {
    return (
      <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
        Results could not be loaded. Please try again.
      </p>
    );
  }
  return (
    <Card title="Exams with published results">
      {got.exams.length === 0 ? (
        <p className="text-sm text-slate-500">{NO_RESULTS}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {got.exams.map((e) => (
            <li key={e.examId} data-testid="results-exam" className="py-3 text-sm">
              <Link href={`/teacher/results/${e.examId}`} className="font-medium text-blue-800 underline">
                {e.title}
              </Link>
              <span className="block text-slate-600">
                {[e.level ? levelLabel(e.level) : null, e.subject, formatLondon(e.startsAt)].filter(Boolean).join(" · ")}
              </span>
              <span className="block tabular-nums text-slate-600">{`${e.candidates} candidate${e.candidates === 1 ? "" : "s"}`}</span>
            </li>
          ))}
        </ul>
      )}
      {got.more && <p className="mt-3 text-xs text-slate-500">{LIMIT_NOTE}</p>}
    </Card>
  );
}

export default function TeacherResultsPage() {
  return (
    <AppShell role="teacher" title="Results">
      <Suspense fallback={<p className="text-sm text-slate-500">Loading results...</p>}>
        <Body />
      </Suspense>
    </AppShell>
  );
}
