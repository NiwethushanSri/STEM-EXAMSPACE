import { describe, expect, it } from "vitest";
import {
  CHART_NOTE,
  DIFFERENT_PAPER,
  FORECAST_LABEL,
  FORECAST_POINTS,
  NO_TOPICS_TO_REVISE,
  REVISE_COUNT,
  REVISE_MAX_PERCENT,
  REVISE_MIN_AVAILABLE,
  buildLines,
  countedQuestions,
  forecast,
  isDifferentPaper,
  lineStrengths,
  lineSummary,
  samePaper,
  topicScores,
  topicsToRevise,
  type OptionGroup,
  type ProgressLine,
  type ProgressPoint,
  type ProgressQuestion,
  type Topic,
  type TopicScore,
} from "./progress-lines";

const topic = (id: string, position: number, name = id): Topic => ({
  id,
  name,
  subjectId: 1,
  level: "gcse",
  position,
  retired: false,
});

let qn = 0;
const q = (over: Partial<ProgressQuestion> & { maxMark: number | null }): ProgressQuestion => ({
  questionId: `q${++qn}`,
  parentId: null,
  position: qn,
  optionGroupId: null,
  mark: 0,
  notAttempted: false,
  topicIds: [],
  ...over,
});

const score = (topicId: string, gained: number, available: number): TopicScore => ({
  topicId,
  name: topicId,
  gained,
  available,
  questions: 1,
  percent: Math.round((gained / available) * 1000) / 10,
});

const point = (over: Partial<ProgressPoint> = {}): ProgressPoint => ({
  bookingId: "b1",
  examId: "e1",
  examTitle: "Mock",
  paper: "Paper 1",
  subjectId: 1,
  subject: "Physics",
  level: "gcse",
  seriesId: null,
  startsAt: "2026-10-01T09:00:00Z",
  sitting: "centre",
  status: "present",
  total: 50,
  maxTotal: 100,
  percentage: 50,
  grade: "5",
  grades: ["9", "8", "7", "6", "5", "4", "3", "2", "1"],
  rank: null,
  rankCohort: null,
  cohort: null,
  publishedAt: "2026-10-10T09:00:00Z",
  version: 1,
  remarked: false,
  questions: [],
  ...over,
});

const line = (points: ProgressPoint[]): ProgressLine => ({
  subjectId: 1,
  subject: "Physics",
  level: "gcse",
  points,
  others: [],
});

const NUM = ["9", "8", "7", "6", "5", "4", "3", "2", "1"];
const LET = ["A*", "A", "B", "C", "D", "E"];
const gp = (n: number, grade: string | null, grades: string[] | null = NUM) =>
  point({ bookingId: `b${n}`, startsAt: `2026-1${n}-01T09:00:00Z`, grade, grades });

