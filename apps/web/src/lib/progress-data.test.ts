import { describe, expect, it } from "vitest";
import { childLabels, examLabel, parseChildren, parseProgress, parseResultExtras, pointMeta, progressHref, seriesName } from "./progress-data";

const S = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const E = "33333333-3333-4333-8333-333333333333";
const Q = "44444444-4444-4444-8444-444444444444";
const T = "55555555-5555-4555-8555-555555555555";
const G = "66666666-6666-4666-8666-666666666666";

const point = (o: Record<string, unknown> = {}) => ({
  booking_id: B, exam_id: E, exam_title: "GCSE Physics mock", paper: "Paper 1", subject_id: 7, subject: "Physics", level: "gcse",
  series_id: null, starts_at: "2026-11-20T09:00:00+00:00", sitting: "home", status: "present", total: 54, max_total: 80, percentage: 67.5,
  grade: "6", grades: ["9", "8", "7", "6", "5"], rank: 3, rank_cohort: 9,
  cohort: { present: 9, average: 50, lower_quartile: 40, upper_quartile: 60 }, published_at: "2026-11-25T10:00:00Z", version: 1, remarked: false,
  questions: [{ question_id: Q, parent_id: null, position: 1, max_mark: 5, option_group_id: G, mark: 4, not_attempted: false, topic_ids: [T] }], ...o,
});
const answer = (o: Record<string, unknown> = {}) => ({
  ok: true, student: { student_id: S, first_name: "Amara", index_number: "A-1" }, points: [point()],
  option_groups: [{ id: G, choose: 1 }], topics: [{ id: T, name: "Forces", subject_id: 7, level: "gcse", position: 1, retired: true }],
  series: [{ id: "s1", name: "Autumn mocks", finished_at: null }], more: false, ...o,
});

describe("parseProgress", () => {
  it("reads a good answer, normalises the date and passes status, grades and retired topics through", () => {
    const got = parseProgress(answer({ points: [point({ starts_at: "2026-11-20 09:00:00+00", status: "withdrawn" })] }));
    expect(got.ok).toBe(true);
    if (!got.ok) return;
    expect(got.data.student).toEqual({ studentId: S, firstName: "Amara", indexNumber: "A-1" });
    expect(got.data.points[0].startsAt).toBe("2026-11-20T09:00:00.000Z");
    expect(got.data.points[0].status).toBe("withdrawn");
    expect(got.data.points[0].grades).toEqual(["9", "8", "7", "6", "5"]);
    expect(got.data.points[0].questions[0]).toEqual({ questionId: Q, parentId: null, position: 1, maxMark: 5, optionGroupId: G, mark: 4, notAttempted: false, topicIds: [T] });
    expect(got.data.topics[0].retired).toBe(true);
    expect(got.data.optionGroups).toEqual([{ id: G, choose: 1 }]);
    expect(got.data.series).toEqual([{ id: "s1", name: "Autumn mocks", finishedAt: null }]);
    expect(got.data.more).toBe(false);
  });

  it("keeps no grades as null and a point with no level", () => {
    const got = parseProgress(answer({ points: [point({ grades: null, grade: null, level: null })] }));
    expect(got.ok && got.data.points[0].grades).toBeNull();
    expect(got.ok && got.data.points[0].level).toBeNull();
  });

  it("parse_progress_rejects_unexpected_shapes", () => {
    const bad = (raw: unknown) => expect(parseProgress(raw)).toEqual({ ok: false, code: expect.any(String) });
    bad(null);
    bad("x");
    bad([]);
    bad({ ok: true });
    bad(answer({ points: "x" }));
    bad(answer({ student: null }));
    bad(answer({ topics: {} }));
    bad(answer({ option_groups: 3 }));
    bad(answer({ series: null }));
    bad(answer({ points: [point({ sitting: "elsewhere" })] }));
    bad(answer({ points: [point({ level: "gcse2" })] }));
    bad(answer({ points: [point({ starts_at: "tomorrow" })] }));
    bad(answer({ points: [point({ status: 3 })] }));
    bad(answer({ points: [point({ grades: "A" })] }));
    bad(answer({ points: [point({ max_total: "80" })] }));
    bad(answer({ points: [point({ questions: [{ question_id: Q }] })] }));
    bad(answer({ points: [point(), 5] }));
    bad(answer({ topics: [{ id: T, name: "Forces", subject_id: 7, level: "nope", position: 1, retired: false }] }));
  });

  it("passes a refusal code through and treats anything else as internal", () => {
    expect(parseProgress({ ok: false, code: "not_found" })).toEqual({ ok: false, code: "not_found" });
    expect(parseProgress({ ok: false })).toEqual({ ok: false, code: "internal" });
  });

  it("takes only the keys it knows: nothing about markers or notes survives", () => {
    const got = parseProgress(answer({ points: [point({ marker_name: "Mr Patel", lead_note: "secret" })], notes: ["secret"] }));
    expect(JSON.stringify(got)).not.toContain("secret");
    expect(JSON.stringify(got)).not.toContain("Patel");
  });
});

