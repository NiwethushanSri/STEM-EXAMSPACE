"use server";

import type { ProgressResult, TellPreview } from "@/lib/levels-series";
import { finishSeries, saveSeries, tellParents, tellParentsPreview } from "@/lib/levels-series-server";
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

/** Admins see how many children's parents "Tell parents" would email for a finished series. */
export async function tellParentsPreviewAction(id: string): Promise<{ ok: true; preview: TellPreview } | { ok: false; message: string }> {
  await requireStaff(["admin", "owner"]);
  return tellParentsPreview(id);
}

/** Admins tell the parents, with the count they were shown; a changed count comes back with the new one. */
export async function tellParentsAction(id: string, children: number): Promise<{ ok: true; message: string } | { ok: false; message: string; preview?: TellPreview }> {
  await requireStaff(["admin", "owner"]);
  return tellParents(id, children);
}
