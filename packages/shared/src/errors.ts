import type { ErrorCode } from "../../../supabase/functions/_shared/errors.ts";

export type { ErrorCode };

/** Shown when GoTrue rejects a sign-in with its "banned" error (suspended staff). */
export const bannedMessage = "Your account is suspended, contact the institution";

const messages: Record<ErrorCode, string> = {
  email_in_use: "An account with this email already exists. Sign in or reset your password.",
  conflict: "This registration was already handled",
  invalid_credentials: "Index number or password is incorrect.",
  rate_limited: "Too many attempts. Try again later.",
  parent_email_is_staff: "The parent email belongs to a staff account. Edit the parent email first.",
  forbidden: "You do not have permission to do that.",
  not_found: "Not found.",
  unauthenticated: "Please sign in again.",
  invalid_input: "Please check the details you entered.",
  internal: "Something went wrong. Please try again.",
  paper_missing: "Your paper is not ready yet. The institution has been told.",
  paper_held: "The paper is paused by the institution. Please wait.",
  roles_not_reviewed: "Your paper is not ready yet. Please contact the institution.",
  paper_not_released: "Your paper is not ready to download yet.",
  paper_closed: "Downloads for this paper have closed.",
  wrong_sitting: "Your booking is for the centre; your paper is handed out in the exam room",
  paper_unreadable: "The paper could not be prepared. Please try again.",
  paper_encrypted: "This PDF is password protected. Remove the password and upload it again.",
  paper_too_large: "This PDF is larger than 20 MB. Make it smaller and upload it again.",
};

/** Fallback copy; a server-provided message takes precedence when present. */
export function messageFor(code: ErrorCode): string {
  return messages[code] ?? messages.internal;
}

/** Failure codes returned by the booking RPCs (create_booking, request_cancellation). */
const bookingMessages: Record<string, string> = {
  choose_sitting: "Choose whether to sit this exam at the centre or at home.",
  choose_centre: "Choose which centre you will sit this exam at.",
  centre_full: "That centre is full. Choose another centre if there is one.",
  sitting_not_offered: "This exam is not offered that way.",
  deadline_passed: "The booking deadline for this exam has passed.",
  not_bookable: "This exam cannot be booked.",
  already_booked: "This student already has a booking for this exam.",
  too_many_unpaid: "You have 3 unpaid bookings. Pay or cancel one before booking another.",
  forbidden: "You do not have permission to do that.",
  invalid_input: "This student cannot be booked. Check that their account is active.",
  conflict: "This booking can no longer be changed. Refresh the page and check its status.",
  not_found: "Not found.",
};

/** Message for a booking RPC failure code; unknown codes get the generic message. */
export function bookingMessageFor(code: string | null | undefined): string {
  return code && Object.hasOwn(bookingMessages, code) ? bookingMessages[code] : messages.internal;
}

/** Which exam or venue RPC a failure code came from; the same code reads differently for each. */
export type ExamContext = "save_exam" | "save_venue" | "set_status";

const examMessages: Record<ExamContext, Record<string, string>> = {
  save_exam: {
    forbidden: "You do not have permission to change this exam. Teachers can only edit draft exams in their own subjects.",
    invalid_input:
      "Check the exam details: the title, start time, duration (15 to 600 minutes), price (up to £1,000) and a booking deadline no later than the start. A published exam cannot be moved into the past. An exam at the centre needs 1 to 20 centres, each with an active venue, one of its rooms and 1 to 1000 seats, and no room used twice; an exam at home has no centres.",
    conflict:
      "This exam cannot be changed that way. It may be cancelled or completed, its subject or price may be locked because it already has bookings, or a centre you removed or shrank still has bookings.",
    not_found: "This exam no longer exists. Refresh the page.",
  },
  save_venue: {
    forbidden: "You do not have permission to change venues.",
    invalid_input:
      "Check the venue: a name of up to 80 characters, and up to 50 rooms of up to 40 characters each, with no repeats.",
    conflict:
      "A venue with that name already exists, or an upcoming exam still uses this venue or a room you removed. Move or cancel those exams first.",
    not_found: "This venue no longer exists. Refresh the page.",
  },
  set_status: {
    forbidden: "You do not have permission to change an exam's status.",
    invalid_input:
      "This exam cannot be published yet: its start time and booking deadline must be in the future, and an exam at the centre needs a centre with an active venue and one of its rooms.",
    conflict: "This exam's status has already changed. Refresh the page to see where it stands.",
    not_found: "This exam no longer exists. Refresh the page.",
  },
};

/** Message for an exam or venue RPC failure code; unknown codes get the generic message. */
export function examMessageFor(code: string | null | undefined, context: ExamContext): string {
  const table = examMessages[context];
  return code && Object.hasOwn(table, code) ? table[code] : messages.internal;
}

/** Which admin booking or finance RPC a failure code came from; the same code reads differently for each. */
export type AdminBookingContext = "add" | "mark_paid" | "cancel" | "approve" | "decline" | "finance" | "change_sitting";

const FORBIDDEN = "You do not have permission to do that.";
const REFRESH = "This booking has already changed. Refresh the page to see where it stands.";

