import Link from "next/link";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { homeFor, topicScores } from "@stem/shared";
import { FamilyShell } from "@/components/family/FamilyShell";
import { NotesSection } from "@/components/progress/NotesList";
import { ResultDetail, type ScriptForPage } from "@/components/results/ResultDetail";
import type { Note } from "@/lib/notes";
import { parseResultExtras } from "@/lib/progress-data";
import { parseMyResult, parseScript } from "@/lib/results-family";
import { createClient, getSessionProfile } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Content({ params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params;
  const me = await getSessionProfile();
  if (!me || me.status === "unconfirmed") redirect("/login");
  if (me.status !== "active" || (me.role !== "student" && me.role !== "parent")) redirect(homeFor(me.role, me.status, "web-staff"));
  // Not an id: the same page as a booking that is not theirs.
  if (!UUID.test(bookingId)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_result", { p_booking: bookingId });
  const got = error ? ({ ok: false, code: "internal" } as const) : parseMyResult(data);
  // A booking that is not the caller's answers as one that does not exist.
  if (!got.ok && got.code === "not_found") notFound();

  let script: ScriptForPage = null;
  if (got.ok && got.result.state === "published" && got.result.status === "present") {
    const s = await supabase.rpc("result_script_get", { p_booking: bookingId });
    const parsed = s.error ? null : parseScript(s.data);
    if (parsed?.ok) script = { pages: parsed.pages, annotations: parsed.annotations };
  }

  // "Topics to revise": this paper's questions and topics, as they are now. Hidden when the paper has no topic scores.
  let scores: ReturnType<typeof topicScores> = [];
  let topicsFailed = false;
  let notes: Note[] = [];
  if (got.ok && got.result.state === "published" && got.result.status === "present") {
    const x = await supabase.rpc("my_result_extras", { p_booking: bookingId });
    const extras = x.error ? null : parseResultExtras(x.data);
    if (extras?.ok) {
      scores = topicScores(extras.questions, extras.topics, extras.optionGroups);
      notes = extras.notes;
    } else topicsFailed = true;
  }

  return (
    <FamilyShell me={me} role={me.role} title={got.ok ? undefined : "Result"}>
      <Link href="/account/results" className="text-sm text-blue-700 hover:underline">All results</Link>
      <div className="mt-4">
        {got.ok ? (
          <ResultDetail
            result={got.result}
            script={script}
            forChild={me.role === "parent"}
            topicScores={scores}
            topicsFailed={topicsFailed}
            notesSection={<NotesSection notes={notes} subjects={Object.fromEntries(notes.map((n) => [n.subjectId, got.result.subject ?? ""]))} />}
          />
        ) : (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">These results could not be loaded. Please try again.</p>
        )}
      </div>
    </FamilyShell>
  );
}

export default function ResultPage({ params }: { params: Promise<{ bookingId: string }> }) {
  return (
    <Suspense fallback={null}>
      <Content params={params} />
    </Suspense>
  );
}
