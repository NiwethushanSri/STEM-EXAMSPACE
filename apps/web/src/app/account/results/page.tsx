import { Suspense } from "react";
import { redirect } from "next/navigation";
import { homeFor } from "@stem/shared";
import { FamilyShell } from "@/components/family/FamilyShell";
import { FamilyResults } from "@/components/results/FamilyResults";
import { parseMyResults } from "@/lib/results-family";
import { createClient, getSessionProfile } from "@/lib/supabase/server";

async function Content() {
  const me = await getSessionProfile();
  if (!me || me.status === "unconfirmed") redirect("/login");
  if (me.status !== "active" || (me.role !== "student" && me.role !== "parent")) redirect(homeFor(me.role, me.status, "web-staff"));

  // The database answers for the signed-in student's own results, or a parent's linked children's.
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_results");
  const list = error ? null : parseMyResults(data);

  return (
    <FamilyShell me={me} role={me.role} title="Results">
      {list ? (
        <FamilyResults rows={list.results} parent={me.role === "parent"} />
      ) : (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Your results could not be loaded. Please try again.</p>
      )}
    </FamilyShell>
  );
}

export default function ResultsPage() {
  return (
    <Suspense fallback={null}>
      <Content />
    </Suspense>
  );
}
