# Phase 4A release notes: results for families

Written 28 November 2026 for the owner. Nothing in this part has been deployed. Everything below was built and tested on the local test copy of the system only, with made-up scripts (see "How it was tested" and "Known limits").

Phase 3B checked the marking and let an admin approve it. Phase 4A turns approved marking into results and gets them to families: an admin prepares an exam's results, sets grade boundaries, checks the totals and publishes them now or at a set time. A student, or a parent of that student, then sees the total, grade and rank, the marks for each question and the marked script itself, and can download a statement or ask for a re-mark. Progress over time and the parent dashboard come in Phase 4B.

## What changed

### For families (students and parents)

- **Real home pages.** /student and /parent are rebuilt around real things only: bookings, scripts, results. The made-up pages are gone (see "Settled in this part"). A student's home still shows the index number and the "My index card" link.
- **Results** (menu: "Results", at /account/results). One heading per child, then each published result: exam, date, total out of the maximum, percentage, grade and rank. A parent of two children sees both. Nothing shows before an admin publishes.
- **One result** (/account/results/{booking}):
  - the total, the percentage (to one decimal place), the grade (if the admin set boundaries) and the rank;
  - the rank reads like "3rd of 42 who sat at a centre": it compares only candidates who sat the same way (at home or at a centre), and only if at least 5 sat. Otherwise: "Too few candidates to compare." The same threshold of 5 holds for the exam's average and middle half, so a small group can never give away another child's mark;
  - the marks for each question, "No response" where the candidate gave none, and "Changed on review" beside a question whose final mark the lead marker changed (never who or why);
  - the marked script: each page with the marker's ticks, crosses and notes written on the page. The marking screen's text tool now says "Families see notes written on the page." The private note to the lead marker is never shown;
  - "Download results statement": a PDF made in the browser with the candidate, exam, marks, grade, rank and publication date.
- **Results emailed.** When an exam's results are first published, the student and linked parents get one email: "Results are ready: {exam}", with a link to sign in. It carries no marks. Publishing again after a withdrawal sends nothing. A candidate whose booking was cancelled, refunded or has expired gets no email.
- **Withdrawn results** read "These results are being checked again." with no marks, script or statement.
- **Asking for a re-mark.** For 14 days after the exam's results were first published (UK time), a student or linked parent can press "Ask for a re-mark" on a present candidate's result, with an optional reason (up to 500 characters, never shown to markers). They are shown the fee first. They can cancel the request while it waits for payment. The box says "Re-marks for this exam closed on {date}." once the time is up, and shows nothing if you never opened re-marks for that exam. When the re-mark is done the result says "Re-marked", with the new total and a sentence saying whether the mark changed. The family is emailed, with no marks in the email.
- **Nobody sees anyone else's result.** A booking that is not the family's own answers "page not found", exactly as one that does not exist.

### For admins

- **Results** (menu: "Results", at /admin/results). Every exam whose marking is approved or that has results, with where its results stand.
- **An exam's results page** (/admin/results/{exam}):
  - **Prepare results.** Writes one row per candidate from the approved final marks: status, total, percentage, grade and rank. Every paid booking and every booking with a script gets a row. It refuses while marking is not approved or the approval is stale (a script arrived or changed after it), and it lists any candidate marked present at the centre who has no script ("Missing scripts"), who must be given a status before preparing can finish. Preparing again keeps the statuses you set.
  - **Batch totals** you check before signing off: candidates by status, average, lower and upper quartile, spread in 10% bands, and the grade counts.
  - **Grade boundaries**: 1 to 15 grades, top first, each a label of 1 to 10 characters and its lowest mark. Below the lowest is "U". "Preview" shows how many candidates fall in each grade (all, centre, home) before "Save boundaries". Without boundaries, results show marks and percentage only. Boundaries are locked while results are scheduled or published.
  - **Set status** on any candidate: absent, incomplete, disqualified, or back to automatic, with a reason of 3 to 300 characters. After publication this corrects that one candidate's row and families see a new version.
  - **"I have checked these totals", then "Sign off and publish".** "Publish at" takes a UK date and time up to 30 days ahead; empty publishes now. These are offered only while the results are prepared: withdrawn results must be prepared again first, and the page says so. Publishing is refused if anything changed since you looked. A status, a boundary or a new preparation gives "The results changed since you checked them. Check them again." A script that arrived or changed after the marking was approved gives "A script arrived or changed after the marking was approved. Withdraw the approval and approve it again first." An approval withdrawn before you signed off gives "Approve this exam's marking first."
  - **A scheduled publication** is made by a job that runs every minute, with the same checks. If a script arrived or changed, or a booking was cancelled, before the time, nothing is published: the results go back to prepared, and the admin home says so in red until you publish them, set a new time or prepare them again. If the job itself fails, the results stay scheduled, the admin home says so in red, and the job tries again every minute until it publishes them or you cancel the publication.
  - **"Cancel the scheduled publication"** and **"Withdraw results"** (a reason; families then read "These results are being checked again."). The marking approval cannot be withdrawn while results are scheduled or published: it is refused with "These results are published. Withdraw them first." Cancel the scheduled publication or withdraw the results first.
  - **"Download CSV"** of every candidate with names and each question's mark. Every download is recorded in the audit log.
