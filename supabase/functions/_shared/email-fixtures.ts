// Made-up email data, shared by the email unit tests and the sample writer (scripts/write-email-samples.ts), so the
// owner's samples show what the tests check (document-style-brief.md, "Samples"). Not a *.test.ts file, so it is not
// collected as a test, and no edge function imports it.
import type { EmailTemplate } from "./email.ts";

/** The made-up site the fixture links point at. */
export const FIXTURE_SITE = "https://stem-examspace.example";

/** A one-time sign-in link as buildAuthLink makes it, with an & to escape. */
export const AUTH_LINK =
  `${FIXTURE_SITE}/auth/callback?token_hash=4f1c9a2e7b3d5f8a0c6e1b9d2a7f4c3e8b5d0a6f9c2e7b1d4a8f3c6e&type=recovery`;

const EXAM = "GCSE Maths Paper 1";

/** Every template with the data its caller hands it today. A Record, so a new template without data fails to compile. */
export const TYPICAL: Record<EmailTemplate, Record<string, string>> = {
  approved: { name: "Amara", index_number: "SE-2031-0147" },
  rejected: {},
  invite: { link: AUTH_LINK },
  child_confirm: { link: AUTH_LINK, name: "Zoe", parent_name: "Priya Perera" },
  confirm_signup: {
    link: AUTH_LINK,
    name: "Priya",
    student_name: "Zoe Perera",
    date_of_birth: "2014-03-04",
    school: "Royal College",
    parent_email: "priya@example.test",
  },
  paper_released: { name: "Zoe", exam: EXAM },
  paper_corrected: { name: "Zoe", exam: EXAM },
  script_receipt: {
    name: "Zoe",
    exam: EXAM,
    script_number: "S-ABC-0001",
    seq: "1",
    time: "20 August 2031 at 10:45",
    page_count: "3",
    pages: "2, 3, 4",
  },
  script_attention: { name: "Zoe", exam: EXAM, script_number: "S-ABC-0001" },
  script_rejected: { name: "Zoe", exam: EXAM, script_number: "S-ABC-0001" },
  script_staff_alert: { exam: EXAM, script_number: "S-ABC-0001", kind: "late", count: "1" },
  script_marking_alert: { exam: EXAM, script_number: "S-ABC-0002", kind: "picture_changed", count: "1" },
  script_marker_paused: { exam: EXAM },
  results_published: { exam_title: EXAM },
  remark_done: { exam_title: EXAM },
  note_written: { author_name: "Ola Patel", author_role: "teacher", subject: "Physics" },
  report_ready: { child_first_name: "Zoe", series_name: "Autumn 2031 mocks" },
};

/** Every template, in the order EmailTemplate lists them. */
export const ALL_TEMPLATES = Object.keys(TYPICAL) as EmailTemplate[];

/** The templates students and parents get; the other three go to staff. */
export const FAMILY_TEMPLATES: readonly EmailTemplate[] = [
  "approved",
  "rejected",
  "invite",
  "child_confirm",
  "confirm_signup",
  "paper_released",
  "paper_corrected",
  "results_published",
  "remark_done",
  "note_written",
  "report_ready",
  "script_receipt",
  "script_attention",
  "script_rejected",
];

/** Hard cases: a very long exam title, and a name with "Ł" and an apostrophe. */
export const LONG_EXAM_TITLE =
  "GCSE Mathematics Higher Tier Paper 3 (Calculator), Autumn 2031 Full Mock Examination with the Extended Problem-Solving and Statistics Section";
export const HARD_NAME = "Łucja O'Brien";

export const HARD_CASES: { file: string; template: EmailTemplate; data: Record<string, string> }[] = [
  { file: "hard-long-exam-title-results", template: "results_published", data: { exam_title: LONG_EXAM_TITLE } },
  { file: "hard-long-exam-title-receipt", template: "script_receipt", data: { ...TYPICAL.script_receipt, exam: LONG_EXAM_TITLE } },
  { file: "hard-name-child-confirm", template: "child_confirm", data: { link: AUTH_LINK, name: HARD_NAME, parent_name: "Marta O'Brien" } },
  { file: "hard-name-note", template: "note_written", data: { author_name: HARD_NAME, author_role: "tutor", subject: "" } },
];
