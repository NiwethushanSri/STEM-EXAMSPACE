/** Made-up progress data for the progress report (Phase 4B, Task 12), shared by its unit tests and the sample writer, so
 * the samples the owner sees are the cases the tests check. Three cases, as document-style-brief.md asks: a full one
 * (several subjects and levels, a line with many points, a line with one point, new results, an edited note and a
 * tutor's note), an empty one, and a hard one (a very long name with "Ł", a very long exam title, a note that is one
 * unbroken long link). Nothing here is real. */

import type { ExamLevel, ProgressPoint, ProgressQuestion, Topic } from "@stem/shared";
import type { Note } from "@/lib/notes";
import type { ProgressData, SeriesRef } from "@/lib/progress-data";

/** The moment the samples are "made": Monday 30 November 2026, mid-morning in London. */
export const SAMPLE_NOW = new Date("2026-11-30T10:15:00.000Z");

const GRADES_9_TO_1 = ["9", "8", "7", "6", "5", "4", "3", "2", "1"];
const A_LEVEL_GRADES = ["A*", "A", "B", "C", "D", "E"];

/** One question per entry: the topic it is tagged with (or none), the mark and the marks available. */
type Part = [topic: string | null, mark: number, max: number];

function questions(key: string, parts: Part[]): ProgressQuestion[] {
  return parts.map(([topic, mark, max], i) => ({
    questionId: `${key}-q${i + 1}`,
    parentId: null,
    position: i + 1,
    maxMark: max,
    optionGroupId: null,
    mark,
    notAttempted: false,
    topicIds: topic ? [topic] : [],
  }));
}

type ResultSpec = {
  key: string;
  title: string;
  paper?: string;
  subjectId: number;
  subject: string;
  level: ExamLevel | null;
  seriesId?: string | null;
  date: string;
  sitting?: "centre" | "home";
  parts?: Part[];
  grade?: string | null;
  grades?: string[] | null;
  status?: string;
  cohort?: ProgressPoint["cohort"];
  rank?: [rank: number, of: number];
  remarked?: boolean;
};

/** A published result as my_progress sends it. Marks, total and percentage come from the parts, so they always agree. */
function result(s: ResultSpec): ProgressPoint {
  const present = (s.status ?? "present") === "present";
  const parts = present ? (s.parts ?? []) : [];
  const total = parts.reduce((sum, [, mark]) => sum + mark, 0);
  const maxTotal = (s.parts ?? []).reduce((sum, [, , max]) => sum + max, 0);
  return {
    bookingId: `booking-${s.key}`,
    examId: `exam-${s.key}`,
    examTitle: s.title,
    paper: s.paper ?? "",
    subjectId: s.subjectId,
    subject: s.subject,
    level: s.level,
    seriesId: s.seriesId ?? null,
    startsAt: s.date,
    sitting: s.sitting ?? "centre",
    status: s.status ?? "present",
    total: present ? total : null,
    maxTotal,
    percentage: present && maxTotal > 0 ? Math.round((total / maxTotal) * 1000) / 10 : null,
    grade: present ? (s.grade ?? null) : null,
    grades: s.grades === undefined ? null : s.grades,
    rank: present && s.rank ? s.rank[0] : null,
    rankCohort: present && s.rank ? s.rank[1] : null,
    cohort: present ? (s.cohort ?? null) : null,
    publishedAt: s.date.replace(/T.*/, "T17:00:00.000Z"),
    version: 1,
    remarked: s.remarked ?? false,
    questions: questions(s.key, parts),
  };
}

function topic(id: string, name: string, subjectId: number, level: ExamLevel, position: number): Topic {
  return { id, name, subjectId, level, position, retired: false };
}

function note(n: Partial<Note> & Pick<Note, "noteId" | "subjectId" | "level" | "authorName" | "authorRole" | "body" | "createdAt">): Note {
  return { bookingId: null, updatedAt: n.createdAt, edited: false, ...n };
}

// ---------------------------------------------------------------------------------------------------------------------
// The full case.
// ---------------------------------------------------------------------------------------------------------------------

export const FULL_SERIES = {
  summer: { id: "series-summer", name: "Summer mocks 2026", finishedAt: "2026-07-10T15:00:00.000Z" },
  autumn: { id: "series-autumn", name: "Autumn mocks 2026", finishedAt: "2026-11-27T16:00:00.000Z" },
  practice: { id: "series-practice", name: "Half-term practice 2026", finishedAt: null },
} satisfies Record<string, SeriesRef>;

