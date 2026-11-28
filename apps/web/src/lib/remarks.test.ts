import { describe, expect, it } from "vitest";
import { parseFamilyRemark, parseMarkers, parseRemarks, remarkActions, remarkText, type FamilyRemark } from "./remarks";

const ID = "11111111-1111-4111-8111-111111111111";
const E = "22222222-2222-4222-8222-222222222222";
const B = "33333333-3333-4333-8333-333333333333";

const remark = (o: Partial<FamilyRemark> = {}): FamilyRemark => ({
  requestId: null, state: null, feePence: 500, canRequest: true, closesAt: "2026-11-04T00:00:00Z", requestedAt: null, doneAt: null, changed: null, ...o,
});

describe("remarkText", () => {
  it("remark_text_per_state", () => {
    expect(remarkText(remark({ requestId: ID, state: "requested", canRequest: false, requestedAt: "2026-11-03T10:00:00Z" }))).toBe(
      "You asked for a re-mark on 3 November 2026. The fee of £5.00 is due.",
    );
    expect(remarkText(remark({ requestId: ID, state: "paid", canRequest: false }))).toBe("The re-mark is under way.");
    expect(remarkText(remark({ requestId: ID, state: "marking", canRequest: false }))).toBe("The re-mark is under way.");
    expect(remarkText(remark({ requestId: ID, state: "done", canRequest: false, doneAt: "2026-11-10T10:00:00Z", changed: true }))).toBe(
      "Re-marked on 10 November 2026. The mark changed.",
    );
    expect(remarkText(remark({ requestId: ID, state: "done", canRequest: false, doneAt: "2026-11-10T10:00:00Z", changed: false }))).toBe(
      "Re-marked on 10 November 2026. The mark did not change.",
    );
    expect(remarkText(remark({ requestId: ID, state: "refused", canRequest: false }))).toBe("Your request for a re-mark was refused.");
    expect(remarkText(remark({ canRequest: false }))).toBe("Re-marks for this exam closed on 3 November 2026.");
    expect(remarkText(remark())).toBe("You can ask for a re-mark until 3 November 2026. The fee is £5.00.");
  });
  it("says nothing of a change until the re-mark is done (Ruling R21)", () => {
    expect(remarkText(remark({ requestId: ID, state: "marking", canRequest: false, changed: true }))).toBe("The re-mark is under way.");
    expect(remarkText(remark({ requestId: ID, state: "done", canRequest: false, doneAt: "2026-11-10T10:00:00Z", changed: null }))).toBe(
      "Re-marked on 10 November 2026.",
    );
  });
});

describe("parseFamilyRemark", () => {
  const raw = { request_id: ID, state: "requested", fee_pence: 500, can_request: false, closes_at: "2026-11-04T00:00:00Z", requested_at: "2026-11-03T10:00:00Z", done_at: null, changed: null };
  it("reads the eight keys and nothing else", () => {
    expect(parseFamilyRemark({ ...raw, marker_name: "Eve" })).toEqual({
      requestId: ID, state: "requested", feePence: 500, canRequest: false, closesAt: "2026-11-04T00:00:00Z", requestedAt: "2026-11-03T10:00:00Z", doneAt: null, changed: null,
    });
  });
  it("is null for none and for shapes that are not one", () => {
    for (const bad of [null, undefined, "x", 3, [], { ...raw, state: "nope" }, { ...raw, fee_pence: "5" }]) expect(parseFamilyRemark(bad)).toBeNull();
  });
});

const row = (o: Record<string, unknown> = {}) => ({
  id: ID, exam_id: E, exam_title: "Maths Paper 1", booking_id: B, name: "Asha Rao", index_number: "SE-2026-0001", state: "requested", fee_pence: 500,
  requested_at: "2026-11-03T10:00:00Z", reason: "I think a page was missed", paid_at: null, marker_name: null, done_at: null, total_before: null,
  total_after: null, changed: null, refund_due: false, refunded_at: null, ...o,
});

describe("parseRemarks", () => {
  it("parse_remarks_rejects_unexpected_shapes", () => {
    const ok = parseRemarks({ ok: true, requests: [row(), row({ id: E, state: "done", total_before: 20, total_after: 22, changed: true, refund_due: true })], more: true });
    expect(ok?.more).toBe(true);
    expect(ok?.requests.map((r) => [r.state, r.name, r.reason, r.totalAfter, r.refundDue])).toEqual([
      ["requested", "Asha Rao", "I think a page was missed", null, false],
      ["done", "Asha Rao", "I think a page was missed", 22, true],
    ]);
    for (const bad of [
      null, "x", [], { ok: false, code: "forbidden" }, { ok: true }, { ok: true, requests: "x" },
      { ok: true, requests: [row({ state: "weird" })] },
      { ok: true, requests: [row({ id: "not-an-id" })] },
      { ok: true, requests: [row({ fee_pence: -1 })] },
      { ok: true, requests: [row(), 5] },
    ]) {
      expect(parseRemarks(bad)).toBeNull();
    }
  });
});

describe("parseMarkers", () => {
  it("reads the marker list and rejects the rest", () => {
    expect(parseMarkers({ ok: true, markers: [{ marker_id: ID, name: "Rema One" }] })).toEqual([{ id: ID, name: "Rema One" }]);
    expect(parseMarkers({ ok: true, markers: [] })).toEqual([]);
    for (const bad of [null, { ok: false }, { ok: true, markers: [{ marker_id: "x", name: "A" }] }, { ok: true, markers: "x" }]) expect(parseMarkers(bad)).toBeNull();
  });
});

describe("remarkActions", () => {
  const r = (o: Record<string, unknown>) => parseRemarks({ ok: true, requests: [row(o)], more: false })!.requests[0];
  it("offers what the state allows", () => {
    expect(remarkActions(r({}))).toEqual(["pay", "refuse"]);
    expect(remarkActions(r({ state: "paid" }))).toEqual(["assign", "refuse"]);
    expect(remarkActions(r({ state: "marking" }))).toEqual(["take_back"]);
    expect(remarkActions(r({ state: "done", refund_due: true }))).toEqual(["refund"]);
    expect(remarkActions(r({ state: "done", refund_due: true, refunded_at: "2026-11-12T10:00:00Z" }))).toEqual([]);
    expect(remarkActions(r({ state: "refused", refund_due: true }))).toEqual(["refund"]);
    expect(remarkActions(r({ state: "cancelled" }))).toEqual([]);
  });
});