describe("topicScores", () => {
  it("topic_score_is_marks_over_available", () => {
    const qs = [
      q({ maxMark: 4, mark: 3, topicIds: ["f"] }),
      q({ maxMark: 6, mark: 3, topicIds: ["f"] }),
      q({ maxMark: 5, mark: 5, topicIds: ["e"] }),
    ];
    const s = topicScores(qs, [topic("e", 2), topic("f", 1)], []);
    expect(s).toEqual([
      { topicId: "f", name: "f", gained: 6, available: 10, questions: 2, percent: 60 },
      { topicId: "e", name: "e", gained: 5, available: 5, questions: 1, percent: 100 },
    ]);
  });

  it("question_with_two_topics_counts_for_both", () => {
    const qs = [q({ maxMark: 4, mark: 2, topicIds: ["a", "b"] })];
    const s = topicScores(qs, [topic("a", 1), topic("b", 2)], []);
    expect(s.map((x) => [x.topicId, x.gained, x.available])).toEqual([
      ["a", 2, 4],
      ["b", 2, 4],
    ]);
  });

  it("uses the leaves of a question with parts and ignores unknown topics", () => {
    const parent = q({ maxMark: null, mark: null });
    const qs = [
      parent,
      q({ parentId: parent.questionId, maxMark: 2, mark: 2, topicIds: ["a", "zzz"] }),
      q({ parentId: parent.questionId, maxMark: 3, mark: 1, topicIds: ["a"] }),
    ];
    expect(topicScores(qs, [topic("a", 1)], [])).toEqual([
      { topicId: "a", name: "a", gained: 3, available: 5, questions: 2, percent: 60 },
    ]);
  });

  it("optional_question_not_chosen_counts_for_nothing", () => {
    const groups: OptionGroup[] = [{ id: "g", choose: 2 }];
    const mk = (marks: number[]) =>
      marks.map((m, i) => q({ maxMark: 5, mark: m, optionGroupId: "g", position: i + 1, topicIds: ["a"] }));
    // 5, 0 and 4: the 0 question counts for nothing.
    let qs = mk([5, 0, 4]);
    expect([...countedQuestions(qs, groups)].sort()).toEqual([qs[0].questionId, qs[2].questionId].sort());
    expect(topicScores(qs, [topic("a", 1)], groups)).toEqual([
      { topicId: "a", name: "a", gained: 9, available: 10, questions: 2, percent: 90 },
    ]);
    // All three answered 5, 4, 4: the later 4 counts for nothing.
    qs = mk([5, 4, 4]);
    expect([...countedQuestions(qs, groups)].sort()).toEqual([qs[0].questionId, qs[1].questionId].sort());
    expect(topicScores(qs, [topic("a", 1)], groups)[0]).toMatchObject({ gained: 9, available: 10 });
  });

  it("counts a top-level question's parts together and ungrouped questions always", () => {
    const groups: OptionGroup[] = [{ id: "g", choose: 1 }];
    const p1 = q({ maxMark: null, mark: null, optionGroupId: "g", position: 1 });
    const a = q({ parentId: p1.questionId, maxMark: 2, mark: 1 });
    const b = q({ parentId: p1.questionId, maxMark: 2, mark: 1 });
    const p2 = q({ maxMark: 3, mark: 3, optionGroupId: "g", position: 2 });
    const free = q({ maxMark: 1, mark: 0, position: 3 });
    const set = countedQuestions([p1, a, b, p2, free], groups);
    expect(set.has(p2.questionId)).toBe(true);
    expect(set.has(a.questionId)).toBe(false);
    expect(set.has(b.questionId)).toBe(false);
    expect(set.has(free.questionId)).toBe(true);
    expect(set.has(p1.questionId)).toBe(false);
  });

  it("no_response_counts_as_zero", () => {
    const qs = [
      q({ maxMark: 4, mark: 4, topicIds: ["a"] }),
      q({ maxMark: 4, mark: 3, notAttempted: true, topicIds: ["a"] }),
      q({ maxMark: 2, mark: null, topicIds: ["a"] }),
    ];
    expect(topicScores(qs, [topic("a", 1)], [])[0]).toMatchObject({ gained: 4, available: 10, percent: 40 });
  });

  it("rounds to one decimal place, half up, without float error", () => {
    const at = (gained: number) =>
      topicScores([q({ maxMark: 10000, mark: gained, topicIds: ["a"] })], [topic("a", 1)], [])[0].percent;
    expect(at(7995)).toBe(80);
    expect(at(7994)).toBe(79.9);
    expect(at(1)).toBe(0);
  });

  it("no_topics_means_no_section", () => {
    const qs = [q({ maxMark: 4, mark: 1 }), q({ maxMark: 4, mark: 2 })];
    expect(topicScores(qs, [topic("a", 1)], [])).toEqual([]);
    expect(topicsToRevise([])).toEqual([]);
    // tags, but none qualify: the section shows its sentence
    const good = topicScores([q({ maxMark: 10, mark: 9, topicIds: ["a"] })], [topic("a", 1)], []);
    expect(good.length).toBe(1);
    expect(topicsToRevise(good)).toEqual([]);
    expect(NO_TOPICS_TO_REVISE).toBe("No topics to revise on this paper.");
  });
});

describe("topicsToRevise", () => {
  it("revise_needs_3_marks_and_under_80_percent", () => {
    const list = topicsToRevise([
      score("two", 0, 2), // 0% of 2 marks: not enough marks
      score("eighty", 8, 10), // 80.0%: never listed
      score("under", 799, 1000), // 79.9%: listed
      score("three", 0, 3), // exactly 3 marks: listed
    ]);
    expect(list.map((s) => s.topicId)).toEqual(["three", "under"]);
    expect(REVISE_MIN_AVAILABLE).toBe(3);
    expect(REVISE_MAX_PERCENT).toBe(80);
  });

  it("revise_ties_go_to_more_marks_available", () => {
    const list = topicsToRevise([score("small", 3, 6), score("big", 5, 10), score("mid", 4, 8)]);
    expect(list.map((s) => s.topicId)).toEqual(["big", "mid", "small"]);
  });

  it("ties on percent and marks keep topic position order", () => {
    const list = topicsToRevise([score("first", 3, 6), score("second", 3, 6)]);
    expect(list.map((s) => s.topicId)).toEqual(["first", "second"]);
  });

  it("revise_lists_three_at_most", () => {
    const list = topicsToRevise([score("a", 1, 10), score("b", 2, 10), score("c", 3, 10), score("d", 4, 10)]);
    expect(list.map((s) => s.topicId)).toEqual(["a", "b", "c"]);
    expect(REVISE_COUNT).toBe(3);
  });
});

