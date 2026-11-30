import { describe, expect, it } from "vitest";
import { NOBODY_TO_TELL, orderSeries, parseSeriesList, parseTellPreview, seriesNameProblem, tellParentsDone, tellParentsQuestion } from "./levels-series";

const A = "11111111-2222-3333-4444-555555555555";
const B = "66666666-2222-3333-4444-555555555555";

describe("parseSeriesList", () => {
  it("reads the series list as the database sends it", () => {
    expect(
      parseSeriesList({
        ok: true,
        more: false,
        series: [
          { id: A, name: "Summer mocks 2027", finished_at: null, exams: 4 },
          { id: B, name: "Winter mocks 2026", finished_at: "2026-12-20T10:00:00Z", exams: 0 },
        ],
      }),
    ).toEqual({
      more: false,
      series: [
        { id: A, name: "Summer mocks 2027", finished: false, exams: 4 },
        { id: B, name: "Winter mocks 2026", finished: true, exams: 0 },
      ],
    });
  });

  it("parse_series_and_topics_reject_unexpected_shapes (series)", () => {
    const row = { id: A, name: "Summer mocks", finished_at: null, exams: 1 };
    for (const bad of [
      null,
      undefined,
      "x",
      [],
      { ok: false, code: "forbidden" },
      { ok: true, series: "no", more: false },
      { ok: true, series: [], more: "no" },
      { ok: true, series: [{ ...row, id: "not-a-uuid" }], more: false },
      { ok: true, series: [{ ...row, name: 7 }], more: false },
      { ok: true, series: [{ ...row, exams: -1 }], more: false },
      { ok: true, series: [{ ...row, exams: "3" }], more: false },
      { ok: true, series: [{ ...row, finished_at: 5 }], more: false },
      { ok: true, series: [null], more: false },
    ]) {
      expect(parseSeriesList(bad)).toBeNull();
    }
  });
});

describe("orderSeries", () => {
  it("lists open series first and finished ones after, each keeping its order", () => {
    const s = [
      { id: "a", name: "A", finished: true, exams: 1 },
      { id: "b", name: "B", finished: false, exams: 1 },
      { id: "c", name: "C", finished: true, exams: 1 },
      { id: "d", name: "D", finished: false, exams: 1 },
    ];
    expect(orderSeries(s).map((x) => x.id)).toEqual(["b", "d", "a", "c"]);
  });
});

describe("seriesNameProblem", () => {
  it("wants 3 to 80 characters after trimming", () => {
    expect(seriesNameProblem("  ab ")).not.toBeNull();
    expect(seriesNameProblem("abc")).toBeNull();
    expect(seriesNameProblem("x".repeat(80))).toBeNull();
    expect(seriesNameProblem("x".repeat(81))).not.toBeNull();
  });
});

describe("Tell parents", () => {
  it("reads the preview as series_tell_parents_preview sends it, and nothing else", () => {
    expect(parseTellPreview({ ok: true, children: 12, parents: 15, already_told: 3 })).toEqual({ children: 12, parents: 15, alreadyTold: 3 });
    expect(parseTellPreview({ ok: true, children: 0, parents: 0, already_told: 0 })).toEqual({ children: 0, parents: 0, alreadyTold: 0 });
    for (const bad of [
      null,
      [],
      { ok: false, code: "forbidden" },
      { ok: true, children: -1, parents: 0, already_told: 0 },
      { ok: true, children: 1.5, parents: 2, already_told: 0 },
      { ok: true, children: "1", parents: 2, already_told: 0 },
      { ok: true, children: 1, parents: 2 },
    ]) {
      expect(parseTellPreview(bad)).toBeNull();
    }
  });

  it("says how many children's parents will be emailed, and how many were queued", () => {
    expect(tellParentsQuestion(12)).toBe("This will email the parents of 12 children.");
    expect(tellParentsQuestion(1)).toBe("This will email the parents of 1 child.");
    expect(tellParentsDone(12)).toBe("Queued emails to the parents of 12 children.");
    expect(tellParentsDone(1)).toBe("Queued emails to the parents of 1 child.");
    expect(tellParentsDone(0)).toBe(NOBODY_TO_TELL);
  });
});
