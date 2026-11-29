import Link from "next/link";
import { Suspense } from "react";
import { remarkMessageFor } from "@stem/shared";
import { AppShell, Card } from "@/components/AppShell";
import { RemarksTable } from "@/components/results/RemarksTable";
import { parseRemarks } from "@/lib/remarks";
import { requireStaff } from "@/lib/staff-gate";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/uuid";

type SearchParams = Promise<{ exam?: string | string[] }>;

/** Every re-mark request, newest first (remarks_list; admins, and the database checks again). */
async function Body({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(["admin", "owner"]);
  const { exam } = await searchParams;
  const first = Array.isArray(exam) ? exam[0] : exam;
  const initialExam = isUuid(first) ? first : "";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remarks_list", {});
  const list = error ? null : parseRemarks(data);
  const refused =
    !error && data && typeof data === "object" && !Array.isArray(data) && (data as { ok?: unknown }).ok === false
      ? remarkMessageFor(String((data as { code?: unknown }).code ?? ""))
      : null;
  return (
    <div className="space-y-5">
      <Link href="/admin/results" className="text-sm text-blue-700 underline">
        All results
      </Link>
      {refused ? (
        <Card>
          <p className="text-sm text-slate-700">{refused}</p>
        </Card>
      ) : !list ? (
        <Card>
          <p role="alert" className="text-sm text-red-700">
            The re-mark requests could not be loaded. Refresh the page to try again.
          </p>
        </Card>
      ) : (
        <Card title="Re-mark requests">
          <RemarksTable rows={list.requests} more={list.more} initialExam={initialExam} />
        </Card>
      )}
    </div>
  );
}

/** The re-marks page for admins and the owner: record payment, refuse, assign a marker, take back and record a refund. */
export default function RemarksPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <AppShell role="admin" title="Re-marks">
      <Suspense fallback={<p className="text-sm text-slate-500">Loading the re-marks...</p>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