const adminBookingMessages: Record<AdminBookingContext, Record<string, string>> = {
  add: {
    forbidden: FORBIDDEN,
    invalid_input: "Check the student: they must be an active student account. A note can be up to 500 characters.",
    not_found: "This exam no longer exists. Refresh the page.",
    not_bookable: "This exam cannot be booked: it must be published, have a confirmed price and not have started.",
    deadline_passed: "The booking deadline has passed, so an unpaid booking cannot be added. Add it as paid instead.",
    already_booked: "This student already has a booking for this exam.",
    choose_sitting: "Choose whether the student sits at the centre or at home.",
    choose_centre: "Choose which centre the student sits at.",
    centre_full: "That centre is full. Choose another centre if there is one.",
    sitting_not_offered: "This exam is not offered that way.",
  },
  mark_paid: {
    forbidden: FORBIDDEN,
    invalid_input: "A note can be up to 500 characters.",
    not_found: "This booking no longer exists. Refresh the page.",
    conflict: REFRESH,
  },
  cancel: {
    forbidden: FORBIDDEN,
    invalid_input: "A note can be up to 500 characters.",
    not_found: "This booking no longer exists. Refresh the page.",
    conflict: REFRESH,
  },
  approve: {
    forbidden: FORBIDDEN,
    invalid_input: "Enter a refund between £0 and the amount still refundable. A note can be up to 500 characters.",
    not_found: "This booking no longer exists. Refresh the page.",
    conflict: REFRESH,
  },
  decline: {
    forbidden: FORBIDDEN,
    invalid_input: "A note can be up to 500 characters.",
    not_found: "This booking no longer exists. Refresh the page.",
    conflict:
      "This request cannot be declined: it may already be decided, or the exam was cancelled so the family is owed a refund. Refresh the page.",
  },
  change_sitting: {
    forbidden: FORBIDDEN,
    invalid_input: "Give a reason of up to 300 characters, and choose a centre of this exam.",
    not_found: "This booking no longer exists. Refresh the page.",
    conflict:
      "This booking cannot be moved there: it is already there, its exam is not running, or that register is closed. Refresh the page.",
    choose_centre: "Choose which centre the student sits at.",
    centre_full: "That centre is full. Choose another centre if there is one.",
    sitting_not_offered: "This exam is not offered that way.",
  },
  finance: {
    forbidden: FORBIDDEN,
    invalid_input: "Choose a valid date range: both dates are required and the start cannot be after the end.",
  },
};

/** Message for an admin booking or finance RPC failure code; unknown codes get the generic message. */
export function adminBookingMessageFor(code: string | null | undefined, context: AdminBookingContext): string {
  const table = adminBookingMessages[context];
  return code && Object.hasOwn(table, code) ? table[code] : messages.internal;
}

/** Which attendance RPC a failure code came from. */
export type AttendanceContext = "lookup" | "mark" | "close";

const attendanceMessages: Record<AttendanceContext, Record<string, string>> = {
  lookup: {
    not_found: "Not found",
    invalid_input: "Enter an index number.",
    forbidden: "You do not have permission to use this register.",
  },
  mark: {
    not_booked: "No paid booking",
    not_found: "Not found",
    conflict: "This register is closed. Only a published exam can be marked.",
    forbidden: "You do not have permission to use this register.",
  },
  close: {
    conflict: "The register cannot be closed yet. The exam must be published and already started.",
    not_found: "Not found",
    forbidden: "You do not have permission to use this register.",
  },
};

/** Message for an attendance RPC failure code; unknown codes get the generic message. */
export function attendanceMessageFor(code: string | null | undefined, context: AttendanceContext): string {
  const table = attendanceMessages[context];
  return code && Object.hasOwn(table, code) ? table[code] : messages.internal;
}

/** Failure codes returned by the home upload RPCs (home_submission_open, script_upload_begin, script_upload_stored,
 * home_submission_submit and the "Needs your attention" answers). */
const uploadMessages: Record<string, string> = {
  uploads_not_open: "You can upload your answers once the exam has started.",
  uploads_closed: "Uploads for this exam have closed. Please contact the institution.",
  too_many_files: "You can hand in at most 60 files. Delete some, or put the pages into one PDF.",
  too_many_files_total:
    "Too many files have been added and deleted in this hand-in (120 at most). Press Submit to send the pages you have; you can then replace pages.",
  file_too_large: "This file is too large. Photos can be up to 25 MB and PDFs up to 100 MB.",
  wrong_file_type: "This file cannot be used. Upload a PDF, or photos as JPEG, PNG or HEIC.",
  still_uploading: "Some files are still uploading. Wait until every file shows as uploaded, or delete it.",
  nothing_to_submit: "Add at least one photo or PDF before you submit.",
  wrong_sitting: "Your booking is for the centre; your answers are collected in the exam room.",
  script_locked: "Your answers are already being marked.",
  not_found: "The file did not arrive. Please try again.",
  invalid_input: "That did not work. Please check and try again.",
  conflict: "This has already changed. Refresh the page to see where it stands.",
  forbidden: "You do not have permission to do that.",
};

/** Message for a home upload RPC failure code; unknown codes get the generic message. */
export function uploadMessageFor(code: string | null | undefined): string {
  return code && Object.hasOwn(uploadMessages, code) ? uploadMessages[code] : messages.internal;
}

/** Which collection or custody RPC a failure code came from. */
export type CollectionContext = "record" | "manifest" | "custody";

const CENTRE_REMOVED = "This centre is no longer part of this exam. Refresh the page.";

const collectionMessages: Record<CollectionContext, Record<string, string>> = {
  record: {
    not_present: "Only a candidate marked present or late has sheets to count.",
    invalid_input: "Enter a whole number of extra sheets from 0 to 50.",
    not_found: "Not found",
    forbidden: "You do not have permission to use this register.",
    conflict: CENTRE_REMOVED,
  },
  manifest: {
    conflict: "This exam already has 99 manifests, or this centre is no longer part of this exam.",
    not_found: "Not found",
    forbidden: "You do not have permission to use this register.",
  },
  custody: {
    invalid_input: "Choose the step, say where, and name who or add a note. The place can be up to 120 characters and the note up to 300.",
    invalid_staff: "Choose staff members with an active account.",
    not_found: "Not found",
    forbidden: "You do not have permission to use this register.",
    conflict: CENTRE_REMOVED,
  },
};