/** The results of the most recently finished series (Autumn mocks 2026) in the full case, by exam label. */
export const FULL_NEW_RESULTS = ["Physics Higher Paper 1", "Maths Paper 2 (calculator)", "Chemistry Paper 1", "Computing Test 12"];

const MATHS = { subjectId: 1, subject: "Maths" };
const PHYSICS = { subjectId: 2, subject: "Physics" };
const CHEMISTRY = { subjectId: 3, subject: "Chemistry" };
const COMPUTING = { subjectId: 4, subject: "Computing" };
const REASONING = { subjectId: 5, subject: "Reasoning" };

function physics(): ProgressPoint[] {
  const base = { ...PHYSICS, level: "gcse" as const, title: "Physics Higher", grades: GRADES_9_TO_1 };
  const parts = (forces: number, electricity: number, waves: number, energy: number, particles: number): Part[] => [
    ["t-forces", forces, 20],
    ["t-electricity", electricity, 16],
    ["t-waves", waves, 16],
    ["t-energy", energy, 16],
    ["t-particles", particles, 12],
  ];
  return [
    result({ ...base, key: "phy-1", paper: "Paper 1", date: "2026-03-14T09:00:00.000Z", parts: parts(11, 6, 7, 8, 6), grade: "4" }),
    result({
      ...base, key: "phy-2", paper: "Paper 2", date: "2026-05-09T09:00:00.000Z", sitting: "home", parts: parts(13, 8, 7, 10, 7), grade: "5",
      cohort: { present: 18, average: 41.5, lowerQuartile: 33, upperQuartile: 50 }, rank: [7, 18],
    }),
    result({
      ...base, key: "phy-3", paper: "Paper 1", date: "2026-06-20T09:00:00.000Z", seriesId: FULL_SERIES.summer.id, parts: parts(15, 8, 7, 11, 9), grade: "5",
      cohort: { present: 32, average: 44, lowerQuartile: 36, upperQuartile: 53 }, rank: [9, 32],
    }),
    result({ ...base, key: "phy-4", paper: "Paper 2", date: "2026-09-26T09:00:00.000Z", sitting: "home", parts: parts(16, 9, 8, 12, 9), grade: "6", remarked: true }),
    result({
      ...base, key: "phy-5", paper: "Paper 1", date: "2026-11-20T09:00:00.000Z", seriesId: FULL_SERIES.autumn.id, parts: parts(18, 9, 8, 14, 12), grade: "7",
      cohort: { present: 41, average: 47.2, lowerQuartile: 39, upperQuartile: 56 }, rank: [6, 41],
    }),
  ];
}

function maths(): ProgressPoint[] {
  const base = { ...MATHS, level: "gcse" as const, title: "Maths", grades: null };
  const untagged = (marks: number[]): Part[] => marks.map((m, i) => [null, m, [20, 20, 20, 20][i]]);
  return [
    result({
      ...base, key: "mat-1", paper: "Paper 1 (non-calculator)", date: "2026-06-18T09:00:00.000Z", seriesId: FULL_SERIES.summer.id, parts: untagged([14, 12, 11, 10]),
      cohort: { present: 30, average: 45.1, lowerQuartile: 37, upperQuartile: 54 }, rank: [12, 30],
    }),
    result({ ...base, key: "mat-absent", paper: "Paper 2 (calculator)", date: "2026-06-22T09:00:00.000Z", seriesId: FULL_SERIES.summer.id, parts: untagged([0, 0, 0, 0]), status: "absent" }),
    result({
      ...base, key: "mat-2", paper: "Paper 2 (calculator)", date: "2026-11-18T09:00:00.000Z", seriesId: FULL_SERIES.autumn.id, parts: untagged([17, 15, 13, 12]),
      cohort: { present: 38, average: 49.8, lowerQuartile: 41, upperQuartile: 58 }, rank: [8, 38],
    }),
  ];
}

function chemistry(): ProgressPoint[] {
  return [
    result({
      ...CHEMISTRY, level: "a_level", key: "che-1", title: "Chemistry", paper: "Paper 1", date: "2026-11-24T09:00:00.000Z", seriesId: FULL_SERIES.autumn.id,
      parts: [["t-organic", 16, 30], ["t-energetics", 21, 30], ["t-kinetics", 15, 30]], grade: "B", grades: A_LEVEL_GRADES,
    }),
  ];
}

