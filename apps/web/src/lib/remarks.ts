/** Phase 4A, Task 10: re-marks. What the family page reads of my_result's `remark` and what the admin's page reads of
 * remarks_list and remark_markers (Tasks 8 and 9). The parsers keep exactly the keys those functions answer with, so
 * nothing unexpected reaches a page; the database has already decided what each side may see. */

import { remarkLastDay, remarkMessageFor } from "@stem/shared";
import { formatMoney } from "@/lib/money";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const time = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown): string | null => (typeof v === "string" && UUID.test(v) ? v : null);

export const REMARK_STATES = ["requested", "paid", "marking", "done", "refused", "cancelled"] as const;
export type RemarkState = (typeof REMARK_STATES)[number];
const isState = (v: unknown): v is RemarkState => REMARK_STATES.includes(v as RemarkState);

export const STATE_LABEL: Record<RemarkState, string> = {
  requested: "Waiting for payment",
  paid: "Paid",
  marking: "Being re-marked",
  done: "Done",
  refused: "Refused",
  cancelled: "Cancelled",
};

const UK_DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric" });
const day = (ts: string | null): string => (ts && !Number.isNaN(Date.parse(ts)) ? UK_DAY.format(new Date(ts)) : "");

// ---------------------------------------------------------------------------------------------------------------------
// The family's side: my_result's remark.
// ---------------------------------------------------------------------------------------------------------------------

export type FamilyRemark = {
  /** The family's own request, to cancel it; null with no request. */
  requestId: string | null;
  state: RemarkState | null;
  feePence: number | null;
  canRequest: boolean;
  closesAt: string | null;
  requestedAt: string | null;
  doneAt: string | null;
  /** Only once the re-mark is done. */
  changed: boolean | null;
};

/** my_result's `remark`: null for none and for a shape that is not one. */
export function parseFamilyRemark(raw: unknown): FamilyRemark | null {
  const d = obj(raw);
  if (!d) return null;
  const st = d.state === null ? null : isState(d.state) ? d.state : undefined;
  if (st === undefined) return null;
  const fee = d.fee_pence === null ? null : num(d.fee_pence);
  if (d.fee_pence !== null && fee === null) return null;
  return {
    requestId: uuid(d.request_id),
    state: st,
    feePence: fee,
    canRequest: d.can_request === true,
    closesAt: time(d.closes_at),
    requestedAt: time(d.requested_at),
    doneAt: time(d.done_at),
    changed: typeof d.changed === "boolean" ? d.changed : null,
  };
}

/** The one sentence a family reads for its re-mark. Whether the mark changed is told only once the re-mark is done. */
export function remarkText(r: FamilyRemark): string {
  switch (r.state) {
    case "requested":
      return `You asked for a re-mark on ${day(r.requestedAt)}. The fee of ${formatMoney(r.feePence ?? 0)} is due.`;
    case "paid":
    case "marking":
      return "The re-mark is under way.";
    case "done": {
      const when = `Re-marked on ${day(r.doneAt)}.`;
      return r.changed === null ? when : `${when} ${r.changed ? "The mark changed." : "The mark did not change."}`;
    }
    case "refused":
      return "Your request for a re-mark was refused.";
    case "cancelled":
      return "";
    default:
      if (!r.canRequest) return remarkMessageFor("too_late", r.closesAt);
      return `You can ask for a re-mark until ${remarkLastDay(r.closesAt) ?? "the closing date"}. ${
        r.feePence ? `The fee is ${formatMoney(r.feePence)}.` : "There is no fee."
      }`;
  }
}

/** Whether a family's result page shows the re-mark box (Ruling R15, R27): not while the results are being checked, and
 * only when re-marks were opened for the exam (there is a `remark`). */
export const remarkBoxShown = (resultState: "published" | "being_checked", r: FamilyRemark | null): r is FamilyRemark =>
  resultState === "published" && r !== null;

// ---------------------------------------------------------------------------------------------------------------------
// The admin's side: remarks_list and remark_markers.
// ---------------------------------------------------------------------------------------------------------------------