/** Message for a collection, manifest or custody RPC failure code; unknown codes get the generic message. */
export function collectionMessageFor(code: string | null | undefined, context: CollectionContext): string {
  const table = collectionMessages[context];
  return code && Object.hasOwn(table, code) ? table[code] : messages.internal;
}

/** Which scan batch RPC a failure code came from. */
export type ScanContext = "create" | "upload" | "submit" | "complete";

const scanMessages: Record<ScanContext, Record<string, string>> = {
  create: {
    forbidden: FORBIDDEN,
    invalid_input: "Check the manifest number and try again.",
    not_found: "This centre is not part of this exam. Refresh the page.",
    conflict: "This centre is no longer part of this exam, or the exam already has 99 scan batches.",
    unknown_manifest: "No manifest has that number. Check the number printed on the manifest.",
    other_manifest: "That manifest belongs to another centre or exam.",
  },
  upload: {
    forbidden: FORBIDDEN,
    invalid_input: "That file could not be added. Please try again.",
    not_found: "The file did not arrive. Please try again.",
    conflict: "Processing has already started for this batch. Make a new scan batch for more files.",
    wrong_file_type: "This file cannot be used. Upload scans as PDF, JPEG or PNG.",
    file_too_large: "This file is larger than 1 GB. Split the scan into smaller files.",
  },
  submit: {
    forbidden: FORBIDDEN,
    not_found: "This batch no longer exists. Refresh the page.",
    nothing_to_submit: "Upload at least one file before you start processing.",
  },
  complete: {
    forbidden: FORBIDDEN,
    not_found: "This centre is not part of this exam. Refresh the page.",
    conflict: "This centre is no longer part of this exam. Refresh the page.",
    still_processing:
      "Some scans of this centre are still uploading or being processed. Start processing every batch and wait until it has finished.",
  },
};

/** Message for a scan batch RPC failure code; unknown codes get the generic message. */
export function scanMessageFor(code: string | null | undefined, context: ScanContext): string {
  const table = scanMessages[context];
  return code && Object.hasOwn(table, code) ? table[code] : messages.internal;
}

/** Failure codes of the exception queue (script_exception_* and script_late_decide, script_page_set_hidden_areas). A
 * conflict answer also names who resolved it and when; the screen adds that. */
const exceptionMessages: Record<string, string> = {
  forbidden: FORBIDDEN,
  reason_required: "Give a reason of 3 to 300 characters.",
  invalid_input: "Check the details: choose a page within the candidate's copy, or pages listed as missing, and areas inside the page.",
  not_found: "This could not be found. Refresh the page.",
  conflict: "This has already been resolved. Refresh the page to see how.",
  wrong_kind: "That action does not fit this kind of problem.",
  other_exam: "That candidate is booked for another exam.",
  booking_not_active: "That candidate's booking is not paid, or has been cancelled.",
  wrong_sitting: "That candidate sits this exam elsewhere: a scanned page goes to a candidate at the centre, a page handed in from home to a candidate at home.",
  not_present: "That candidate is not marked present or late on the register. Correct the register first.",
  in_other_script: "This page is already in another candidate's script.",
  script_locked: "That candidate's script is already being marked, so its pages cannot change here.",
  page_replaced: "This file has been processed again. Refresh the page.",
  still_mixed: "The script still shows pages from two versions of the paper. Make its pages one version first.",
  not_late: "This script was not handed in late.",
  name_not_hidden: "Hide the candidate's name on the page first, or tick \"There is no name on this page\".",
  name_area_required: "This page has a printed name box. Draw a box over the name before confirming.",
  other_family: "A page handed in by one family can only go to that family's own bookings, not to another family's.",
};

/** Message for an exception queue RPC failure code; unknown codes get the generic message. */
export function exceptionMessageFor(code: string | null | undefined): string {
  return code && Object.hasOwn(exceptionMessages, code) ? exceptionMessages[code] : messages.internal;
}

/** Failure codes of the script repository (script_page_rotate, script_upload_reprocess, script_void,
 * script_page_remove, scripts_list, script_detail). A conflict says why in `reason`. */
const scriptMessages: Record<string, string> = {
  forbidden: FORBIDDEN,
  reason_required: "Give a reason of 3 to 300 characters.",
  invalid_input: "Check the details and try again.",
  not_found: "This could not be found. Refresh the page.",
  page_replaced: "This file has been processed again. Refresh the page.",
  script_locked: "This script is being marked or has been marked, so its pages can no longer change.",
};
const scriptConflicts: Record<string, string> = {
  busy: "This file is already waiting to be processed, or is being processed now. Wait until it has finished.",
  void: "This script is already void.",
  changed: "This script changed while you were working. Refresh the page and try again.",
  // Taking a script back from the markers and handing it back (marking_script_take_back, marking_script_hand_back).
  not_marking: "This script is not being marked, so there is nothing to take back.",
  taken_back: "This script is already taken back from the markers.",
  not_taken_back: "This script is not taken back from the markers.",
  not_verified: "The script must be verified before it goes back to the markers. Settle its open problems first.",
  pictures_updating: "Its marking pictures are being made again. Hand it back when they are ready.",
};

/** Message for a script repository RPC failure code (and a conflict's reason); unknown codes get the generic message. */
export function scriptMessageFor(code: string | null | undefined, reason?: string | null): string {
  if (code === "conflict") return reason && Object.hasOwn(scriptConflicts, reason) ? scriptConflicts[reason] : scriptConflicts.changed;
  return code && Object.hasOwn(scriptMessages, code) ? scriptMessages[code] : messages.internal;
}

