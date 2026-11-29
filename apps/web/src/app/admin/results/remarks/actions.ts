"use server";

import { revalidatePath } from "next/cache";
import { remarkMessageFor } from "@stem/shared";
import { reasonProblem } from "@/lib/exception-queue";
import { parseMarkers } from "@/lib/remarks";
import { requireStaff } from "@/lib/staff-gate";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/uuid";

/** What these actions send back; they never throw for expected failures. The message is the shared one for the code the
 * database refused with. */
export type RemarkAdminResult = { ok: true; message: string } | { ok: false; message: string };
export type MarkersResult = { ok: true; markers: { id: string; name: string }[] } | { ok: false; message: string };

type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
type Answer = Record<string, unknown>;

const GENERIC = remarkMessageFor("internal");

/** Calls one re-mark function as the signed-in admin (the database checks the admin and every rule again). Null when the
 * call failed or its answer is not an object. */
async function call(fn: string, args: Record<string, unknown>): Promise<Answer | null> {
  const supabase = await createClient();
  const { data, error } = await (supabase.rpc as unknown as Rpc)(fn, args);
  if (error || !data || typeof data !== "object" || Array.isArray(data)) return null;
  return data as Answer;
}

function refresh(examId?: string) {
  revalidatePath("/admin/results/remarks");
  if (examId) revalidatePath(`/admin/results/${examId}`);
}

async function run(fn: string, args: Record<string, unknown>, done: (a: Answer) => string): Promise<RemarkAdminResult> {
  const a = await call(fn, args);
  refresh();
  if (!a) return { ok: false, message: GENERIC };
  if (a.ok === true) return { ok: true, message: done(a) };
  return { ok: false, message: remarkMessageFor(typeof a.code === "string" ? a.code : null, typeof a.closes_at === "string" ? a.closes_at : null) };
}

/** A note or reason: 3 to 300 characters, trimmed. Null when it is not. */
function noted(text: string): string | null {
  return typeof text === "string" && reasonProblem(text, true) === null ? text.trim() : null;
}

/** Records that the fee was paid, with a note of how (3 to 300 characters). */
export async function recordRemarkPayment(requestId: string, note: string): Promise<RemarkAdminResult> {
  await requireStaff(["admin", "owner"]);
  const n = noted(note);
  if (!isUuid(requestId)) return { ok: false, message: GENERIC };
  if (!n) return { ok: false, message: remarkMessageFor("reason_required") };
  return run("remark_mark_paid", { p_request: requestId, p_note: n }, (a) => (a.already === true ? "The payment was already recorded." : "The payment is recorded."));
}

/** Refuses a request, with a reason of 3 to 300 characters. */
export async function refuseRemark(requestId: string, reason: string): Promise<RemarkAdminResult> {
  await requireStaff(["admin", "owner"]);
  const n = noted(reason);
  if (!isUuid(requestId)) return { ok: false, message: GENERIC };
  if (!n) return { ok: false, message: remarkMessageFor("reason_required") };
  return run("remark_refuse", { p_request: requestId, p_reason: n }, (a) => (a.already === true ? "This request was already refused." : "The request is refused."));
}

/** Takes a request back from its marker, so it can be given to another: it goes back to paid. A reason of 3 to 300
 * characters. */
export async function takeBackRemark(requestId: string, reason: string): Promise<RemarkAdminResult> {
  await requireStaff(["admin", "owner"]);
  const n = noted(reason);
  if (!isUuid(requestId)) return { ok: false, message: GENERIC };
  if (!n) return { ok: false, message: remarkMessageFor("reason_required") };
  return run("remark_take_back", { p_request: requestId, p_reason: n }, () => "The request is taken back. You can assign it to another marker.");
}

/** Records that a refund owed was paid back, with a note of how (3 to 300 characters). */
export async function recordRemarkRefund(requestId: string, note: string): Promise<RemarkAdminResult> {
  await requireStaff(["admin", "owner"]);
  const n = noted(note);
  if (!isUuid(requestId)) return { ok: false, message: GENERIC };
  if (!n) return { ok: false, message: remarkMessageFor("reason_required") };
  return run("remark_refund_recorded", { p_request: requestId, p_note: n }, (a) => (a.already === true ? "The refund was already recorded." : "The refund is recorded."));
}

/** The markers who may re-mark this request's script (remark_markers). */
export async function listRemarkMarkers(requestId: string): Promise<MarkersResult> {
  await requireStaff(["admin", "owner"]);
  if (!isUuid(requestId)) return { ok: false, message: GENERIC };
  const a = await call("remark_markers", { p_request: requestId });
  if (!a) return { ok: false, message: GENERIC };
  if (a.ok !== true) return { ok: false, message: remarkMessageFor(typeof a.code === "string" ? a.code : null) };
  const markers = parseMarkers(a);
  return markers ? { ok: true, markers } : { ok: false, message: GENERIC };
}

/** Gives the paid request's script to one marker. */
export async function assignRemarkMarker(requestId: string, markerId: string): Promise<RemarkAdminResult> {
  await requireStaff(["admin", "owner"]);
  if (!isUuid(requestId) || !isUuid(markerId)) return { ok: false, message: GENERIC };
  return run("remark_assign", { p_request: requestId, p_marker: markerId }, () => "The re-mark is given to the marker.");
}

/** Sets the exam's re-mark fee in pence (0 to 100,000; 0 makes a request paid at once); null closes re-marks. A reason
 * is optional (3 to 300 characters). */
export async function setRemarkFee(examId: string, feePence: number | null, reason: string): Promise<RemarkAdminResult> {
  await requireStaff(["admin", "owner"]);
  if (!isUuid(examId)) return { ok: false, message: GENERIC };
  if (feePence !== null && (!Number.isSafeInteger(feePence) || feePence < 0 || feePence > 100000)) return { ok: false, message: remarkMessageFor("invalid_input") };
  const problem = reasonProblem(reason ?? "", false);
  if (problem) return { ok: false, message: problem };
  const text = (reason ?? "").trim();
  const a = await call("remark_fee_set", { p_exam: examId, p_fee_pence: feePence, ...(text ? { p_reason: text } : {}) });
  refresh(examId);
  if (!a) return { ok: false, message: GENERIC };
  if (a.ok !== true) return { ok: false, message: remarkMessageFor(typeof a.code === "string" ? a.code : null) };
  return { ok: true, message: feePence === null ? "Re-marks are closed for this exam." : "The re-mark fee is saved." };
}