describe("lineStrengths", () => {
  const topics = [topic("a", 1), topic("b", 2), topic("c", 3), topic("d", 4)];
  const withScores = (...marks: number[][]) =>
    marks.map((m) =>
      point({
        questions: m.map((mark, i) => q({ maxMark: 10, mark, topicIds: [topics[i].id] })),
      }),
    );

  it("sums across the line's points; 4 topics give 3 strongest and 1 weakest", () => {
    const l = line(withScores([10, 8, 6, 2], [10, 6, 4, 2]));
    const r = lineStrengths(l, topics, []);
    expect(r.strongest.map((s) => s.topicId)).toEqual(["a", "b", "c"]);
    expect(r.weakest.map((s) => s.topicId)).toEqual(["d"]);
    expect(r.strongest[1]).toMatchObject({ gained: 14, available: 20, questions: 2, percent: 70 });
  });

  it("ties go to more marks available, then topic position", () => {
    const pts = [
      point({
        questions: [
          q({ maxMark: 4, mark: 2, topicIds: ["b"] }),
          q({ maxMark: 10, mark: 5, topicIds: ["c"] }),
          q({ maxMark: 10, mark: 5, topicIds: ["a"] }),
        ],
      }),
    ];
    const r = lineStrengths(line(pts), topics, []);
    expect(r.strongest.map((s) => s.topicId)).toEqual(["a", "c", "b"]);
    expect(r.weakest).toEqual([]);
  });

  it("ignores others and returns nothing when nothing is tagged", () => {
    const l = { ...line([point()]), others: withScores([0, 0, 0, 0]) };
    expect(lineStrengths(l, topics, [])).toEqual({ strongest: [], weakest: [] });
  });
});

describe("lines", () => {
  it("lines_group_by_subject_and_level_oldest_first", () => {
    const pts = [
      point({ bookingId: "b3", startsAt: "2026-12-01T09:00:00Z" }),
      point({ bookingId: "b1", startsAt: "2026-10-01T09:00:00Z" }),
      point({ bookingId: "b2", startsAt: "2026-10-01T09:00:00Z" }),
      point({ bookingId: "m1", subjectId: 2, subject: "Maths", level: "a_level" }),
      point({ bookingId: "m2", subjectId: 2, subject: "Maths", level: "gcse" }),
    ];
    const { lines, singles } = buildLines(pts);
    expect(singles).toEqual([]);
    expect(lines.map((l) => `${l.subject}/${l.level}`)).toEqual(["Maths/gcse", "Maths/a_level", "Physics/gcse"]);
    expect(lines[2].points.map((p) => p.bookingId)).toEqual(["b1", "b2", "b3"]);
  });

  it("absent_and_other_statuses_go_under_the_line", () => {
    const { lines } = buildLines([
      point({ bookingId: "b2", startsAt: "2026-11-01T09:00:00Z" }),
      point({ bookingId: "a2", status: "absent", total: null, percentage: null, startsAt: "2026-11-20T09:00:00Z" }),
      point({ bookingId: "a1", status: "withdrawn", total: null, percentage: null, startsAt: "2026-10-20T09:00:00Z" }),
      point({ bookingId: "b1", startsAt: "2026-10-01T09:00:00Z" }),
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0].points.map((p) => p.bookingId)).toEqual(["b1", "b2"]);
    expect(lines[0].others.map((p) => p.bookingId)).toEqual(["a1", "a2"]);
  });

  it("line_with_only_absent_results_still_shows", () => {
    const { lines } = buildLines([point({ bookingId: "a1", status: "absent", total: null, percentage: null })]);
    expect(lines).toHaveLength(1);
    expect(lines[0].points).toEqual([]);
    expect(lines[0].others.map((p) => p.bookingId)).toEqual(["a1"]);
    expect(lineSummary(lines[0])).toBe("");
    expect(forecast(lines[0])).toBeNull();
    expect(lineStrengths(lines[0], [topic("a", 1)], [])).toEqual({ strongest: [], weakest: [] });
  });

  it("no_level_means_a_single_result", () => {
    const { lines, singles } = buildLines([
      point({ bookingId: "s1", level: null }),
      point({ bookingId: "s2", level: null, status: "absent" }),
      point({ bookingId: "b1" }),
    ]);
    expect(lines).toHaveLength(1);
    expect(singles.map((p) => p.bookingId)).toEqual(["s1", "s2"]);
  });
});

