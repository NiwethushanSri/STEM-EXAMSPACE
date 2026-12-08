/** What the marking screen reads from marking_unit_open, in the screen's own shape, and the small rules the screen
 * draws with: full question labels ("2(b)(i)"), a question's pages, a mark in plain words, and the zoom steps. The
 * parser keeps only the fields it knows, so nothing else reaches the screen; the function itself names no candidate
 * (the index number only, Ruling R4). The database checks every rule again. */
import { markingScreenMessageFor } from "@stem/shared";
import type { AnnotationKind } from "@/lib/annotations";
import { ANNOTATION_KINDS } from "@/lib/annotations";
import { markButtons, type MarkEntry } from "@/lib/marking-marks";
import type { OpenedMarking } from "@/lib/marking-model";
import { ZOOM_MAX, ZOOM_MIN } from "@/lib/marking-pointer";
import type { SaveStatus } from "@/lib/marking-save";

export type ScreenPoint = { id: string; label: string | null; marks: number; marksTo: number | null; text: string };
export type ScreenQuestion = {
  id: string;
  parentId: string | null;
  /** As printed on the paper: "2(b)(i)". */
  label: string;
  /** 0 for a question, 1 for a part, 2 for a part of a part. */
  depth: number;
  /** Only the lowest questions carry marks. */
  leaf: boolean;
  maxMark: number | null;
  step: 0.5 | 1;
  levels: boolean;
  /** Paper pages (copy pages) the question is answered on. */
  pages: number[];
  optionGroupId: string | null;
  guidance: string;
  alternatives: string;
  /** The page of the mark scheme PDF the Scheme panel opens at: the question's own, else its nearest question's above
   * it (a part without a page of its own is on its question's page); null when none is given. */
  schemePage: number | null;
  points: ScreenPoint[];
};
/** A page of the piece. Its picture's path is never sent (3B): hasPicture says it has a marking picture, whose link the
 * screen asks the marking-pictures function for by the page's id. */
export type ScreenPage = { n: number; pageId: string; copyPage: number | null; extra: boolean; hasPicture: boolean; rotation: number };
export type MarkingStatus = "in_progress" | "submitted" | "set_aside";
export type OpenedPiece = {
  unit: {
    id: string;
    examTitle: string;
    paper: string;
    scriptNumber: string;
    indexNumber: string | null;
    groupLabel: string | null;
    holdUntil: string | null;
    closed: boolean;
  };
  /** practice: a practice piece (practice is announced; every other kind, a seeded one too, says false).
   * sentBackNote: the lead marker's note when the piece was sent back to this marker. Every kind of pass is read the
   * same way. */
  marking: { id: string; rev: number; status: MarkingStatus; pagesChanged: boolean; practice: boolean; sentBackNote: string | null };
  questions: ScreenQuestion[];
  optionGroups: { id: string; label: string; choose: number }[];
  markSchemePath: string | null;
  pages: ScreenPage[];
  /** The saved marks, note and annotations, for the marking model (fromServer). */
  saved: OpenedMarking;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj).filter((x): x is Obj => x !== null) : []);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const KINDS = new Set<string>(ANNOTATION_KINDS);
const isPoint = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number" && Number.isFinite(n));

/** The scheme page to show: the question's page within the PDF's pages (the last page when it is past the end), page 1
 * when the question has none. Before the PDF's page count is known (0), the question's page as it is. */
export function clampSchemePage(page: number | null, pageCount: number): number {
  const wanted = page !== null && Number.isInteger(page) && page >= 1 ? page : 1;
  return pageCount > 0 ? Math.min(wanted, pageCount) : wanted;
}

/** The questions of a structure as marking_unit_open and marking_review_open give them (structure.questions), with
 * full labels ("2(b)(i)") and which of them carry marks. A row without an id or a label is left out. */
