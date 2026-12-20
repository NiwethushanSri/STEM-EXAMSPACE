/** Made-up results for the results statement (Phase 4B, Task 12b), shared by its unit tests and the sample writer, so the
 * samples the owner sees are the cases the tests check. Three cases, as the task asks: a full one (12 questions, some
 * changed on review, one not attempted, re-marked, with everyone's figures), an absent one, and a hard one (a name with
 * "Ł", a 200-character exam title and 70 questions over several pages). Nothing here is real. */

import type { FamilyRemark } from "@/lib/remarks";
import type { MyResult, QuestionResult } from "@/lib/results-family";

/** The moment the samples are "made": Monday 30 November 2026, mid-morning in London. */
export const STATEMENT_NOW = new Date("2026-11-30T10:15:00.000Z");

/** A published result as my_result sends it (Asha's Maths Paper 1, three questions), with any fields replaced. */
export function statementResult(o: Partial<MyResult> = {}): MyResult {
  return {
    bookingId: "11111111-1111-4111-8111-111111111111",
    firstName: "Asha",
    indexNumber: "SE-2026-0042",
    examTitle: "Maths Paper 1",
    examCode: "MATHS-P1-2026",
    subject: "Maths",
    startsAt: "2026-11-20T09:00:00Z",
    sitting: "centre",
    state: "published",
    status: "present",
    total: 61.5,
    maxTotal: 80,
    percentage: 76.9,
    grade: "7",
    rank: 3,
    rankCohort: 42,
    cohort: { present: 42, average: 50, lowerQuartile: 40, upperQuartile: 60 },
    questions: [
      { questionId: "q1", label: "1(a)", maxMark: 4, mark: 3.5, notAttempted: false, changedOnReview: true, cohortAverage: 2.1 },
      { questionId: "q2", label: "1(b)", maxMark: 2, mark: null, notAttempted: true, changedOnReview: false, cohortAverage: null },
      { questionId: "q3", label: "2", maxMark: 6, mark: 6, notAttempted: false, changedOnReview: false, cohortAverage: 4 },
    ],
    publishedAt: "2026-11-25T10:00:00Z",
    version: 1,
    remarked: false,
    remark: null,
    ...o,
  };
}

/** A re-mark the family asked for, paid for and had done, which changed the mark: what the family's page tells them about
 * it. The statement says only "Re-marked"; none of this is ever printed. */
export const DONE_REMARK: FamilyRemark = {
  requestId: "22222222-2222-4222-8222-222222222222",
  state: "done",
  feePence: 1500,
  canRequest: false,
  closesAt: "2026-12-04T23:59:00Z",
  requestedAt: "2026-11-26T08:30:00Z",
  doneAt: "2026-11-27T16:00:00Z",
  changed: true,
};

/** One question per entry: its label, the mark (null with no response), the marks available, everyone's average, and
 * whether the mark was changed on review. */
type Part = [label: string, mark: number | null, max: number, average: number | null, changed?: boolean];

function questions(key: string, parts: Part[]): QuestionResult[] {
  return parts.map(([label, mark, max, average, changed], i) => ({
    questionId: `${key}-q${i + 1}`,
    label,
    maxMark: max,
    mark,
    notAttempted: mark === null,
    changedOnReview: changed === true,
    cohortAverage: average,
  }));
}

/** The total, marks available and percentage of some questions, so they always agree. */
function totals(qs: QuestionResult[]): Pick<MyResult, "total" | "maxTotal" | "percentage"> {
  const total = qs.reduce((sum, q) => sum + (q.mark ?? 0), 0);
  const maxTotal = qs.reduce((sum, q) => sum + (q.maxMark ?? 0), 0);
  return { total, maxTotal, percentage: Math.round((total / maxTotal) * 1000) / 10 };
}

/** The full case: 12 questions, three changed on review and one with no response, re-marked (and republished), with
 * everyone's figures and a rank. */
