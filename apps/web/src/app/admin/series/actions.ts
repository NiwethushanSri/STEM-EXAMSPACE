"use server";

import type { ProgressResult } from "@/lib/levels-series";
import { finishSeries, saveSeries } from "@/lib/levels-series-server";
import { requireStaff } from "@/lib/staff-gate";

/** Admins add and rename a series. */
export async function saveSeriesAction(id: string | null, name: string): Promise<ProgressResult> {
  await requireStaff(["admin", "owner"]);
  return saveSeries(id, name);
}

/** Admins mark a series finished, or reopen it. */
export async function finishSeriesAction(id: string, finished: boolean): Promise<ProgressResult> {
  await requireStaff(["admin", "owner"]);
  return finishSeries(id, finished);
}
