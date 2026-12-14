# Phase 4B, family side: progress, feedback and the parent dashboard

Design, 29 November 2026. Built on branch `phase4a-results` at 78a2d1e (Phase 4A finished). Branch for this part: `phase4b-progress`.

Master plan: the owner's specification (`docs/owner/2026-11-functional-specification.pdf`), §23 (student progress) and §24 (parent dashboard), plus the owner's questionnaire answers 223 to 236. Phase 4B's staff side (§25: the operations dashboard, academic reports and exports) is a separate design that comes after this one.

## Why

Families sit several mocks a year. Today each published result stands alone: a family can open one result, its marked script and its statement, but nothing joins them up. Phase 4B turns a child's results into one picture of how they are doing in each subject, with something useful to act on after every result. The public home page already promises progress and forecasts, "for illustration only"; this part makes them real.

## Who it serves

- **Students** and **parents** first. A parent may have several children.
- **Teachers** (for their own subjects) and **tutors** (for their own students), who see published results, including the marked script, and write notes to families.
- **Admins** (the owner and admin roles), who see every child's progress and published results, including the marked script, and can hide a note.

## Goals

1. A progress view per child, per subject and level, across all their published results.
2. After every result, "Topics to revise", worked out from the marks, with no AI and no staff time.
3. Notes from teachers and tutors to a child, with the family told when one arrives.
4. A forecast grade range, clearly labelled as an estimate.
5. A parent dashboard with a switch between children; the student home shows the same without the switch.
6. A downloadable progress report (PDF) per child, and an email to parents when a series ends saying it is ready.
7. Teachers, tutors and admins can see the published results they need, including the marked script.

## Non-goals