- **Re-mark requests** (/admin/results/remarks): each request with its state. "Record payment" (a reason, for example "Paid in cash at the centre"), "Assign a marker" (only markers approved for the subject, not paused, with no conflict, no tutor link and no name seen for that candidate, and who never marked or checked this script), "Take back" (a stuck re-mark goes back to waiting, and the work taken away is not paid), "Refuse" (a paid request that is refused owes its fee back) and "Record refund". Each exam's fee is set on its results page (£0 allowed); until you set one, families cannot ask.
- **The admin home page** has a new "Results" card: "Exams to prepare", "Scheduled to publish", "Published in the last 14 days" and "Re-marks waiting", the exams set to publish at a time, and alerts, red first:
  - "Results for {n} exams were not published at their time." (red)
  - "{n} exams have approved marking and no results yet."
  - "{n} re-mark requests wait."
  - "{n} re-mark fees are due back."
- **Corrections after publication**: setting a status on a published result is a correction, and it too needs the marking approval to be fresh.

### For markers

- **A re-mark comes only by assignment.** An admin gives a marker a re-mark; it never comes through "Next script". It looks like any other script: no name, no earlier marks, no sign that it is a re-mark. The marker can give it back. If a name shows on the page, the marker uses "Name visible" as usual and the re-mark returns to the admin.
- **Nobody checks a re-mark.** It is not second-marked and the lead marker does not review it: the new mark stands, higher or lower.
- **Pay**: a re-mark is paid like any other marking. Work taken back is not paid.

### What happens when a re-mark is finished

The re-marker's marks become the final marks. The candidate's result gets a new version (total, percentage, grade, and their rank against the totals already published). Other candidates' ranks and the exam's figures stay as published. The old version is kept for ever. If the total changed, the fee is due back and the admin home says so; the admin records the refund. The family is told with an email that carries no marks.

## Calls for you to confirm or change

The plan's table is in docs/superpowers/plans/2026-11-26-phase4a-results.md ("Builder's calls in this plan"), numbered 1 to 19. You approved the plan on 26 November, so these stand until you say otherwise. Please look above all at **4, 6, 8, 12 and 16**; each costs a small change if you decide otherwise:

- **4. Who has a result and what status.** Every paid booking and every booking with a script. A checked script is present; marked absent on the register, or no script at all, is absent; a withdrawn script is withdrawn; a voided one is incomplete. A centre candidate marked present with no script stops preparation until an admin sets their status.
- **6. Grade boundaries are optional and in raw marks**, not percentages.
- **8. Small cohorts show nothing to compare**: under 5 present candidates, no rank and no exam figures.
- **12. What families see**: "Changed on review" with no who or why; never a marker's name or a note.
- **16. Re-marks**: one per candidate per exam, the whole script, within 14 days of first publication, present candidates only. The fee is recorded by an admin; there is no card payment.

Choices made while building, because the plan left them open (4A rulings and owner questions). Please say if any should change:

1. **A script beats "absent" on the register.** A candidate marked absent on the register but with a checked script gets a result from the script.
2. **An admin-set status drops the marks.** Setting absent, incomplete or disqualified shows the status only, with no total, grade or rank, even if the candidate has a script.
3. **The average mark for a question counts a skipped optional question as 0.** The exam's per-question average therefore reads lower for an optional question many chose to skip.
4. **Absent, incomplete and disqualified candidates get the results email**, because there is something to see. A cancelled, refunded or expired booking does not.
5. **A disqualified candidate does not see their script**, and neither does any candidate whose status is not "present". They see the status only.
6. **The 14-day re-mark window keeps running while results are being checked.** The 14 days count from first publication. Time while results are withdrawn counts, so a long withdrawal can use up the window.
7. **A name showing on a published script needs withdraw, remask and publish again.** If a marker sees a name on a page of a published exam, the re-mark returns to you and waits. To fix the page you withdraw the results, then the marking approval, remask the page, approve again, then prepare and publish again. A faster way for an approved exam would be a Phase 3 change.
8. **Two children with the same first name share one heading** on a parent's results list, because the list tells children apart by first name only. A parent whose children share a first name sees both under one heading.
9. **Results a family reads are what was published**, never the live row. A change you make and have not published is not visible to anyone, and a withdrawn candidate row shows its status and no marks.
10. **Prepared again after a withdrawal still reads "being checked"** to families until it is published again.
11. **The results statement names the candidate by first name only, with their index number:** do you want their full name on it?
12. **A re-marker who reports a name showing on the page is not paid for the re-mark pieces they already submitted:** is that right, or should those pieces be paid?