/** Which exam structure RPC a failure code came from: the questions and mark scheme (exam_structure_get and
 * exam_structure_save) or the mark scheme PDF (mark_scheme_file_*). Marking open (Task 4) also answers
 * structure_incomplete. */
export type StructureContext = "save" | "file";

const STRUCTURE_LOCKED = "Marking has started, so this can no longer be changed.";
/** 3B Task 10: any change to an approved exam's marking (its questions, checks, scripts, reviews and markers). */
const MARKING_APPROVED = "This exam's marking has been approved. An admin must withdraw the approval first.";
/** 4A Task 3: an exam's results are scheduled or published, so neither they nor the marking approval change. */
const RESULTS_PUBLISHED = "These results are published. Withdraw them first.";

const structureMessages: Record<StructureContext, Record<string, string>> = {
  save: {
    structure_locked: STRUCTURE_LOCKED,
    marking_approved: MARKING_APPROVED,
    structure_incomplete: "Finish the questions and their marks first.",
    forbidden: FORBIDDEN,
    reason_required: "Give a reason of 3 to 300 characters.",
    invalid_input:
      "Check the questions: each needs a label and a maximum, on answer or spare pages of this paper, and optional questions must be out of the same total.",
    // 3B Task 10: a final mark or a practice or seeded script's mark counts too (exam_structure_save).
    conflict: "A maximum cannot go below a mark already given.",
    not_found: "This exam no longer exists. Refresh the page.",
  },
  file: {
    structure_locked: STRUCTURE_LOCKED,
    forbidden: FORBIDDEN,
    reason_required: "Give a reason of 3 to 300 characters.",
    invalid_input: "That file could not be added. Please try again.",
    not_found: "The file did not arrive. Please try again.",
    conflict: "This PDF has already been replaced or removed. Refresh the page.",
    file_too_large: "This PDF is larger than 20 MB. Make it smaller and upload it again.",
  },
};

/** Message for an exam structure or mark scheme PDF RPC failure code; unknown codes get the generic message. */
export function structureMessageFor(code: string | null | undefined, context: StructureContext): string {
  const table = structureMessages[context];
  return code && Object.hasOwn(table, code) ? table[code] : messages.internal;
}

/** Failure codes of marker approvals, lead markers and declared conflicts (markers_list, marker_*). */
const markerMessages: Record<string, string> = {
  forbidden: FORBIDDEN,
  reason_required: "Give a reason of 3 to 300 characters.",
  invalid_input: "Check the details. A note can be up to 300 characters, and a conflict is about a candidate who is a student.",
  not_found: "This could not be found. Refresh the page.",
  not_approved: "This person cannot be approved to mark this subject.",
  conflict_of_interest: "This marker cannot mark this candidate.",
};

/** Message for a marker RPC failure code; unknown codes get the generic message. */
export function markerMessageFor(code: string | null | undefined): string {
  return code && Object.hasOwn(markerMessages, code) ? markerMessages[code] : messages.internal;
}

// 3B: sentences more than one table gives, so a code reads the same wherever staff or a marker meet it.
const NAME_SEEN = "This marker may have seen a name on this script, so they cannot mark it.";
const PRACTICE_FIRST = "This marker has not been cleared for live marking on this exam.";
const MARKER_PAUSED = "This marker is paused on this exam.";
const YOU_ARE_PAUSED = "Your marking on this exam is paused. The lead marker will be in touch.";
const PRACTICE_WAIT = "Your practice scripts are with the lead marker.";
const PRACTICE_NOT_READY = "Practice scripts are not ready yet.";
const LOCKED = "This script can no longer be changed.";
const NOT_YOURS = "Choose a script you marked yourself.";
const TOO_MANY = "There are already 10 of these for this exam.";

/** Failure codes of opening and closing marking for an exam (marking_settings_set, marking_exam_get, marking_open,
 * marking_close, marking_reopen) and of its checks (marking_checks_get, marking_checks_set); marking_not_open and
 * marking_closed are also what hand-out answers. 3B: also every other code of the checks on the marking (Tasks 2 to
 * 5), for the lead's and the admin's pages: the pieces a second marking request skips (marking_second_add,
 * marking_second_drop), practice and seeded scripts (marking_standard_set, as standardMessageFor says them), a marker
 * not cleared or paused, and the codes only a marker meets (practice_wait, practice_not_ready, locked), in the words
 * the marker reads; and (Task 10) the codes of approving an exam's marking (marking_approval_get, marking_approve,
 * marking_approval_withdraw; 4A Task 3: results_published, the approval stays while results are published). */
