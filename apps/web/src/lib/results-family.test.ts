import { describe, expect, it } from "vitest";
import { markText, ordinal, parseMyResult, parseMyResults, parseScript, rankText, resultSummary } from "./results-family";

const B = "11111111-1111-4111-8111-111111111111";
const E = "22222222-2222-4222-8222-222222222222";
const Q = "33333333-3333-4333-8333-333333333333";
const P1 = "44444444-4444-4444-8444-444444444441";
const P2 = "44444444-4444-4444-8444-444444444442";

const listRow = (o: Record<string, unknown> = {}) => ({
  booking_id: B, first_name: "Asha", exam_id: E, exam_title: "Maths Paper 1", subject: "Maths", starts_at: "2026-11-20T09:00:00Z",
  sitting: "centre", state: "published", status: "present", total: 61.5, max_total: 80, percentage: 76.9, grade: "7",
  published_at: "2026-11-25T10:00:00Z", version: 1, remarked: false, ...o,
});

describe("rankText", () => {
  it("rank_text_and_too_few", () => {
    expect(rankText(3, 42, "centre")).toBe("3rd of 42 who sat at a centre");
    expect(rankText(1, 5, "home")).toBe("1st of 5 who sat at home");
    expect(rankText(null, null, "home")).toBe("Too few candidates to compare.");
    expect(rankText(null, 4, "centre")).toBe("Too few candidates to compare.");
    expect(rankText(2, null, "centre")).toBe("Too few candidates to compare.");
  });
  it("ordinals read as English does", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111, 112].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th", "112th"]);
  });
});

describe("markText", () => {
  it("mark_text_no_response_and_halves", () => {
    expect(markText(null, true)).toBe("No response");
    // Not attempted wins over a stale mark.
    expect(markText(2, true)).toBe("No response");
    expect(markText(3.5, false)).toBe("3.5");
    expect(markText(0, false)).toBe("0");
    expect(markText(4, false)).toBe("4");
  });
});

describe("parseMyResults", () => {
  it("keeps the rows it knows and drops the rest", () => {
    const r = parseMyResults({ ok: true, more: false, results: [listRow(), listRow({ sitting: "mars" }), "x", listRow({ state: "being_checked", status: null, total: null, grade: null })] });
    expect(r?.results.map((x) => [x.bookingId, x.state, x.total, x.status])).toEqual([[B, "published", 61.5, "present"], [B, "being_checked", null, null]]);
    expect(parseMyResults({ ok: false })).toBeNull();
    expect(parseMyResults(null)).toBeNull();
  });
});

describe("parseMyResult", () => {
  const full = {
    ok: true, booking_id: B, first_name: "Asha", index_number: "SE-2026-0001", exam_title: "Maths Paper 1", exam_code: "M1", subject: "Maths",
    starts_at: "2026-11-20T09:00:00Z", sitting: "home", state: "published", status: "present", total: 61.5, max_total: 80, percentage: 76.9,
    grade: "7", rank: 1, rank_cohort: 5, cohort: { present: 5, average: 50, lower_quartile: 40, upper_quartile: 60 },
    questions: [
      { question_id: Q, label: "1(a)", max_mark: 4, mark: 3.5, not_attempted: false, changed_on_review: true, cohort_average: 2.1 },
      { question_id: P1, label: "1(b)", max_mark: 2, mark: null, not_attempted: true, changed_on_review: false, cohort_average: null },
    ],
    published_at: "2026-11-25T10:00:00Z", version: 2, remarked: true,
  };
  it("reads exactly the answer's keys", () => {
    const r = parseMyResult(full);
    expect(r.ok && r.result.questions).toEqual([
      { questionId: Q, label: "1(a)", maxMark: 4, mark: 3.5, notAttempted: false, changedOnReview: true, cohortAverage: 2.1 },
      { questionId: P1, label: "1(b)", maxMark: 2, mark: null, notAttempted: true, changedOnReview: false, cohortAverage: null },
    ]);
    expect(r.ok && [r.result.rank, r.result.rankCohort, r.result.cohort, r.result.remarked, r.result.indexNumber]).toEqual([1, 5, { present: 5, average: 50, lowerQuartile: 40, upperQuartile: 60 }, true, "SE-2026-0001"]);
  });
  it("being checked has no marks", () => {
    const r = parseMyResult({ ...full, state: "being_checked", status: null, total: null, max_total: null, percentage: null, grade: null, rank: null, rank_cohort: null, cohort: null, questions: [], remarked: null });
    expect(r.ok && [r.result.state, r.result.status, r.result.total, r.result.cohort, r.result.questions, r.result.remarked]).toEqual(["being_checked", null, null, null, [], false]);
  });
  it("gives the refusal code, and internal for nonsense", () => {
    expect(parseMyResult({ ok: false, code: "not_found" })).toEqual({ ok: false, code: "not_found" });
    expect(parseMyResult({ ok: true })).toEqual({ ok: false, code: "internal" });
    expect(parseMyResult("x")).toEqual({ ok: false, code: "internal" });
  });
});

describe("parseScript", () => {
  it("gives each annotation a stable id from its page and place (Ruling R14)", () => {
    const raw = {
      ok: true,
      pages: [{ page_id: P1, number: 1, has_picture: true }, { page_id: P2, number: 2, has_picture: false }],
      annotations: [
        { page_id: P1, page_rotation: 0, kind: "tick", x: 0.1, y: 0.2, points: null, text: null, question_id: Q },
        { page_id: P1, page_rotation: 0, kind: "pen", x: 0.1, y: 0.2, points: [[0.1, 0.2], [0.3, 0.4]], text: null, question_id: null },
        { page_id: P2, page_rotation: 0, kind: "text", x: 0.5, y: 0.5, points: null, text: "Well set out", question_id: null },
        { page_id: P2, page_rotation: 0, kind: "nonsense", x: 0.5, y: 0.5, points: null, text: null, question_id: null },
      ],
    };
    const a = parseScript(raw);
    const b = parseScript(raw);
    expect(a.ok && a.pages).toEqual([{ page_id: P1, n: 1, has_picture: true }, { page_id: P2, n: 2, has_picture: false }]);
    expect(a.ok && a.annotations.map((x) => [x.id, x.kind, x.text, x.points])).toEqual([
      [`${P1}-0`, "tick", undefined, undefined],
      [`${P1}-1`, "pen", undefined, [[0.1, 0.2], [0.3, 0.4]]],
      [`${P2}-2`, "text", "Well set out", undefined],
    ]);
    expect(a).toEqual(b);
  });
  it("gives the refusal code", () => {
    expect(parseScript({ ok: false, code: "not_available" })).toEqual({ ok: false, code: "not_available" });
    expect(parseScript({ ok: true, pages: [] })).toEqual({ ok: false, code: "internal" });
  });
});

describe("resultSummary", () => {
  it("says what a row holds", () => {
    expect(resultSummary({ state: "being_checked", status: null, total: null, maxTotal: null, grade: null })).toBe("These results are being checked again.");
    expect(resultSummary({ state: "published", status: "absent", total: null, maxTotal: null, grade: null })).toBe("Absent");
    expect(resultSummary({ state: "published", status: "present", total: 61.5, maxTotal: 80, grade: "7" })).toBe("61.5 out of 80, Grade 7");
  });
});
