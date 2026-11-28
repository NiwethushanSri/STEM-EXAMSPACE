# Phase 4A decisions made during the build

These are the choices the builder made without stopping to ask, in the order they were made. Each one says what it would cost if it turns out to be wrong. Nothing here has been deployed. The release notes (`2026-11-28-phase4a-release-notes.md`) list the same choices as questions for you.

## Builder's calls in the plan (approved with the plan)

You approved these with the plan on 26 November. Any of them can still be changed. The full wording is in `plans/2026-11-26-phase4a-results.md`.

- **Call 1**: Phase 4 is split. 4A gets results to families. 4B brings progress over time, the parent dashboard, progress reports and staff reports. *If wrong:* 4B's pages wait a few days longer.
- **Call 2**: the made-up student and parent pages are deleted. The homes show only real bookings and results. *If wrong:* a family sees fewer pages until 4B; any demo page can be restored from git.
- **Call 3**: results are stored as one row per candidate, not worked out each time. Scripts stay "checked". *If wrong:* nothing expected.
- **Call 4**: every paid booking and every booking with a script gets a result. Its status is present, absent, withdrawn or incomplete, and an admin can set absent, incomplete or disqualified. A centre candidate marked present with no script stops preparation. *If wrong:* one line per status.
- **Call 5**: the percentage is the total out of the paper's maximum, to one decimal place, rounded half up. *If wrong:* one rounding rule.
- **Call 6**: grade boundaries are optional and in raw marks, and they lock once results are published. *If wrong:* percentage boundaries are one column.
- **Call 7**: rank is within the same sitting mode, among present candidates, and ties share a place. *If wrong:* one condition.
- **Call 8**: with fewer than 5 present candidates there is no rank and no exam figures. The figures shown are the average and the middle half, never the highest or lowest. *If wrong:* one constant.
- **Call 9**: the admin ticks "I have checked these totals", then publishes now or at a UK time up to 30 days ahead. Publishing is refused if anything has changed since. *If wrong:* one more step.
- **Call 10**: one email per candidate, with no marks in it, on the first publication only. *If wrong:* one template.
- **Call 11**: withdrawing results needs a reason. The marking approval can be withdrawn only while results are not published or scheduled. *If wrong:* one more step to fix a published result.
- **Call 12**: families see their marks, the grade, the rank, the exam figures and "Changed on review". They never see who changed a mark or why, and never a marker's name or note. *If wrong:* one field.
- **Call 13**: the annotated script is the marking picture of each page with the final marking's layer. A new server function, `result-pictures`, signs the picture links. *If wrong:* "Changed on review" explains ticks that differ from the final mark.
- **Call 14**: the results statement is a PDF made in the browser. *If wrong:* a server-made PDF is one function.
- **Call 15**: admins download results as a CSV, and every download is recorded. *If wrong:* nothing expected.
- **Call 16**: one re-mark per candidate per exam, for the whole script, within 14 days of first publication, for present candidates only. An admin records the fee. *If wrong:* per-question re-marks are a larger change.
- **Call 17**: the re-marker is a fresh approved marker who never touched the script. They mark blind, and the re-mark is paid as any marking. *If wrong:* a second check of re-marks is one more step.
- **Call 18**: the re-mark's marks stand. The candidate gets a new result version, other candidates' ranks stay as published, and the fee is due back if the total changed. *If wrong:* re-ranking everyone is one action.
- **Call 19**: family results live at `/account/results`. *If wrong:* one route.

## Before building

- **R1**: correcting a result after publication was built with publishing (Task 4), not before it, because nothing could be published earlier to test it. One helper records every new published version, for corrections and re-marks alike. *If wrong:* one function replaced once more.
- **R2**: the percentage, grade and rank rules are written once and reused by the re-mark. *If wrong:* nothing.
- **R3**: nothing on your other app's port (3005) is touched. Browser tests run on a stand-in server. `npm run db:reset` and `npm run db:push` act on the live project and are never run. The full browser run and the timing tests are your gates when the computer has too little memory. *If wrong:* one run by you before release.

## While building Tasks 1 to 5

- **R4**: on the website, students and parents land on their new homes, and the student home keeps the index number and the index card link from the old page. *If wrong:* one small change.
- **R5**: the paper's maximum counts only the questions that carry marks (not their headings), and the test helpers could make several exams per file. *If wrong:* a few lines.
- **R6**: results must be prepared again after any new marking approval before they can be published. *If wrong:* one refusal too many, cured by pressing "Prepare results".
- **R7**: just before publishing, the database works out every row again from the bookings, scripts and final marks. If anything differs from what the admin checked, publishing is refused, and a scheduled publication is skipped with a reason on the admin home. This replaced R6's time check. *If wrong:* about one extra second per publication of 1,500 candidates.
- **R8**: two wording fixes went into Task 4. The questions about absent candidates, admin-set statuses and optional questions went to you (see "Questions for you" below). *If wrong:* wording only.
- **R9**: a cancelled, refunded or expired booking gets no results email. Absent, incomplete and disqualified candidates do get one, because there is something to see. *If wrong:* one condition.
- **R10**: when a result is published again, its history row gives the admin's status reason if the status changed, otherwise "Published again:" with the withdrawal reason. *If wrong:* the wording of a history row.
- **R11**: the admin results list shows the latest 1,000 exams and says so when it reaches that number. *If wrong:* an old exam drops off the list after 1,000 newer ones.
- **R12**: the admin menu says "Results", not "Results sheets". *If wrong:* one word.