const markingMessages: Record<string, string> = {
  forbidden: FORBIDDEN,
  reason_required: "Give a reason of 3 to 300 characters.",
  invalid_input: "Check the details. The marking deadline must be after the exam finishes.",
  not_found: "This exam no longer exists. Refresh the page.",
  conflict: "Marking has opened, so how this exam is marked can no longer change.",
  structure_incomplete:
    "Finish the questions and their marks first. When marking by question, every question must be in a group.",
  no_markers: "Approve at least one marker for this subject first.",
  marking_not_open: "Marking has not opened for this exam.",
  marking_closed: "Marking has closed for this exam.",
  not_small_subject: "These checks can only be turned off when the subject has one approved marker.",
  needs_two_markers: "Double marking needs two approved markers. Approve another, or turn it off with a reason.",
  no_lead: "Choose a lead marker for this subject first.",
  marking_approved: MARKING_APPROVED,
  // 3B Task 10: approving an exam's marking while something still blocks it (marking_approve).
  not_all_checked: "Not every script is checked yet.",
  // 4A Task 3: withdrawing the approval while the exam's results are scheduled or published.
  results_published: RESULTS_PUBLISHED,
  // 3B Task 3: a second pass is never given to a marker who saw a name on the script.
  name_seen: NAME_SEEN,
  // 3B Task 4: the pieces "Second-mark these" (marking_second_add) or a drop (marking_second_drop) skipped.
  not_submitted: "This script's first marking is not submitted yet.",
  settled: "The lead marker has settled this script.",
  with_lead: "This script is with the lead marker.",
  already: "This script already has a second marking, or is waiting for one.",
  not_waiting: "This script is not waiting for a second marker.",
  // 3B Task 5: practice and seeded scripts, and a marker not cleared after practice or paused on the exam.
  not_yours: NOT_YOURS,
  too_many: TOO_MANY,
  practice_first: PRACTICE_FIRST,
  paused: MARKER_PAUSED,
  practice_wait: PRACTICE_WAIT,
  practice_not_ready: PRACTICE_NOT_READY,
  locked: LOCKED,
};

/** Message for a marking open or close RPC failure code; unknown codes get the generic message. */
export function markingMessageFor(code: string | null | undefined): string {
  return code && Object.hasOwn(markingMessages, code) ? markingMessages[code] : messages.internal;
}

/** Who a marking allocation code is shown to: a marker ("Next script", giving a script back, their own list; the
 * marking screen's hold_expired) or an admin (assigning, taking back and reassigning scripts, and the codes of the
 * scripts an assignment skipped). */
export type AllocationContext = "marker" | "admin";

const allocationMessages: Record<AllocationContext, Record<string, string>> = {
  marker: {
    forbidden: FORBIDDEN,
    invalid_input: "Check the details. A reason can be 3 to 300 characters.",
    not_found: "This could not be found. Refresh the page.",
    not_approved: "You are not approved to mark this subject. Ask an admin.",
    marking_not_open: "Marking has not opened for this exam.",
    marking_closed: "Marking has closed for this exam.",
    nothing_left: "Nothing left to mark for now.",
    hold_expired: "Your hold on this script has ended. Press Next script to carry on.",
    // 3B: Next script for a paused marker, and for one not cleared for live marking.
    paused: YOU_ARE_PAUSED,
    practice_wait: PRACTICE_WAIT,
    practice_not_ready: PRACTICE_NOT_READY,
  },
  admin: {
    forbidden: FORBIDDEN,
    reason_required: "Give a reason of 3 to 300 characters.",
    invalid_input: "Choose 1 to 200 scripts and a marker.",
    not_found: "This could not be found. Refresh the page.",
    not_approved: "This marker is not approved to mark this subject.",
    conflict_of_interest: "This marker cannot mark this candidate.",
    marking_not_open: "Marking has not opened for this exam.",
    marking_closed: "Marking has closed for this exam.",
    taken: "A marker already has this script. Take it back or reassign it.",
    submitted: "This script has been marked. Take it back or reassign it.",
    on_hold: "This script is on hold.",
    not_ready: "This script cannot be handed out yet.",
    not_eligible: "This script cannot be given to this marker.",
    // 3B: a second pass is never given to a marker who saw a name on the script, not even by an admin.
    name_seen: NAME_SEEN,
    // 3B: a marker not cleared after practice, or paused on the exam, is given no live work.
    practice_first: PRACTICE_FIRST,
    paused: MARKER_PAUSED,
    // 3B Task 10: nothing is assigned or taken back on an approved exam.
    marking_approved: MARKING_APPROVED,
  },
};

/** Message for a marking allocation RPC failure code (marking_next, marking_give_back, marking_assign,
 * marking_assign_some, marking_take_back, marking_reassign, marking_my_work, marking_units_list, marking_progress), or
 * the code of a script an assignment skipped; unknown codes get the generic message. */
export function allocationMessageFor(code: string | null | undefined, context: AllocationContext): string {
  const table = allocationMessages[context];
  return code && Object.hasOwn(table, code) ? table[code] : messages.internal;
}

/** Failure codes of the marking screen (marking_unit_open, marking_save, marking_submit). A conflict says why in
 * `reason`: rev (another screen saved first), set_aside (the script is no longer the marker's) or submitted (it
 * already was). */
const markingWorkMessages: Record<string, string> = {
  forbidden: FORBIDDEN,
  invalid_input: "This change could not be saved. Reload to carry on.",
  not_found: "This script could not be found. Go back to your list.",
  reason_required: "Give a reason of 3 to 300 characters.",
  hold_expired: "Your hold on this script has ended. Press Next script to carry on.",
  on_hold: "This script is on hold. The lead marker has been told.",
  pictures_updating: "This script's pictures are being updated. Your work is saved. Try again in a few minutes.",
  marking_closed: "Marking has closed for this exam.",
  incomplete: "Give every question a mark, or NR, before you submit.",
  mark_out_of_range: "That mark is not allowed for this question.",
  // 3B: a change after submit to a piece the lead marker has settled (marking_save).
  settled: "The lead marker has settled this script. Ask them if a mark should change.",
  // 3B: a paused marker's work (opening, saving, submitting), and an attempt whose feedback was shown (marking_save).
  paused: YOU_ARE_PAUSED,
  locked: LOCKED,
};
const markingWorkConflicts: Record<string, string> = {
  rev: "This script was changed on another screen. Reload to carry on.",
  set_aside: "This script is no longer yours to mark. Press Next script to carry on.",
  submitted: "This script has already been submitted.",
};

/** Message for a marking screen RPC failure code (and a conflict's reason); unknown codes get the generic message, and
 * a conflict without a known reason is read as another screen's save. */
