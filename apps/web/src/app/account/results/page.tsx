import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { homeFor } from "@stem/shared";
import { Frame } from "@/components/bookings/Frame";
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
    <Frame signedIn>
      <Link href={homeFor(me.role, me.status, "web-staff")} className="text-sm text-blue-700 hover:underline">Back to my account</Link>
      <h1 className="mt-3 text-2xl font-semibold">Results</h1>
      <div className="mt-6">
        {list ? (
          <FamilyResults rows={list.results} parent={me.role === "parent"} />
        ) : (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Your results could not be loaded. Please try again.</p>
        )}
      </div>
    </Frame>
  );
}

export default function ResultsPage() {
  return (
    <Suspense fallback={null}>
      <Content />
    </Suspense>
  );
}