## Deploy order

Do not deploy until you give the go-ahead.

**Before you start**

- **Deploy the phases in order, each on your go-ahead: Phase 1A, Phase 2, Phase 3A, Phase 3B, then Phase 4A.** Phase 3B's pull request is still open, and Phase 4A is built on it. Their release notes are in docs/superpowers/ (2026-11-18-phase1a, 2026-11-21-phase2, 2026-11-22-phase3a, 2026-11-25-phase3b).
- **Nothing has been deployed.** Nothing in this part has gone to the live project, the website host or the processing server.
- **Take a backup, or confirm point-in-time recovery is on,** for the live database.
- **Pick a time with no exam running and no marking open.**
- **Never run `supabase config push` from this repository.** Its settings point sign-in links at the local test copy.
- **Gate: the browser tests must pass on the final version.** Six of them pass on this version (see "How it was tested"); the rest have not been run on it. Run `npm run e2e:local -w @stem/web` once, on a machine with port 3005 free and at least 3 GB of memory free. It builds the site, starts its own copy, the processing server and the Edge Functions, and runs every browser test. Do not deploy until it passes.
- **Gate: the website build.** `npm run build -w @stem/web` (the full browser run above builds it too). Every build still stops once on Next.js's security notice; a second run then builds. Upgrading Next.js is its own, tested step, done only with your go-ahead.
- **Gate: one full database test run with at least 2 GB of memory free:** `npm run db:test:local`. The timing checks are only trusted with that much memory.
- **Gate: a real iPad with an Apple Pencil**, as in Phase 3A, now also on a re-mark.
- **Gate: a two-person test** on a test exam: one person as a parent signed in on one device, the admin on another. The admin publishes, and the parent sees the result and its script; a second parent of another child sees none of it.

**Steps**

1. **Migrations 20261126000001 to 20261126000009, in one push** (`npm run db:push`, by your go-ahead only), after Phase 3B's. 001 adds the tables for results, boundaries and published versions; 002 prepares results; 003 publishes them and adds the minute job `results-tick`; 004 is what families read; 005 re-mark requests; 006 re-marking; 007 gives a family's re-mark request an id so a request can be cancelled after a page reload; 008 the admin home's figures; 009 the final review's fixes (see "Fixed after the final review"). Push them together.
2. **Edge Functions: deploy the new `result-pictures` function and redeploy every function** (`npm run fn:deploy`), because the shared email code changed (the results and re-mark emails were added). No new secret is needed. `result-pictures` needs a signed-in caller (its entry in supabase/config.toml says so).
3. **The website.** The made-up student and parent pages go with it. Task 1 of this part (real homes, made-up pages removed) can go out earlier on its own, if you want it before 1 December.

Deploy `result-pictures` before or together with the website: the new results pages need it to show a marked script. The migrations go first.

The processing server did not change in this part.

**Check afterwards**

- **A test exam goes through the whole path.** With a test exam whose marking is approved: prepare, set boundaries, tick "I have checked these totals", publish. A test parent signed in sees the result, the marked script and the statement. Withdraw it and see "These results are being checked again."
- **A stranger's booking id is not found.** Signed in as a second test parent, open /account/results/{booking id} of the first parent's child: "This page could not be found", the same as an invented id.
- **A scheduled publication goes out.** Schedule one for a few minutes ahead and see the admin home's "Scheduled to publish" count it, and the results appear at the time.
- `select jobname, schedule from cron.job where jobname = 'results-tick';` returns one row, `* * * * *`.
- `select rolconfig from pg_roles where rolname in ('authenticated', 'service_role');` still shows `statement_timeout=8s` and `statement_timeout=5min`.

**Staging.** The separate staging copy for visitors (the Ireland project you created) has nothing loaded yet. Before pushing, run `npx supabase migration list` against staging to see what is there. Then push this branch, so that every migration up to 20261126000009 goes in. You do this yourself, with your password.

## Owner actions