export function markingWorkMessageFor(code: string | null | undefined, reason?: string | null): string {
  if (code === "conflict") {
    return reason && Object.hasOwn(markingWorkConflicts, reason) ? markingWorkConflicts[reason] : markingWorkConflicts.rev;
  }
  return code && Object.hasOwn(markingWorkMessages, code) ? markingWorkMessages[code] : messages.internal;
}

/** The marking screen's one entry point for every code it can meet: opening, saving and submitting a piece
 * (marking_unit_open, marking_save, marking_submit), reporting a name (marking_name_visible: invalid_input, not_found,
 * forbidden) and the marker's allocation codes (marking_next, marking_give_back). A conflict says why in `reason`.
 * markingMessageFor stays the exam settings' messages (Task 4): its codes mean other things there. */
export function markingScreenMessageFor(code: string | null | undefined, reason?: string | null): string {
  if (code === "conflict" || (code && Object.hasOwn(markingWorkMessages, code))) return markingWorkMessageFor(code, reason);
  return allocationMessageFor(code, "marker");
}

/** Failure codes of the lead's practice and seeded scripts and of clearing and pausing markers (marking_standard_set,
 * marking_standard_retire, marking_standards_list, marking_marker_clear, marking_marker_pause, marking_exam_markers).
 * A conflict says why in `reason`: switched_off (the check is off for the exam), already (the script is used already)
 * or retired (it is no longer used). */
const standardMessages: Record<string, string> = {
  forbidden: FORBIDDEN,
  invalid_input: "That request was not valid. Reload the page and try again.",
  not_found: "This could not be found. Refresh the page.",
  reason_required: "Give a reason of 3 to 300 characters.",
  not_approved: "This marker is not approved to mark this subject.",
  not_yours: NOT_YOURS,
  too_many: TOO_MANY,
  on_hold: "This script is on hold.",
  // 3B Task 10: no practice or seeded script is made, and no marker cleared or paused, on an approved exam.
  marking_approved: MARKING_APPROVED,
};
const standardConflicts: Record<string, string> = {
  switched_off: "This check is turned off for this exam.",
  already: "This script is already used for practice or as a seeded script.",
  retired: "This script is no longer used.",
};

/** Message for a practice, seeded script or clearance RPC failure code (and a conflict's reason); unknown codes get the
 * generic message. */
export function standardMessageFor(code: string | null | undefined, reason?: string | null): string {
  if (code === "conflict") {
    return reason && Object.hasOwn(standardConflicts, reason) ? standardConflicts[reason] : messages.internal;
  }
  return code && Object.hasOwn(standardMessages, code) ? standardMessages[code] : messages.internal;
}

/** Failure codes of the lead's review (marking_review_list, marking_review_open, marking_review_settle,
 * marking_review_accept, marking_send_back, marking_review_sample, marking_final_set). A conflict says why in `reason`:
 * changed (a marker saved a change since the review was opened), settled (the review is closed already), not_submitted
 * (the first marking is not submitted), with_lead (an open difference or paused marker's script is settled or accepted
 * instead) or not_checked (the script is not checked yet). */
const reviewMessages: Record<string, string> = {
  forbidden: FORBIDDEN,
  invalid_input: "Check the details. A note to the marker can be 3 to 1,000 characters.",
  not_found: "This could not be found. Refresh the page.",
  reason_required: "Give a reason of 3 to 300 characters.",
  conflict_of_interest: "You cannot review this script because of a declared conflict. Ask an admin.",
  wrong_kind: "That action does not fit this review.",
  incomplete: "Give every question a mark, or NR.",
  mark_out_of_range: "That mark is not allowed for this question.",
  marking_approved: MARKING_APPROVED,
  // Ruling R16: a send-back while marking is closed.
  marking_closed: "Marking has closed for this exam, so nobody could mark this script again.",
};
const reviewConflicts: Record<string, string> = {
  changed: "A marker changed this script while you were looking. Reload to see it.",
  settled: "This review is already closed. Refresh the page.",
  not_submitted: "This script's first marking is not submitted.",
  with_lead: "This script is with the lead marker. Settle or accept it first.",
  not_checked: "This script is not checked yet.",
};

/** Message for a lead review RPC failure code (and a conflict's reason); unknown codes get the generic message. */
export function reviewMessageFor(code: string | null | undefined, reason?: string | null): string {
  if (code === "conflict") {
    return reason && Object.hasOwn(reviewConflicts, reason) ? reviewConflicts[reason] : messages.internal;
  }
  return code && Object.hasOwn(reviewMessages, code) ? reviewMessages[code] : messages.internal;
}

/** 3B Task 11: failure codes of marker pay, for admins (marker_rates_get, marker_rates_set, marker_statements_get,
 * marker_statements_fix, marker_statement_exported). rate_missing comes with the exams that have no rate, and
 * earlier_month (Ruling R25) with the month to fix first. */
const paymentMessages: Record<string, string> = {
  forbidden: FORBIDDEN,
  invalid_input: "Enter each rate from £0 to £1,000, one for each question group. A reason can be 3 to 300 characters.",
  not_found: "This exam no longer exists. Refresh the page.",
  reason_required: "Give a reason of 3 to 300 characters.",
  rate_missing: "Set the pay rate for every exam in this month first.",
  too_early: "This month has not ended yet.",
};

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];

/** "March 2027" for a month as the database gives it ("2027-03-01", or "2027-03"); null for anything else. */
function monthName(month: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(month ?? "");
  const i = m ? Number(m[2]) - 1 : -1;
  return m && i >= 0 && i < 12 ? `${MONTH_NAMES[i]} ${m[1]}` : null;
}

