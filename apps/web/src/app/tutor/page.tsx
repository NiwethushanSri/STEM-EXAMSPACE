import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppShell, Badge, Card } from "@/components/AppShell";
import { STATUS_LABEL, STATUS_TONE } from "@/components/bookings/status";
import { formatLondon } from "@/lib/money";
import { loadTutorHome } from "@/lib/staff-homes";
import { parseTutorStudents, staffStudentHref } from "@/lib/staff-progress";
import { requireStaff } from "@/lib/staff-gate";
import { createClient } from "@/lib/supabase/server";

async function Body() {
  const { rows, students, capped } = await loadTutorHome();
  return (
    <Card title="Upcoming bookings of your students">
      {students === 0 ? (
        <p className="text-sm text-slate-500">No students are assigned to you yet.</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">None of your students has an upcoming booking.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((r) => (
            <li key={r.id} data-testid="tutor-booking" className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <span>
                <span className="font-medium text-slate-900">{r.student}</span>
                <span className="ml-2 text-slate-500">
                  {r.exam.subject} · {formatLondon(r.exam.startsAt)}
                </span>
              </span>
              <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
            </li>
          ))}
        </ul>
      )}
      {capped && <p className="mt-3 text-xs text-slate-500">Showing the first 200 bookings.</p>}
    </Card>
  );
}

async function MyStudents() {
  await requireStaff(["tutor"]);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("tutor_students_list");
  const got = error ? ({ ok: false, code: "internal" } as const) : parseTutorStudents(data);
  // A role this list does not serve gets the page it would get for anything that is not there.
  if (!got.ok && got.code === "forbidden") notFound();
  if (!got.ok) return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Your students could not be loaded. Please try again.</p>;
  return (
    <Card title="My students">
      {got.students.length === 0 ? (
        <p className="text-sm text-slate-500">No students are assigned to you yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {got.students.map((s) => (
            <li key={s.studentId} data-testid="tutor-student" className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <span>
                <Link href={staffStudentHref(s.studentId)} className="font-medium text-blue-800 underline">
                  {`${s.firstName} ${s.lastName}`.trim() || "Student"}
                </Link>
                {s.indexNumber && <span className="ml-2 tabular-nums text-slate-500">{s.indexNumber}</span>}
              </span>
              <span className="text-slate-600">{s.results === 0 ? "No results yet." : `${s.results} result${s.results === 1 ? "" : "s"}`}</span>
            </li>
          ))}
        </ul>
      )}
      {got.more && <p className="mt-3 text-xs text-slate-500">Only the first 500 students are shown.</p>}
    </Card>
  );
}

export default function TutorHome() {
  return (
    <AppShell role="tutor" title="Tutor">
      <div className="space-y-6">
        <Suspense fallback={<p className="text-sm text-slate-500">Loading...</p>}>
          <MyStudents />
        </Suspense>
        <Suspense fallback={<p className="text-sm text-slate-500">Loading...</p>}>
          <Body />
        </Suspense>
      </div>
    </AppShell>
  );
}
