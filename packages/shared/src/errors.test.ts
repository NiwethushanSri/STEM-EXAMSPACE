import { describe, expect, it } from "vitest";
import { adminBookingMessageFor, alertMessageFor, allocationMessageFor, releaseBlockedMessage,attendanceMessageFor, bannedMessage, boundariesMessageFor, collectionMessageFor, bookingMessageFor, examMessageFor, exceptionMessageFor, markerMessageFor, markingMessageFor, markingScreenMessageFor, markingWorkMessageFor, messageFor, notesMessageFor, paymentMessageFor, publishFailedMessageFor, remarkLastDay, remarkMessageFor, resultsMessageFor, reviewMessageFor, scanMessageFor, scriptMessageFor, seriesMessageFor, standardMessageFor, structureMessageFor, topicsMessageFor, uploadMessageFor, type ErrorCode } from "./errors";

const table: Record<ErrorCode, string> = {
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

describe("messageFor", () => {
  it.each(Object.entries(table))("%s", (code, msg) => {
    expect(messageFor(code as ErrorCode)).toBe(msg);
  });
  it("bannedMessage", () => {
    expect(bannedMessage).toBe("Your account is suspended, contact the institution");
  });
});

describe("bookingMessageFor", () => {
  it("maps booking codes", () => {
    expect(bookingMessageFor("centre_full")).toBe("That centre is full. Choose another centre if there is one.");
    for (const code of ["choose_sitting", "choose_centre", "sitting_not_offered"]) {
      expect(bookingMessageFor(code)).not.toBe("Something went wrong. Please try again.");
    }
    expect(bookingMessageFor("too_many_unpaid")).toBe("You have 3 unpaid bookings. Pay or cancel one before booking another.");
  });
  it("maps change_sitting codes", () => {
    expect(adminBookingMessageFor("centre_full", "change_sitting")).toBe("That centre is full. Choose another centre if there is one.");
    expect(adminBookingMessageFor("choose_centre", "change_sitting")).toContain("centre");
  });
  it("falls back to the generic message", () => {
    expect(bookingMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(bookingMessageFor(undefined)).toBe("Something went wrong. Please try again.");
  });
});

describe("bookingMessageFor (prototype keys)", () => {
  it.each(["constructor", "toString", "__proto__", "hasOwnProperty"])("%s is not a code", (code) => {
    expect(bookingMessageFor(code)).toBe("Something went wrong. Please try again.");
  });
});

describe("examMessageFor", () => {
  it("maps each code per context", () => {
    expect(examMessageFor("conflict", "save_venue")).toContain("upcoming exam still uses this venue");
    expect(examMessageFor("conflict", "set_status")).toContain("status has already changed");
    expect(examMessageFor("invalid_input", "save_exam")).toContain("1 to 1000 seats");
    expect(examMessageFor("not_found", "set_status")).toBe("This exam no longer exists. Refresh the page.");
  });
  it("falls back to the generic message", () => {
    expect(examMessageFor("nope", "save_exam")).toBe("Something went wrong. Please try again.");
    expect(examMessageFor(undefined, "set_status")).toBe("Something went wrong. Please try again.");
  });
  it.each(["constructor", "toString", "__proto__", "hasOwnProperty"])("%s is not a code", (code) => {
    expect(examMessageFor(code, "save_exam")).toBe("Something went wrong. Please try again.");
  });
});

describe("adminBookingMessageFor", () => {
  it("maps each code per context", () => {
    expect(adminBookingMessageFor("deadline_passed", "add")).toContain("Add it as paid instead");
    expect(adminBookingMessageFor("conflict", "mark_paid")).toContain("already changed");
    expect(adminBookingMessageFor("conflict", "decline")).toContain("exam was cancelled");
    expect(adminBookingMessageFor("invalid_input", "approve")).toContain("amount still refundable");
    expect(adminBookingMessageFor("invalid_input", "finance")).toContain("date range");
    expect(adminBookingMessageFor("forbidden", "cancel")).toBe("You do not have permission to do that.");
  });
  it("falls back to the generic message", () => {
    expect(adminBookingMessageFor("nope", "add")).toBe("Something went wrong. Please try again.");
    expect(adminBookingMessageFor(undefined, "finance")).toBe("Something went wrong. Please try again.");
    expect(adminBookingMessageFor("centre_full", "finance")).toBe("Something went wrong. Please try again.");
  });
  it.each(["constructor", "toString", "__proto__", "hasOwnProperty"])("%s is not a code", (code) => {
    expect(adminBookingMessageFor(code, "add")).toBe("Something went wrong. Please try again.");
  });
});

describe("attendanceMessageFor", () => {
  it("maps each code per context", () => {
    expect(attendanceMessageFor("not_found", "lookup")).toBe("Not found");
    expect(attendanceMessageFor("not_booked", "mark")).toBe("No paid booking");
    expect(attendanceMessageFor("conflict", "mark")).toContain("register is closed");
    expect(attendanceMessageFor("conflict", "close")).toContain("already started");
  });
  it("falls back to the generic message", () => {
    expect(attendanceMessageFor("nope", "lookup")).toBe("Something went wrong. Please try again.");
    expect(attendanceMessageFor(undefined, "close")).toBe("Something went wrong. Please try again.");
    expect(attendanceMessageFor("not_booked", "close")).toBe("Something went wrong. Please try again.");
  });
  it.each(["constructor", "toString", "__proto__", "hasOwnProperty"])("%s is not a code", (code) => {
    expect(attendanceMessageFor(code, "mark")).toBe("Something went wrong. Please try again.");
  });
});

describe("uploadMessageFor", () => {
  it("maps the home upload codes", () => {
    expect(uploadMessageFor("uploads_not_open")).toBe("You can upload your answers once the exam has started.");
    expect(uploadMessageFor("uploads_closed")).toBe("Uploads for this exam have closed. Please contact the institution.");
    expect(uploadMessageFor("too_many_files")).toContain("at most 60 files");
    expect(uploadMessageFor("too_many_files_total")).toContain("120 at most");
    expect(uploadMessageFor("too_many_files_total")).toContain("Press Submit");
    expect(uploadMessageFor("file_too_large")).toContain("25 MB");
    expect(uploadMessageFor("file_too_large")).toContain("100 MB");
    expect(uploadMessageFor("wrong_file_type")).toContain("PDF");
    expect(uploadMessageFor("still_uploading")).toContain("still uploading");
    expect(uploadMessageFor("nothing_to_submit")).toContain("at least one");
    expect(uploadMessageFor("wrong_sitting")).toContain("centre");
    expect(uploadMessageFor("script_locked")).toBe("Your answers are already being marked.");
    expect(uploadMessageFor("conflict")).toContain("Refresh");
  });
  it("falls back to the generic message", () => {
    expect(uploadMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(uploadMessageFor(undefined)).toBe("Something went wrong. Please try again.");
  });
  it.each(["constructor", "toString", "__proto__", "hasOwnProperty"])("%s is not a code", (code) => {
    expect(uploadMessageFor(code)).toBe("Something went wrong. Please try again.");
  });
});

describe("collectionMessageFor", () => {
  it("maps each code per context", () => {
    expect(collectionMessageFor("not_present", "record")).toContain("present or late");
    expect(collectionMessageFor("invalid_staff", "custody")).toContain("active account");
    expect(collectionMessageFor("conflict", "manifest")).toContain("99");
  });
  it("says a removed centre takes nothing more", () => {
    expect(collectionMessageFor("conflict", "manifest")).toContain("no longer part of this exam");
    expect(collectionMessageFor("conflict", "record")).toContain("no longer part of this exam");
    expect(collectionMessageFor("conflict", "custody")).toContain("no longer part of this exam");
  });
  it("falls back to the generic message", () => {
    expect(collectionMessageFor("nope", "record")).toBe("Something went wrong. Please try again.");
    expect(collectionMessageFor("not_present", "custody")).toBe("Something went wrong. Please try again.");
    expect(collectionMessageFor("__proto__", "custody")).toBe("Something went wrong. Please try again.");
  });
});

describe("scanMessageFor", () => {
  it("maps each code per context", () => {
    expect(scanMessageFor("unknown_manifest", "create")).toContain("No manifest has that number");
    expect(scanMessageFor("other_manifest", "create")).toContain("another centre or exam");
    expect(scanMessageFor("conflict", "create")).toContain("no longer part of this exam");
    expect(scanMessageFor("wrong_file_type", "upload")).toContain("PDF, JPEG or PNG");
    expect(scanMessageFor("file_too_large", "upload")).toContain("1 GB");
    expect(scanMessageFor("conflict", "upload")).toContain("new scan batch");
    expect(scanMessageFor("not_found", "upload")).toContain("did not arrive");
    expect(scanMessageFor("nothing_to_submit", "submit")).toContain("at least one file");
    expect(scanMessageFor("still_processing", "complete")).toContain("still uploading or being processed");
    expect(scanMessageFor("forbidden", "complete")).toBe("You do not have permission to do that.");
  });
  it("falls back to the generic message", () => {
    expect(scanMessageFor("nope", "create")).toBe("Something went wrong. Please try again.");
    expect(scanMessageFor("still_processing", "create")).toBe("Something went wrong. Please try again.");
    expect(scanMessageFor("__proto__", "upload")).toBe("Something went wrong. Please try again.");
    expect(scanMessageFor(undefined, "submit")).toBe("Something went wrong. Please try again.");
  });
});

describe("exceptionMessageFor", () => {
  it("maps each code of the exception queue", () => {
    expect(exceptionMessageFor("reason_required")).toBe("Give a reason of 3 to 300 characters.");
    expect(exceptionMessageFor("other_exam")).toContain("another exam");
    expect(exceptionMessageFor("not_present")).toContain("present or late");
    expect(exceptionMessageFor("wrong_sitting")).toContain("at home");
    expect(exceptionMessageFor("booking_not_active")).toContain("not paid");
    expect(exceptionMessageFor("in_other_script")).toContain("another candidate");
    expect(exceptionMessageFor("script_locked")).toContain("marked");
    expect(exceptionMessageFor("page_replaced")).toContain("processed again");
    expect(exceptionMessageFor("still_mixed")).toContain("two versions");
    expect(exceptionMessageFor("not_late")).toContain("late");
    expect(exceptionMessageFor("name_not_hidden")).toContain("There is no name on this page");
    expect(exceptionMessageFor("name_area_required")).toBe("This page has a printed name box. Draw a box over the name before confirming.");
    expect(exceptionMessageFor("other_family")).toContain("another family");
    expect(exceptionMessageFor("wrong_kind")).toContain("does not fit");
    expect(exceptionMessageFor("invalid_input")).toContain("copy");
    expect(exceptionMessageFor("conflict")).toContain("already been resolved");
    expect(exceptionMessageFor("forbidden")).toBe("You do not have permission to do that.");
  });
  it("falls back to the generic message", () => {
    expect(exceptionMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(exceptionMessageFor("__proto__")).toBe("Something went wrong. Please try again.");
    expect(exceptionMessageFor(undefined)).toBe("Something went wrong. Please try again.");
  });
});

describe("scriptMessageFor", () => {
  it("maps each code of the script repository", () => {
    expect(scriptMessageFor("reason_required")).toBe("Give a reason of 3 to 300 characters.");
    expect(scriptMessageFor("script_locked")).toContain("being marked");
    expect(scriptMessageFor("page_replaced")).toContain("processed again");
    expect(scriptMessageFor("not_found")).toContain("Refresh");
    expect(scriptMessageFor("invalid_input")).toContain("Check");
    expect(scriptMessageFor("forbidden")).toBe("You do not have permission to do that.");
  });
  it("says why a conflict was refused", () => {
    expect(scriptMessageFor("conflict", "busy")).toContain("already waiting");
    expect(scriptMessageFor("conflict", "void")).toContain("already void");
    expect(scriptMessageFor("conflict", "changed")).toContain("changed");
    expect(scriptMessageFor("conflict")).toContain("changed");
  });
  it("says why a script is not taken back or handed back", () => {
    expect(scriptMessageFor("conflict", "not_marking")).toBe("This script is not being marked, so there is nothing to take back.");
    expect(scriptMessageFor("conflict", "taken_back")).toBe("This script is already taken back from the markers.");
    expect(scriptMessageFor("conflict", "not_taken_back")).toBe("This script is not taken back from the markers.");
    expect(scriptMessageFor("conflict", "not_verified")).toBe(
      "The script must be verified before it goes back to the markers. Settle its open problems first.",
    );
    expect(scriptMessageFor("conflict", "pictures_updating")).toBe("Its marking pictures are being made again. Hand it back when they are ready.");
  });
  it("falls back to the generic message", () => {
    expect(scriptMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(scriptMessageFor("__proto__")).toBe("Something went wrong. Please try again.");
    expect(scriptMessageFor(undefined)).toBe("Something went wrong. Please try again.");
  });
});

describe("markerMessageFor", () => {
  it("maps each code of the marker pages", () => {
    expect(markerMessageFor("not_approved")).toBe("This person cannot be approved to mark this subject.");
    expect(markerMessageFor("conflict_of_interest")).toBe("This marker cannot mark this candidate.");
    expect(markerMessageFor("reason_required")).toBe("Give a reason of 3 to 300 characters.");
    expect(markerMessageFor("forbidden")).toBe("You do not have permission to do that.");
  });
  it("falls back to the generic message", () => {
    expect(markerMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(markerMessageFor("__proto__")).toBe("Something went wrong. Please try again.");
    expect(markerMessageFor(null)).toBe("Something went wrong. Please try again.");
  });
});

describe("markingMessageFor", () => {
  it("maps each code of opening and closing marking", () => {
    expect(markingMessageFor("no_markers")).toBe("Approve at least one marker for this subject first.");
    expect(markingMessageFor("marking_not_open")).toBe("Marking has not opened for this exam.");
    expect(markingMessageFor("marking_closed")).toBe("Marking has closed for this exam.");
    expect(markingMessageFor("structure_incomplete")).toContain("every question must be in a group");
    expect(markingMessageFor("reason_required")).toBe("Give a reason of 3 to 300 characters.");
  });
  it("maps the codes of the checks on the marking", () => {
    expect(markingMessageFor("not_small_subject")).toBe("These checks can only be turned off when the subject has one approved marker.");
    expect(markingMessageFor("needs_two_markers")).toBe("Double marking needs two approved markers. Approve another, or turn it off with a reason.");
    expect(markingMessageFor("no_lead")).toBe("Choose a lead marker for this subject first.");
    expect(markingMessageFor("marking_approved")).toBe("This exam's marking has been approved. An admin must withdraw the approval first.");
  });
  it("says why an exam's marking cannot be approved yet (3B Task 10)", () => {
    expect(markingMessageFor("not_all_checked")).toBe("Not every script is checked yet.");
  });
  it("says an approved exam's marking is frozen wherever staff meet it (3B Task 10)", () => {
    const approved = "This exam's marking has been approved. An admin must withdraw the approval first.";
    expect(allocationMessageFor("marking_approved", "admin")).toBe(approved);
    expect(standardMessageFor("marking_approved")).toBe(approved);
    expect(structureMessageFor("marking_approved", "save")).toBe(approved);
    expect(reviewMessageFor("marking_approved")).toBe(approved);
  });
  it("says a maximum cannot go below any mark given, a final or a standard's too (3B Task 10)", () => {
    expect(structureMessageFor("conflict", "save")).toBe("A maximum cannot go below a mark already given.");
  });
  it("maps every staff code of the checks on the marking (3B Tasks 2 to 5)", () => {
    expect(markingMessageFor("name_seen")).toBe("This marker may have seen a name on this script, so they cannot mark it.");
    expect(markingMessageFor("not_submitted")).toBe("This script's first marking is not submitted yet.");
    expect(markingMessageFor("settled")).toBe("The lead marker has settled this script.");
    expect(markingMessageFor("with_lead")).toBe("This script is with the lead marker.");
    expect(markingMessageFor("already")).toBe("This script already has a second marking, or is waiting for one.");
    expect(markingMessageFor("not_waiting")).toBe("This script is not waiting for a second marker.");
    expect(markingMessageFor("not_yours")).toBe("Choose a script you marked yourself.");
    expect(markingMessageFor("too_many")).toBe("There are already 10 of these for this exam.");
    expect(markingMessageFor("practice_first")).toBe("This marker has not been cleared for live marking on this exam.");
    expect(markingMessageFor("paused")).toBe("This marker is paused on this exam.");
    expect(markingMessageFor("practice_wait")).toBe("Your practice scripts are with the lead marker.");
    expect(markingMessageFor("practice_not_ready")).toBe("Practice scripts are not ready yet.");
    expect(markingMessageFor("locked")).toBe("This script can no longer be changed.");
  });
  it("falls back to the generic message", () => {
    expect(markingMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(markingMessageFor("__proto__")).toBe("Something went wrong. Please try again.");
    expect(markingMessageFor(undefined)).toBe("Something went wrong. Please try again.");
  });
});

describe("allocationMessageFor", () => {
  it("maps each code a marker sees", () => {
    expect(allocationMessageFor("nothing_left", "marker")).toBe("Nothing left to mark for now.");
    expect(allocationMessageFor("hold_expired", "marker")).toBe("Your hold on this script has ended. Press Next script to carry on.");
    expect(allocationMessageFor("not_approved", "marker")).toBe("You are not approved to mark this subject. Ask an admin.");
    expect(allocationMessageFor("marking_closed", "marker")).toBe("Marking has closed for this exam.");
  });
  it("maps each code an admin sees, including the codes of skipped scripts", () => {
    expect(allocationMessageFor("not_approved", "admin")).toBe("This marker is not approved to mark this subject.");
    expect(allocationMessageFor("conflict_of_interest", "admin")).toBe("This marker cannot mark this candidate.");
    expect(allocationMessageFor("taken", "admin")).toBe("A marker already has this script. Take it back or reassign it.");
    expect(allocationMessageFor("submitted", "admin")).toBe("This script has been marked. Take it back or reassign it.");
    expect(allocationMessageFor("on_hold", "admin")).toBe("This script is on hold.");
    expect(allocationMessageFor("not_ready", "admin")).toBe("This script cannot be handed out yet.");
    expect(allocationMessageFor("not_eligible", "admin")).toBe("This script cannot be given to this marker.");
    expect(allocationMessageFor("reason_required", "admin")).toBe("Give a reason of 3 to 300 characters.");
  });
  it("says why a second marking cannot go to a marker who saw a name on the script", () => {
    expect(allocationMessageFor("name_seen", "admin")).toBe("This marker may have seen a name on this script, so they cannot mark it.");
  });
  it("falls back to the generic message", () => {
    expect(allocationMessageFor("nothing_left", "admin")).toBe("Something went wrong. Please try again.");
    expect(allocationMessageFor("__proto__", "marker")).toBe("Something went wrong. Please try again.");
    expect(allocationMessageFor(null, "admin")).toBe("Something went wrong. Please try again.");
  });
});

describe("markingWorkMessageFor", () => {
  it("maps each code of the marking screen", () => {
    expect(markingWorkMessageFor("on_hold")).toBe("This script is on hold. The lead marker has been told.");
    expect(markingWorkMessageFor("pictures_updating")).toBe(
      "This script's pictures are being updated. Your work is saved. Try again in a few minutes.",
    );
    expect(markingWorkMessageFor("incomplete")).toBe("Give every question a mark, or NR, before you submit.");
    expect(markingWorkMessageFor("mark_out_of_range")).toBe("That mark is not allowed for this question.");
    expect(markingWorkMessageFor("hold_expired")).toBe("Your hold on this script has ended. Press Next script to carry on.");
    expect(markingWorkMessageFor("marking_closed")).toBe("Marking has closed for this exam.");
    expect(markingWorkMessageFor("reason_required")).toBe("Give a reason of 3 to 300 characters.");
    expect(markingWorkMessageFor("forbidden")).toBe("You do not have permission to do that.");
  });
  it("says a settled script's marks go through the lead marker", () => {
    expect(markingWorkMessageFor("settled")).toBe("The lead marker has settled this script. Ask them if a mark should change.");
    expect(markingScreenMessageFor("settled")).toBe("The lead marker has settled this script. Ask them if a mark should change.");
  });
  it("says why a conflict was refused", () => {
    expect(markingWorkMessageFor("conflict", "rev")).toBe("This script was changed on another screen. Reload to carry on.");
    expect(markingWorkMessageFor("conflict", "set_aside")).toContain("no longer yours");
    expect(markingWorkMessageFor("conflict", "submitted")).toContain("already been submitted");
    expect(markingWorkMessageFor("conflict")).toBe("This script was changed on another screen. Reload to carry on.");
  });
  it("falls back to the generic message", () => {
    expect(markingWorkMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(markingWorkMessageFor("__proto__")).toBe("Something went wrong. Please try again.");
    expect(markingWorkMessageFor(undefined)).toBe("Something went wrong. Please try again.");
  });
});

describe("practice, seeded scripts and the pause (3B Task 5)", () => {
  const paused = "Your marking on this exam is paused. The lead marker will be in touch.";
  it("tells a marker why Next script gives nothing", () => {
    expect(allocationMessageFor("paused", "marker")).toBe(paused);
    expect(allocationMessageFor("practice_wait", "marker")).toBe("Your practice scripts are with the lead marker.");
    expect(allocationMessageFor("practice_not_ready", "marker")).toBe("Practice scripts are not ready yet.");
    expect(markingScreenMessageFor("practice_wait")).toBe("Your practice scripts are with the lead marker.");
  });
  it("tells an admin why a marker cannot be given live work", () => {
    expect(allocationMessageFor("practice_first", "admin")).toBe("This marker has not been cleared for live marking on this exam.");
    expect(allocationMessageFor("paused", "admin")).toBe("This marker is paused on this exam.");
  });
  it("says why the marking screen stops", () => {
    expect(markingWorkMessageFor("paused")).toBe(paused);
    expect(markingWorkMessageFor("locked")).toBe("This script can no longer be changed.");
    expect(markingScreenMessageFor("paused")).toBe(paused);
    expect(markingScreenMessageFor("locked")).toBe("This script can no longer be changed.");
  });
  it("says why a practice or seeded script cannot be made, and why a clearance is refused", () => {
    expect(standardMessageFor("not_yours")).toBe("Choose a script you marked yourself.");
    expect(standardMessageFor("too_many")).toBe("There are already 10 of these for this exam.");
    expect(standardMessageFor("conflict", "switched_off")).toBe("This check is turned off for this exam.");
    expect(standardMessageFor("conflict", "already")).toBe("This script is already used for practice or as a seeded script.");
    expect(standardMessageFor("reason_required")).toBe("Give a reason of 3 to 300 characters.");
    expect(standardMessageFor("not_approved")).toBe("This marker is not approved to mark this subject.");
    expect(standardMessageFor("invalid_input")).toBe("That request was not valid. Reload the page and try again.");
    expect(standardMessageFor("conflict", "nope")).toBe("Something went wrong. Please try again.");
    expect(standardMessageFor("__proto__")).toBe("Something went wrong. Please try again.");
  });
});

describe("reviewMessageFor (3B Task 7)", () => {
  it("maps each code of the lead's review", () => {
    expect(reviewMessageFor("forbidden")).toBe("You do not have permission to do that.");
    expect(reviewMessageFor("invalid_input")).toBe("Check the details. A note to the marker can be 3 to 1,000 characters.");
    expect(reviewMessageFor("not_found")).toBe("This could not be found. Refresh the page.");
    expect(reviewMessageFor("reason_required")).toBe("Give a reason of 3 to 300 characters.");
    expect(reviewMessageFor("conflict_of_interest")).toBe("You cannot review this script because of a declared conflict. Ask an admin.");
    expect(reviewMessageFor("wrong_kind")).toBe("That action does not fit this review.");
    expect(reviewMessageFor("incomplete")).toBe("Give every question a mark, or NR.");
    expect(reviewMessageFor("mark_out_of_range")).toBe("That mark is not allowed for this question.");
    expect(reviewMessageFor("marking_approved")).toBe("This exam's marking has been approved. An admin must withdraw the approval first.");
    expect(reviewMessageFor("marking_closed")).toBe("Marking has closed for this exam, so nobody could mark this script again.");
  });
  it("says why a review action met a conflict", () => {
    expect(reviewMessageFor("conflict", "changed")).toBe("A marker changed this script while you were looking. Reload to see it.");
    expect(reviewMessageFor("conflict", "settled")).toBe("This review is already closed. Refresh the page.");
    expect(reviewMessageFor("conflict", "not_submitted")).toBe("This script's first marking is not submitted.");
    expect(reviewMessageFor("conflict", "with_lead")).toBe("This script is with the lead marker. Settle or accept it first.");
    expect(reviewMessageFor("conflict", "not_checked")).toBe("This script is not checked yet.");
  });
  it("falls back to the generic message", () => {
    expect(reviewMessageFor("conflict", "nope")).toBe("Something went wrong. Please try again.");
    expect(reviewMessageFor("conflict")).toBe("Something went wrong. Please try again.");
    expect(reviewMessageFor("__proto__")).toBe("Something went wrong. Please try again.");
    expect(reviewMessageFor(null)).toBe("Something went wrong. Please try again.");
  });
});

describe("paymentMessageFor (3B Task 11)", () => {
  it("says the brief's sentences for a missing rate and a month not ended", () => {
    expect(paymentMessageFor("rate_missing")).toBe("Set the pay rate for every exam in this month first.");
    expect(paymentMessageFor("too_early")).toBe("This month has not ended yet.");
  });
  it("names the earlier month to fix first (Ruling R25)", () => {
    expect(paymentMessageFor("earlier_month", "2027-03-01")).toBe("Fix March 2027 first.");
    expect(paymentMessageFor("earlier_month", "2026-12-01")).toBe("Fix December 2026 first.");
    expect(paymentMessageFor("earlier_month", "2027-01")).toBe("Fix January 2027 first.");
    expect(paymentMessageFor("earlier_month")).toBe("Fix the earlier month first.");
    expect(paymentMessageFor("earlier_month", "2027-13-01")).toBe("Fix the earlier month first.");
    expect(paymentMessageFor("earlier_month", "March")).toBe("Fix the earlier month first.");
  });
  it("maps each other code of marker pay", () => {
    expect(paymentMessageFor("forbidden")).toBe("You do not have permission to do that.");
    expect(paymentMessageFor("invalid_input")).toBe(
      "Enter each rate from £0 to £1,000, one for each question group. A reason can be 3 to 300 characters.",
    );
    expect(paymentMessageFor("not_found")).toBe("This exam no longer exists. Refresh the page.");
    expect(paymentMessageFor("reason_required")).toBe("Give a reason of 3 to 300 characters.");
  });
  it("falls back to the generic message", () => {
    expect(paymentMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(paymentMessageFor("__proto__")).toBe("Something went wrong. Please try again.");
    expect(paymentMessageFor(null)).toBe("Something went wrong. Please try again.");
  });
});

describe("markingScreenMessageFor", () => {
  it("covers every code the marking screen meets in one place", () => {
    expect(markingScreenMessageFor("on_hold")).toBe("This script is on hold. The lead marker has been told.");
    expect(markingScreenMessageFor("hold_expired")).toBe("Your hold on this script has ended. Press Next script to carry on.");
    expect(markingScreenMessageFor("incomplete")).toBe("Give every question a mark, or NR, before you submit.");
    expect(markingScreenMessageFor("mark_out_of_range")).toBe("That mark is not allowed for this question.");
    expect(markingScreenMessageFor("reason_required")).toBe("Give a reason of 3 to 300 characters.");
    expect(markingScreenMessageFor("not_found")).toBe("This script could not be found. Go back to your list.");
    expect(markingScreenMessageFor("conflict", "rev")).toBe("This script was changed on another screen. Reload to carry on.");
    expect(markingScreenMessageFor("conflict", "set_aside")).toContain("no longer yours");
    expect(markingScreenMessageFor("conflict", "submitted")).toContain("already been submitted");
  });
  it("also says the marker's allocation codes", () => {
    expect(markingScreenMessageFor("nothing_left")).toBe("Nothing left to mark for now.");
    expect(markingScreenMessageFor("not_approved")).toBe("You are not approved to mark this subject. Ask an admin.");
    expect(markingScreenMessageFor("marking_not_open")).toBe("Marking has not opened for this exam.");
  });
  it("falls back to the generic message", () => {
    expect(markingScreenMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(markingScreenMessageFor("__proto__")).toBe("Something went wrong. Please try again.");
    expect(markingScreenMessageFor(null)).toBe("Something went wrong. Please try again.");
  });
  it("leaves the exam settings' messages as they were", () => {
    expect(markingMessageFor("conflict")).toBe("Marking has opened, so how this exam is marked can no longer change.");
  });
});

describe("alertMessageFor and releaseBlockedMessage", () => {
  it("says in one sentence why Release waits", () => {
    expect(releaseBlockedMessage("picture_unchecked")).toBe("Release waits for a staff check of the new marking picture.");
    expect(releaseBlockedMessage("picture_missing")).toBe("Release waits until every page has a marking picture.");
    expect(releaseBlockedMessage("taken_back")).toBe("Release waits until staff hand the script back to the markers.");
    expect(releaseBlockedMessage("pictures_updating")).toBe("Release waits until the new marking pictures are made.");
    expect(releaseBlockedMessage("conflict_of_interest")).toBe("You cannot release this script because of a declared conflict. Ask an admin.");
    expect(alertMessageFor("conflict_of_interest")).toBe("You cannot release this script because of a declared conflict. Ask an admin.");
    expect(releaseBlockedMessage("__proto__")).toBe("This cannot be released yet.");
    expect(releaseBlockedMessage(null)).toBe("This cannot be released yet.");
  });
  it("maps each code of releasing and noting an alert", () => {
    expect(alertMessageFor("forbidden")).toBe("You do not have permission to do that.");
    expect(alertMessageFor("reason_required")).toBe("Give a reason of 3 to 300 characters.");
    expect(alertMessageFor("not_found")).toBe("This alert could not be found. Refresh the page.");
    expect(alertMessageFor("wrong_kind")).toBe("That action does not fit this kind of alert.");
    expect(alertMessageFor("conflict", "closed")).toBe("This alert is already closed. Refresh the page.");
    expect(alertMessageFor("conflict", "picture_unchecked")).toBe("Release waits for a staff check of the new marking picture.");
    expect(alertMessageFor("conflict")).toBe("This cannot be released yet.");
  });
  it("falls back to the generic message", () => {
    expect(alertMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(alertMessageFor("__proto__")).toBe("Something went wrong. Please try again.");
    expect(alertMessageFor(undefined)).toBe("Something went wrong. Please try again.");
  });
});

describe("resultsMessageFor (4A Task 3)", () => {
  it("says why results cannot be prepared or changed", () => {
    expect(resultsMessageFor("marking_not_approved")).toBe("Approve this exam's marking first.");
    expect(resultsMessageFor("approval_stale")).toBe(
      "A script arrived or changed after the marking was approved. Withdraw the approval and approve it again first.");
    expect(resultsMessageFor("results_published")).toBe("These results are published. Withdraw them first.");
    expect(resultsMessageFor("reason_required")).toBe("Give a reason of 3 to 300 characters.");
    expect(resultsMessageFor("forbidden")).toBe("You do not have permission to do that.");
  });
  it("says how many candidates have no script", () => {
    expect(resultsMessageFor("missing_scripts", 3)).toBe("3 candidates were marked present but have no script. Set their status first.");
    expect(resultsMessageFor("missing_scripts")).toBe("Some candidates were marked present but have no script. Set their status first.");
    expect(resultsMessageFor("missing_scripts", -1)).toBe("Some candidates were marked present but have no script. Set their status first.");
  });
  it("says the marking approval stays while results are published", () => {
    expect(markingMessageFor("results_published")).toBe("These results are published. Withdraw them first.");
  });
  it("falls back to the generic message", () => {
    expect(resultsMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(resultsMessageFor("__proto__")).toBe("Something went wrong. Please try again.");
    expect(resultsMessageFor(undefined)).toBe("Something went wrong. Please try again.");
  });
});

describe("resultsMessageFor (4A Task 4)", () => {
  it("says why results cannot be published, scheduled, cancelled or withdrawn", () => {
    expect(resultsMessageFor("results_changed")).toBe("The results changed since you checked them. Check them again.");
    expect(resultsMessageFor("not_prepared")).toBe("Prepare the results first.");
    expect(resultsMessageFor("already_scheduled")).toBe("A publication is already scheduled. Cancel it first.");
    expect(resultsMessageFor("not_published")).toBe("These results are not published.");
  });
  it("says one candidate in the singular (Ruling R8)", () => {
    expect(resultsMessageFor("missing_scripts", 1)).toBe("1 candidate was marked present but has no script. Set their status first.");
    expect(resultsMessageFor("missing_scripts", 2)).toBe("2 candidates were marked present but have no script. Set their status first.");
  });
  it("keeps invalid_input short, naming no grade boundaries (Ruling R8)", () => {
    expect(resultsMessageFor("invalid_input")).toBe("Check the details and try again.");
  });
});

describe("publishFailedMessageFor (4A final review)", () => {
  it("says an error at the time set is tried again, in a plain sentence", () => {
    expect(publishFailedMessageFor("internal")).toBe("Something went wrong when it was due. It is tried again every minute.");
  });
  it("says the other reasons as resultsMessageFor does", () => {
    expect(publishFailedMessageFor("approval_stale")).toBe(
      "A script arrived or changed after the marking was approved. Withdraw the approval and approve it again first.");
    expect(publishFailedMessageFor("results_changed")).toBe("The results changed since you checked them. Check them again.");
    expect(publishFailedMessageFor("marking_not_approved")).toBe("Approve this exam's marking first.");
  });
  it("never shows a raw code", () => {
    for (const code of ["internal", "nope", "", null, undefined]) {
      expect(publishFailedMessageFor(code)).toMatch(/^[A-Z].*\.$/);
      expect(publishFailedMessageFor(code)).not.toMatch(/_/);
    }
    // An action's own error is still the generic sentence (not "tried again every minute").
    expect(resultsMessageFor("internal")).toBe("Something went wrong. Please try again.");
  });
});

describe("boundariesMessageFor (4A Task 4 fix, Ruling R8)", () => {
  it("keeps the boundary guidance for the two boundary functions only", () => {
    expect(boundariesMessageFor("invalid_input")).toBe(
      "Check the details. List 1 to 15 grades, top first, each with a label of 1 to 10 characters and a lowest mark below the one above and not above the paper's total. A reason can be 3 to 300 characters.");
    expect(resultsMessageFor("invalid_input")).toBe("Check the details and try again.");
  });
  it("says everything else as resultsMessageFor does", () => {
    expect(boundariesMessageFor("results_published")).toBe("These results are published. Withdraw them first.");
    expect(boundariesMessageFor("not_found")).toBe("Not found. Refresh the page.");
    expect(boundariesMessageFor("nope")).toBe("Something went wrong. Please try again.");
  });
});

describe("remarkMessageFor (4A Task 8)", () => {
  it("says the brief's sentences for a family's refused request", () => {
    expect(remarkMessageFor("remarks_closed")).toBe("Re-marks are not open for this exam.");
    expect(remarkMessageFor("not_present")).toBe("Only a marked script can be re-marked.");
    expect(remarkMessageFor("being_checked")).toBe("These results are being checked again.");
    expect(remarkMessageFor("already_requested")).toBe("A re-mark has already been asked for.");
    expect(remarkMessageFor("not_found")).toBe("Not found. Refresh the page.");
  });
  it("names the last day re-marks were taken, the day before closes_at, in UK time (Ruling R20)", () => {
    // First published 20 October 2026 (summer time): closed at 00:00 on 4 November (winter time); the last day is 3 November.
    expect(remarkMessageFor("too_late", "2026-11-04T00:00:00+00:00")).toBe("Re-marks for this exam closed on 3 November 2026.");
    // First published 20 March 2027 (winter time): closed at 00:00 UK time on 4 April, which is 23:00 UTC on 3 April.
    expect(remarkMessageFor("too_late", "2027-04-03T23:00:00+00:00")).toBe("Re-marks for this exam closed on 3 April 2027.");
    expect(remarkLastDay("2027-04-03T23:00:00+00:00")).toBe("3 April 2027");
    expect(remarkLastDay("2026-11-04T00:00:00+00:00")).toBe("3 November 2026");
  });
  it("says re-marks have closed when no time comes with too_late", () => {
    expect(remarkMessageFor("too_late")).toBe("Re-marks for this exam have closed.");
    expect(remarkMessageFor("too_late", "not a time")).toBe("Re-marks for this exam have closed.");
    expect(remarkLastDay(null)).toBeNull();
    expect(remarkLastDay("")).toBeNull();
  });
  it("maps the admin's codes", () => {
    expect(remarkMessageFor("forbidden")).toBe("You do not have permission to do that.");
    expect(remarkMessageFor("invalid_input")).toBe("Check the details and try again.");
    expect(remarkMessageFor("reason_required")).toBe("Give a reason of 3 to 300 characters.");
    expect(remarkMessageFor("invalid_state")).toBe("This re-mark request has already moved on. Refresh the page.");
  });
  it("says a name is showing until the mask is fixed (4A Task 9, Ruling R25)", () => {
    expect(remarkMessageFor("marker_not_allowed")).toBe("This marker cannot re-mark this script.");
    expect(remarkMessageFor("not_ready")).toBe("This re-mark cannot be assigned yet.");
    expect(remarkMessageFor("name_visible_open")).toBe(
      "A name is showing on this script. Fix the mask before giving it to another marker.",
    );
  });
  it("falls back to the generic message", () => {
    expect(remarkMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(remarkMessageFor("__proto__")).toBe("Something went wrong. Please try again.");
    expect(remarkMessageFor(null)).toBe("Something went wrong. Please try again.");
  });
});

describe("seriesMessageFor (4B Task 1)", () => {
  it("says what is wrong with a series", () => {
    expect(seriesMessageFor("invalid_input")).toBe("Give the series a name of 3 to 80 characters.");
    expect(seriesMessageFor("conflict")).toBe("A series with this name already exists.");
    expect(seriesMessageFor("forbidden")).toBe("You do not have permission to do that.");
    expect(seriesMessageFor("not_found")).toBe("Not found. Refresh the page.");
  });
  it("says why parents cannot be told yet (4B Task 11)", () => {
    expect(seriesMessageFor("not_finished")).toBe("Mark the series finished first.");
    expect(seriesMessageFor("count_changed")).toBe("The number of children changed. Check it again.");
  });
  it("falls back to the generic message", () => {
    expect(seriesMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(seriesMessageFor(undefined)).toBe("Something went wrong. Please try again.");
  });
});

describe("topicsMessageFor (4B Task 2)", () => {
  it("says what is wrong with a topic", () => {
    expect(topicsMessageFor("conflict")).toBe("This subject and level already has a topic with that name.");
    expect(topicsMessageFor("too_many")).toBe("A subject and level can have at most 200 topics.");
    expect(topicsMessageFor("level_required")).toBe("Set this exam's level first.");
    expect(topicsMessageFor("retired_topic")).toBe("A retired topic can't be added to a question.");
    expect(topicsMessageFor("invalid_input")).toBe("Check the topic names (1 to 60 characters) and try again.");
    expect(topicsMessageFor("forbidden")).toBe("You do not have permission to do that.");
    expect(topicsMessageFor("not_found")).toBe("Not found. Refresh the page.");
  });
  it("falls back to the generic message", () => {
    expect(topicsMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(topicsMessageFor(undefined)).toBe("Something went wrong. Please try again.");
  });
});

describe("topicsMessageFor in the tagger (4B Task 3)", () => {
  it("invalid_input_in_the_tagger_is_not_a_topic_name_error", () => {
    const m = topicsMessageFor("invalid_input", "tags");
    expect(m).toBe("A question can carry at most 5 topics, and only a question that carries marks takes topics. Check and try again.");
    expect(m).not.toMatch(/topic names/);
    expect(topicsMessageFor("invalid_input", "topics")).toBe("Check the topic names (1 to 60 characters) and try again.");
    expect(topicsMessageFor("invalid_input")).toBe("Check the topic names (1 to 60 characters) and try again.");
  });
  it("other codes read the same in the tagger", () => {
    expect(topicsMessageFor("retired_topic", "tags")).toBe("A retired topic can't be added to a question.");
    expect(topicsMessageFor("level_required", "tags")).toBe("Set this exam's level first.");
    expect(topicsMessageFor("nope", "tags")).toBe("Something went wrong. Please try again.");
  });
});

describe("notesMessageFor (4B Task 9)", () => {
  it("says what is wrong with a note", () => {
    expect(notesMessageFor("invalid_input")).toBe("Write a note of 1 to 1,000 characters.");
    expect(notesMessageFor("forbidden")).toBe("You can't write notes for this child on this subject.");
    expect(notesMessageFor("not_found")).toBe("Not found. Refresh the page.");
    expect(notesMessageFor("reason_required")).toBe("Give a reason of 3 to 300 characters.");
    expect(notesMessageFor("conflict")).toBe("This note is already hidden. Refresh the page.");
  });
  it("falls back to the generic message", () => {
    expect(notesMessageFor("nope")).toBe("Something went wrong. Please try again.");
    expect(notesMessageFor("toString")).toBe("Something went wrong. Please try again.");
    expect(notesMessageFor(undefined)).toBe("Something went wrong. Please try again.");
    expect(notesMessageFor(null)).toBe("Something went wrong. Please try again.");
  });
});
