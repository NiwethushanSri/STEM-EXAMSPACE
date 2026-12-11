import Link from "next/link";
import { DeleteAccountButton } from "@/components/AccountActions";
import { Badge, Card } from "@/components/AppShell";
import { STATUS_LABEL, STATUS_TONE } from "@/components/bookings/status";
import { ChildSwitch } from "@/components/progress/ChildSwitch";
import { NewNotes } from "@/components/progress/NewNotes";
import { ProgressCards } from "@/components/progress/ProgressCards";
import { ReportButton } from "@/components/progress/ReportButton";
import { FamilyResults } from "@/components/results/FamilyResults";
import { SITTING_MODE_LABEL } from "@/lib/exam-form";
import { familyHome, type FamilyBookingRow, type HomeExam } from "@/lib/family-home";
import { formatLondon } from "@/lib/money";
import { parseChildren, parseProgress } from "@/lib/progress-data";
import { parseMyResults } from "@/lib/results-family";
import { requireStaff } from "@/lib/staff-gate";
import { createClient } from "@/lib/supabase/server";

const familyResultHref = (bookingId: string) => `/account/results/${bookingId}`;

type Row = Omit<FamilyBookingRow, "exam"> & { exam: FamilyBookingRow["exam"] | NonNullable<FamilyBookingRow["exam"]>[] };

function ExamList({ exams, empty, testId }: { exams: HomeExam[]; empty: string; testId: string }) {
  if (exams.length === 0) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {exams.map((e) => (
        <li key={e.bookingId} data-testid={testId} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
          <span>
            <span className="font-medium text-slate-900">{e.examTitle}</span>
            {e.childName && <span className="ml-2 text-slate-600">For {e.childName}</span>}
            <span className="block text-slate-500">
              {formatLondon(e.startsAt)} · {SITTING_MODE_LABEL[e.sitting]}
            </span>
          </span>
          <Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge>
        </li>
      ))}
    </ul>
  );
}

/** The child the parent chose in `?child=`: that one when it is one of theirs, else the first (never an error page). */
function chosenChild<T extends { studentId: string }>(children: T[], wanted: string | string[] | undefined): T | undefined {
  const id = Array.isArray(wanted) ? wanted[0] : wanted;
  return children.find((c) => c.studentId === id) ?? children[0];
}

/**
 * The home of a signed-in student or parent: their next exams, past exams, progress, latest results, and the way to book.
 * A parent sees one child at a time (the switch, `?child=`); a student sees themself.
 */