1. **For each exam, set the grade boundaries and the re-mark fee** (£0 allowed) on its results page. Re-marks stay closed for an exam until you set a fee.
2. **Decide the calls and questions above**, above all 4, 6, 8, 12 and 16.
3. **Review Phase 3B's pull request**, which is still open, and say when each phase may be deployed.
4. **Before any deploy: the gates under "Before you start"** (the full browser run, the website build, one full database run with 2 GB free, a real iPad, a two-person test).
5. **Refunds are recorded by hand.** When a re-mark changes a total, the fee is due back. You pay it outside the system, then press "Record refund".
6. **The Next.js upgrade**, as its own step.

## How it was tested

On the local test copy only, on 27 and 28 November 2026, one suite at a time, on a computer that had between 0.4 and 2.3 GB of memory free (so some gates below could not be met):

- **Database tests: 70 files and 4,809 checks, all passing, but run one file at a time**, not as the single `npm run db:test:local` command, because that needs 1.5 GB free and the computer rarely had it. One file (057, the marking check's timing test) failed once while memory was low and passed on its own (102 of 102), as it did in earlier tasks. The timing tests are only trusted with 2 GB free, so they still gate the deploy. The new file is 070 (the admin home's results figures, 15 checks). Before this run the local database was rebuilt from nothing with every migration in order, 20261126000001 to 20261126000008 included, and that worked first time. The final review's migration, 20261126000009, was then added on top with `npx supabase migration up --local` (see "Fixed after the final review" for its test runs).
- **Edge Function tests: 201 passed, 0 failed, 1 skipped,** with the local functions server running (it was stopped afterwards).
- **Website tests: 635 passed; shared code tests: 234 passed.** Type checks of the website and the shared code: clean. The linter: no errors (2 old warnings about `<img>`).
- **The website build** (with the local test copy's address and key, into its own folder): built. It stops once on Next.js's security notice and builds on the second run, as before; Next.js was not upgraded. The type check had to leave out the git-ignored folder `apps/web/.next/dev/types`, which your dev server writes and which still holds route types for pages that were deleted. Nothing in it was deleted, and `tsconfig.json` was put back after each build. `e2e-local.mjs` now leaves that folder out of its own build the same way.
- **Browser tests, on a stand-in site on port 3006 (not your dev server on port 3005), one file at a time:** the new `results-admin.spec.ts` 7 of 7; `results-family.spec.ts` 8 of 8 (including the re-mark steps); `auth.spec.ts` 29 of 29; `admin-recovery.spec.ts` 6 of 6; `attendance.spec.ts` 11 of 11; `bookings-family.spec.ts` 15 of 15. These ran with between 1.5 and 2.2 GB of memory free.
- **What the browser tests found and fixed along the way:** the admin results tables made the page scroll sideways at 820 pixels wide (a hidden "Actions" label sat outside its table's scroll box); student and parent homes had lost the "Delete my account" button that the old home page carried, so it is back at the foot of each home; two specs had set-up mistakes (a sign-in cancelled by the next page load, and marks given to the wrong candidate); `auth.spec.ts` had port 3005 written into one test; and the other specs' "no test accounts left" check failed once results specs had left students that nobody can delete. The results specs now rename those accounts "kept-..." so that check still works.
- **Not run:** the rest of the browser tests (the whole `e2e:local` run needs 3 GB), the iPad, and a real phone.
- **Page widths checked (no sideways scroll), in the test browser only:** the admin results pages and the admin home at 1440, 820 and 390 pixels wide; the family results pages at 1440, 768 and 390. After the final review the family results test was changed to check 1440, 820 and 390, as planned, but it has not been run since, because the computer had well under 2 GB free; the full browser run gate covers it. No test checks the widths of the new student and parent homes. Nothing was checked on a real phone or iPad.
- **Timing, from earlier tasks:** publishing 1,500 candidates took about 0.8 to 1.1 seconds with 0.8 to 1.3 GB free, so it is not authoritative.

## Fixed after the final review

The last review of the whole part, on 28 November, found one thing to fix before merging and a few small ones. All are fixed in migration 20261126000009 and the website:

- **A family sees only the marks drawn on a page as it is turned now.** If staff turn a page after it was marked, the ticks, crosses and notes drawn before the turn no longer show on the page or in the notes under it. Markers and the lead marker already could not see them.
- **A failed scheduled publication is cleared when you act.** Setting a new time, or preparing the results again, clears it, so the red alert goes then and not only once the results are published.
- **If the minute job itself fails on an exam, you are told.** The results stay scheduled, the admin home and the exam page say "Something went wrong when it was due. It is tried again every minute.", and the job keeps trying. Once it publishes them, or you cancel the publication, the alert goes.
- **The alert for one exam** now reads "Results for 1 exam were not published at their time."
- **Withdrawn results no longer offer "Sign off and publish"**, which was always refused. The page says to prepare the results again before publishing them.
- **A re-mark is not given to a marker once a correction has made the candidate absent, incomplete or disqualified.** The admin is told "Only a marked script can be re-marked.", and the request waits, paid, for you to refuse it.
- **The family results test now checks for sideways scroll at 1440, 820 and 390 pixels wide**, as planned (it checked 768, not 820).
- **These notes** now say exactly what happens to the marking approval while results are scheduled or published, how to push to staging, which migrations go in (001 to 009), which page widths were really checked, and four new limits and questions.

Tested on the local test copy on 28 November, one file at a time, with 0.4 to 1.2 GB of memory free:

- **Database tests after 009:** 065 33 of 33, 066 34 of 34 (its timing check included), 067 47 of 47, 068 51 of 51, 069 47 of 47, 070 17 of 17. Each new check failed before 009 was applied and passed after it. 064 passed 31 of 33. Its two failing checks count every row in the results tables, and the local copy now also holds the rows that earlier browser tests left behind; it passed 33 of 33 in the earlier run on the rebuilt copy (above). No table changed in 009. Two checks in 069 counted the same way; they now count only the rows the test makes.
- **Website tests: 635 passed; shared code tests: 237 passed.** Type checks of the website (leaving out `apps/web/.next/dev/types`, as before) and the shared code: clean. The linter: no errors (the same 2 old warnings).
- **Not run:** the family results browser test at its new widths (it needs 2 GB free), the single `npm run db:test:local`, the full browser run, and the Edge Function tests (no function changed).

## Known limits

- **No card payment for re-mark fees.** An admin records a payment by hand and a refund by hand. The card payment is the last thing to be built.
- **Progress over time and the dashboards come in Phase 4B.** There are no charts of a child's results across exams, no parent dashboard with a child switcher, no progress reports and no staff reports yet.
- **A re-mark does not re-rank other candidates.** Everyone else's rank and the exam's figures stay as published. This keeps other families' published results fixed, but a candidate's new rank is against the totals published, so two candidates can share a rank after a re-mark.
- **Emails carry no marks.** They only say results are ready, or that a re-mark is done.
- **A name on a published script is fixed by a longer route** (see call 7 above).
- **Published results can never be deleted.** The database keeps every published version for ever. This is by design: a published result is never overwritten. It also means the browser tests that publish results leave their rows behind in the local test copy; it is rebuilt with `npx supabase db reset --local`.
- **The admin results list shows the latest 1,000 exams** and says so when it hits that number.
- **The results page lists up to 2,000 candidates** and says when there are more.
- **A family's results list is capped at 500.**
- **The timing tests are sensitive to memory on this computer** and gate the deploy (above).
- **The new browser tests (results-admin.spec.ts and the re-mark steps of results-family.spec.ts) were checked against the local stand-in server only.** The new pages have not been seen on a real phone or iPad.
- **Withdrawn results do not show on the admin home;** the results list (/admin/results) shows each exam's state.
- **If a correction makes a candidate absent while their re-mark is under way, take the re-mark back and refuse it;** the system stops only a re-mark that has not yet been given to a marker.

### Settled in this part

- **The made-up student and parent pages are gone** (call 2): marks, analysis, attendance and notices on /student and /parent showed made-up data. Their menus list only real pages. Phase 4B builds progress and the dashboard for real. The admin's old made-up results page and the demo results data are gone too.
- **The admin menu says "Results"**, not "Results sheets".

## Where Phase 4B plugs in

- Progress reads published `results` and `result_versions` only (never prepared or withdrawn ones), through new family functions built like `my_results`.
- Comparisons over time: only between results of the same subject whose papers share a scale. 4B decides what "same scale" means; `exams.paper`, `exam_code` and `exam_max_total` are the inputs.
- The operations dashboard extends `results_dashboard` (added here) beside `scripts_dashboard` and `marking_dashboard`.
- Academic reports read `results.question_marks` (per question) and Phase 3B's `marking_stats`; every export is recorded, as `results_exported` is.

## Not in this part

- Progress over time, the parent dashboard with a child switcher, progress reports and staff reports (Phase 4B).
- Card payment of re-mark fees. **The family card payment gateway (Stripe) stays the last build** (your note of 25 November): bookings stay on offline payment.
- A comments library, audio feedback, offline marking and AI suggestions (Phase 5).
- The Next.js upgrade (a separate step, with your go-ahead).