/** Message for a marker pay RPC failure code; unknown codes get the generic message. For earlier_month, pass the
 * refusal's month: "Fix March 2027 first." (without one: "Fix the earlier month first."). */
export function paymentMessageFor(code: string | null | undefined, month?: string | null): string {
  if (code === "earlier_month") {
    const name = monthName(month);
    return name ? `Fix ${name} first.` : "Fix the earlier month first.";
  }
  return code && Object.hasOwn(paymentMessages, code) ? paymentMessages[code] : messages.internal;
}

/** A lead marker with a declared conflict (or a tutor link) for the script's candidate. */
const CONFLICTED_LEAD = "You cannot release this script because of a declared conflict. Ask an admin.";

/** Why an open picture_changed alert cannot be released yet: the reason marking_alert_can_release gives, which
 * marking_alerts_list returns as release_blocked and marking_alert_release answers as a conflict's reason; and, in the
 * list only, conflict_of_interest for a lead blocked for the candidate. */
const releaseBlocked: Record<string, string> = {
  conflict_of_interest: CONFLICTED_LEAD,
  taken_back: "Release waits until staff hand the script back to the markers.",
  pictures_updating: "Release waits until the new marking pictures are made.",
  picture_missing: "Release waits until every page has a marking picture.",
  picture_unchecked: "Release waits for a staff check of the new marking picture.",
};

/** One plain sentence for why Release is not offered; an unknown reason gets a general one. */
export function releaseBlockedMessage(reason: string | null | undefined): string {
  return reason && Object.hasOwn(releaseBlocked, reason) ? releaseBlocked[reason] : "This cannot be released yet.";
}

/** Failure codes of releasing and noting marking alerts (marking_alert_release, marking_alerts_release_all,
 * marking_alert_note, marking_alerts_list) and of viewing an alert's pages (marking_alert_pages). A conflict says why
 * in `reason`: closed, or what holds a release back. */
const alertMessages: Record<string, string> = {
  forbidden: FORBIDDEN,
  reason_required: "Give a reason of 3 to 300 characters.",
  invalid_input: "Check the details and try again.",
  not_found: "This alert could not be found. Refresh the page.",
  wrong_kind: "That action does not fit this kind of alert.",
  conflict_of_interest: CONFLICTED_LEAD,
};

/** Message for a marking alert RPC failure code (and a conflict's reason); unknown codes get the generic message. */
export function alertMessageFor(code: string | null | undefined, reason?: string | null): string {
  if (code === "conflict") return reason === "closed" ? "This alert is already closed. Refresh the page." : releaseBlockedMessage(reason);
  return code && Object.hasOwn(alertMessages, code) ? alertMessages[code] : messages.internal;
}

/** 4A Tasks 3 and 4: failure codes of an exam's results, for admins (results_prepare, results_get, result_status_set,
 * grade_boundaries_preview, grade_boundaries_set, results_export, results_publish, results_publish_cancel,
 * results_withdraw), and the reasons a scheduled publication failed (exam_results.publish_failed_reason:
 * marking_not_approved, approval_stale, results_changed; the minute job's own error, internal, is said by
 * publishFailedMessageFor). missing_scripts comes with how many candidates were marked
 * present on the register but have no script. invalid_input is short and names no field (Ruling R8); the two boundary
 * functions' refusals go through boundariesMessageFor, which says what a set of boundaries must be. */
const resultsMessages: Record<string, string> = {
  forbidden: FORBIDDEN,
  invalid_input: "Check the details and try again.",
  not_found: "Not found. Refresh the page.",
  reason_required: "Give a reason of 3 to 300 characters.",
  marking_not_approved: "Approve this exam's marking first.",
  approval_stale:
    "A script arrived or changed after the marking was approved. Withdraw the approval and approve it again first.",
  results_published: RESULTS_PUBLISHED,
  results_changed: "The results changed since you checked them. Check them again.",
  not_prepared: "Prepare the results first.",
  already_scheduled: "A publication is already scheduled. Cancel it first.",
  not_published: "These results are not published.",
};

/** Message for a results RPC failure code; unknown codes get the generic message. For missing_scripts, pass the
 * refusal's count: "3 candidates were marked present but have no script. Set their status first." (one in the
 * singular). */
export function resultsMessageFor(code: string | null | undefined, count?: number | null): string {
  if (code === "missing_scripts") {
    if (count === 1) return "1 candidate was marked present but has no script. Set their status first.";
    const who = typeof count === "number" && Number.isInteger(count) && count >= 0 ? String(count) : "Some";
    return `${who} candidates were marked present but have no script. Set their status first.`;
  }
  return code && Object.hasOwn(resultsMessages, code) ? resultsMessages[code] : messages.internal;
}

/** 4A final review: why a scheduled publication did not go ahead (exam_results.publish_failed_reason), for the admin home
 * and the exam's results page. internal is the minute job's own error: the results stay scheduled and it tries again
 * every minute, so it does not say "Please try again" as an action's error does. Every other reason as
 * resultsMessageFor says it; never a raw code. */
export function publishFailedMessageFor(reason: string | null | undefined): string {
  if (reason === "internal") return "Something went wrong when it was due. It is tried again every minute.";
  return resultsMessageFor(reason);
}

/** Message for a failure code of the two boundary functions (grade_boundaries_preview, grade_boundaries_set): their
 * invalid_input says what a set of boundaries must be (Ruling R8 keeps that guidance to them); every other code as
 * resultsMessageFor says it. */