export function parseQuestions(raw: unknown): ScreenQuestion[] {
  const rows = list(raw).filter((q) => str(q.id) && str(q.label));
  const byId = new Map(rows.map((q) => [q.id as string, q]));
  const hasChild = new Set(rows.flatMap((q) => (str(q.parent_id) ? [q.parent_id as string] : [])));
  const fullLabel = (q: Obj): { label: string; depth: number } => {
    const chain: string[] = [];
    let cur: Obj | undefined = q;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id as string)) {
      seen.add(cur.id as string);
      chain.unshift(cur.label as string);
      cur = str(cur.parent_id) ? byId.get(cur.parent_id as string) : undefined;
    }
    return { label: chain[0] + chain.slice(1).map((l) => `(${l})`).join(""), depth: chain.length - 1 };
  };
  const ownPage = (q: Obj): number | null => {
    const n = num(q.scheme_page);
    return n !== null && Number.isInteger(n) && n >= 1 ? n : null;
  };
  const schemePage = (q: Obj): number | null => {
    const seen = new Set<string>();
    for (let cur: Obj | undefined = q; cur && !seen.has(cur.id as string); cur = str(cur.parent_id) ? byId.get(cur.parent_id as string) : undefined) {
      seen.add(cur.id as string);
      const n = ownPage(cur);
      if (n !== null) return n;
    }
    return null;
  };
  return rows.map((q) => {
    const { label, depth } = fullLabel(q);
    const pages = Array.isArray(q.pages) ? q.pages.filter((p): p is number => typeof p === "number" && Number.isInteger(p)) : [];
    return {
      id: q.id as string,
      parentId: str(q.parent_id),
      label,
      depth,
      leaf: !hasChild.has(q.id as string),
      maxMark: num(q.max_mark),
      step: num(q.mark_step) === 0.5 ? 0.5 : 1,
      levels: q.levels === true,
      pages,
      optionGroupId: str(q.option_group_id),
      guidance: str(q.guidance) ?? "",
      alternatives: str(q.alternatives) ?? "",
      schemePage: schemePage(q),
      points: list(q.points).flatMap((p) => {
        const id = str(p.id);
        const marks = num(p.marks);
        const text = str(p.text);
        return id && marks !== null && text !== null ? [{ id, label: str(p.label), marks, marksTo: num(p.marks_to), text }] : [];
      }),
    };
  });
}

/** A marking's annotations as marking_unit_open and marking_review_open give them: a kind it does not know, or one
 * without its place, is left out. */
export function parseAnnotations(raw: unknown): NonNullable<OpenedMarking["annotations"]> {
  return list(raw).flatMap((a) => {
    const id = str(a.id);
    const pageId = str(a.page_id);
    const kind = str(a.kind);
    const x = num(a.x);
    const y = num(a.y);
    if (!id || !pageId || !kind || !KINDS.has(kind) || x === null || y === null) return [];
    return [{
      id,
      page_id: pageId,
      kind: kind as AnnotationKind,
      x,
      y,
      points: Array.isArray(a.points) && a.points.every(isPoint) ? (a.points as [number, number][]) : null,
      text: str(a.text),
      question_id: str(a.question_id),
    }];
  });
}

/** marking_unit_open's answer: the piece, or the code it was refused with ("internal" when the answer makes no sense). */
export function parseOpened(data: unknown): { ok: true; piece: OpenedPiece } | { ok: false; code: string } {
  const d = obj(data);
  if (!d) return { ok: false, code: "internal" };
  if (d.ok !== true) return { ok: false, code: str(d.code) ?? "internal" };
  const u = obj(d.unit);
  const m = obj(d.marking);
  const s = obj(d.structure);
  const unitId = str(u?.id);
  const markingId = str(m?.id);
  const rev = num(m?.rev);
  const status = str(m?.status);
  if (!u || !m || !s || !unitId || !markingId || rev === null || (status !== "in_progress" && status !== "submitted" && status !== "set_aside")) {
    return { ok: false, code: "internal" };
  }

  const questions = parseQuestions(s.questions);

  const pages: ScreenPage[] = list(d.pages).flatMap((p) => {
    const pageId = str(p.page_id);
    const n = num(p.n);
    if (!pageId || n === null) return [];
    return [{ n, pageId, copyPage: num(p.copy_page), extra: p.extra === true, hasPicture: p.has_picture === true, rotation: num(p.rotation) ?? 0 }];
  });

  const saved: OpenedMarking = {
    marking: { lead_note: str(m.lead_note) },
    marks: list(d.marks).flatMap((x) => {
      const q = str(x.question_id);
      return q ? [{ question_id: q, mark: num(x.mark), na: x.na === true }] : [];
    }),
    annotations: parseAnnotations(d.annotations),
  };

  const file = obj(s.mark_scheme_file);
  return {
    ok: true,
    piece: {
      unit: {
        id: unitId,
        examTitle: str(u.exam_title) ?? "",
        paper: str(u.paper) ?? "",
        scriptNumber: str(u.script_number) ?? "",
        indexNumber: str(u.index_number),
        groupLabel: str(u.group_label),
        holdUntil: str(u.hold_until),
        closed: u.closed === true,
      },
      marking: {
        id: markingId, rev, status, pagesChanged: m.pages_changed === true, practice: m.practice === true, sentBackNote: str(m.sent_back_note),
      },
      questions,
      optionGroups: list(s.option_groups).flatMap((o) => {
        const id = str(o.id);
        const choose = num(o.choose);
        return id && choose !== null ? [{ id, label: str(o.label) ?? "", choose }] : [];
      }),
      markSchemePath: str(file?.storage_path),
      pages,
      saved,
    },
  };
}