## While building Tasks 6 and 7 (what families read)

- **R13**: families read what was published, never the live row. A change you have not published is invisible to them. *If wrong:* one extra lookup per page.
- **R14**: each tick or note a family sees gets a stable id, so the page can draw it. An id is not personal data. *If wrong:* one field.
- **R15**: three cautious choices. Results prepared again after a withdrawal still read "being checked". While they are being checked, the status is hidden as well as the marks. The script is not shown while results are being checked, or for any status other than present. *If wrong:* one condition each.
- **R16**: a re-mark changes the script's final layer and the published result in the same step, so a family never sees new ticks before the new mark. *If wrong:* a family could see a re-marked page before its result.
- **R17**: browser tests may leave published rows in the local test database, which is thrown away and rebuilt with `npx supabase db reset --local`. The tests refuse to run against anything but a local database. *If wrong:* leftover rows in a test database.
- **R18**: the page viewer gained two optional settings so families can reuse it. *If wrong:* nothing; existing pages are unchanged.
- **R19**: the browser tests that could not run for lack of memory were run in the whole-branch check (Task 11), where they all passed. *If wrong:* a test bug found later.

## While building Tasks 8 to 10 (re-marks)

- **R20**: the 14-day window. The UK date of first publication is day 0. Requests are accepted until the end of day 14 and refused from midnight UK time at the start of day 15. The refusal names day 14 as the closing date. *If wrong:* one day.
- **R21**: a family learns that a re-mark is done, and whether the mark changed, only when the new result is published. *If wrong:* a family sees "changed" early.
- **R22**: an admin can take a re-mark back from its marker, for example when the marker becomes ineligible. The work taken away is not paid, and that marker is not offered again. *If wrong:* one function.
- **R23**: if results and approval are both withdrawn later, a finished re-mark's marks still stand in the marking checks. *If wrong:* one condition.
- **R24**: the local database was rebuilt from nothing with every migration in order, to prove the chain applies cleanly. It did. *If wrong:* a migration that only worked on a hand-patched database.
- **R25**: a re-mark cannot be given to a marker while a name is showing on the script. The admin reads "A name is showing on this script. Fix the mask before giving it to another marker." *If wrong:* a wait for staff to remask.
- **R26**: a name showing on a published script is fixed the long way: withdraw the results, then the approval, remask, approve, prepare and publish again. *If wrong:* a slower correction.
- **R27**: a family's own re-mark request id is now in their result, so "Cancel the request" works after the page reloads. *If wrong:* one key.
- **R28**: the test build leaves the old dev-server files in `apps/web/.next/dev/types` out of its type check and deletes nothing. You have not yet said whether that folder may be deleted. *If wrong:* one line.

## After the final review

- **R29**: one round of fixes, in new migration 20261126000009. Families see only ticks drawn at the page's current turn. A failed scheduled publication clears when the admin acts, and an error in the minute job now shows as a failed publication and is tried again. Other fixes: the alert wording for one exam, no "Sign off" while results are withdrawn, no re-mark given for a candidate who is no longer present, and three corrections to the release notes. *If wrong:* one more migration to review before launch.
- **R30**: four things are left for you, listed in the release notes. Withdrawn results do not show on the admin home. The statement uses the first name only. A re-marker who reports a name is not paid for pieces already done. A re-mark already under way when a candidate becomes absent is taken back and refused by hand. *If wrong:* a request from you after launch.
- **R31**: one database test file (064) fails 2 of its 33 checks on this computer's local copy, because earlier browser tests left published rows there that cannot be deleted. The code is not at fault, and the file passed 33 of 33 on a freshly rebuilt copy. Before your full database test run, rebuild the local copy with `npx supabase db reset --local`. *If wrong:* two confusing failures in your run.
- **R32**: the admin's list of possible re-markers still opens for a candidate who is no longer present. Giving the re-mark to anyone is refused. *If wrong:* the admin picks a marker and then reads the refusal.
- **R33**: two extras from the fix round are accepted. Cancelling a scheduled publication also clears its failure alert, and two re-mark tests count only the rows they make. *If wrong:* nothing for families.

## Questions for you

These need your decision. Each one is a small change if you want it different.

1. A checked script beats "absent" on the register.
2. A status set by an admin (absent, incomplete, disqualified) shows no marks, even if there is a script.
3. The average mark for an optional question counts a skipped question as 0.
4. Absent, incomplete and disqualified candidates get the results email.
5. Disqualified candidates do not see their script.
6. The 14-day re-mark window keeps running while results are being checked.
7. A name on a published script needs withdraw, remask and publish again (R26).
8. A parent's children with the same first name share one heading.
9. Should the results statement carry the candidate's full name (R30)?
10. Should a re-marker who reports a name be paid for the pieces already done (R30)?
11. May `apps/web/.next/dev/types` be deleted (R28)?
12. Earlier questions still open from Phase 3: the index number on the marking screen, the Phase 3B defaults, the lead releasing stuck scripts, whether marker statistics include the marker's own pieces, and the first exam date.