- The staff side of Phase 4B: the operations dashboard with filters, academic reports, scheduled reports and CSV/PDF exports for staff (§25). Separate design, next.
- Weighting several papers into one overall result (the specification's §22 weighting).
- Year groups 8 to 13, registration statuses, permissions per action and the coordinator role (Phase 1B). Exam series here is the minimum 1B will build on.
- Public pages and policies (Phase 1C).
- AI revision advice, a comments library, audio feedback (Phase 5).
- A question bank.
- Card payment (built last, by the owner's decision of 25 November).
- Deleting old records (retention).

## Anti-goals: what would make this a failure even if it works

- **A misleading comparison.** A line that joins unrelated papers, a rank without its cohort size, or a percentage trend read as a grade trend.
- **Anything identifying another child.** No other child's name, rank, marks or script, ever.
- **Anything from the marking that families must not see.** Marker names or ids, lead notes, sent-back notes, review notes, audit reasons.
- **A forecast read as a promise.**
- **Progress that disagrees with what was published.** The progress view must always match the published results the family can open.
- **Silence that looks like neglect.** Families must get something useful from every result even when no teacher writes a note.

## Constraints carried from Phase 4A and the specification

- **Published only.** Families, teachers and tutors, and admins on the pages this part adds, read only what was published: the latest published version of each result (`result_versions`), never the live `results` row, never prepared or withdrawn results. A withdrawn result drops out of the progress view until it is published again.
- **Comparisons with others (4A Call 8).** The average and the middle half (the middle 50% of marks) are the whole exam's figures exactly as 4A publishes them (`exam_results.cohort`, built by `results_cohort`: every present candidate, home and centre together), the same figures the 4A result page shows. With fewer than 5 present candidates, show nothing to compare and say "Too few candidates to compare." Never the highest or lowest. A rank is within the candidate's sitting mode, as published, and always says "out of N at home" or "at the centre".
- **Families never see marking detail (4A plan lines 50 to 54).** No marker name or id and no `lead_note`, `sent_back_note`, review note or audit reason. Another family's booking or child returns "not found", the same as an invented id.
- **The usual pattern for new tables:** row-level security on and readable by admins only. Families, teachers, tutors and admins read through new definer functions built like `my_results` (`20261126000004_results_family.sql`). Every write goes through a definer function with an audit row, and a reason where an admin overrides. Family lists are capped (4A uses 500).
- **Teachers and tutors never see money or student photos** (questionnaire answers 145 and 146).
- **Emails carry no marks** (4A). They say something is ready and link to the page.
- **The look.** Staff pages keep the staff look. Family pages match "My bookings" and the 4A results pages (`apps/web/DESIGN.md`).
- **Web only,** on phones, iPads and computers. No sideways scroll at 390, 820 and 1440 pixels wide.

## Owner decisions (29 November 2026)

1. **Same scale means same subject and level.** Each child has one progress line per subject and level, for example GCSE Physics. Points are compared by grade where the exam has grade boundaries, and by percentage always. An exam without boundaries shows its percentage only, marked "different paper". Raw marks are compared only between sittings of the same paper.
2. **Feedback is "Topics to revise" plus teacher notes.** After each result the site lists the child's weakest topics on that paper. Teachers of that subject and the child's tutor can add a note whenever they like, and the family is told when one arrives.
3. **The family side as described ("looks right"):**
   - the forecast: shown after 3 graded results, as a likely range, labelled as an estimate;
   - tutors see their own students' published results and progress;
   - teachers see published results for their own subjects, with names, so they can write notes. This replaces Part 2's call, made on the owner's behalf, that teachers see no names;
   - a progress report PDF per child, downloadable at any time, with an email to parents when a series ends;
   - each point can show the cohort's average and middle half;
   - the parent dashboard as sketched below.
4. **Approach: work progress out when the page opens** (below).
5. **Who sees the marked script, besides the family: teachers, tutors and admins.** Each sees a child's published result in full, the page pictures with the ticks and notes included, within the limits of section 5. Today only the family can.

## Approaches considered

1. **Work it out when the page opens (chosen).** Progress lines, "Topics to revise" and the forecast are calculated from the published results each time the page is opened, the way 4A's family pages read published results. Nothing new has to be kept in step when results are withdrawn, re-marked or published again, and adding topics to an old exam gives its old results topics straight away. A child has tens of results, not thousands, so this is fast enough. The progress report PDF is made in the browser, as 4A's results statement is (`apps/web/src/lib/result-statement-pdf.ts`, using `pdf-lib`).
2. **Save progress when results are published.** Pages open slightly faster, but every withdrawal, re-mark and republication must update those saved rows: a second copy that can drift from what families were shown. Rejected for the drift risk.
3. **Rebuild progress overnight, and make reports in a background job.** Suits thousands of reports, but a new result would not reach a family's progress until the next morning, and it adds a job to watch. Rejected for families; it may suit the staff reports.

## The design

### 1. Two new facts about each exam: level and series

- **Level.** Each exam gets a level from a fixed list: Year 8, Year 9, GCSE, A level, Entrance. Admins set it when creating or editing an exam (teachers too, where they can edit exams today). Exams with no level yet join no progress line; they still appear as single results.
- **Existing exams.** Admins set the level of past exams once. Until then those results stay off the lines. The admin exams list shows which exams still need a level.
- **Series.** A small admin-managed list of exam series: a name (for example "Autumn 2026 mocks") and whether it is finished. Each exam may belong to one series. A series labels the points on a line and decides when "your progress report is ready" emails go out. Phase 1B extends series (academic year and so on); keep it minimal here.

### 2. Topics

- **A topic list per subject and level,** for example GCSE Physics: Forces, Electricity, Waves. Admins, and teachers of that subject, add, rename, reorder and retire topics. A retired topic stays on old questions but cannot be chosen for new ones.
- **Each question that carries marks can have one or more topics,** chosen on the exam's structure page (`/admin/exams/[id]/structure` and `/teacher/exams/[id]/structure`). A question with sub-questions gets topics on its sub-questions.
- **Topics are read as they are now; marks are read as they were published.** Tagging or retagging an exam after publication changes its topic analysis straight away. The marks themselves never change.
- **A topic's score on one result** is the marks gained on the questions tagged with it, divided by the marks available on those questions, as a percentage. A question with two topics counts towards both. An optional question the candidate did not choose counts towards neither.
- **"Topics to revise" on one result:**
  - the three topics with the lowest score on that paper;
  - only topics with at least 3 marks available on it count;
  - ties go to the topic with more marks available;
  - topics where the child scored 80% or more are never listed.

  If no topic qualifies: "No topics to revise on this paper." If the paper has no topics yet, the section is not shown.
- **Topic strengths on a progress line:** for each topic, the marks gained across every result on the line divided by the marks available, with the number of questions it is based on. Shown as strongest and weakest topics.

### 3. The progress line

- **What joins a line:** a child's published results on exams with the same subject and level, where the child's status is "present". Other statuses (absent, incomplete, withdrawn, disqualified) are listed under the line by date, with no point.
- **Each point:** the exam's date, its paper name, home or centre, the percentage, and the grade if the published result has one. If the exam had no grade boundaries, the point is marked "different paper".
- **The chart** draws percentage on its upright scale (the one measure every point has) and labels each point with its grade. Under it, one line explains: "Papers differ in difficulty. Grades allow for that; percentages do not." The summary uses grades where there are any, for example "Grade 5 → 6 → 6".
- **Raw marks** (for example 54 out of 80) are compared only between sittings of the same paper: same subject, level, paper name (ignoring case and spaces at the ends) and maximum mark.
- **Comparisons with others,** per point, as in the constraints above: the exam's average and middle half exactly as published (the same figures as its 4A result page), or "Too few candidates to compare." No new figures are worked out, so the progress page and the result page always agree. (Designer's call after the review: 4A publishes no figures per sitting mode, and adding them would change 4A's published results.)
- **Rank,** per point, exactly as published, with "out of N at home" or "at the centre".
- **The forecast:**
  - shown once a line has at least 3 points with grades, all graded on the same set of grade names (for example all 9 to 1);
  - a range from the lowest to the highest of the last three grades, for example "Likely 6 to 7", or a single grade if all three are the same;
  - no forecast if the last three points use different grade names;
  - always labelled: "An estimate from mock results, not a prediction of the real exam";
  - no AI is used.

### 4. Notes from teachers and tutors

- **Who can write.**
  - A teacher: to any child with a published result in one of the teacher's subjects, on that subject.
  - A tutor: to their own students (`tutor_students`), on any subject.
- **What a note is.** Up to 1,000 characters, to one child, on one subject and level, and optionally on one result. It is signed with the writer's first and last name and "teacher" or "tutor".
- **Changes.**
  - The writer can edit a note. Every version is kept; families see the latest, marked "edited".
  - The writer can withdraw a note, and families stop seeing it.
  - An admin can hide a note with a reason, recorded in the audit log.
- **Where families see it.** On the dashboard ("New note", for 14 days after it was written), on the subject's progress page, on the result it is about, and in the progress report.
- **The email.** When a note is written, the student and their linked parents get an email: "You have a new note from {name}, {subject} teacher", with a link and without the note itself. With email off (as on staging today), nothing is sent and the note still shows.
- **Markers stay anonymous to families.** Correctors (the marker-only role) cannot write notes. A teacher can write notes on their subjects whether or not they also marked; nothing in a note, or anywhere a family can see, says who marked a script. A note is about the child, not a record of the marking. (Designer's call after the review: in a small centre most teachers also mark, so barring markers would bar most teachers.)

### 5. What teachers, tutors and admins see

- **Tutors:** a "My students" list on `/tutor`, and for each student the same progress pages a family sees, framed as staff pages.
- **Teachers:** a "Results" page for their own subjects: each exam's published results by candidate (name, index number, total, percentage, grade, status), and each child's progress for that subject only, where they write notes.
- **Admins:** from a child's account in the admin pages, that child's progress pages and published results as the family sees them, for every subject. Admins hide notes from these pages (section 4). They do not write notes; notes come from teachers and tutors. (Designer's call.)
- **The marked script (owner decision 5).** Opening one result, each of them sees what the family sees on 4A's result page: the marks per question, the topics, and the page pictures with the ticks and notes, through a staff route alongside the family one. A teacher sees it for their own subjects, a tutor for their own students, an admin for every child.
- **Each staff opening of a marked script is recorded** in the audit log (who, which child, which result), so the owner can see who has looked. Families' own openings are not recorded. (Designer's call: the script shows a child's handwriting, and it now reaches more people.)
- **Never shown to teachers or tutors:** money, photos, other subjects (for teachers), other students (for tutors), marker names or marking notes, results that are not published.
- **The marked script shows staff what it shows families.** No marker names, lead notes, sent-back notes or review notes are added for teachers, tutors or admins on these pages. Admins still reach the marking detail through the existing marking and scripts pages, as today.
- **Registers do not change.** The Part 2 rule that teachers see no names on registers still holds there; names appear on these results pages only.

### 6. The parent dashboard and the student home

The parent dashboard replaces the parent home's body (`/parent`, today `FamilyHomeBody`). A student sees the same on `/student`, without the switch.

```
 [ Amara ]  Ben                              Download progress report
 ─────────────────────────────────────────────────────────────────────
 Next exam   GCSE Maths Paper 2 · Sat 6 Dec · at the centre
 New note    Mr Patel (Physics): "Big step up on forces…"
 ─────────────────────────────────────────────────────────────────────
 GCSE Physics   grade 5 → 6 → 6     Likely 6 to 7 (estimate)
                Topics to revise: Electricity, Waves
 GCSE Maths     62% → 71%           2 results
```

- **The switch** shows each child's first name. When two children share a first name, it adds their index number.
- **For the chosen child:** the next exam and bookings, new notes, one card per progress line (summary, forecast, topics to revise), the latest results, and "Download progress report".
- **Each card opens the subject's progress page:** the chart, every point, topic strengths, notes, and links to each result's page from 4A.
- **It keeps** what the homes have today: the index card, bookings, the "Book" link and "Delete my account".

### 7. The progress report (PDF)

- **Made in the browser** with `pdf-lib`, like the 4A statement, from the same data as the pages.
- **It covers everything:** all of the child's published results to date. There is one report per child, not one per series. (Designer's call after the review: it needs no way to choose a series or range, and a parent always gets the full picture.)
- **Contents:** a summary page (the child, the date range covered, each subject and level with its latest grade, trend and forecast, and the results from the most recently finished series marked as new), then a page per line (the chart, the points, topic strengths, the latest "Topics to revise", notes).
- **Naming the child:** as the 4A statement does today (first name and index number) until the owner answers 4A's question 11 (full name on the statement); then the same answer applies here.
- **Who:** the student and their linked parents, at any time.
- **"Your progress report is ready."**
  - When an admin marks a series finished, they can press "Tell parents".
  - Parents of every child with a published result in that series then get an email saying the progress report now includes that series, linking to the dashboard.
  - Before confirming, the admin sees how many will be emailed. The action is recorded.

### 8. Reading the data

- **Family functions,** built like `my_results`. Given a child who is the caller (`auth.uid()`), or whose family the caller belongs to (`is_family_of`), they return the progress lines, points, topic scores, notes and forecast inputs, from published versions only. Another child returns not found.
- **Staff functions,** scoped by `teacher_subjects`, `tutor_students` and `is_staff_admin()` (owner and admin), return only what section 5 allows.
- **The marked script for staff.** Today every route to a result is family-only: `my_result`, `result_script_get`, `result_picture_paths` and the `result-pictures` Edge Function. Each gets a staff path with the same scopes, returning the same published, family-safe content, and writing the audit row for each opening. Picture links stay short-lived, as for families. The family path does not change.
- **One place for the maths.** Topics, "Topics to revise", the forecast and "same paper" are worked out in one place, which both the pages and the PDF use. The builder decides where: in the database, or in `packages/shared` with the database returning the raw published figures. Either way it is tested once and reused, never written twice.

## Testing expectations

- **Database tests** for every access rule: another family's child, a teacher of another subject, a tutor of another student, a corrector, an unpublished or withdrawn result. All return nothing, or not found. The same for the staff path to the marked script and its pictures, and a test that each staff opening writes its audit row.
- **Tests of the maths:**
  - topic scores with shared and optional questions;
  - the 3-mark and 80% rules, and ties;
  - the forecast's three rules;
  - "same paper";
  - fewer than 5 candidates.
- **Browser tests:**
  - a parent with two children switches between them;
  - a teacher writes a note and the family sees it;
  - a withdrawn result leaves the line;
  - page widths 390, 820 and 1440, with no sideways scroll.
- **Test data with history.** The local and staging test data have all their exams on one date (25 November 2026), so they cannot show a line. The builder adds test data with several exams per subject and level across dates, for the local tests only.

## When it ships

Not for the 1 December 2026 opening: Phases 1A to 4A are not yet merged or deployed, and this part depends on them. Plan it as small releases in this order, each usable on its own:

1. Level and series on exams, and topics on questions (staff only).
2. The family progress pages and the parent dashboard, with "Topics to revise" and the forecast.
3. Notes from teachers and tutors, with their email.
4. What teachers, tutors and admins see, including the marked script.
5. The progress report PDF and the "report is ready" email.

## Still open with the owner (not decided here)

- 4A's open questions 8 and 9 (children told apart by first name; first name only on the statement) and 11 (full name on the statement). This design follows whatever is decided.
- The specification's own "decisions to confirm" on ranking policy and grade boundaries stay open. Boundaries stay optional (4A Call 6); without them a line shows percentages only.

## Left to the builder

- Page addresses, components, and the names and split of database functions and migrations.
- How topics are chosen on the structure page (for example a multi-select per question), as long as it works with a Pencil on an iPad and on a phone.
- How the chart is drawn: hand-drawn SVG, as in `components/home/AnalysisDemo.tsx`, with no chart package.
- The PDF layout, within the 4A statement's style.
- Email wording, in the plain style of the existing emails (`supabase/functions/_shared/email.ts`), and which existing path sends them.
- How "New" is shown on a note, within the 14 days above.

## The staff side, designed next

It will cover:

- the operations dashboard, filtered by subject, level, series, centre, sitting mode and date;
- academic reports: mark spread, question difficulty, cohort trends, differences between markers, year on year;
- scheduled and on-demand reports;
- CSV and PDF exports, controlled by permission and recorded;
- fee and refund tracking;
- the owner's monthly report by email (questionnaire answer 282).

It builds on the level, series and topics added here.
