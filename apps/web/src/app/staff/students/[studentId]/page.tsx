import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/AppShell";
import { ProgressCards } from "@/components/progress/ProgressCards";
import { StaffShell } from "@/components/progress/StaffShell";
import { formatLondon } from "@/lib/money";
import { examLabel } from "@/lib/progress-data";
import { figure, STATUS_TEXT, type ResultStatus } from "@/lib/results-family";
import { STAFF_PAGE_ROLES, isUuid, parseStaffProgress, staffListLink, staffResultHref, type StaffProgress } from "@/lib/staff-progress";
import { requireStaff } from "@/lib/staff-gate";
import { createClient } from "@/lib/supabase/server";

const LATEST = 5;
const PROGRESS_BASE = "/staff/students";

function resultText(p: StaffProgress["points"][number]): string {
  if (p.status !== "present") return STATUS_TEXT[p.status as ResultStatus] ?? p.status;
  return [p.percentage === null ? null : `${figure(p.percentage)}%`, p.grade ? `Grade ${p.grade}` : null].filter(Boolean).join(" · ") || "Published";
}

/** The newest few results; each opens its staff page (never prefetched: opening a script is recorded). */
function LatestResults({ points }: { points: StaffProgress["points"] }) {
  const latest = [...points].sort((a, b) => b.startsAt.localeCompare(a.startsAt)).slice(0, LATEST);
  return (
    <Card title="Latest results">
      <ul className="divide-y divide-slate-100">
        {latest.map((p) => (
          <li key={p.bookingId} data-testid="staff-latest-result" className="py-3 text-sm">
            <Link href={staffResultHref(p.bookingId)} prefetch={false} className="font-medium text-blue-800 underline">
              {examLabel(p.examTitle, p.paper)}
            </Link>
            <span className="block text-slate-600">{formatLondon(p.startsAt)}</span>
            <span className="block font-medium tabular-nums text-slate-900">{resultText(p)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

async function Body({ params }: { params: Promise<{ studentId: string }> }) {
  const { studentId } = await params;
  const me = await requireStaff(STAFF_PAGE_ROLES);
  if (!isUuid(studentId)) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_progress", { p_student: studentId });
  const got = error ? ({ ok: false, code: "internal" } as const) : parseStaffProgress(data);
  // A child the caller may not see answers as one that does not exist.
  if (!got.ok && got.code === "not_found") notFound();
  const back = staffListLink(me.role as (typeof STAFF_PAGE_ROLES)[number]);
  return (
    <div className="space-y-6">
      <Link href={back.href} className="text-sm text-blue-700 hover:underline">
        {back.label}
      </Link>
      {got.ok ? (
        <>
          <header>
            <h1 data-testid="staff-student" className="text-2xl font-semibold">
              {`${got.data.student.firstName} ${got.data.lastName}`.trim()}
            </h1>
            {got.data.student.indexNumber && (
              <p data-testid="staff-index" className="mt-1 tabular-nums text-slate-600">
                {got.data.student.indexNumber}
              </p>
            )}
          </header>
          <ProgressCards data={got.data} hrefBase={PROGRESS_BASE} resultHref={staffResultHref} noPrefetch />
          {got.data.points.length > 0 && <LatestResults points={got.data.points} />}
        </>
      ) : (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          This progress could not be loaded. Please try again.
        </p>
      )}
    </div>
  );
}

export default function StaffStudentPage({ params }: { params: Promise<{ studentId: string }> }) {
  return (
    <StaffShell title="Progress">
      <Body params={params} />
    </StaffShell>
  );
}
