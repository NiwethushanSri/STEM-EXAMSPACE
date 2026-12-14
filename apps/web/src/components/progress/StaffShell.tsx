import { Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { requireStaff } from "@/lib/staff-gate";
import { STAFF_PAGE_ROLES } from "@/lib/staff-progress";

async function Shell({ title, children }: { title: string; children: ReactNode }) {
  const me = await requireStaff(STAFF_PAGE_ROLES);
  return (
    <AppShell role={me.role} title={title}>
      {children}
    </AppShell>
  );
}

/** The staff look for the /staff pages: the menu is the signed-in role's own, which is known only once the session is read. */
export function StaffShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Shell title={title}>{children}</Shell>
    </Suspense>
  );
}
