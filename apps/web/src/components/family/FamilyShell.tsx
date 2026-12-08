import type { ReactNode } from "react";
import { roleLabel } from "@stem/shared";
import { AppShell, ShellUserProvider } from "@/components/AppShell";
import type { SessionProfile } from "@/lib/supabase/server";

/** The signed-in family frame for pages outside /student and /parent (results, bookings): the same slim shell, menu,
 * name and Sign out as the family home, so a signed-in student or parent never lands on the public site header.
 * The page has already checked that `me` is an active student or parent. */
export function FamilyShell({ me, role, title, children }: { me: SessionProfile; role: "student" | "parent"; title?: string; children: ReactNode }) {
  return (
    <ShellUserProvider user={{ name: `${me.firstName} ${me.lastName}`.trim(), roleLabel: roleLabel(role) }}>
      <AppShell role={role} title={title}>
        {children}
      </AppShell>
    </ShellUserProvider>
  );
}
