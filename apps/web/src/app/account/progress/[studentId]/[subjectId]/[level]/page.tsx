import Link from "next/link";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { buildLines, homeFor, isExamLevel } from "@stem/shared";
import { FamilyShell } from "@/components/family/FamilyShell";
import { NotesSection } from "@/components/progress/NotesList";
import { ProgressLineView } from "@/components/progress/ProgressLineView";
import { subjectNames } from "@/lib/notes";
import { parseProgress } from "@/lib/progress-data";
import { createClient, getSessionProfile } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMBER = /^[0-9]{1,15}$/;

type Params = { studentId: string; subjectId: string; level: string };

const resultHref = (bookingId: string) => `/account/results/${bookingId}`;

async function Content({ params }: { params: Promise<Params> }) {
  const { studentId, subjectId, level } = await params;
  const me = await getSessionProfile();
  if (!me || me.status === "unconfirmed") redirect("/login");
  if (me.status !== "active" || (me.role !== "student" && me.role !== "parent")) redirect(homeFor(me.role, me.status, "web-staff"));
  // Not an id, not a subject or not a level: the same page as a child that is not theirs.
  if (!UUID.test(studentId) || !NUMBER.test(subjectId) || !isExamLevel(level)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_progress", { p_student: studentId });
  const got = error ? ({ ok: false, code: "internal" } as const) : parseProgress(data);
  // A child that is not the caller's family answers as one that does not exist.
  if (!got.ok && got.code === "not_found") notFound();

  const home = me.role === "parent" ? `/parent?child=${studentId}` : "/student";
  if (!got.ok) {
    return (
      <FamilyShell me={me} role={me.role} title="Progress">
        <Link href={home} className="text-sm text-blue-700 hover:underline">Back to my account</Link>
        <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">This progress could not be loaded. Please try again.</p>
      </FamilyShell>
    );
  }

  const line = buildLines(got.data.points).lines.find((l) => l.subjectId === Number(subjectId) && l.level === level);
  if (!line) notFound();
  const notes = got.data.notes.filter((n) => n.subjectId === line.subjectId && n.level === line.level);

  return (
    <FamilyShell me={me} role={me.role}>
      <Link href={home} className="text-sm text-blue-700 hover:underline">Back to my account</Link>
      {me.role === "parent" && <p className="mt-3 text-slate-700">For {got.data.student.firstName || "your child"}</p>}
      <div className="mt-4">
        <ProgressLineView data={got.data} line={line} resultHref={resultHref} />
      </div>
      <div className="mt-8">
        <NotesSection notes={notes} subjects={subjectNames(got.data.points)} />
      </div>
    </FamilyShell>
  );
}

export default function ProgressLinePage({ params }: { params: Promise<Params> }) {
  return (
    <Suspense fallback={null}>
      <Content params={params} />
    </Suspense>
  );
}
