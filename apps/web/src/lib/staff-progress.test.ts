import { describe, expect, it } from "vitest";
import { parseStaffProgress, parseStaffResult, parseStaffResultExtras, parseTeacherExams, parseTeacherResults, parseTutorStudents } from "./staff-progress";

const S = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const E = "33333333-3333-4333-8333-333333333333";

const progress = (o: Record<string, unknown> = {}) => ({
  ok: true,
  student: { student_id: S, first_name: "Amara", last_name: "Okafor", index_number: "A-1" },
  viewer: { role: "teacher", can_write_notes: true },
  notes: [],
  points: [],
  option_groups: [],
  topics: [],
  series: [],
  more: false,
  ...o,
});
const result = (o: Record<string, unknown> = {}) => ({
  ok: true, booking_id: B, first_name: "Amara", index_number: "A-1", exam_title: "GCSE Physics", exam_code: "P1", subject: "Physics",
  starts_at: "2026-11-20T09:00:00Z", sitting: "home", state: "published", status: "present", total: 54, max_total: 80, percentage: 67.5,
  grade: "6", rank: null, rank_cohort: null, cohort: null, questions: [], published_at: "2026-11-25T10:00:00Z", version: 1, remarked: false,
  student_id: S, last_name: "Okafor", ...o,
});
const student = (o: Record<string, unknown> = {}) => ({ student_id: S, first_name: "Amara", last_name: "Okafor", index_number: "A-1", results: 2, ...o });
const exam = (o: Record<string, unknown> = {}) => ({
  exam_id: E, title: "GCSE Maths", subject: "Maths", level: "gcse", starts_at: "2026-11-20T09:00:00Z", published_at: "2026-11-25T10:00:00Z", candidates: 12, ...o,
});
const row = (o: Record<string, unknown> = {}) => ({
  booking_id: B, student_id: S, first_name: "Amara", last_name: "Okafor", index_number: "A-1", sitting: "home", status: "present", total: 54,
  max_total: 80, percentage: 67.5, grade: "6", ...o,
});

describe("staff answers", () => {
  it("read good answers", () => {
    const p = parseStaffProgress(progress());
    expect(p.ok && p.data.lastName).toBe("Okafor");
    expect(p.ok && p.data.viewer).toEqual({ role: "teacher", canWriteNotes: true });
    expect(p.ok && p.data.student).toEqual({ studentId: S, firstName: "Amara", indexNumber: "A-1" });
    const r = parseStaffResult(result());
    expect(r.ok && r.studentId).toBe(S);
    expect(r.ok && r.lastName).toBe("Okafor");
    const t = parseTutorStudents({ ok: true, students: [student()], more: false });
    expect(t).toEqual({ ok: true, students: [{ studentId: S, firstName: "Amara", lastName: "Okafor", indexNumber: "A-1", results: 2 }], more: false });
    const x = parseTeacherExams({ ok: true, exams: [exam({ level: null, subject: null })], more: true });
    expect(x.ok && x.exams[0]).toMatchObject({ examId: E, level: null, subject: null, candidates: 12 });
    expect(x.ok && x.more).toBe(true);
    const tr = parseTeacherResults({ ok: true, exam: { exam_id: E, title: "GCSE Maths", subject: "Maths", level: "gcse", starts_at: "2026-11-20T09:00:00Z" }, rows: [row()], more: false });
    expect(tr.ok && tr.rows[0]).toMatchObject({ bookingId: B, studentId: S, lastName: "Okafor", percentage: 67.5, grade: "6" });
  });

  it("passes a refusal through", () => {
    for (const parse of [parseStaffProgress, parseStaffResult, parseTutorStudents, parseTeacherExams, parseTeacherResults]) {
      expect(parse({ ok: false, code: "not_found" })).toEqual({ ok: false, code: "not_found" });
      expect(parse({ ok: false, code: "forbidden" })).toEqual({ ok: false, code: "forbidden" });
    }
  });

  it("parse_staff_answers_reject_unexpected_shapes", () => {
    const bad = (got: unknown) => expect(got).toEqual({ ok: false, code: "internal" });
    for (const raw of [null, "x", [], 3, { ok: true }]) {
      bad(parseStaffProgress(raw));
      bad(parseStaffResult(raw));
      bad(parseTutorStudents(raw));
      bad(parseTeacherExams(raw));
      bad(parseTeacherResults(raw));
    }
    // progress: the viewer and the surname are part of the shape
    bad(parseStaffProgress(progress({ viewer: null })));
    bad(parseStaffProgress(progress({ viewer: { role: "student", can_write_notes: false } })));
    bad(parseStaffProgress(progress({ viewer: { role: "admin", can_write_notes: "yes" } })));
    bad(parseStaffProgress(progress({ student: { student_id: S, first_name: "A", index_number: null } })));
    bad(parseStaffProgress(progress({ points: "x" })));
    // a result: the child it belongs to
    bad(parseStaffResult(result({ student_id: null })));
    bad(parseStaffResult(result({ student_id: "not-an-id" })));
    bad(parseStaffResult(result({ last_name: 4 })));
    bad(parseStaffResult(result({ booking_id: null })));
    // the lists
    bad(parseTutorStudents({ ok: true, students: "x", more: false }));
    bad(parseTutorStudents({ ok: true, students: [student({ results: "2" })], more: false }));
    bad(parseTutorStudents({ ok: true, students: [student(), null], more: false }));
    bad(parseTutorStudents({ ok: true, students: [student({ student_id: "" })], more: false }));
    bad(parseTeacherExams({ ok: true, exams: [exam({ level: "gcse2" })], more: false }));
    bad(parseTeacherExams({ ok: true, exams: [exam({ candidates: null })], more: false }));
    bad(parseTeacherExams({ ok: true, exams: [exam({ starts_at: "tomorrow" })], more: false }));
    bad(parseTeacherExams({ ok: true, exams: {}, more: false }));
    const ex = { exam_id: E, title: "T", subject: "S", level: "gcse", starts_at: "2026-11-20T09:00:00Z" };
    bad(parseTeacherResults({ ok: true, exam: null, rows: [], more: false }));
    bad(parseTeacherResults({ ok: true, exam: ex, rows: [row({ sitting: "elsewhere" })], more: false }));
    bad(parseTeacherResults({ ok: true, exam: ex, rows: [row({ status: "gone" })], more: false }));
    bad(parseTeacherResults({ ok: true, exam: ex, rows: [row({ percentage: "67" })], more: false }));
    bad(parseTeacherResults({ ok: true, exam: ex, rows: [row({ booking_id: null })], more: false }));
    bad(parseTeacherResults({ ok: true, exam: ex, rows: [row(), 5], more: false }));
  });

  it("keeps only the keys it knows", () => {
    const t = parseTutorStudents({ ok: true, students: [student({ email: "secret@example.com" })], more: false });
    expect(JSON.stringify(t)).not.toContain("secret");
    const r = parseTeacherResults({
      ok: true, exam: { exam_id: E, title: "T", subject: "S", level: null, starts_at: "2026-11-20T09:00:00Z", fee: 9 }, rows: [row({ marker: "Mr Patel" })], more: false,
    });
    expect(JSON.stringify(r)).not.toContain("Patel");
    expect(JSON.stringify(r)).not.toContain('"fee"');
  });
});