function computing(): ProgressPoint[] {
  const dates = ["2025-12-05", "2026-01-16", "2026-02-06", "2026-03-06", "2026-03-27", "2026-04-24", "2026-05-22", "2026-06-12", "2026-07-03", "2026-09-18", "2026-10-09", "2026-11-06"];
  const totals = [23, 25, 27, 29, 27, 31, 33, 31, 35, 36, 38, 39];
  const grades = ["3", "4", "4", "5", "4", "5", "5", "5", "6", "6", "7", "7"];
  const series = [null, null, null, null, null, null, null, FULL_SERIES.summer.id, null, null, FULL_SERIES.practice.id, FULL_SERIES.autumn.id];
  return dates.map((date, i) => {
    const t = totals[i];
    const algorithms = Math.round(t * 0.32);
    const programming = Math.round(t * 0.3);
    const data = Math.round(t * 0.2);
    return result({
      ...COMPUTING, level: "year_9", key: `com-${i + 1}`, title: `Computing Test ${i + 1}`, date: `${date}T13:30:00.000Z`, sitting: i % 2 ? "home" : "centre",
      seriesId: series[i], grade: grades[i], grades: GRADES_9_TO_1,
      parts: [["t-algorithms", algorithms, 15], ["t-programming", programming, 15], ["t-data", data, 10], ["t-networks", t - algorithms - programming - data, 10]],
      ...(i === 11 ? { cohort: { present: 12, average: 30.5, lowerQuartile: 26, upperQuartile: 35 }, rank: [3, 12] as [number, number] } : {}),
    });
  });
}

/** Several subjects and levels: GCSE Physics (five results, a forecast, topics), GCSE Maths (two results on papers with no
 * grade boundaries, and an absence), A level Chemistry (one result), Year 9 Computing (twelve results), and a result of
 * an exam with no level. Autumn mocks 2026 finished last, so its four results are new. */