export type RemarkRow = {
  id: string;
  examId: string;
  examTitle: string;
  bookingId: string;
  name: string | null;
  indexNumber: string | null;
  state: RemarkState;
  feePence: number;
  requestedAt: string;
  /** The family's own words; admins only, never shown to markers. */
  reason: string | null;
  paidAt: string | null;
  markerName: string | null;
  doneAt: string | null;
  totalBefore: number | null;
  totalAfter: number | null;
  changed: boolean | null;
  refundDue: boolean;
  refundedAt: string | null;
};

function parseRow(x: unknown): RemarkRow | null {
  const r = obj(x);
  if (!r) return null;
  const id = uuid(r.id);
  const examId = uuid(r.exam_id);
  const bookingId = uuid(r.booking_id);
  const examTitle = str(r.exam_title);
  const fee = num(r.fee_pence);
  const requestedAt = time(r.requested_at);
  if (!id || !examId || !bookingId || !examTitle || !isState(r.state) || fee === null || fee < 0 || !requestedAt) return null;
  return {
    id,
    examId,
    examTitle,
    bookingId,
    name: str(r.name),
    indexNumber: str(r.index_number),
    state: r.state,
    feePence: fee,
    requestedAt,
    reason: str(r.reason),
    paidAt: time(r.paid_at),
    markerName: str(r.marker_name),
    doneAt: time(r.done_at),
    totalBefore: num(r.total_before),
    totalAfter: num(r.total_after),
    changed: typeof r.changed === "boolean" ? r.changed : null,
    refundDue: r.refund_due === true,
    refundedAt: time(r.refunded_at),
  };
}

/** remarks_list's answer; null for a refusal, and for any shape not known (one bad row spoils the list, so a request is
 * never hidden by a parser). */
export function parseRemarks(raw: unknown): { requests: RemarkRow[]; more: boolean } | null {
  const d = obj(raw);
  if (!d || d.ok !== true || !Array.isArray(d.requests)) return null;
  const requests: RemarkRow[] = [];
  for (const x of d.requests) {
    const r = parseRow(x);
    if (!r) return null;
    requests.push(r);
  }
  return { requests, more: d.more === true };
}

/** remark_markers' answer: who may re-mark this script; null for a refusal or a shape not known. */
export function parseMarkers(raw: unknown): { id: string; name: string }[] | null {
  const d = obj(raw);
  if (!d || d.ok !== true || !Array.isArray(d.markers)) return null;
  const out: { id: string; name: string }[] = [];
  for (const x of d.markers) {
    const m = obj(x);
    const id = uuid(m?.marker_id);
    if (!m || !id) return null;
    out.push({ id, name: str(m.name) ?? "Unnamed marker" });
  }
  return out;
}

export type RemarkAction = "pay" | "refuse" | "assign" | "take_back" | "refund";

/** What an admin may do with a request now, in the order the buttons read. A refund is offered while one is owed and not
 * yet recorded. */
export function remarkActions(r: Pick<RemarkRow, "state" | "refundDue" | "refundedAt">): RemarkAction[] {
  if (r.state === "requested") return ["pay", "refuse"];
  if (r.state === "paid") return ["assign", "refuse"];
  if (r.state === "marking") return ["take_back"];
  if ((r.state === "done" || r.state === "refused") && r.refundDue && !r.refundedAt) return ["refund"];
  return [];
}

export const REMARK_FILTERS = ["all", "requested", "paid", "marking", "done", "refused", "cancelled", "refund"] as const;
export type RemarkFilter = (typeof REMARK_FILTERS)[number];
export const FILTER_LABEL: Record<RemarkFilter, string> = {
  all: "All",
  requested: "Waiting for payment",
  paid: "Paid, to assign",
  marking: "Being re-marked",
  done: "Done",
  refused: "Refused",
  cancelled: "Cancelled",
  refund: "Refund owed",
};

export function matchesFilter(r: Pick<RemarkRow, "state" | "refundDue" | "refundedAt">, f: RemarkFilter): boolean {
  if (f === "all") return true;
  if (f === "refund") return r.refundDue && !r.refundedAt;
  return r.state === f;
}