describe("parseStaffResultExtras", () => {
  const note = { note_id: "77777777-7777-4777-8777-777777777777", subject_id: 7, level: "gcse", booking_id: B, author_name: "Raj Patel", author_role: "tutor", body: "Hello", created_at: "2026-11-26T10:00:00Z", updated_at: "2026-11-26T10:00:00Z", edited: false, mine: true };
  const extras = (o: Record<string, unknown> = {}) => ({ ok: true, questions: [], option_groups: [], topics: [], viewer: { role: "tutor", can_write_notes: true }, notes: [note], ...o });
  it("reads the notes with their staff keys and who is looking", () => {
    const got = parseStaffResultExtras(extras());
    expect(got.ok && got.viewer).toEqual({ role: "tutor", canWriteNotes: true });
    expect(got.ok && got.notes[0]).toMatchObject({ authorRole: "tutor", mine: true });
  });
  it("refuses a viewer or notes that are not right, and passes a refusal through", () => {
    expect(parseStaffResultExtras(extras({ viewer: null }))).toEqual({ ok: false, code: "internal" });
    expect(parseStaffResultExtras(extras({ viewer: { role: "student", can_write_notes: false } }))).toEqual({ ok: false, code: "internal" });
    expect(parseStaffResultExtras(extras({ notes: [{ ...note, mine: undefined }] }))).toEqual({ ok: false, code: "internal" });
    expect(parseStaffResultExtras({ ok: false, code: "not_found" })).toEqual({ ok: false, code: "not_found" });
  });
});

describe("staff answers with a note of only Unicode spaces", () => {
  const note = { note_id: "77777777-7777-4777-8777-777777777777", subject_id: 7, level: "gcse", booking_id: null, author_name: "Raj Patel", author_role: "teacher", body: "\u00a0\u00a0", created_at: "2026-11-26T10:00:00Z", updated_at: "2026-11-26T10:00:00Z", edited: false, mine: true };
  it("still read, so the note can be withdrawn or hidden", () => {
    const p = parseStaffProgress(progress({ notes: [note] }));
    expect(p.ok && p.data.notes[0].body).toBe("\u00a0\u00a0");
    const x = parseStaffResultExtras({ ok: true, questions: [], option_groups: [], topics: [], viewer: { role: "admin", can_write_notes: false }, notes: [{ ...note, hidden: false, withdrawn: false }] });
    expect(x.ok && x.notes).toHaveLength(1);
  });
});