/** The feedback a submit can bring (3B): a practice script, or a seeded script marked outside tolerance. */
export type SubmitFeedback = "practice" | "seed";

/** What marking_submit answers, in the screen's shape: the new rev and the feedback to show (null: none, as for every
 * live, second and seeded piece within tolerance; anything else it might send is read as none), or the refusal's
 * code, its reason (a conflict's) and the labels of the questions still to mark (incomplete). "internal" when the
 * answer makes no sense. The script's state is no longer sent (3B). */
export type SubmitAnswer =
  | { ok: true; rev: number; feedback: SubmitFeedback | null }
  | { ok: false; code: string; reason?: string; missing: string[] };

export function parseSubmitted(data: unknown): SubmitAnswer {
  const d = obj(data);
  if (d?.ok === true) {
    const rev = num(d.rev);
    const feedback = d.feedback === "practice" || d.feedback === "seed" ? d.feedback : null;
    return rev === null ? { ok: false, code: "internal", missing: [] } : { ok: true, rev, feedback };
  }
  const code = str(d?.code);
  if (!d || !code) return { ok: false, code: "internal", missing: [] };
  const reason = str(d.reason);
  const missing = Array.isArray(d.missing) ? d.missing.filter((x): x is string => typeof x === "string") : [];
  return reason === null ? { ok: false, code, missing } : { ok: false, code, reason, missing };
}

/** Refusals that take the page away until the marker goes back, with the refusal's own sentence in its place: the
 * script is on hold, its pictures are being made again, the hold ended, marking closed (3A); the marker is paused on
 * the exam, the attempt was locked once its feedback was shown, or the lead marker settled the script (3B). Input
 * stops at once. */
const SCREEN_STOPS = new Set(["on_hold", "pictures_updating", "hold_expired", "marking_closed", "paused", "locked", "settled"]);
/** Of those, the refusals the server never takes back. */
const FINAL_STOPS = new Set(["locked", "settled"]);

export function stopsTheScreen(code: string | null | undefined): boolean {
  return typeof code === "string" && SCREEN_STOPS.has(code);
}

/** Whether a stop drops the changes not yet saved: only for a refusal the server never takes back (they would be
 * refused again each time the piece opened). A hold or a pause can end, so what was not saved then stays stored and
 * goes when the piece is next opened. */
export function dropsUnsaved(code: string | null | undefined): boolean {
  return typeof code === "string" && FINAL_STOPS.has(code);
}

const SAVE_WORDS: Partial<Record<SaveStatus, string>> = {
  saved: "Saved",
  saving: "Saving…",
  offline: "Not saved: no connection. Your work is kept on this screen and will be sent when you are back online.",
};

/** The save status beside the index: "Read only" once marking has closed; for a save stopped by a refusal the server
 * never takes back (locked, settled: the screen is back to the last saved marks), that refusal's sentence, never
 * "Saved" (3B Ruling R12); otherwise what the save queue says ("Saved", "Saving…", no connection), or "Not saved"
 * while it is stopped. */
export function saveStatusWords(s: { readOnly: boolean; status: SaveStatus; stop: { code: string; reason?: string } | null }): string {
  if (s.readOnly) return "Read only";
  if (s.stop && dropsUnsaved(s.stop.code)) return markingScreenMessageFor(s.stop.code, s.stop.reason);
  return SAVE_WORDS[s.status] ?? "Not saved";
}

/** A mark as the marker reads it: "3", "2.5", "NR", or a dash for none yet. */
export function markText(entry: MarkEntry | undefined): string {
  if (!entry) return "–";
  if (entry.na) return "NR";
  return entry.mark === null ? "–" : formatMark(entry.mark);
}