describe("parseChildren", () => {
  it("reads the children", () => {
    expect(parseChildren({ ok: true, children: [{ student_id: S, first_name: "Amara", index_number: "A-1" }] })).toEqual([
      { studentId: S, firstName: "Amara", indexNumber: "A-1" },
    ]);
  });
  it("is null for an answer that is not one", () => {
    expect(parseChildren(null)).toBeNull();
    expect(parseChildren({ ok: false, code: "forbidden" })).toBeNull();
    expect(parseChildren({ ok: true, children: "x" })).toBeNull();
    expect(parseChildren({ ok: true, children: [{ first_name: "No id" }] })).toBeNull();
  });
});

describe("parseResultExtras", () => {
  it("reads the questions, groups and topics of one result", () => {
    const got = parseResultExtras({ ok: true, questions: point().questions, option_groups: [{ id: G, choose: 1 }], topics: answer().topics });
    expect(got.ok).toBe(true);
    if (got.ok) {
      expect(got.questions).toHaveLength(1);
      expect(got.topics[0].name).toBe("Forces");
    }
  });
  it("refuses shapes that are not right", () => {
    expect(parseResultExtras({ ok: false, code: "not_found" })).toEqual({ ok: false, code: "not_found" });
    expect(parseResultExtras({ ok: true, questions: 4 })).toEqual({ ok: false, code: "internal" });
    expect(parseResultExtras(null)).toEqual({ ok: false, code: "internal" });
  });
});

describe("childLabels", () => {
  const kid = (studentId: string, firstName: string, indexNumber: string | null) => ({ studentId, firstName, indexNumber });
  it("child_labels_add_index_when_first_names_match", () => {
    const labels = childLabels([kid("a", "Amara", "A-1"), kid("b", "Ben", "B-2"), kid("c", "Ben", "B-3")]);
    expect(labels.get("a")).toBe("Amara");
    expect(labels.get("b")).toBe("Ben (B-2)");
    expect(labels.get("c")).toBe("Ben (B-3)");
  });
  it("matches first names ignoring case and spaces at the ends", () => {
    const labels = childLabels([kid("a", "Ben", "B-2"), kid("b", " ben ", "B-3")]);
    expect(labels.get("a")).toBe("Ben (B-2)");
  });
  it("falls back when a name or index is missing", () => {
    const labels = childLabels([kid("a", "", null), kid("b", "Ben", null), kid("c", "Ben", null)]);
    expect(labels.get("a")).toBe("Your child");
    expect(labels.get("b")).toBe("Ben");
  });
});

describe("examLabel", () => {
  it("names an exam as my_result does", () => {
    expect(examLabel("GCSE Physics mock", "Paper 1")).toBe("GCSE Physics mock Paper 1");
    expect(examLabel("GCSE Physics mock", "  Paper 1  ")).toBe("GCSE Physics mock Paper 1");
    expect(examLabel("Physics Paper 1", "paper 1")).toBe("Physics Paper 1");
    expect(examLabel("Physics", "")).toBe("Physics");
    expect(examLabel("Physics", "   ")).toBe("Physics");
  });
});

describe("progressHref", () => {
  it("builds the line page address", () => {
    expect(progressHref("/account/progress", S, 7, "gcse")).toBe(`/account/progress/${S}/7/gcse`);
  });
});

describe("series on a point", () => {
  it("finds the series name, or null for none", () => {
    const series = [{ id: "s1", name: "Autumn mocks", finishedAt: null }];
    expect(seriesName(series, "s1")).toBe("Autumn mocks");
    expect(seriesName(series, null)).toBeNull();
    expect(seriesName(series, "other")).toBeNull();
  });
  it("puts the series before the date and leaves it out when there is none", () => {
    expect(pointMeta("Autumn mocks", "Fri 20 Nov 2026, 09:00", "At home")).toBe("Autumn mocks · Fri 20 Nov 2026, 09:00 · At home");
    expect(pointMeta(null, "Fri 20 Nov 2026, 09:00", "At home")).toBe("Fri 20 Nov 2026, 09:00 · At home");
  });
});
