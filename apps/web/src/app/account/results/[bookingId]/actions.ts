"use server";

import { revalidatePath } from "next/cache";
import { messageFor, remarkMessageFor } from "@stem/shared";
import { createClient, getSessionProfile } from "@/lib/supabase/server";
import { isUuid } from "@/lib/uuid";

/** What these actions send back; they never throw for expected failures. The message is the shared one for the code the
 * database refused with. */
export type RemarkActionResult = { ok: true } | { ok: false; message: string };

type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;

/** Calls one re-mark function as the signed-in family member (the database checks who they are and every rule again). */
async function call(bookingId: string, fn: string, args: Record<string, unknown>): Promise<RemarkActionResult> {
  const me = await getSessionProfile();
  if (!me) return { ok: false, message: messageFor("unauthenticated") };
  if ((me.role !== "student" && me.role !== "parent") || me.status !== "active") return { ok: false, message: messageFor("forbidden") };
  const supabase = await createClient();
  const { data, error } = await (supabase.rpc as unknown as Rpc)(fn, args);
  revalidatePath(`/account/results/${bookingId}`);
  if (error || !data || typeof data !== "object" || Array.isArray(data)) return { ok: false, message: remarkMessageFor("internal") };
  const a = data as { ok?: boolean; code?: string; closes_at?: string };
  if (a.ok === true) return { ok: true };
  return { ok: false, message: remarkMessageFor(a.code, a.closes_at) };
}

/** Asks for a re-mark, with an optional reason of up to 500 characters (the family's own words; markers never see them). */
export async function askForRemark(bookingId: string, reason: string): Promise<RemarkActionResult> {
  if (!isUuid(bookingId)) return { ok: false, message: remarkMessageFor("invalid_input") };
  const text = typeof reason === "string" ? reason.trim() : "";
  if (text.length > 500) return { ok: false, message: remarkMessageFor("invalid_input") };
  return call(bookingId, "remark_request", { p_booking: bookingId, ...(text ? { p_reason: text } : {}) });
}

/** Cancels the request while it waits for payment. */
export async function cancelRemark(bookingId: string, requestId: string): Promise<RemarkActionResult> {
  if (!isUuid(bookingId) || !isUuid(requestId)) return { ok: false, message: remarkMessageFor("invalid_input") };
  return call(bookingId, "remark_cancel", { p_request: requestId });
}