export function fullCase(): ProgressData {
  return {
    student: { studentId: "student-amara", firstName: "Amara", indexNumber: "SE-2026-0042" },
    points: [...physics(), ...maths(), ...chemistry(), ...computing(),
      result({ ...REASONING, level: null, key: "rea-1", title: "Entrance practice test", date: "2026-10-10T10:00:00.000Z", sitting: "home", parts: [[null, 48, 75]] })],
    optionGroups: [],
    topics: [
      topic("t-forces", "Forces", 2, "gcse", 1),
      topic("t-electricity", "Electricity", 2, "gcse", 2),
      topic("t-waves", "Waves", 2, "gcse", 3),
      topic("t-energy", "Energy", 2, "gcse", 4),
      topic("t-particles", "Particle model", 2, "gcse", 5),
      topic("t-organic", "Organic chemistry", 3, "a_level", 1),
      topic("t-energetics", "Energetics", 3, "a_level", 2),
      topic("t-kinetics", "Kinetics", 3, "a_level", 3),
      topic("t-algorithms", "Algorithms", 4, "year_9", 1),
      topic("t-programming", "Programming", 4, "year_9", 2),
      topic("t-data", "Data representation", 4, "year_9", 3),
      topic("t-networks", "Networks", 4, "year_9", 4),
    ],
    series: Object.values(FULL_SERIES),
    notes: [
      note({
        noteId: "note-tutor", subjectId: 1, level: "gcse", authorName: "Grace Okafor", authorRole: "tutor", createdAt: "2026-11-26T18:30:00.000Z",
        body: "We worked through ratio and proportion this week, and Amara’s method is much tidier.\nNext session: simultaneous equations.",
      }),
      note({
        noteId: "note-result", subjectId: 2, level: "gcse", bookingId: "booking-phy-5", authorName: "Raj Patel", authorRole: "teacher", createdAt: "2026-11-23T12:00:00.000Z",
        body: "Well done on this paper. The working on the six-mark question was clear and complete.",
      }),
      note({
        noteId: "note-edited", subjectId: 2, level: "gcse", authorName: "Raj Patel", authorRole: "teacher", createdAt: "2026-11-21T16:05:00.000Z", updatedAt: "2026-11-25T09:00:00.000Z", edited: true,
        body: "A real step up on forces this term. Keep practising the questions on energy transfers, and use the revision cards for waves before the next mock.",
      }),
      note({
        noteId: "note-computing", subjectId: 4, level: "year_9", authorName: "Sam Lee", authorRole: "teacher", createdAt: "2026-10-12T15:20:00.000Z",
        body: "Steady progress all year. Networks is the one topic to look at again before the summer.",
      }),
      // A tutor's note on a subject and level with no results yet: it has no page of its own, so it goes on the summary.
      note({
        noteId: "note-stray", subjectId: 1, level: "a_level", authorName: "Grace Okafor", authorRole: "tutor", createdAt: "2026-11-28T17:00:00.000Z",
        body: "We have started some A level Maths reading over the holidays.",
      }),
    ],
    more: false,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The empty case.
// ---------------------------------------------------------------------------------------------------------------------

/** A child with no published results. */
export function emptyCase(): ProgressData {
  return {
    student: { studentId: "student-ben", firstName: "Ben", indexNumber: "SE-2026-0043" },
    points: [],
    optionGroups: [],
    topics: [],
    series: [],
    notes: [],
    more: false,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The hard case.
// ---------------------------------------------------------------------------------------------------------------------

export const HARD_NAME = "Łucja-Maximiliane Anastasia Featherstonehaugh-Wolfeschlegelsteinhausenbergerdorff";
/** 120 characters, the longest title an exam may have, and an 80-character paper. */
export const HARD_TITLE = "Combined Science Trilogy, Higher Tier Practice Examination for the Autumn Term Mock Series, with Extended Response Items";
export const HARD_PAPER = "Paper 2 (Chemistry and Physics, Higher Tier, Calculator Allowed, Version B 2026)";
/** 80 characters, the longest name a series may have. */
export const HARD_SERIES = "Autumn term combined science and mathematics mock examinations in Year 11 (2026)";
/** A note that is one unbroken link of 1,000 characters, the longest a note may be. */
export const HARD_LINK = `https://revision.example.org/combined-science/trilogy/higher/${"chemistry-and-physics-paper-2-worked-answers-".repeat(21)}`.slice(0, 1000);
const HARD_TOPIC = "Electromagnetic induction, transformers and the power grids";
const MERIT_SCALE = ["Distinction*", "Distinction", "Merit", "Pass"];

const LONG_NOTE = [
  "This term has shown a real change in how carefully each answer is set out, and it is worth saying so at length.",
  "In the first paper the extended response on rates of reaction was well organised: each step followed from the one before, the units were right and the final answer was given to a sensible number of significant figures. In the second paper the same care showed on the electricity questions, which were a weak point in the summer.",
  "There is still work to do on the longer calculations in the physics section, especially where a rearranged equation is needed before any numbers go in. Practise writing the equation first, then rearranging it, then substituting. It is slower at first, but it removes most of the small slips that cost marks.",
  "Please keep using the revision cards for the required practicals as well. Two short sessions a week before the next mock series would make a clear difference, and I am happy to look at any practice answers brought in.",
].join("\n\n");

/** A very long name with "Ł", a 120-character exam title and an 80-character paper, an 80-character series name, a
 * 60-character topic, long grade names, a note that is one unbroken 1,000-character link, a long note in paragraphs by a
 * writer with a long name, and a note with curly quotes, a dash and an emoji. */
export function hardCase(): ProgressData {
  const series = { id: "series-hard", name: HARD_SERIES, finishedAt: "2026-11-27T16:00:00.000Z" };
  const subject = { subjectId: 6, subject: "Combined Science: Trilogy (Biology, Chemistry and Physics)" };
  const parts = (a: number, b: number, c: number): Part[] => [["t-induction", a, 30], ["t-rates", b, 30], ["t-organic", c, 40]];
  const base = { ...subject, level: "gcse" as const, title: HARD_TITLE, paper: HARD_PAPER, grades: MERIT_SCALE, sitting: "home" as const };
  return {
    student: { studentId: "student-lucja", firstName: HARD_NAME, indexNumber: "SE-2026-0999" },
    points: [
      result({ ...base, key: "hard-1", date: "2026-06-19T09:00:00.000Z", parts: parts(12, 18, 21), grade: "Merit" }),
      result({ ...base, key: "hard-2", date: "2026-09-25T09:00:00.000Z", parts: parts(17, 20, 26), grade: "Distinction", cohort: { present: 9, average: 58.5, lowerQuartile: 49, upperQuartile: 66 }, rank: [2, 9] }),
      result({ ...base, key: "hard-3", date: "2026-11-25T09:00:00.000Z", seriesId: series.id, parts: parts(24, 25, 33), grade: "Distinction*", cohort: { present: 11, average: 61, lowerQuartile: 52, upperQuartile: 70 }, rank: [1, 11] }),
      result({
        subjectId: 7, subject: "Further Mathematics with Statistics and Mechanics", level: "a_level", key: "hard-4", title: HARD_TITLE, paper: "Paper 3",
        date: "2026-11-26T09:00:00.000Z", seriesId: series.id, parts: [[null, 41, 100]], grades: null,
      }),
    ],
    optionGroups: [],
    topics: [
      topic("t-induction", HARD_TOPIC, 6, "gcse", 1),
      topic("t-rates", "Rates of reaction", 6, "gcse", 2),
      topic("t-organic", "Organic chemistry", 6, "gcse", 3),
    ],
    series: [series],
    notes: [
      note({ noteId: "hard-link", subjectId: 6, level: "gcse", authorName: "Grace Okafor", authorRole: "tutor", createdAt: "2026-11-27T08:00:00.000Z", body: HARD_LINK }),
      note({
        noteId: "hard-long", subjectId: 6, level: "gcse", authorName: "Professor Maximilian Alexander Featherstonehaugh-Cholmondeley", authorRole: "teacher",
        createdAt: "2026-11-26T08:00:00.000Z", updatedAt: "2026-11-28T08:00:00.000Z", edited: true, body: LONG_NOTE,
      }),
      note({
        noteId: "hard-quotes", subjectId: 6, level: "gcse", bookingId: "booking-hard-3", authorName: "Zoë Ørsted-Łapińska", authorRole: "tutor",
        createdAt: "2026-11-25T19:00:00.000Z", body: "Łucja’s “best” paper yet 🎉 – keep going…",
      }),
    ],
    more: false,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The page-break case.
// ---------------------------------------------------------------------------------------------------------------------

const BREAKS_NOTE =
  "This term has been a steady one. The working on longer calculations is clearer, and the units are right far more often " +
  "than in the summer. The weak spot is still waves: questions that ask for a wave speed from a diagram lose marks when the " +
  "wavelength is read from the wrong points, so it is worth practising that one skill on its own. Electricity has improved a " +
  "great deal since the first mock, especially series and parallel circuits. Please keep using the revision cards for the " +
  "required practicals, and bring any practice answers in so we can look at them together. Two short sessions a week before " +
  "the next mock series would make a clear difference. The six-mark questions are the place to gain most: plan the answer in " +
  "three or four points before writing, and check that each point answers the question asked.";

/** A count of results that puts the "Notes" heading where, before fix round 1, it was left alone at a page foot. */
export const BREAKS_RESULTS = 7;

/**
 * One GCSE Physics line with `results` results (topics tagged, the last one new), then a first note of about 830
 * characters, a card taller than the old 160 pt keep but short enough never to be split, and a short note. With different
 * counts the "Results" table, the "Notes" heading and the notes fall at different places down the page, near its foot
 * among them: the tests try many counts, and the sample uses BREAKS_RESULTS.
 */
export function breaksCase(results = BREAKS_RESULTS): ProgressData {
  const series = { id: "series-breaks", name: "Autumn mocks 2026", finishedAt: "2026-11-27T16:00:00.000Z" };
  const marks = [38, 42, 45, 47, 50, 52, 54, 57, 59, 61, 63, 64];
  const points = Array.from({ length: results }, (_, i) => {
    const total = marks[i % marks.length];
    const forces = Math.min(20, Math.round(total * 0.26));
    const electricity = Math.min(16, Math.round(total * 0.2));
    const waves = Math.min(16, Math.round(total * 0.17));
    const energy = Math.min(16, Math.round(total * 0.21));
    return result({
      ...PHYSICS, level: "gcse", key: `brk-${i + 1}`, title: `Physics Higher Paper ${(i % 2) + 1}`,
      date: new Date(Date.UTC(2026, 0, 9) + i * 14 * 86_400_000).toISOString().replace(/T.*/, "T09:00:00.000Z"),
      sitting: i % 2 ? "home" : "centre", seriesId: i === results - 1 ? series.id : null, grades: GRADES_9_TO_1, grade: String(Math.min(9, 3 + Math.floor(total / 12))),
      parts: [["t-forces", forces, 20], ["t-electricity", electricity, 16], ["t-waves", waves, 16], ["t-energy", energy, 16], ["t-particles", total - forces - electricity - waves - energy, 12]],
    });
  });
  return {
    student: { studentId: "student-noor", firstName: "Noor", indexNumber: "SE-2026-0077" },
    points,
    optionGroups: [],
    topics: [
      topic("t-forces", "Forces", 2, "gcse", 1),
      topic("t-electricity", "Electricity", 2, "gcse", 2),
      topic("t-waves", "Waves", 2, "gcse", 3),
      topic("t-energy", "Energy", 2, "gcse", 4),
      topic("t-particles", "Particle model", 2, "gcse", 5),
    ],
    series: [series],
    notes: [
      note({ noteId: "brk-long", subjectId: 2, level: "gcse", authorName: "Raj Patel", authorRole: "teacher", createdAt: "2026-11-28T09:00:00.000Z", body: BREAKS_NOTE }),
      note({ noteId: "brk-short", subjectId: 2, level: "gcse", authorName: "Grace Okafor", authorRole: "tutor", createdAt: "2026-11-27T09:00:00.000Z", body: "Good session on circuits today." }),
    ],
    more: false,
  };
}
