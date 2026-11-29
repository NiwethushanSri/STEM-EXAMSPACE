import { Suspense } from "react";
import { redirect } from "next/navigation";
import { homeFor } from "@stem/shared";
import { getSessionProfile } from "@/lib/supabase/server";

/** The address emails and links give for "progress": a student's own home, or a parent's. */
async function Content(): Promise<never> {
  const me = await getSessionProfile();
  if (!me || me.status === "unconfirmed") redirect("/login");
  if (me.status === "active" && me.role === "student") redirect("/student");
  if (me.status === "active" && me.role === "parent") redirect("/parent");
  redirect(homeFor(me.role, me.status, "web-staff"));
}

export default function ProgressPage() {
  return (
    <Suspense fallback={null}>
      <Content />
    </Suspense>
  );
}
