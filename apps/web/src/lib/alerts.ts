// Notices and alerts for students and parents (sample data for the admin Notices page).
// Everything is kept in this browser (localStorage) until a real backend exists.
// Read these functions only in effects or event handlers, never while rendering on the server.
// The staff alerts from the scripts dashboard (at the end) are pure and come from the database instead.

import { formatLondon } from "@/lib/money";
import { children, notices as defaultNotices } from "@/lib/site-data";

export type Notice = {
  id: number;
  title: string;
  date: string;
  type: "Latest notice" | "Special notice";
  body: string;
};

export type Alert = {
  id: string;
  childId: string;
  audience: "student" | "parent";
  kind: "notice" | "exam-update" | "reminder" | "report";
  title: string;
  body: string;
  createdAt: string;
};

const KEYS = {
  notices: "stem-notices",
  alerts: "stem-alerts",
};

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write<T>(key: string, value: T) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the change stays on screen only.
  }
}

// "14 Nov 2026", the same style the site uses everywhere.
export function displayDate(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function getNotices(): Notice[] {
  return read<Notice[]>(KEYS.notices, defaultNotices as Notice[]);
}

export function getAlerts(): Alert[] {
  return read<Alert[]>(KEYS.alerts, []);
}

// One alert for each student and each parent of every child.
function notifyEveryone(kind: Alert["kind"], id: string, title: string, body: string): number {
  const now = new Date().toISOString();
  const fresh: Alert[] = children.flatMap((child) =>
    (["student", "parent"] as const).map((audience) => ({
      id: `${id}-${child.id}-${audience}`,
      childId: child.id,
      audience,
      kind,
      title,
      body,
      createdAt: now,
    })),
  );
  write(KEYS.alerts, [...fresh, ...getAlerts()]);
  return children.length;
}

// Admin publishes a notice: it is saved and every student and parent is alerted.
export function publishNotice(input: { title: string; body: string; type: Notice["type"] }): number {
  const notice: Notice = {
    id: Date.now(),
    title: input.title,
    body: input.body,
    type: input.type,
    date: displayDate(new Date()),
  };
  write(KEYS.notices, [notice, ...getNotices()]);
  return notifyEveryone("notice", `notice-${notice.id}`, notice.title, notice.body);
}

// ---------------------------------------------------------------------------------------------
// Staff alerts from the scripts dashboard (public.scripts_dashboard), shown on the admin home. Pure: the page reads
// the dashboard on the server and shows these.

/** One exam of the last 14 days: scripts expected (paid home bookings and centre candidates marked present or late),
 * received, verified (or further on), needing attention, and handed in late. */
export type ScriptsDashboardExam = {
  id: string;
  title: string;
  paper: string | null;
  startsAt: string;
  expected: number;
  received: number;
  verified: number;
  needsAttention: number;
  late: number;
  /** Home bookings whose family uploaded files but never pressed Submit (counted once the exam has finished). */
  unsubmitted: number;
};

/** A centre whose sheets were counted but which has no "scanned" custody record by 09:00 the day after the exam. */
export type CentreNotScanned = {
  examId: string;
  title: string;
  paper: string | null;
  centreId: string;
  venue: string;
  room: string;
  counted: number;
  scannedBy: string;
};

export type ScriptsDashboard = {
  exams: ScriptsDashboardExam[];
  /** Home bookings, of any exam, with uploaded files that were never submitted. */
  unsubmittedDrafts: number;
  openExceptions: number;
  failedJobs: number;
  /** How long the oldest file due to be processed has waited (a file the server stopped part-way through included),
   * or null when none waits. */
  oldestQueuedMinutes: number | null;
  /** Files the server stopped part-way through: still "running", their lock not renewed for 15 minutes. */
  stuckJobs: number;
  centresNotScanned: CentreNotScanned[];
};

export type StaffAlert = { id: string; tone: "red" | "amber"; text: string; href: string | null };

/** The processing server takes a file every few seconds and a file takes minutes at most: a file due this long ago
 * means the server is stopped or stuck. */
export const QUEUE_STUCK_MINUTES = 15;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const counted = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

function dashboardExam(x: unknown): ScriptsDashboardExam | null {
  if (!isRecord(x) || !isRecord(x.exam)) return null;
  const id = text(x.exam.id);
  const title = text(x.exam.title);
  const startsAt = text(x.exam.starts_at);
  if (!id || !title || !startsAt) return null;
  return {
    id,
    title,
    paper: text(x.exam.paper),
    startsAt,
    expected: counted(x.expected),
    received: counted(x.received),
    verified: counted(x.verified),
    needsAttention: counted(x.needs_attention),
    late: counted(x.late),
    unsubmitted: counted(x.unsubmitted),
  };
}

function centreNotScanned(x: unknown): CentreNotScanned | null {
  if (!isRecord(x)) return null;
  const examId = text(x.exam_id);
  const title = text(x.title);
  const centreId = text(x.centre_id);
  const venue = text(x.venue);
  const room = text(x.room);
  const scannedBy = text(x.scanned_by);
  if (!examId || !title || !centreId || !venue || !room || !scannedBy) return null;
  return { examId, title, paper: text(x.paper), centreId, venue, room, counted: counted(x.counted), scannedBy };
}

/** scripts_dashboard's answer, or null for a refusal or a broken answer. Malformed rows are left out. */
export function parseScriptsDashboard(data: unknown): ScriptsDashboard | null {
  if (!isRecord(data) || data.ok !== true) return null;
  const minutes = data.oldest_queued_minutes;
  return {
    exams: (Array.isArray(data.exams) ? data.exams : []).map(dashboardExam).filter((e): e is ScriptsDashboardExam => e !== null),
    unsubmittedDrafts: counted(data.unsubmitted_drafts),
    openExceptions: counted(data.open_exceptions),
    failedJobs: counted(data.failed_jobs),
    oldestQueuedMinutes: typeof minutes === "number" && Number.isInteger(minutes) && minutes >= 0 ? minutes : null,
    stuckJobs: counted(data.stuck_jobs),
    centresNotScanned: (Array.isArray(data.centres_without_scanned_custody) ? data.centres_without_scanned_custody : [])
      .map(centreNotScanned)
      .filter((c): c is CentreNotScanned => c !== null),
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What staff should act on, the most urgent first: a stopped processing server, files that could not be processed,
 * families who uploaded pages but never submitted them, centres whose collected sheets were not scanned by 09:00 the next day, and problems in the exception queue. */
export function scriptsDashboardAlerts(d: ScriptsDashboard): StaffAlert[] {
  const out: StaffAlert[] = [];
  const waited = d.oldestQueuedMinutes ?? 0;
  if (d.stuckJobs > 0) {
    out.push({
      id: "queue",
      tone: "red",
      text:
        `${plural(d.stuckJobs, "file", "files")} stopped part-way through processing, and files have waited ${waited} minutes. ` +
        "Check that the processing server is running.",
      href: null,
    });
  } else if (waited >= QUEUE_STUCK_MINUTES) {
    out.push({
      id: "queue",
      tone: "red",
      text: `Files have waited ${waited} minutes to be processed. Check that the processing server is running.`,
      href: null,
    });
  }
  if (d.failedJobs > 0) {
    out.push({
      id: "failed",
      tone: "red",
      text: `${plural(d.failedJobs, "file", "files")} could not be processed. ${d.failedJobs === 1 ? "It is" : "They are"} in the exception queue.`,
      href: "/admin/scripts/exceptions?kind=processing_failed",
    });
  }
  if (d.unsubmittedDrafts > 0) {
    out.push({
      id: "unsent",
      tone: "red",
      text: `${plural(d.unsubmittedDrafts, "family", "families")} uploaded pages but did not press Submit. Their answers were not handed in.`,
      href: "/admin/scripts/unsent",
    });
  }
  for (const c of d.centresNotScanned) {
    out.push({
      id: `custody-${c.examId}-${c.centreId}`,
      tone: "amber",
      text:
        `${c.title}${c.paper ? ` (${c.paper})` : ""}, ${c.venue}, ${c.room}: sheets were collected for ${plural(c.counted, "candidate", "candidates")} ` +
        `but no scan is recorded. It was due by ${formatLondon(c.scannedBy)}.`,
      href: `/admin/exams/${c.examId}`,
    });
  }
  if (d.openExceptions > 0) {
    out.push({
      id: "open",
      tone: "amber",
      text: `${plural(d.openExceptions, "problem is", "problems are")} waiting in the exception queue.`,
      href: "/admin/scripts/exceptions",
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Staff alerts from the marking dashboard (public.marking_dashboard), shown on the admin home. Pure, as above.

/** One exam whose marking is open, closed in the last 14 days, or not approved: its pieces left (not submitted) and
 * marked (submitted), its scripts on hold (a held piece is also left or marked), its deadline, and whether marking is
 * overdue (the deadline passed, marking not closed and a piece not submitted). 3B: its scripts checked, with the lead
 * marker and waiting for a second marker, and whether its marking is approved. */
export type MarkingDashboardExam = {
  examId: string;
  title: string;
  paper: string | null;
  deadline: string | null;
  overdue: boolean;
  left: number;
  marked: number;
  onHold: number;
  checked: number;
  withLead: number;
  waitingSecond: number;
  approved: boolean;
};

export type MarkingDashboard = {
  exams: MarkingDashboardExam[];
  /** The exams' pieces left and scripts on hold, and how many of the exams are overdue. */
  left: number;
  onHold: number;
  overdueExams: number;
  /** Scripts with an open marking alert, of any exam. */
  alertsOpen: number;
  /** Marking pictures that wait for staff to check them (the "Marking pictures to check" tab). */
  picturesToCheck: number;
  /** Pieces an admin assigned that nobody has saved for 7 days (marking open, not on hold). */
  staleAssigned: number;
  /** 3B: the exams' scripts with the lead marker and waiting for a second marker, and of those waiting the ones nobody
   * can second-mark. */
  withLead: number;
  waitingSecond: number;
  stuckSecond: number;
  /** Markers paused on one of the exams (each marker once). */
  markersPaused: number;
  /** Listed exams whose marking nothing blocks from approval, and those approved with something blocking (a script
   * arrived or changed after the approval). */
  readyToApprove: number;
  approvedStale: number;
};

function markingExam(x: unknown): MarkingDashboardExam | null {
  if (!isRecord(x)) return null;
  const examId = text(x.exam_id);
  const title = text(x.title);
  if (!examId || !title) return null;
  return {
    examId,
    title,
    paper: text(x.paper),
    deadline: text(x.deadline),
    overdue: x.overdue === true,
    left: counted(x.left),
    marked: counted(x.marked),
    onHold: counted(x.on_hold),
    checked: counted(x.checked),
    withLead: counted(x.with_lead),
    waitingSecond: counted(x.waiting_second),
    approved: x.approved === true,
  };
}

/** marking_dashboard's answer, or null for a refusal or a broken answer. Malformed rows are left out. */
export function parseMarkingDashboard(data: unknown): MarkingDashboard | null {
  if (!isRecord(data) || data.ok !== true) return null;
  const t = isRecord(data.totals) ? data.totals : {};
  return {
    exams: (Array.isArray(data.exams) ? data.exams : []).map(markingExam).filter((e): e is MarkingDashboardExam => e !== null),
    left: counted(t.left),
    onHold: counted(t.on_hold),
    overdueExams: counted(t.overdue_exams),
    alertsOpen: counted(t.alerts_open),
    picturesToCheck: counted(t.pictures_to_check),
    staleAssigned: counted(t.stale_assigned),
    withLead: counted(t.with_lead),
    waitingSecond: counted(t.waiting_second),
    stuckSecond: counted(t.stuck_second),
    markersPaused: counted(t.markers_paused),
    readyToApprove: counted(t.ready_to_approve),
    approvedStale: counted(t.approved_stale),
  };
}

/** What staff should act on in marking, the most urgent first: exams whose marking is overdue, scripts on hold,
 * marking pictures that wait for a check, and assigned scripts nobody has touched for a week. */
export function markingAlerts(d: MarkingDashboard): StaffAlert[] {
  const out: StaffAlert[] = [];
  if (d.overdueExams > 0) {
    out.push({ id: "marking-overdue", tone: "red", text: `Marking is overdue for ${plural(d.overdueExams, "exam", "exams")}.`, href: "/admin/marking" });
  }
  if (d.onHold > 0) {
    out.push({ id: "marking-on-hold", tone: "amber", text: `${plural(d.onHold, "script is", "scripts are")} on hold in marking.`, href: "/admin/marking" });
  }
  if (d.picturesToCheck > 0) {
    out.push({
      id: "marking-pictures",
      tone: "amber",
      text: `${plural(d.picturesToCheck, "marking picture waits", "marking pictures wait")} to be checked.`,
      href: "/admin/scripts/exceptions?tab=checks",
    });
  }
  if (d.staleAssigned > 0) {
    out.push({
      id: "marking-stale",
      tone: "amber",
      text: `${plural(d.staleAssigned, "assigned script has", "assigned scripts have")} not been touched for a week.`,
      href: "/admin/marking",
    });
  }
  return out;
}

/** What staff should act on in the checks on the marking (3B), the most urgent first: approvals a script arrived or
 * changed after (Phase 4 will not prepare results while one is stale), scripts waiting for a second marker whom nobody
 * can be, scripts with the lead marker, paused markers, and exams whose marking nothing blocks from approval. Scripts
 * that only wait for a second marker are not an alert: someone can take them. */
export function checkingAlerts(d: MarkingDashboard): StaffAlert[] {
  const out: StaffAlert[] = [];
  if (d.approvedStale > 0) {
    out.push({
      id: "checking-stale",
      tone: "red",
      text: `A script arrived or changed after the marking of ${plural(d.approvedStale, "exam", "exams")} was approved.`,
      href: "/admin/marking",
    });
  }
  if (d.stuckSecond > 0) {
    out.push({
      id: "checking-stuck",
      tone: "red",
      text:
        d.stuckSecond === 1
          ? "1 script waits for a second marker and nobody can take it."
          : `${d.stuckSecond} scripts wait for a second marker and nobody can take them.`,
      href: "/admin/marking",
    });
  }
  if (d.withLead > 0) {
    out.push({ id: "checking-with-lead", tone: "amber", text: `${plural(d.withLead, "script waits", "scripts wait")} for the lead marker.`, href: "/marking/review" });
  }
  if (d.markersPaused > 0) {
    out.push({ id: "checking-paused", tone: "amber", text: `${plural(d.markersPaused, "marker is", "markers are")} paused.`, href: "/marking/review?tab=markers" });
  }
  if (d.readyToApprove > 0) {
    out.push({
      id: "checking-ready",
      tone: "amber",
      text: d.readyToApprove === 1 ? "1 exam is ready for its marking to be approved." : `${d.readyToApprove} exams are ready for their marking to be approved.`,
      href: "/admin/marking",
    });
  }
  return out;
}

/** The alerts with every red one first, each tone keeping its own order (a stable sort), so alerts joined from two
 * lists still put the most urgent first. */
export function redFirst(alerts: StaffAlert[]): StaffAlert[] {
  return [...alerts].sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "red" ? -1 : 1));
}

// ---------------------------------------------------------------------------------------------
// Staff alerts from the results dashboard (public.results_dashboard, Phase 4A), shown on the admin home. Pure, as above.

/** An exam whose results are set to publish at a time. */
export type ResultsScheduled = { examId: string; title: string; publishAt: string };

/** An exam whose results did not go out at their time (publish_failed_at while prepared or scheduled), and why. */
export type ResultsFailed = { examId: string; title: string; failedAt: string; reason: string };

export type ResultsDashboard = {
  /** Exams with approved marking and no results prepared. */
  toPrepare: number;
  /** Exams with results prepared and not scheduled (one whose publication failed included). */
  prepared: number;
  scheduled: ResultsScheduled[];
  failed: ResultsFailed[];
  /** Exams whose results were published in the last 14 days. */
  publishedRecent: number;
  /** Re-mark requests asked for or paid and not yet given to a marker; those with a marker; fees owed back. */
  remarksWaiting: number;
  remarksMarking: number;
  refundsDue: number;
};

function resultsScheduled(x: unknown): ResultsScheduled | null {
  if (!isRecord(x)) return null;
  const examId = text(x.exam_id);
  const title = text(x.title);
  const publishAt = text(x.publish_at);
  return examId && title && publishAt ? { examId, title, publishAt } : null;
}

function resultsFailed(x: unknown): ResultsFailed | null {
  if (!isRecord(x)) return null;
  const examId = text(x.exam_id);
  const title = text(x.title);
  const failedAt = text(x.failed_at);
  return examId && title && failedAt ? { examId, title, failedAt, reason: text(x.reason) ?? "" } : null;
}

/** results_dashboard's answer, or null for a refusal or a broken answer. Malformed rows are left out. */
export function parseResultsDashboard(data: unknown): ResultsDashboard | null {
  if (!isRecord(data) || data.ok !== true) return null;
  return {
    toPrepare: counted(data.to_prepare),
    prepared: counted(data.prepared),
    scheduled: (Array.isArray(data.scheduled) ? data.scheduled : []).map(resultsScheduled).filter((e): e is ResultsScheduled => e !== null),
    failed: (Array.isArray(data.failed) ? data.failed : []).map(resultsFailed).filter((e): e is ResultsFailed => e !== null),
    publishedRecent: counted(data.published_recent),
    remarksWaiting: counted(data.remarks_waiting),
    remarksMarking: counted(data.remarks_marking),
    refundsDue: counted(data.refunds_due),
  };
}

/** What staff should act on in results, the most urgent first: results that were not published at their time (red),
 * exams with approved marking and no results yet, re-mark requests that wait, and re-mark fees due back. */
export function resultsAlerts(d: ResultsDashboard): StaffAlert[] {
  const out: StaffAlert[] = [];
  const failed = d.failed.length;
  if (failed > 0) {
    out.push({
      id: "results-failed",
      tone: "red",
      // "Results ... were": the results are plural whether one exam or several.
      text: `Results for ${failed} ${failed === 1 ? "exam" : "exams"} were not published at their time.`,
      // One exam: straight to its page. Several: the list on the admin home (the Results card).
      href: failed === 1 ? `/admin/results/${d.failed[0].examId}` : "/admin#results-failed",
    });
  }
  if (d.toPrepare > 0) {
    out.push({
      id: "results-to-prepare",
      tone: "amber",
      text: `${d.toPrepare} ${d.toPrepare === 1 ? "exam has" : "exams have"} approved marking and no results yet.`,
      href: "/admin/results",
    });
  }
  if (d.remarksWaiting > 0) {
    out.push({
      id: "results-remarks-waiting",
      tone: "amber",
      text: `${d.remarksWaiting} ${d.remarksWaiting === 1 ? "re-mark request waits" : "re-mark requests wait"}.`,
      href: "/admin/results/remarks",
    });
  }
  if (d.refundsDue > 0) {
    out.push({
      id: "results-refunds-due",
      tone: "amber",
      text: `${d.refundsDue} ${d.refundsDue === 1 ? "re-mark fee is" : "re-mark fees are"} due back.`,
      href: "/admin/results/remarks",
    });
  }
  return out;
}