describe("papers", () => {
  it("same_paper_ignores_case_and_end_spaces", () => {
    const a = point({ paper: "Paper 1 " });
    expect(samePaper(a, point({ paper: " paper 1" }))).toBe(true);
    expect(samePaper(a, point({ paper: "Paper 2" }))).toBe(false);
    expect(samePaper(a, point({ paper: "Paper 1", maxTotal: 80 }))).toBe(false);
    expect(samePaper(a, point({ paper: "Paper 1", subjectId: 2 }))).toBe(false);
    expect(samePaper(a, point({ paper: "Paper 1", level: "a_level" }))).toBe(false);
  });

  it("different_paper_when_no_boundaries", () => {
    expect(isDifferentPaper(point({ grades: null, grade: null }))).toBe(true);
    expect(isDifferentPaper(point())).toBe(false);
    expect(DIFFERENT_PAPER).toBe("different paper");
  });
});

describe("forecast", () => {
  it("forecast_needs_three_graded_points", () => {
    expect(forecast(line([gp(1, "5"), gp(2, "6")]))).toBeNull();
    expect(forecast(line([gp(1, "5"), gp(2, "6"), gp(3, null, null)]))).toBeNull();
    expect(forecast(line([gp(1, "5"), gp(2, "6"), gp(3, "6")]))).not.toBeNull();
    expect(FORECAST_POINTS).toBe(3);
    expect(FORECAST_LABEL).toBe("An estimate from mock results, not a prediction of the real exam");
    expect(CHART_NOTE).toBe("Papers differ in difficulty. Grades allow for that; percentages do not.");
  });

  it("forecast_is_lowest_to_highest_of_the_last_three", () => {
    expect(forecast(line([gp(1, "5"), gp(2, "6"), gp(3, "6"), gp(4, "7")]))).toEqual({
      low: "6",
      high: "7",
      text: "Likely 6 to 7",
    });
    expect(forecast(line([gp(1, "6"), gp(2, "6"), gp(3, "6")]))).toEqual({ low: "6", high: "6", text: "Likely 6" });
    // letters: best first
    expect(forecast(line([gp(1, "B", LET), gp(2, "A", LET), gp(3, "C", LET)]))).toMatchObject({
      low: "C",
      high: "A",
      text: "Likely C to A",
    });
    // U sits below the lowest listed grade
    expect(forecast(line([gp(1, "U", NUM), gp(2, "3", NUM), gp(3, "4", NUM)]))).toMatchObject({
      low: "U",
      high: "4",
      text: "Likely U to 4",
    });
  });

  it("no_forecast_when_grade_names_differ", () => {
    expect(forecast(line([gp(1, "5", NUM), gp(2, "6", NUM), gp(3, "A", LET)]))).toBeNull();
    // the earlier mismatch is outside the last three
    expect(forecast(line([gp(1, "C", LET), gp(2, "5", NUM), gp(3, "6", NUM), gp(4, "6", NUM)]))).not.toBeNull();
  });
});

describe("lineSummary", () => {
  it("summary_uses_grades_only_when_all_three_have_them", () => {
    expect(lineSummary(line([gp(1, "4"), gp(2, "5"), gp(3, "6"), gp(4, "6")]))).toBe("Grade 5 → 6 → 6");
    const noGrade = point({ bookingId: "x", grade: null, grades: null, percentage: 71.5 });
    const first = point({ bookingId: "y", percentage: 62, grade: "5" });
    const second = point({ bookingId: "z", percentage: 62.4, grade: "5" });
    expect(lineSummary(line([first, second, noGrade]))).toBe("62% → 62% → 72%");
    expect(lineSummary(line([first, noGrade]))).toBe("62% → 72%");
    expect(lineSummary(line([gp(1, "5")]))).toBe("Grade 5");
  });
});
