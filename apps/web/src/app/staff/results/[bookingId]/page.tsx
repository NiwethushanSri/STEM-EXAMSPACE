import Link from "next/link";
import { notFound } from "next/navigation";
import { topicScores } from "@stem/shared";
import { ResultDetail, type ScriptForPage } from "@/components/results/ResultDetail";
import { StaffShell } from "@/components/progress/StaffShell";
import { parseResultExtras } from "@/lib/progress-data";
import { parseScript } from "@/lib/results-family";
import { STAFF_PAGE_ROLES, isUuid, parseStaffResult, staffStudentHref } from "@/lib/staff-progress";
import { requireStaff } from "@/lib/staff-gate";
import { createClient } from "@/lib/supabase/server";

/**
 * One published result for staff, with the marked script. Opening the script is recorded by the database
 * (staff_result_script_get writes one audit row each time it returns the script), so it is read in exactly one place:
 * here, once per render, and only when the result has marks to show. Nothing else calls it: not a layout, not a metadata
 * function, and no link to this page is prefetched.
 */
async function Body({ params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params;
  await requireStaff(STAFF_PAGE_ROLES);
  if (!isUuid(bookingId)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_result", { p_booking: bookingId });
  const got = error ? ({ ok: false, code: "internal" } as const) : parseStaffResult(data);
  // A result the caller may not see answers as one that does not exist.
  if (!got.ok && got.code === "not_found") notFound();
  if (!got.ok) {
    return (
      <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
        These results could not be loaded. Please try again.
      </p>
    );
  }

  const shown = got.result.state === "published" && got.result.status === "present";
  let script: ScriptForPage = null;
  let scriptFailed = false;
  let scores: ReturnType<typeof topicScores> = [];
  let topicsFailed = false;
  if (shown) {
    const s = await supabase.rpc("staff_result_script_get", { p_booking: bookingId });
    const parsed = s.error ? null : parseScript(s.data);
    if (parsed?.ok) script = { pages: parsed.pages, annotations: parsed.annotations };
    // "not_available" is the answer for a result with no script to show; anything else is a read that failed.
    else scriptFailed = !(parsed && parsed.code === "not_available");
    const x = await supabase.rpc("staff_result_extras", { p_booking: bookingId });
    const extras = x.error ? null : parseResultExtras(x.data);
    if (extras?.ok) scores = topicScores(extras.questions, extras.topics, extras.optionGroups);
    else topicsFailed = true;
  }

  const name = `${got.result.firstName} ${got.lastName}`.trim();
  return (
    <>
      <Link href={staffStudentHref(got.studentId)} className="text-sm text-blue-700 hover:underline">
        {`Back to ${name || "progress"}`}
      </Link>
      <div className="mt-4 space-y-6">
        <ResultDetail result={got.result} script={script} forChild={false} viewer="staff" lastName={got.lastName} topicScores={scores} topicsFailed={topicsFailed} />
        {scriptFailed && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            The script could not be loaded. Please try again.
          </p>
        )}
      </div>
    </>
  );
}

export default function StaffResultPage({ params }: { params: Promise<{ bookingId: string }> }) {
  return (
    <StaffShell title="Result">
      <Body params={params} />
    </StaffShell>
  );
}