export async function FamilyHomeBody({ role, searchParams }: { role: "student" | "parent"; searchParams?: Promise<{ child?: string | string[] }> }) {
  const me = await requireStaff([role]);
  const wanted = (await searchParams)?.child;
  const supabase = await createClient();
  // Row level security limits this to the student's own bookings, or a parent's linked children.
  const { data, error } = await supabase
    .from("bookings")
    .select("id, status, student_id, sitting, exam:exams(title, starts_at)")
    .order("created_at", { ascending: false });
  const allRows = ((data ?? []) as unknown as Row[]).map((r) => ({ ...r, exam: Array.isArray(r.exam) ? (r.exam[0] ?? null) : r.exam }));

  // The children (a student gets themself), and the one chosen. If they cannot be read the home still shows, unfiltered.
  const { data: childrenData, error: childrenError } = await supabase.rpc("my_children");
  const children = childrenError ? null : parseChildren(childrenData);
  const child = children ? chosenChild(children, wanted) : undefined;
  // A parent sees one child's bookings and results at a time.
  const rows = role === "parent" && child ? allRows.filter((r) => r.student_id === child.studentId) : allRows;
  const bookingIds = new Set(rows.map((r) => r.id));

  // A parent sees each child's first name. If the names cannot be read, the rows say "your child" and the exams still show.
  let firstNames: Map<string, string> | undefined;
  if (role === "parent") {
    firstNames = new Map();
    const ids = [...new Set(rows.map((r) => r.student_id).filter(Boolean))];
    if (ids.length) {
      const { data: ps, error: namesError } = await supabase.from("profiles").select("id, first_name").in("id", ids);
      if (!namesError) for (const p of ps ?? []) firstNames.set(p.id, p.first_name);
    }
  }

  // The latest three results (the database lists them newest first), and a student's own index number for the card.
  const { data: resultsData, error: resultsError } = await supabase.rpc("my_results");
  const parsedResults = resultsError ? null : parseMyResults(resultsData);
  const results = parsedResults && role === "parent" && child ? { ...parsedResults, results: parsedResults.results.filter((r) => bookingIds.has(r.bookingId)) } : parsedResults;

  // The chosen child's published progress.
  const progressAnswer = child ? await supabase.rpc("my_progress", { p_student: child.studentId }) : null;
  const progress = progressAnswer && !progressAnswer.error ? parseProgress(progressAnswer.data) : null;
  let indexNumber: string | null = null;
  if (role === "student") {
    const { data: details } = await supabase.from("student_details").select("index_number").eq("profile_id", me.id).maybeSingle();
    indexNumber = details?.index_number ?? null;
  }

  const { upcoming, past } = familyHome(rows, new Date(), firstNames);
  return (
    <div className="space-y-6">
      {role === "parent" && children && child && <ChildSwitch options={children} current={child.studentId} />}
      {indexNumber && (
        <Card title="Your account">
          <dl className="text-sm">
            <dt className="font-medium text-slate-500">Index number</dt>
            <dd data-testid="home-index" className="mt-0.5 text-lg font-semibold text-slate-900">{indexNumber}</dd>
          </dl>
          <Link href={`/cards/${me.id}`} className="mt-3 inline-block text-sm font-medium text-blue-700 underline">My index card</Link>
        </Card>
      )}
      {error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Your exams could not be loaded. Please try again.</p>
      ) : (
        <>
          {upcoming.length === 0 && past.length === 0 && (
            <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">No exams booked yet.</p>
          )}
          <Card title="Your next exams">
            <ExamList exams={upcoming} empty="No exams coming up." testId="home-upcoming" />
          </Card>
          <Card title="Past exams">
            <ExamList exams={past} empty="No past exams yet." testId="home-past" />
          </Card>
        </>
      )}
      {child && progress?.ok && <NewNotes notes={progress.data.notes} points={progress.data.points} studentId={child.studentId} now={new Date()} />}
      {(children === null || (child && (progress === null || !progress.ok || progress.data.points.length > 0))) && (
        <Card title="Your progress">
          {child && progress?.ok ? (
            <div className="space-y-4">
              <ProgressCards data={progress.data} hrefBase="/account/progress" resultHref={familyResultHref} />
              {/* The chosen child's report, made in the browser from what this card shows. */}
              <ReportButton data={progress.data} />
            </div>
          ) : (
            <p role="alert" className="text-sm text-red-700">Your progress could not be loaded. Please try again.</p>
          )}
        </Card>
      )}
      <Card title="Your latest results">
        {results ? (
          <>
            <FamilyResults rows={results.results} parent={role === "parent"} limit={3} />
            <Link href="/account/results" className="mt-3 inline-block text-sm font-medium text-blue-700 underline">All results</Link>
          </>
        ) : (
          <p role="alert" className="text-sm text-red-700">Your results could not be loaded. Please try again.</p>
        )}
      </Card>
      <Card title="Book an exam">
        <p className="mb-3 text-sm text-slate-600">See the timetable and choose an exam.</p>
        <Link href="/exams" className="text-sm font-medium text-blue-700 underline">Book an exam</Link>
      </Card>
      {/* Students and parents can delete their own account from their home (the old /account/home carried this). */}
      <p className="pt-2 text-center text-sm">
        <DeleteAccountButton />
      </p>
    </div>
  );
}
