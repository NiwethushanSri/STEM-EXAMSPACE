import Link from "next/link";
import { notFound } from "next/navigation";
import { buildLines, isExamLevel } from "@stem/shared";
import { NoteComposer } from "@/components/progress/NoteComposer";
import { NotesSection } from "@/components/progress/NotesList";
import { ProgressLineView } from "@/components/progress/ProgressLineView";
import { subjectNames } from "@/lib/notes";
import { StaffShell } from "@/components/progress/StaffShell";
import { STAFF_PAGE_ROLES, isUuid, parseStaffProgress, staffResultHref, staffStudentHref } from "@/lib/staff-progress";
import { requireStaff } from "@/lib/staff-gate";
import { createClient } from "@/lib/supabase/server";

const NUMBER = /^[0-9]{1,15}$/;

type Params = { studentId: string; subjectId: string; level: string };

async function Body({ params }: { params: Promise<Params> }) {
  const { studentId, subjectId, level } = await params;
  await requireStaff(STAFF_PAGE_ROLES);
  // Not an id, not a subject or not a level: the same page as a child the caller may not see.
  if (!isUuid(studentId) || !NUMBER.test(subjectId) || !isExamLevel(level)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_progress", { p_student: studentId });
  const got = error ? ({ ok: false, code: "internal" } as const) : parseStaffProgress(data);
  if (!got.ok && got.code === "not_found") notFound();

  const name = got.ok ? `${got.data.student.firstName} ${got.data.lastName}`.trim() : "";
  const back = (
    <Link href={staffStudentHref(studentId)} className="text-sm text-blue-700 hover:underline">
      {name ? `Back to ${name}` : "Back to progress"}
    </Link>
  );
  if (!got.ok) {
    return (
      <>
        {back}
        <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          This progress could not be loaded. Please try again.
        </p>
      </>
    );
  }
  const line = buildLines(got.data.points).lines.find((l) => l.subjectId === Number(subjectId) && l.level === level);
  if (!line) notFound();
  const notes = got.data.notes.filter((n) => n.subjectId === line.subjectId && n.level === line.level);
  const { role, canWriteNotes } = got.data.viewer;
  return (
    <>
      {back}
      <div className="mt-4">
        <ProgressLineView data={got.data} line={line} resultHref={staffResultHref} noPrefetch />
      </div>
      <div className="mt-8">
        <NotesSection notes={notes} subjects={subjectNames(got.data.points)} role={role}>
          {canWriteNotes && <NoteComposer studentId={studentId} subjectId={line.subjectId} level={line.level} bookingId={null} />}
        </NotesSection>
      </div>
    </>
  );
}

export default function StaffProgressLinePage({ params }: { params: Promise<Params> }) {
  return (
    <StaffShell title="Progress">
      <Body params={params} />
    </StaffShell>
  );
}