export function fullStatement(): MyResult {
  const qs = questions("full", [
    ["1(a)", 3, 4, 2.6],
    ["1(b)", 2, 2, 1.4, true],
    ["2", 5, 6, 3.9],
    ["3(a)", 1, 3, 1.8, true],
    ["3(b)", null, 2, 0.9],
    ["4", 7, 8, 5.2],
    ["5(a)", 4, 5, 3.1],
    ["5(b)(i)", 2.5, 3, 1.7, true],
    ["5(b)(ii)", 3, 4, 2.2],
    ["6", 6, 7, 4.4],
    ["7", 4, 6, 3.3],
    ["8", 9, 10, 6],
  ]);
  return statementResult({
    bookingId: "33333333-3333-4333-8333-333333333333",
    firstName: "Amara",
    examTitle: "GCSE Mathematics Higher Paper 2 (Calculator)",
    examCode: "MATHS-H2-2026",
    subject: "Maths",
    startsAt: "2026-11-20T09:00:00Z",
    sitting: "centre",
    ...totals(qs),
    grade: "7",
    rank: 5,
    rankCohort: 38,
    cohort: { present: 38, average: 39.2, lowerQuartile: 31.5, upperQuartile: 47 },
    questions: qs,
    publishedAt: "2026-11-28T09:30:00Z",
    version: 2,
    remarked: true,
    remark: DONE_REMARK,
  });
}

/** The absent case: no marks, so the status stands in for the figures. The exam's own figures still come with it. */
export function absentStatement(): MyResult {
  return statementResult({
    bookingId: "44444444-4444-4444-8444-444444444444",
    firstName: "Ben",
    indexNumber: "SE-2026-0043",
    examTitle: "English Language Paper 1",
    examCode: "ENG-P1-2026",
    subject: "English",
    startsAt: "2026-11-18T13:30:00Z",
    sitting: "home",
    status: "absent",
    total: null,
    maxTotal: null,
    percentage: null,
    grade: null,
    rank: null,
    rankCohort: null,
    cohort: { present: 26, average: 44.5, lowerQuartile: 36, upperQuartile: 53 },
    questions: [],
  });
}

/** A first name with "Ł", long and double-barrelled. */
export const HARD_FIRST_NAME = "Łucja-Małgorzata Wiśniewska-Featherstonehaugh";
/** An exam title of exactly 200 characters. */
export const HARD_TITLE =
  "Combined Science: Trilogy (Higher Tier) Paper 2 – Chemistry and Physics, with all required practicals, set as the Autumn mock for each centre and for candidates sitting at home in November 2026, Set B";
/** A question label long enough to wrap in its column. */
export const HARD_LONG_LABEL = "11(b) Explain, using the particle model and the data in Table 3, why the pressure of the gas rises as it is heated";
/** How many questions the hard case has. */
export const HARD_QUESTIONS = 70;

/** The hard case: the "Ł" name, the 200-character title, a long exam code and 70 questions (two long labels, some changed
 * on review, some with no response, some with no average), a rank among 1,234 and a percentage to work on. */
export function hardStatement(): MyResult {
  const maxes = [2, 3, 4, 6, 1];
  const parts: Part[] = Array.from({ length: HARD_QUESTIONS }, (_, i) => {
    const label = i === 21 ? HARD_LONG_LABEL : i === 44 ? "23(a) Calculate the energy transferred, giving your answer in kilojoules" : `${Math.floor(i / 2) + 1}(${i % 2 ? "b" : "a"})`;
    const max = maxes[i % maxes.length];
    const mark = i % 17 === 5 ? null : (i * 7) % (max + 1);
    const average = i % 13 === 0 ? null : Math.round(max * (0.35 + ((i * 3) % 5) / 10) * 10) / 10;
    return [label, mark, max, average, i === 21 || i % 11 === 3];
  });
  const qs = questions("hard", parts);
  return statementResult({
    bookingId: "55555555-5555-4555-8555-555555555555",
    firstName: HARD_FIRST_NAME,
    indexNumber: "SE-2026-0999",
    examTitle: HARD_TITLE,
    examCode: "CSCI-TRILOGY-HIGHER-PAPER-2-AUTUMN-MOCKS-2026-SET-B",
    subject: "Combined Science",
    startsAt: "2026-11-24T08:45:00Z",
    sitting: "home",
    ...totals(qs),
    grade: "4-4",
    rank: 117,
    rankCohort: 1234,
    cohort: { present: 1234, average: 61.4, lowerQuartile: 48.5, upperQuartile: 74 },
    questions: qs,
    publishedAt: "2026-11-27T12:00:00Z",
  });
}