export function formatMark(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** The question and everything under it. */
function family(q: ScreenQuestion, questions: ScreenQuestion[]): ScreenQuestion[] {
  const out = [q];
  for (let i = 0; i < out.length; i++) out.push(...questions.filter((c) => c.parentId === out[i].id));
  return out;
}

/** A question's mark so far: a leaf's own mark; for a question with parts, the sum of its parts' marks once any part
 * has one ("NR" when every part is NR), else a dash. */
export function questionMarkText(q: ScreenQuestion, questions: ScreenQuestion[], marks: Record<string, MarkEntry>): string {
  if (q.leaf) return markText(marks[q.id]);
  const leaves = family(q, questions).filter((x) => x.leaf);
  const given = leaves.map((l) => marks[l.id]).filter((m): m is MarkEntry => !!m && (m.na || m.mark !== null));
  if (given.length === 0) return "–";
  if (given.every((m) => m.na) && given.length === leaves.length) return "NR";
  return formatMark(given.reduce((sum, m) => sum + (m.na || m.mark === null ? 0 : m.mark), 0));
}

/** The indexes (in `pages`) of the pages a question, or any of its parts, is answered on. */
export function questionPageIndexes(q: ScreenQuestion | undefined, questions: ScreenQuestion[], pages: ScreenPage[]): number[] {
  if (!q) return [];
  const wanted = new Set(family(q, questions).flatMap((x) => x.pages));
  return pages.flatMap((p, i) => (p.copyPage !== null && wanted.has(p.copyPage) ? [i] : []));
}

/** The question to mark when a question in the list is chosen: itself, or its first part to mark. */
export function firstLeaf(q: ScreenQuestion, questions: ScreenQuestion[]): ScreenQuestion {
  return family(q, questions).find((x) => x.leaf) ?? q;
}

/** How a question's mark is given: the buttons (none when there would be more than 21), and the number box, shown
 * whenever the maximum is over 9 (beside the buttons), since a digit key then goes to the box (keyAction). */
export function markControls(max: number, step: 0.5 | 1): { buttons: number[] | null; box: boolean } {
  const buttons = markButtons(max, step);
  return { buttons, box: buttons === null || max > 9 };
}

/** Zoom steps of the zoom buttons and keys (1 is the page's width fitting the area). */
export const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4] as const;

export function zoomStepIn(z: number): number {
  return ZOOM_STEPS.find((v) => v > z + 1e-6) ?? ZOOM_MAX;
}

export function zoomStepOut(z: number): number {
  return [...ZOOM_STEPS].reverse().find((v) => v < z - 1e-6) ?? ZOOM_MIN;
}

/** How long after the last check the marking screen asks again whether the page it shows may still be seen (ms). */
export const ACCESS_CHECK_MS = 55_000;

/** How often the marking screen looks whether that check is due (ms). With the check due at 55 seconds, it lands at
 * most 70 seconds after the last (Ruling R23). */
export const ACCESS_TICK_MS = 15_000;

/** Whether the check runs now: only while the screen is in view, with a page's picture on it (pageId: the shown
 * page, when it has one), and once 55 seconds have gone by since the last (a tab coming back into view checks at once
 * if they have). */
export function accessCheckDue(s: { visible: boolean; covered: boolean; pageId: string | null; lastAt: number; now: number }): boolean {
  return s.visible && !s.covered && s.pageId !== null && s.now - s.lastAt >= ACCESS_CHECK_MS;
}

/** What asking for the shown picture's link again says (fetchPictureLinks). The database answers for the piece as it
 * is now: a link given means the marker may still see the page ("ok"); a refusal (4xx) means they may not, or the
 * page is no longer the piece's ("gone"); anything else (no connection, a server error) says nothing, and the next
 * check asks again ("unknown"). */
export function accessCheckOutcome(r: { ok: boolean; status?: number | null }): "ok" | "gone" | "unknown" {
  if (r.ok) return "ok";
  return typeof r.status === "number" && r.status >= 400 && r.status < 500 ? "gone" : "unknown";
}

/** At most `max` labels, then "and N more". */
export function labelList(labels: string[], max = 6): string {
  if (labels.length <= max) return labels.join(", ");
  return `${labels.slice(0, max).join(", ")} and ${labels.length - max} more`;
}
