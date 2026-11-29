export const instant = false;

import type { ReactNode } from "react";
import { StaffLayout } from "@/lib/staff-gate";

/** The progress and result pages every staff role may open (the database decides which children and results each sees). */
export default function Layout({ children }: { children: ReactNode }) {
  return <StaffLayout allowed={["owner", "admin", "teacher", "tutor"]}>{children}</StaffLayout>;
}
