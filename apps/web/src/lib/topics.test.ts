import { describe, expect, it } from "vitest";
import { moveId, parseExamTopics, parseTopicsList, tagsPayload, topicNameProblem } from "./topics";

const T1 = "11111111-2222-3333-4444-555555555551";
const T2 = "11111111-2222-3333-4444-555555555552";
const T3 = "11111111-2222-3333-4444-555555555553";
const Q1 = "aaaaaaaa-2222-3333-4444-555555555551";
const Q2 = "aaaaaaaa-2222-3333-4444-555555555552";

describe("parseTopicsList", () => {
  it("reads topics in the order sent", () => {
    expect(
      parseTopicsList({
        ok: true,
        topics: [
          { id: T1, name: "Algebra", position: 1, retired: false, questions: 3 },
          { id: T2, name: "Old", position: 2, retired: true, questions: 0 },
        ],
      }),
    ).toEqual([
      { id: T1, name: "Algebra", position: 1, retired: false, questions: 3 },
      { id: T2, name: "Old", position: 2, retired: true, questions: 0 },
    ]);
  });
  it("parse_series_and_topics_reject_unexpected_shapes (topics)", () => {
    const row = { id: T1, name: "Algebra", position: 1, retired: false, questions: 3 };
    for (const bad of [
      null,
      [],
      "x",
      { ok: false, code: "forbidden" },
      { ok: true, topics: {} },
      { ok: true, topics: [{ ...row, id: "nope" }] },
      { ok: true, topics: [{ ...row, name: 1 }] },
      { ok: true, topics: [{ ...row, retired: "no" }] },
      { ok: true, topics: [{ ...row, questions: -2 }] },
      { ok: true, topics: [{ ...row, position: "1" }] },
      { ok: true, topics: [undefined] },
    ]) {
      expect(parseTopicsList(bad)).toBeNull();
    }
  });
});

describe("parseExamTopics", () => {
  const good = {
    ok: true,
    subject_id: 3,
    level: "gcse",
    topics: [{ id: T1, name: "Algebra", retired: false }],
    questions: [{ question_id: Q1, label: "1(a)", max_mark: 4, topic_ids: [T1] }],
  };
  it("reads the topics and questions of an exam", () => {
    expect(parseExamTopics(good)).toEqual({
      subjectId: 3,
      level: "gcse",
      topics: [{ id: T1, name: "Algebra", retired: false }],
      questions: [{ questionId: Q1, label: "1(a)", maxMark: 4, topicIds: [T1] }],
    });
  });
  it("parse_series_and_topics_reject_unexpected_shapes (exam topics)", () => {
    for (const bad of [
      null,
      [],
      { ok: false, code: "level_required" },
      { ...good, level: "university" },
      { ...good, level: null },
      { ...good, subject_id: "3" },
      { ...good, topics: [{ id: "x", name: "A", retired: false }] },
      { ...good, questions: [{ question_id: Q1, label: "1", max_mark: "4", topic_ids: [] }] },
      { ...good, questions: [{ question_id: Q1, label: "1", max_mark: 4, topic_ids: ["nope"] }] },
      { ...good, questions: [{ question_id: "nope", label: "1", max_mark: 4, topic_ids: [] }] },
      { ...good, questions: "none" },
    ]) {
      expect(parseExamTopics(bad)).toBeNull();
    }
  });
});

describe("tagsPayload", () => {
  it("tags_payload_sends_only_changed_questions", () => {
    const payload = tagsPayload([
      { questionId: Q1, saved: [T1, T2], chosen: [T2, T1] }, // same set, other order: unchanged
      { questionId: Q2, saved: [T1], chosen: [T1, T3] }, // changed
    ]);
    expect(payload).toEqual([{ question_id: Q2, topic_ids: [T1, T3] }]);
  });
  it("sends an empty list to clear a question, and nothing when nothing changed", () => {
    expect(tagsPayload([{ questionId: Q1, saved: [T1], chosen: [] }])).toEqual([{ question_id: Q1, topic_ids: [] }]);
    expect(tagsPayload([{ questionId: Q1, saved: [], chosen: [] }])).toEqual([]);
    expect(tagsPayload([])).toEqual([]);
  });
});

describe("topicNameProblem", () => {
  it("wants 1 to 60 characters after trimming", () => {
    expect(topicNameProblem("   ")).not.toBeNull();
    expect(topicNameProblem("Algebra")).toBeNull();
    expect(topicNameProblem("x".repeat(60))).toBeNull();
    expect(topicNameProblem("x".repeat(61))).not.toBeNull();
  });
});

describe("moveId", () => {
  it("moves an id up or down, and stays put at the ends", () => {
    expect(moveId([T1, T2, T3], 1, "up")).toEqual([T2, T1, T3]);
    expect(moveId([T1, T2, T3], 1, "down")).toEqual([T1, T3, T2]);
    expect(moveId([T1, T2, T3], 0, "up")).toEqual([T1, T2, T3]);
    expect(moveId([T1, T2, T3], 2, "down")).toEqual([T1, T2, T3]);
  });
});
