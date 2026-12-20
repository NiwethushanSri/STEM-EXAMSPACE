import { describe, expect, it } from "vitest";
import { NOTE_MAX, NOTE_NEW_DAYS, firstLine, isNewNote, newNotes, noteLength, signature, subjectNames, validateNote, type Note } from "./notes";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-10T12:00:00.000Z");

const note = (over: Partial<Note> = {}): Note => ({
  noteId: "n1",
  subjectId: 7,
  level: "gcse",
  bookingId: null,
  authorName: "Raj Patel",
  authorRole: "teacher",
  body: "Good work.",
  createdAt: new Date(NOW.getTime() - DAY).toISOString(),
  updatedAt: new Date(NOW.getTime() - DAY).toISOString(),
  edited: false,
  ...over,
});

describe("notes", () => {
  it("is_new_note_for_14_days", () => {
    expect(NOTE_NEW_DAYS).toBe(14);
    const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
    expect(isNewNote(ago(13 * DAY + 23 * 3_600_000), NOW)).toBe(true);
    expect(isNewNote(ago(14 * DAY), NOW)).toBe(false);
    expect(isNewNote(ago(30 * DAY), NOW)).toBe(false);
    expect(isNewNote(ago(0), NOW)).toBe(true);
    expect(isNewNote("not a date", NOW)).toBe(false);
  });

  it("newNotes keeps the new ones, in the order given", () => {
    const old = note({ noteId: "old", createdAt: new Date(NOW.getTime() - 20 * DAY).toISOString() });
    const fresh = note({ noteId: "fresh" });
    expect(newNotes([fresh, old], NOW).map((n) => n.noteId)).toEqual(["fresh"]);
  });

  it("signature_text", () => {
    expect(signature({ authorName: "Raj Patel", authorRole: "teacher", subject: "Physics" })).toBe("Raj Patel, Physics teacher");
    expect(signature({ authorName: "Raj Patel", authorRole: "tutor", subject: "Physics" })).toBe("Raj Patel, tutor");
    expect(signature({ authorName: "Raj Patel", authorRole: "teacher", subject: "" })).toBe("Raj Patel, teacher");
    expect(signature({ authorName: "Łukasz Nowak", authorRole: "tutor", subject: null })).toBe("Łukasz Nowak, tutor");
  });

  it("validate_note_length", () => {
    expect(NOTE_MAX).toBe(1000);
    expect(validateNote("  Well done.\n")).toEqual({ ok: true, body: "Well done." });
    expect(validateNote("a".repeat(1000)).ok).toBe(true);
    expect(validateNote("a".repeat(1001)).ok).toBe(false);
    for (const empty of ["", "   ", "\t\r\n ", null, undefined, 5]) expect(validateNote(empty as never).ok).toBe(false);
    const bad = validateNote("");
    expect(!bad.ok && bad.message).toBe("Write a note of 1 to 1,000 characters.");
  });

  it("counts code points, so an emoji-heavy body is 1,000 at the limit and refused at 1,001", () => {
    expect(validateNote("😀".repeat(1000))).toEqual({ ok: true, body: "😀".repeat(1000) });
    expect(validateNote("😀".repeat(1001)).ok).toBe(false);
    expect(noteLength("😀".repeat(1000))).toBe(1000);
    expect(noteLength(`  ${"👩‍🔬".repeat(2)}  `)).toBe(6);
  });

  it("trims spaces, tabs, CR and LF only, as the database does", () => {
    const nbsp = "\u00a0";
    expect(validateNote(` \t\r\n${nbsp}hi${nbsp}\n `)).toEqual({ ok: true, body: `${nbsp}hi${nbsp}` });
    // A body of only no-break spaces is text to the database, so it is text here.
    expect(validateNote(`${nbsp}${nbsp}`).ok).toBe(true);
    expect(noteLength(`${nbsp}x`)).toBe(2);
    expect(noteLength("\u2003x")).toBe(2);
    // The limit counts what is left after the trim.
    expect(validateNote(`${" ".repeat(50)}${"a".repeat(1000)}${"\n".repeat(50)}`).ok).toBe(true);
    expect(validateNote(`${nbsp}${"a".repeat(1000)}`).ok).toBe(false);
  });

  it("firstLine is the first line that has text, cut short", () => {
    expect(firstLine("\n  Great start.\nKeep going.")).toBe("Great start.");
    expect(firstLine("a".repeat(200))).toBe(`${"a".repeat(119)}…`);
    expect(firstLine("   ")).toBe("");
  });

  it("subjectNames reads each subject's name from the points", () => {
    expect(subjectNames([{ subjectId: 7, subject: "Physics" }, { subjectId: 7, subject: "Physics" }, { subjectId: 3, subject: "Maths" }])).toEqual({ 7: "Physics", 3: "Maths" });
  });
});