export function boundariesMessageFor(code: string | null | undefined): string {
  if (code === "invalid_input") {
    return "Check the details. List 1 to 15 grades, top first, each with a label of 1 to 10 characters and a lowest mark below the one above and not above the paper's total. A reason can be 3 to 300 characters.";
  }
  return resultsMessageFor(code);
}

/** 4A Task 8: failure codes of re-mark requests: the family's (remark_request, remark_cancel) and the admin's
 * (remark_fee_set, remark_mark_paid, remark_refuse, remark_refund_recorded, remarks_list). too_late comes with
 * closes_at, 00:00 UK time on the first day requests are refused; its sentence names the day before, the last day one
 * was taken (Ruling R20). invalid_input is short and names no field, as resultsMessageFor's is (Ruling R8). */
const remarkMessages: Record<string, string> = {
  forbidden: FORBIDDEN,
  invalid_input: "Check the details and try again.",
  not_found: "Not found. Refresh the page.",
  reason_required: "Give a reason of 3 to 300 characters.",
  remarks_closed: "Re-marks are not open for this exam.",
  not_present: "Only a marked script can be re-marked.",
  already_requested: "A re-mark has already been asked for.",
  being_checked: "These results are being checked again.",
  invalid_state: "This re-mark request has already moved on. Refresh the page.",
  // 4A Task 9 (Ruling R25): remark_markers and remark_assign, while a name reported on the script is not yet masked.
  name_visible_open: "A name is showing on this script. Fix the mask before giving it to another marker.",
  marker_not_allowed: "This marker cannot re-mark this script.",
  not_ready: "This re-mark cannot be assigned yet.",
};

const UK_LONG_DATE = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric" });

/** The last day re-marks were taken, in UK time ("3 November 2026"): the London day just before closes_at (my_result's
 * remark.closes_at, or a too_late refusal's); null when closes_at is not a time. */
export function remarkLastDay(closesAt: string | null | undefined): string | null {
  const t = closesAt ? Date.parse(closesAt) : Number.NaN;
  return Number.isFinite(t) ? UK_LONG_DATE.format(new Date(t - 1)) : null;
}

/** Message for a re-mark RPC failure code; unknown codes get the generic message. For too_late, pass the refusal's
 * closes_at: "Re-marks for this exam closed on 3 November 2026." (without one: "Re-marks for this exam have closed."). */
export function remarkMessageFor(code: string | null | undefined, closesAt?: string | null): string {
  if (code === "too_late") {
    const day = remarkLastDay(closesAt);
    return day ? `Re-marks for this exam closed on ${day}.` : "Re-marks for this exam have closed.";
  }
  return code && Object.hasOwn(remarkMessages, code) ? remarkMessages[code] : messages.internal;
}

/** 4B Task 1: failure codes of the series and level functions (exam_series_list, exam_series_save, exam_series_finish,
 * exam_level_series_set, series_tell_parents_preview, series_tell_parents). invalid_input here is a series name that is not 3 to 80 characters (an unknown level cannot be
 * picked on the page). Unknown codes get the generic message. */
const seriesMessages: Record<string, string> = {
  forbidden: FORBIDDEN,
  invalid_input: "Give the series a name of 3 to 80 characters.",
  conflict: "A series with this name already exists.",
  not_found: "Not found. Refresh the page.",
  not_finished: "Mark the series finished first.",
  count_changed: "The number of children changed. Check it again.",
};

export function seriesMessageFor(code: string | null | undefined): string {
  return code && Object.hasOwn(seriesMessages, code) ? seriesMessages[code] : messages.internal;
}

/** 4B Tasks 2 and 3: failure codes of the topic functions (topics_list, topic_save, topics_reorder, topic_retire,
 * exam_topics_get, exam_topics_save). invalid_input means a name that is not 1 to 60 characters, or a list the page built
 * wrongly, on the topics pages ("topics"); in the tagger ("tags", exam_topics_save) it means a question with more than
 * 5 topics, or one that carries no marks (it has parts). Unknown codes get the generic message. */
const topicsMessages: Record<string, string> = {
  forbidden: FORBIDDEN,
  invalid_input: "Check the topic names (1 to 60 characters) and try again.",
  not_found: "Not found. Refresh the page.",
  conflict: "This subject and level already has a topic with that name.",
  too_many: "A subject and level can have at most 200 topics.",
  level_required: "Set this exam's level first.",
  retired_topic: "A retired topic can't be added to a question.",
};

export type TopicsContext = "topics" | "tags";

const TAGS_INVALID = "A question can carry at most 5 topics, and only a question that carries marks takes topics. Check and try again.";

export function topicsMessageFor(code: string | null | undefined, context: TopicsContext = "topics"): string {
  if (code === "invalid_input" && context === "tags") return TAGS_INVALID;
  return code && Object.hasOwn(topicsMessages, code) ? topicsMessages[code] : messages.internal;
}

/** 4B Task 9: failure codes of the note functions (note_write, note_edit, note_withdraw, note_hide). invalid_input is a
 * note that is not 1 to 1,000 characters after trimming (or a result that does not match its subject and level, which the
 * page cannot offer); forbidden is a teacher or tutor who may not write for this child on this subject. not_found and
 * reason_required read as seriesMessageFor's and remarkMessageFor's do. Anything else gets the generic message. */
const notesMessages: Record<string, string> = {
  invalid_input: "Write a note of 1 to 1,000 characters.",
  forbidden: "You can't write notes for this child on this subject.",
  not_found: "Not found. Refresh the page.",
  reason_required: "Give a reason of 3 to 300 characters.",
  conflict: "This note is already hidden. Refresh the page.",
};

export function notesMessageFor(code: string | null | undefined): string {
  return code && Object.hasOwn(notesMessages, code) ? notesMessages[code] : messages.internal;
}
