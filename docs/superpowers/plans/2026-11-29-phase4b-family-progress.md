# Phase 4B, family side: progress, notes and the parent dashboard — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each child gets one progress line per subject and level across their published results, with "Topics to revise" after every result, a labelled forecast, notes from teachers and tutors, a parent dashboard with a switch between children, and a downloadable progress report; teachers, tutors and admins see the published results they need, including the marked script.

**Architecture:** Progress is worked out when a page opens, from published `result_versions` only. The database returns raw published figures through `security definer` functions (families through `my_*`, staff through `staff_*`, each scoped in SQL); one TypeScript module in `packages/shared` does all the maths (topics, "Topics to revise", lines, the forecast, "same paper") for the pages and the PDF alike. New facts: a level and a series on each exam, topics per subject and level tagged on questions (saved apart from the structure, so tagging works after publication), notes with every version kept. Emails reuse the script notices queue and `script-notify`.

**Tech Stack:** Supabase (Postgres 17, Edge Functions on Deno), pgTAP; Next.js 16, React 19, Vitest, Playwright; `pdf-lib` 1.17.1 (already used). No new npm, Deno or Python packages. Charts are hand-drawn SVG, as `components/home/AnalysisDemo.tsx`.

**Spec:** `docs/superpowers/specs/2026-11-29-phase4b-family-progress-design.md` (approved 29 November 2026, commit 94a9ab4). Also binding: Phase 4A's plan and rulings (`docs/superpowers/plans/2026-11-26-phase4a-results.md`, `docs/superpowers/2026-11-28-phase4a-rulings.md`), above all Calls 8, 12 and 13 and R13, R15.

**Not in this plan:** the staff side of 4B (operations dashboard, academic reports, exports, scheduled reports, the owner's monthly email); weighting papers; Phase 1B year groups and statuses; AI advice; card payment. **If the plan must be split,** each release below ships on its own, in order.

## Builder's calls in this plan

The design left these to the builder. The owner can override any of them.

| # | Call | If wrong, it costs |
|---|---|---|
| 1 | **Releases 3 and 4 swap.** Staff views (Tasks 7 and 8) come before notes (Tasks 9 and 10): a note is written from the staff view of a child's progress or result, so notes alone would have nowhere to be written. | Nothing is lost; the order is a planning choice. |
| 2 | **The maths lives in `packages/shared/src/progress-lines.ts`.** The database returns the published figures, the question tags and the option groups; pages and the PDF call the same functions. The existing demo `progress.ts` and `forecast.ts` (used by the public home page) are not touched. | Moving it into SQL is one task. |
| 3 | **Topics are tagged in their own save** (`exam_topics_save`), not in the structure save: the structure is locked once marking opens, but the design lets topics change after publication. Only questions that carry marks take topics (a question with parts gets them on its parts). Up to 5 topics per question. | One more box on the structure page. |
| 4 | **Level and series are set by a separate function** (`exam_level_series_set`) called after `save_exam`, as home rules are today. The exam form shows both; `/admin/exams/[id]` has the same box for any exam, any time. Teachers set them only on their own subjects' drafts, as they edit exams today. | One field moved into `save_exam`. |
| 5 | **One set of staff progress pages under `/staff`**, for teachers, tutors, admins and the owner. The database decides what each sees; the pages are the same. Entry points: "My students" on `/tutor`, "Results" on `/teacher`, "Progress" beside each student in the admin accounts list. | Copies per role later, if wanted. |
| 6 | **Staff pictures go through the same `result-pictures` Edge Function**, which asks `result_picture_paths` for students and parents (unchanged) and `staff_result_picture_paths` for teachers, tutors, admins and the owner. Correctors are still refused. | A second function is one copy of the handler. |
| 7 | **The forecast is text beside the chart**, in the forecast orange, not drawn on it: a grade range has no percentage. | Drawing a band is one component. |
| 8 | **A line's summary uses grades** ("Grade 5 → 6 → 6") only when each of its last three points has a grade; otherwise percentages ("62% → 71%"). | One condition. |
| 9 | **An optional question the candidate did not choose:** in each option group, the top-level questions that count are the best `choose` of them by mark (as `script_final_total` counts them), ties to the earlier question; the others count towards no topic. | One rule in one function. |
| 10 | **Sizes:** topic names 1 to 60 characters, at most 200 topics per subject and level; series names 3 to 80 characters, unique ignoring case. | Constants. |
| 11 | **Notes keep the writer's name as it was when written** (`author_name`), so a note survives the writer's account being removed. Editing a note sends no email; only a new note does. | One column; one more email. |
| 12 | **"Tell parents" emails parents only** (not the student), one email per child per series; pressing it again reaches only children not yet told. | One recipient rule. |
| 13 | **Email links go to `/account/progress`**, which sends a student to `/student` and a parent to `/parent`. | A route. |
| 14 | **`/admin/results` is added to `LIVE_ADMIN`** in `AppShell.tsx` (a 4A slip: those pages still show the "Preview — sample data" banner), with the new admin pages. | One line. |

## Global Constraints

- From the design, word for word: "Families, teachers and tutors, and admins on the pages this part adds, read only what was published: the latest published version of each result (`result_versions`), never the live `results` row, never prepared or withdrawn results. A withdrawn result drops out of the progress view until it is published again." "No other child's name, rank, marks or script, ever." "Marker names or ids, lead notes, sent-back notes, review notes, audit reasons" never reach a family. "The progress view must always match the published results the family can open." "Teachers and tutors never see money or student photos." "Emails carry no marks." "No AI is used."
- Comparisons with others are the whole exam's published figures (`exam_results.cohort`), exactly as `my_result` (latest `20261126000007`) shows them, with rank and cohort hidden under 5 present candidates (`public.result_cohort_min()`), "Too few candidates to compare." when hidden, never the highest or lowest. Rank as published, with "out of N at home" or "at the centre" (4A's `rankText`).
- Row-level security on every new table; select policy `(select public.is_staff_admin())` only. Reads through `security definer` functions with `set search_path = ''`; `revoke execute ... from public, anon`, then explicit grants; internal helpers revoked from `authenticated` and `service_role` too. Family means `public.is_family_of(p_student)`. Anything not the caller's answers `not_found`, exactly as an id that does not exist.
- Every write through a definer function, with an `audit_log` row in the same transaction (`insert into public.audit_log (actor_id, action, target_type, target_id, reason)`). Admin overrides take a reason through `public.script_resolution_reason` (3 to 300 characters, else `reason_required`).
- To change an earlier function, copy its **latest** definition (search every migration for its last `create or replace`) and say in the header comment what changed. Existing pgTAP files 064 to 070 must still pass unchanged.
- Exact values: levels Year 8, Year 9, GCSE, A level, Entrance (`year_8`, `year_9`, `gcse`, `a_level`, `entrance`); "Topics to revise" = at most 3 topics, each with at least 3 marks available on the paper, never one scored at 80% or more, lowest first, ties to more marks available; forecast after at least 3 graded points, from the last three, all on the same grade names; notes 1 to 1,000 characters after trimming; "New note" for 14 days; family and staff lists capped at 500, teacher results rows at 2,000, each with a `more` flag; page widths 390, 820 and 1440 with no sideways scroll.
- Exact words: "Level", "Series", "Not set", "Topics", "Topics to revise", "No topics to revise on this paper.", "different paper", "Papers differ in difficulty. Grades allow for that; percentages do not.", "Likely {low} to {high}" (or "Likely {grade}"), "An estimate from mock results, not a prediction of the real exam", "Too few candidates to compare.", "New note", "Write a note", "edited", "Withdraw note", "Hide note", "My students", "Progress", "Download progress report", "Tell parents", "No results yet.", "Set this exam's level first.". Email: "You have a new note from {name}, {subject} teacher" ("tutor" for a tutor).
- New migrations start at `20261129000001_*`; new pgTAP files start at `071`. Test helpers go in `supabase/tests/helpers.sql`.
- Tests run on the LOCAL stack only: `npm run db:test:local`, `npm run fn:test:local`, `npm test -w @stem/web`, `npm test -w @stem/shared`. `apps/web/.env.local` points at the LIVE project: never read it, never start `next dev` with it. `npm run db:reset` and `npm run db:push` act on LIVE: never run them. Browser specs run against the stand-in server on port 3006 (`apps/web/e2e-local.mjs`, `E2E_PORT=3006`); never stop whatever listens on port 3005.
- Never run `db:push`, `fn:deploy`, `vercel`, `fly deploy`, `supabase config push`, anything with `--linked` or `--remote`, or the Next.js upgrade. Never deploy or push. Memory on this computer is low: one suite at a time; browser specs only with at least 2 GB free, otherwise listed in the task report and the release notes as an owner gate.
- The web app never holds the service-role key. No GPL or AGPL libraries. No new paid services.
- Work on branch `phase4b-progress`, one commit per task, each message ending with the `Co-Authored-By:` line for the model that wrote it.
- Copy: UK English, short plain sentences. Staff pages keep the staff look (`AppShell`, `apps/web/DESIGN.md`); family pages match "My bookings" and the 4A results pages. DESIGN.md rules hold: "One Blue Rule", "Forecast Is Orange Rule", "Emblem Code Rule", "Numbers Line Up Rule".

## Review Focus

1. A Maths teacher opens a child's Physics line, result, script or pictures by id; a tutor opens a child who is not theirs; a corrector, student or parent calls a `staff_*` function: `not_found` every time, with nothing extra in the answer. Tests: Task 7 `teacher_sees_own_subjects_only`, `correctors_students_parents_get_nothing`; Task 8 browser `physics_result_is_not_found_for_a_maths_teacher`.
2. A result is withdrawn, corrected and published again, or re-marked: the line shows exactly the latest published version, with the same figures as its result page, and nothing while withdrawn. Tests: Task 5 `published_only`, `progress_matches_my_result`, `latest_published_version_wins`; Task 6 browser `withdrawn_result_leaves_the_line`.
3. A paper is tagged after publication, a question has two topics, an optional question was not chosen, or a paper has no topics: scores and "Topics to revise" follow the rules, and an untagged paper shows no section. Tests: Task 4 `optional_question_not_chosen_counts_for_nothing`, `question_with_two_topics_counts_for_both`, `no_topics_means_no_section`; Task 5 `topics_read_as_they_are_now`.
4. A parent has two children with the same first name, one child, or a child with no results; a student has no results: the switch tells them apart, and empty states say "No results yet.". Tests: Task 6 `child_labels_add_index_when_first_names_match`, browser `parent_switches_between_children`.
5. A note holds HTML, an emoji or a name with "Ł", or is 1,001 characters; the email never carries the note; the PDF survives the name. Tests: Task 9 `body_is_1_to_1000_characters`, Deno `note_written_email_carries_no_note_text`; Task 10 browser `note_renders_as_text`; Task 12 `report_survives_non_latin_names`.

## File map

| Area | Files |
|---|---|
| Level and series | `supabase/migrations/20261129000001_levels_series.sql`, `supabase/tests/071_levels_series.test.sql` |
| Topics | `..002_topics.sql`, `072_topics.test.sql` |
| Staff pages for release 1 | `apps/web/src/app/admin/series/{page.tsx,actions.ts}`, `apps/web/src/app/{admin,teacher}/topics/{page.tsx,actions.ts}`, `apps/web/src/components/progress/{SeriesManager,TopicsManager,TopicTagger,LevelSeriesFields}.tsx`, `apps/web/src/lib/{levels-series,topics}.ts` (+ tests); modified: `components/exams/ExamForm.tsx`, `lib/exam-form.ts`, `lib/exam-rpc.ts`, `app/admin/exams/{page.tsx,[id]/page.tsx,[id]/actions.ts,[id]/structure/page.tsx}`, `app/teacher/exams/{actions.ts,[id]/structure/page.tsx}`, `components/AppShell.tsx` |
| The maths | `packages/shared/src/{levels,progress-lines}.ts` (+ tests), `packages/shared/src/index.ts` |
| What families read | `..003_progress_family.sql`, `073_progress_family.test.sql`, `supabase/tests/helpers.sql` |
| Family pages | `apps/web/src/app/account/progress/{page.tsx,[studentId]/[subjectId]/[level]/page.tsx}`, `apps/web/src/lib/{progress-data,progress-chart}.ts` (+ tests), `apps/web/src/components/progress/{ChildSwitch,ProgressCards,ProgressLineView,ProgressChart,TopicsToRevise,TopicStrengths}.tsx`, `apps/web/e2e/{progress.ts,progress-family.spec.ts}`; modified: `components/family/FamilyHomeBody.tsx`, `app/parent/page.tsx`, `app/account/results/[bookingId]/page.tsx`, `components/results/ResultDetail.tsx`, `proxy.ts` |
| What staff read | `..004_progress_staff.sql`, `074_progress_staff.test.sql`, `supabase/functions/result-pictures/{handler.ts,index.test.ts}` |
| Staff pages | `apps/web/src/app/staff/{layout.tsx,students/[studentId]/page.tsx,students/[studentId]/[subjectId]/[level]/page.tsx,results/[bookingId]/page.tsx}`, `apps/web/src/app/teacher/results/{page.tsx,[examId]/page.tsx}`, `apps/web/src/lib/staff-progress.ts` (+ test), `apps/web/e2e/progress-staff.spec.ts`; modified: `app/tutor/page.tsx`, `lib/staff-homes.ts`, `components/accounts/AccountsTable.tsx`, `components/AppShell.tsx`, `proxy.ts`, `components/results/ResultDetail.tsx` |
| Notes | `..005_notes.sql`, `075_notes.test.sql`, `supabase/functions/_shared/email.ts`, `supabase/functions/script-notify/{handler.ts,index.test.ts}` |
| Notes pages | `apps/web/src/app/staff/notes-actions.ts`, `apps/web/src/lib/notes.ts` (+ test), `apps/web/src/components/progress/{NotesList,NoteComposer}.tsx`; modified: the staff and family progress and result pages, `app/staff-actions-gate.test.ts`, both progress specs |
| Report ready | `..006_report_ready.sql`, `076_report_ready.test.sql`, `_shared/email.ts`, `script-notify/{handler.ts,index.test.ts}` |
| Report PDF | `apps/web/src/lib/progress-report-pdf.ts` (+ test), `apps/web/src/components/progress/ReportButton.tsx`; modified: `FamilyHomeBody.tsx`, `app/admin/series/{page.tsx,actions.ts}`, `SeriesManager.tsx` |
| Close-out | `docs/superpowers/<date written>-phase4b-release-notes.md`, `packages/shared/src/{errors.ts,database.types.ts}` (each task updates these as it goes) |

---

## Release 1: level, series and topics (staff only)

### Task 1: Level and series on exams

**Files:**
- Create: `supabase/migrations/20261129000001_levels_series.sql`, `supabase/tests/071_levels_series.test.sql`
- Modify: `packages/shared/src/errors.ts`, `packages/shared/src/database.types.ts`

**Interfaces:**
- Consumes: `exams` (`subject_id`, `status`), `teacher_subjects`, `public.is_staff_admin()`, `public.my_role()`.
- Produces:
  - `public.exam_level` enum (`year_8`, `year_9`, `gcse`, `a_level`, `entrance`).
  - `exam_series(id uuid primary key default gen_random_uuid(), name text not null check (char_length(btrim(name)) between 3 and 80), finished_at timestamptz, finished_by uuid, created_by uuid, created_at timestamptz not null, updated_at timestamptz not null)`, unique index on `lower(btrim(name))`; admin-only select.
  - `exams.level public.exam_level` (null), `exams.series_id uuid references exam_series on delete restrict` (null).
  - `public.exam_series_list() returns jsonb` (owner, admin, teacher) = `{ok, series:[{id, name, finished_at, exams}], more}`, newest first, capped at 500.
  - `public.exam_series_save(p_id uuid, p_name text) returns jsonb` (admins) = `{ok, id}`; `p_id` null creates. `invalid_input` for a bad name, `conflict` for a duplicate. Audit `exam_series_saved`.
  - `public.exam_series_finish(p_id uuid, p_finished boolean) returns jsonb` (admins): sets or clears `finished_at`. Audit `exam_series_finished` or `exam_series_reopened`.
  - `public.exam_level_series_set(p_exam uuid, p_level text, p_series uuid) returns jsonb` = `{ok}`: admins on any exam at any time; a teacher only on a draft of a subject in their `teacher_subjects` (else `forbidden`); null clears; an unknown level is `invalid_input`, an unknown series `not_found`. Audit `exam_level_series_set`.
  - Messages (`seriesMessageFor`): `invalid_input` "Give the series a name of 3 to 80 characters.", `conflict` "A series with this name already exists."

- [ ] **Step 1: Failing pgTAP** (`071`): `new_columns_and_admin_only_series` (a student, a parent, a teacher and a corrector read no `exam_series` row directly); `series_names_checked_and_unique` (2 and 81 characters refused; "Autumn 2026 mocks" then " autumn 2026 MOCKS " → `conflict`); `teacher_sets_level_on_own_draft_only` (own draft → ok; own published exam → `forbidden`; another subject's draft → `forbidden`); `admin_sets_level_on_any_exam_any_time` (an exam with published results, from `tests.results_exam` prepared and published as 067 does); `unknown_level_and_series_refused`; `series_finish_and_reopen_audited`; `admins_only_for_series_writes` (teacher, tutor, corrector, student, parent → `forbidden`).
- [ ] **Step 2: Run** `npm run db:test:local`. Expected: 071 fails.
- [ ] **Step 3: Migration 001 and the messages.** Run tests. Expected: PASS (064 to 070 too). Regenerate the database types.
- [ ] **Step 4: Commit** `feat(progress): level and series on exams`.

### Task 2: Topics, and tagging questions with them

**Files:**
- Create: `supabase/migrations/20261129000002_topics.sql`, `supabase/tests/072_topics.test.sql`
- Modify: `packages/shared/src/errors.ts`, `packages/shared/src/database.types.ts`

**Interfaces:**
- Consumes: Task 1; `exam_questions` (`max_mark` null on a question with parts); `public.attendance_can_manage(p_actor, p_subject)` (an active owner or admin, or a teacher of the subject); `public.structure_can_edit(p_user, p_exam)`.
- Produces:
  - `topics(id uuid primary key default gen_random_uuid(), subject_id bigint not null references subjects, level public.exam_level not null, name text not null check (char_length(btrim(name)) between 1 and 60), position int not null, retired_at timestamptz, created_by uuid, created_at, updated_at)`, unique on `(subject_id, level, lower(btrim(name)))`; admin-only select.
  - `question_topics(question_id uuid references exam_questions on delete cascade, topic_id uuid references topics on delete restrict, set_by uuid, set_at timestamptz not null, primary key (question_id, topic_id))`; admin-only select.
  - `public.topics_list(p_subject bigint, p_level text) returns jsonb` (`attendance_can_manage`) = `{ok, topics:[{id, name, position, retired, questions}]}` in position order (`questions` = how many questions carry it).
  - `public.topic_save(p_id uuid, p_subject bigint, p_level text, p_name text) returns jsonb` = `{ok, id}`; `p_id` null adds at the end; `conflict` on a duplicate name; `too_many` past 200 per subject and level. Audit `topic_saved`.
  - `public.topics_reorder(p_subject bigint, p_level text, p_ids uuid[]) returns jsonb`: `p_ids` must be exactly that list's ids (`invalid_input`). Audit `topics_reordered`.
  - `public.topic_retire(p_id uuid, p_retired boolean) returns jsonb`. Audit `topic_retired` or `topic_restored`.
  - `public.exam_topics_get(p_exam uuid) returns jsonb` (`structure_can_edit`) = `{ok, subject_id, level, topics:[{id, name, retired}], questions:[{question_id, label, max_mark, topic_ids}]}`: only questions that carry marks, in paper order, `label` as the marking screen shows it (for example "2(a)"); `level_required` when the exam has no level.
  - `public.exam_topics_save(p_exam uuid, p_tags jsonb) returns jsonb` = `{ok, tagged}`: `p_tags` = `[{question_id, topic_ids}]`; only the listed questions change; each must be a question of this exam that carries marks (`invalid_input`), with at most 5 topics, each of the exam's subject and level (`invalid_input`); a retired topic is refused (`retired_topic`) unless the question already has it. Allowed at any time, before or after marking opens, approval or publication. Audit `exam_topics_saved`.
  - Messages (`topicsMessageFor`): `conflict` "This subject and level already has a topic with that name.", `too_many` "A subject and level can have at most 200 topics.", `level_required` "Set this exam's level first.", `retired_topic` "A retired topic can't be added to a question."

- [ ] **Step 1: Failing pgTAP** (`072`): `topics_belong_to_a_subject_and_level` (the same name in GCSE and A level is fine; twice in GCSE → `conflict`); `teacher_of_the_subject_edits_topics` (teacher of another subject, tutor, corrector, student, parent → `forbidden`); `reorder_needs_the_whole_list`; `retired_topic_stays_but_cannot_be_added`; `only_questions_with_marks_take_topics` (on `tests.results_exam`'s paper: Q2 refused, Q2(a) accepted); `topics_must_match_the_exams_subject_and_level`; `five_topics_at_most`; `level_required_before_tagging`; `tagging_allowed_after_publication` (prepare and publish, then tag → ok); `tags_survive_a_structure_save` (save the same structure with its ids → tags kept; before marking opens, a question removed by a structure save loses its tags).
- [ ] **Step 2: Run** `npm run db:test:local`. Expected: 072 fails.
- [ ] **Step 3: Migration 002 and the messages.** Run tests. Expected: PASS. Regenerate the database types.
- [ ] **Step 4: Commit** `feat(progress): topics per subject and level, tagged on questions`.

### Task 3: Staff pages for level, series and topics

**Files:**
- Create: `apps/web/src/app/admin/series/{page.tsx,actions.ts}`, `apps/web/src/app/admin/topics/{page.tsx,actions.ts}`, `apps/web/src/app/teacher/topics/{page.tsx,actions.ts}`, `apps/web/src/components/progress/{SeriesManager,TopicsManager,TopicTagger,LevelSeriesFields}.tsx`, `apps/web/src/lib/levels-series.ts` (+ test), `apps/web/src/lib/topics.ts` (+ test), `packages/shared/src/levels.ts` (+ test)
- Modify: `apps/web/src/components/exams/ExamForm.tsx`, `apps/web/src/lib/exam-form.ts`, `apps/web/src/lib/exam-rpc.ts`, `apps/web/src/app/admin/exams/{page.tsx,[id]/page.tsx,[id]/actions.ts,[id]/structure/page.tsx}`, `apps/web/src/app/teacher/exams/{actions.ts,[id]/structure/page.tsx}`, `apps/web/src/components/AppShell.tsx`, `apps/web/src/app/staff-actions-gate.test.ts`, `packages/shared/src/index.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2 functions and messages; `saveExamAction`, `saveTeacherExamAction`, `callSaveExam`/`saveHomeRules` in `lib/exam-rpc.ts`; `requireStaff`.
- Produces:
  - `packages/shared/src/levels.ts`: `EXAM_LEVELS: readonly {value: ExamLevel; label: string}[]` in the order Year 8, Year 9, GCSE, A level, Entrance; `type ExamLevel`; `levelLabel(v: ExamLevel): string`; `isExamLevel(v: unknown): v is ExamLevel`.
  - `lib/exam-rpc.ts`: `saveLevelSeries(supabase, examId, level: ExamLevel | null, seriesId: string | null)` calling `exam_level_series_set`, run after `save_exam` as `saveHomeRules` is.
  - `lib/levels-series.ts`: `parseSeriesList(raw)`; `lib/topics.ts`: `parseTopicsList(raw)`, `parseExamTopics(raw)`, `tagsPayload(draft): {question_id: string; topic_ids: string[]}[]` (only changed questions).

- [ ] **Step 1: Failing Vitest:** `levels_in_order_with_labels`, `parse_series_and_topics_reject_unexpected_shapes`, `tags_payload_sends_only_changed_questions`, `exam_form_reads_level_and_series` (`parseExamForm` keeps `level` and `series`, "" → null). Add the new server actions to `staff-actions-gate.test.ts` (series: admins only; topics: admins and teachers; tags: as the structure page).
- [ ] **Step 2: Run** `npm test -w @stem/web` and `npm test -w @stem/shared`. Expected: fail.
- [ ] **Step 3: Pages.**
  - The exam form gains "Level" and "Series" selects ("Not set" first), saved by `saveLevelSeries` after the exam. `/admin/exams/[id]` gets the same two fields in their own box, for any exam. The `/admin/exams` list shows "No level" beside each exam without one, and a line "{n} exams with published results have no level yet." when any do.
  - `/admin/series`: add and rename a series, "Finished" / "Reopen".
  - `/admin/topics` and `/teacher/topics` (the teacher's subjects only): choose subject and level, add, rename, move up and down, retire and restore topics.
  - Both structure pages get a "Topics" box under the editor: each question that carries marks, with its topics as toggle chips (large enough for a Pencil on an iPad and a thumb on a phone), and "Save topics". Without a level: "Set this exam's level first." with a link to the exam.
  - Menus: admin "Series" and "Topics"; teacher "Topics". Add `/admin/series`, `/admin/topics` and the missing `/admin/results` to `LIVE_ADMIN`.
  - Run tests, `npx tsc --noEmit -p apps/web`, `npm run lint -w @stem/web`. Expected: PASS.
- [ ] **Step 4: Commit** `feat(progress): staff pages for exam level, series and topics`.

## Release 2: family progress pages and the parent dashboard

### Task 4: The maths, in one place

**Files:**
- Create: `packages/shared/src/progress-lines.ts`, `packages/shared/src/progress-lines.test.ts`
- Modify: `packages/shared/src/index.ts`

**Interfaces:**
- Consumes: `ExamLevel` from Task 3's `levels.ts`. Nothing from the database: plain types, filled by Task 6's parser.
- Produces:
  - Types: `ProgressQuestion = {questionId; parentId: string | null; position: number; maxMark: number | null; optionGroupId: string | null; mark: number | null; notAttempted: boolean; topicIds: string[]}`; `ProgressPoint = {bookingId; examId; examTitle; paper; subjectId: number; subject; level: ExamLevel | null; seriesId: string | null; startsAt: string; sitting: "centre" | "home"; status; total: number | null; maxTotal: number; percentage: number | null; grade: string | null; grades: string[] | null; rank: number | null; rankCohort: number | null; cohort: {present; average; lowerQuartile; upperQuartile} | null; publishedAt: string; version: number; remarked: boolean; questions: ProgressQuestion[]}`; `Topic = {id; name; subjectId: number; level: ExamLevel; position: number; retired: boolean}`; `OptionGroup = {id; choose: number}`; `TopicScore = {topicId; name; gained: number; available: number; questions: number; percent: number}`; `ProgressLine = {subjectId; subject; level: ExamLevel; points: ProgressPoint[]; others: ProgressPoint[]}`.
  - `countedQuestions(questions, optionGroups): Set<string>` — the leaf questions that count (Call 9).
  - `topicScores(questions: ProgressQuestion[], topics, optionGroups): TopicScore[]` — per the design §2; a "No response" counts as 0 gained; a question with two topics counts for both; percent to one decimal place, half up.
  - `topicsToRevise(scores): TopicScore[]` — Global Constraints rule; ties after marks available go by topic position.
  - `lineStrengths(line, topics, optionGroups): {strongest: TopicScore[]; weakest: TopicScore[]}` — summed across the line's points, 3 of each, a topic in one list only.
  - `buildLines(points): {lines: ProgressLine[]; singles: ProgressPoint[]}` — present points of the same subject and level, oldest first (by `startsAt`, then `bookingId`); other statuses into `others`; `level` null into `singles`.
  - `samePaper(a, b): boolean` — same subject, level, paper (trimmed, ignoring case) and `maxTotal`.
  - `isDifferentPaper(p): boolean` — `grades` is null.
  - `forecast(line): {low: string; high: string; text: string} | null` — the design's three rules; "U" ranks below the lowest grade; `text` is "Likely 6 to 7" or "Likely 6".
  - `lineSummary(line): string` — Call 8.
  - Constants: `FORECAST_LABEL`, `CHART_NOTE`, `DIFFERENT_PAPER`, `NO_TOPICS_TO_REVISE`, `REVISE_MIN_AVAILABLE = 3`, `REVISE_MAX_PERCENT = 80`, `REVISE_COUNT = 3`, `FORECAST_POINTS = 3`, with the exact words from the Global Constraints.

- [ ] **Step 1: Failing Vitest** (`progress-lines.test.ts`): `topic_score_is_marks_over_available`; `question_with_two_topics_counts_for_both`; `optional_question_not_chosen_counts_for_nothing` ("Answer 2 of 3" with marks 5, 0 and 4 → the 0 question counts for nothing; with all three answered 5, 4, 4 → the later 4 counts for nothing); `no_response_counts_as_zero`; `revise_needs_3_marks_and_under_80_percent` (a 2-mark topic at 0% and a topic at 80.0% never listed; 79.9% listed); `revise_ties_go_to_more_marks_available`; `revise_lists_three_at_most`; `no_topics_means_no_section` (no tags → `topicScores` is empty, so the page hides the section; tags but none qualify → `topicsToRevise` is empty, so "No topics to revise on this paper."); `lines_group_by_subject_and_level_oldest_first`; `absent_and_other_statuses_go_under_the_line`; `no_level_means_a_single_result`; `same_paper_ignores_case_and_end_spaces`; `different_paper_when_no_boundaries`; `forecast_needs_three_graded_points` (2 → null); `forecast_is_lowest_to_highest_of_the_last_three` (5, 6, 6, 7 → "Likely 6 to 7"; 6, 6, 6 → "Likely 6"; with U); `no_forecast_when_grade_names_differ` (9–1 then A*–U); `summary_uses_grades_only_when_all_three_have_them`.
- [ ] **Step 2: Run** `npm test -w @stem/shared`. Expected: fail.
- [ ] **Step 3: Implement** `progress-lines.ts` and export it from `index.ts`. Run tests and `npx tsc --noEmit -p packages/shared`. Expected: PASS.
- [ ] **Step 4: Commit** `feat(progress): topics, lines and the forecast, worked out in one shared module`.

### Task 5: What families read

**Files:**
- Create: `supabase/migrations/20261129000003_progress_family.sql`, `supabase/tests/073_progress_family.test.sql`
- Modify: `supabase/tests/helpers.sql`, `packages/shared/src/database.types.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2; `results`, `exam_results` (`state`, `cohort`), `result_versions.snapshot` (`sitting, status, total, max_total, percentage, grade, rank, rank_cohort, question_marks, remarked`), `grade_boundaries`, `exam_option_groups.choose`, `public.is_family_of`, `public.result_cohort_min()`, and `my_result` (latest `20261126000007`) for how rank and cohort are hidden.
- Produces:
  - Internal `public.progress_points(p_student uuid, p_booking uuid default null) returns jsonb` (no access check; revoked from every client role) = `{points, option_groups, topics, series, more}`. Points: only results whose exam's state is `published`, from the latest `result_versions` row; shape `{booking_id, exam_id, exam_title, paper, subject_id, subject, level, series_id, starts_at, sitting, status, total, max_total, percentage, grade, grades, rank, rank_cohort, cohort:{present, average, lower_quartile, upper_quartile}|null, published_at, version, remarked, questions:[{question_id, parent_id, position, max_mark, option_group_id, mark, not_attempted, topic_ids}]}`; `grades` = the exam's boundary labels top first, or null; rank, `rank_cohort` and `cohort` hidden exactly as `my_result` hides them; for a status other than present, every mark field and `questions` are empty. `option_groups` = `[{id, choose}]` of those exams; `topics` = `[{id, name, subject_id, level, position, retired}]` for the subjects and levels present; `series` = `[{id, name, finished_at}]`. Points oldest first, capped at 500.
  - `public.my_children() returns jsonb` (students and parents) = `{ok, children:[{student_id, first_name, index_number}]}`: a student gets themself; a parent their linked children, by first name then index number.
  - `public.my_progress(p_student uuid) returns jsonb` = `{ok, student:{student_id, first_name, index_number}, points, option_groups, topics, series, more}`; `not_found` unless `is_family_of(p_student)`.
  - `public.my_result_extras(p_booking uuid) returns jsonb` = `{ok, questions, option_groups, topics}` for one published, present result of the caller's family; `not_found` exactly when `my_result` would say it.
  - Test helper `tests.progress_history(p_student uuid, p_count int, p_subject bigint default 1, p_level text default 'gcse', p_totals numeric[] default null) returns uuid[]`: `p_count` exams of that subject and level, one month apart ending last month, each with `p_student` as one present candidate among at least 5, prepared and published; returns their booking ids, oldest first. Built on `tests.results_exam`.

- [ ] **Step 1: Failing pgTAP** (`073`): `family_reads_only_own_children` (student A, A's parent, B's parent, an unlinked parent, a suspended parent, a teacher, a tutor, a corrector: only A and A's parent get A's progress and extras); `published_only` (prepared and scheduled → no point; withdrawn → no point; published again → back); `progress_matches_my_result` (for every point: total, percentage, grade, rank, `rank_cohort` and cohort equal `my_result`'s for the same booking, including a cohort under 5 with nulls); `latest_published_version_wins` (a status correction published again → the point shows the new version); `other_statuses_carry_no_marks`; `topics_read_as_they_are_now` (retag after publication → the new tags); `no_marker_or_note_anywhere` (no key or value naming a marker, `lead_note`, `sent_back_note` or a review in `my_progress`); `answers_carry_no_other_candidate` (no other booking id, name or index number); `my_children_for_student_and_parent`; a timing guard (`analyze` first; a child with 60 results): `my_progress` ≤ 1 s.
- [ ] **Step 2: Run** `npm run db:test:local`. Expected: 073 fails.
- [ ] **Step 3: Migration 003 and the helper.** Run tests. Expected: PASS (067 unchanged). Regenerate the database types.
- [ ] **Step 4: Commit** `feat(progress): what families read: their children and each child's published progress`.

### Task 6: Family progress pages and the parent dashboard

**Files:**
- Create: `apps/web/src/app/account/progress/page.tsx`, `apps/web/src/app/account/progress/[studentId]/[subjectId]/[level]/page.tsx`, `apps/web/src/lib/progress-data.ts` (+ test), `apps/web/src/lib/progress-chart.ts` (+ test), `apps/web/src/components/progress/{ChildSwitch,ProgressCards,ProgressLineView,ProgressChart,TopicsToRevise,TopicStrengths}.tsx`, `apps/web/e2e/progress.ts`, `apps/web/e2e/progress-family.spec.ts`
- Modify: `apps/web/src/components/family/FamilyHomeBody.tsx`, `apps/web/src/app/parent/page.tsx`, `apps/web/src/app/account/results/[bookingId]/page.tsx`, `apps/web/src/components/results/ResultDetail.tsx`, `apps/web/src/proxy.ts`

**Interfaces:**
- Consumes: Task 4 module; Task 5 functions; `FamilyHomeBody`, `FamilyResults`, `rankText`, `formatLondon`; `noSidewaysScroll` (`e2e/scripts.ts`), `createAccount`/`signInUI` (`e2e/admin.ts`), and whatever `results-family.spec.ts` uses to publish results (move it into `e2e/progress.ts` if it is inline there).
- Produces:
  - `lib/progress-data.ts`: `parseChildren(raw): Child[] | null` (`Child = {studentId, firstName, indexNumber}`); `parseProgress(raw): {ok: true; data: ProgressData} | {ok: false; code: string}` where `ProgressData = {student: Child; points: ProgressPoint[]; optionGroups; topics; series: {id, name, finishedAt}[]; more: boolean}` (Task 10 adds `notes`); `parseResultExtras(raw)`; `childLabels(children): Map<string, string>` (first name, plus " ({index number})" when two share it); `progressHref(base, studentId, subjectId, level)`.
  - `lib/progress-chart.ts`: `chartGeometry(points, width, height): {dots: {x, y, label, differentPaper}[]; cohort: {x, y}[]; yTicks: number[]}` — percentage on the upright scale from 0 to 100; `label` is the grade, else the percentage.
  - Components (server unless stated): `ChildSwitch({children, current})` (links with `?child=`), `ProgressCards({data, hrefBase})` (one card per line: subject and level, `lineSummary`, the forecast text with "(estimate)", "Topics to revise" from the latest point), `ProgressLineView({data, line, resultHref})` (the chart, `CHART_NOTE`, every point with paper, series, date, home or centre, percentage, grade or "different paper", raw marks only beside a point on the same paper as another, cohort average and middle half or "Too few candidates to compare.", rank via `rankText`, a link to its result; the forecast with `FORECAST_LABEL`; `TopicStrengths`; the others list), `ProgressChart({points})` (hand SVG with `role="img"` and an `aria-label` sentence; DESIGN.md styles), `TopicsToRevise({scores})`.
  - Routes: `/account/progress` redirects a student to `/student` and a parent to `/parent`; `/account/progress/[studentId]/[subjectId]/[level]` takes the level as its enum value (e.g. `gcse`). `/account/progress` and everything under it is open to active students and parents in `proxy.ts`, as `/account/results/*` is.

- [ ] **Step 1: Failing tests.** Vitest: `parse_progress_rejects_unexpected_shapes`, `child_labels_add_index_when_first_names_match`, `chart_scale_runs_0_to_100`, `chart_labels_grade_or_percentage_and_flags_different_paper`. Browser spec `progress-family.spec.ts` (stand-in on 3006; 1440, 820 and 390 px, no sideways scroll at any; history from `e2e/progress.ts`: one child with 4 GCSE Physics results graded 5, 6, 6, 7 and topics tagged, and 2 GCSE Maths results without boundaries; a second child with one result): `parent_switches_between_children` (each card, then the other child's); the Physics card reads "Grade 6 → 6 → 7" and "Likely 6 to 7"; the line page shows the chart, every point, `CHART_NOTE`, `FORECAST_LABEL` and topic strengths; the Maths points say "different paper"; a result page shows "Topics to revise"; `withdrawn_result_leaves_the_line` (an admin withdraws one result → its point is gone, and it is back once published again); a student sees their own dashboard with no switch; another family's child's line URL → not found; no response on these pages names a marker or a note.
- [ ] **Step 2: Run** `npm test -w @stem/web`. Expected: fail.
- [ ] **Step 3: Pages.** The parent home reads `my_children`, picks `?child=` or the first child, and shows `ChildSwitch` (when there are two or more), then for the chosen child: the next exam and bookings (as today), the progress cards, the latest results (as today) and the rest of today's home (index card for a student, "Book an exam", "Delete my account"). The student home is the same for themself, without the switch. With no published results: "No results yet." The result page adds "Topics to revise" from `my_result_extras` (hidden when the paper has no topics). Run tests, `tsc`, lint; then the browser spec if at least 2 GB is free. Expected: PASS.
- [ ] **Step 4: Commit** `feat(progress): family progress pages, topics to revise and the parent dashboard`.

## Release 3: what teachers, tutors and admins see, including the marked script

### Task 7: What staff read, and staff pictures

**Files:**
- Create: `supabase/migrations/20261129000004_progress_staff.sql`, `supabase/tests/074_progress_staff.test.sql`
- Modify: `supabase/functions/result-pictures/{handler.ts,index.test.ts}`, `packages/shared/src/database.types.ts`

**Interfaces:**
- Consumes: Task 5's `progress_points`; `my_result` (latest `20261126000007`), `result_script_get` (latest `20261126000009`), `result_picture_paths` (latest `20261126000004`); `teacher_subjects`, `tutor_students`, `public.is_staff_admin()`; the `result-pictures` handler's `Deps` and `ROLES`.
- Produces:
  - Internal splits, behaviour unchanged for families: `public.result_view(p_booking uuid) returns jsonb` (the answer `my_result` gives for a published result, from the latest `result_versions` row, without the access check and without `remark`); `my_result` keeps its check and its "being checked" answer, and calls `result_view` for a published result, adding `remark`. `public.result_script_view(p_booking uuid) returns jsonb` from `result_script_get`; `public.result_picture_paths_of(p_booking uuid, p_pages uuid[])` from `result_picture_paths`. The family functions keep their names, grants and answers.
  - Internal `public.staff_can_see(p_student uuid, p_subject bigint) returns boolean`: the caller is active and is an owner or admin; or a tutor with `tutor_students(caller, p_student)`; or a teacher with `teacher_subjects(caller, p_subject)` when `p_student` has a published result on an exam of that subject. Never a corrector, student or parent.
  - `public.staff_progress(p_student uuid) returns jsonb` = `my_progress`'s shape plus `viewer:{role, can_write_notes}` (Task 9 fills `can_write_notes`; false until then), with only the points `staff_can_see` allows; `not_found` when the caller may see no point and is not an admin or the child's tutor.
  - `public.staff_result(p_booking uuid) returns jsonb` = `result_view` plus `student_id`, `last_name`; `public.staff_result_extras(p_booking uuid)`; `public.staff_result_script_get(p_booking uuid)` = `result_script_view`, writing one `audit_log` row per call (`action 'result_script_viewed'`, `target_type 'booking'`, `target_id` the booking, no reason); `public.staff_result_picture_paths(p_booking uuid, p_pages uuid[]) returns table (page_id uuid, path text)`. Each answers `not_found` unless the result is published and `staff_can_see` allows it; the script and paths also follow 4A R15 (present, checked, every piece finally marked).
  - `public.tutor_students_list() returns jsonb` (tutors) = `{ok, students:[{student_id, first_name, last_name, index_number, results}], more}` (`results` = published results), capped at 500.
  - `public.teacher_results_exams() returns jsonb` (teachers: their subjects; owner and admin: all) = `{ok, exams:[{exam_id, title, subject, level, starts_at, published_at, candidates}], more}`, published exams only, newest first, capped at 500.
  - `public.teacher_results(p_exam uuid) returns jsonb` = `{ok, exam:{exam_id, title, subject, level, starts_at}, rows:[{booking_id, student_id, first_name, last_name, index_number, sitting, status, total, max_total, percentage, grade}], more}` from published versions, capped at 2,000; `not_found` for another subject's or an unpublished exam.
  - `result-pictures`: `ROLES` = `["student", "parent", "teacher", "tutor", "admin", "owner"]`; students and parents ask `result_picture_paths` (unchanged); the other roles ask `staff_result_picture_paths`. Everything else as today.

- [ ] **Step 1: Failing tests.** pgTAP (`074`): `teacher_sees_own_subjects_only` (a Maths teacher: the Maths points and result yes; the child's Physics points absent; the Physics result, extras, script and paths `not_found`); `teacher_needs_a_published_result_in_the_subject`; `tutor_sees_own_students_in_every_subject`; `admin_and_owner_see_every_child`; `correctors_students_parents_get_nothing` (every `staff_*` function → `not_found` or `forbidden`); `staff_see_what_families_see` (`staff_result` equals `my_result` without `remark`, plus `student_id` and `last_name`; `staff_result_script_get` equals `result_script_get`); `staff_answers_carry_no_money_or_marking_detail` (no `fee_pence`, `remark`, photo path, marker id or name, `lead_note`, `sent_back_note` anywhere); `each_staff_script_opening_is_audited` (two calls → two rows by that actor; a family's `result_script_get` → none); `unpublished_and_withdrawn_are_not_found_for_staff`; `teacher_results_names_for_own_subjects`. Deno (`result-pictures/index.test.ts`): keep `signs_only_what_sql_allows` and `links_last_120_seconds`; replace `refuses_staff_roles_and_bad_bodies` with `refuses_correctors_and_bad_bodies` and `staff_roles_ask_the_staff_paths` (a teacher's call reaches `staff_result_picture_paths`, a parent's `result_picture_paths`).
- [ ] **Step 2: Run** `npm run db:test:local` and `npm run fn:test:local`. Expected: fail.
- [ ] **Step 3: Migration 004 and the function change.** Run tests. Expected: PASS, with 067, 068 and 069 unchanged. Regenerate the database types.
- [ ] **Step 4: Commit** `feat(progress): what teachers, tutors and admins read, with each script opening recorded`.

### Task 8: Staff pages

**Files:**
- Create: `apps/web/src/app/staff/layout.tsx`, `apps/web/src/app/staff/students/[studentId]/page.tsx`, `apps/web/src/app/staff/students/[studentId]/[subjectId]/[level]/page.tsx`, `apps/web/src/app/staff/results/[bookingId]/page.tsx`, `apps/web/src/app/teacher/results/{page.tsx,[examId]/page.tsx}`, `apps/web/src/lib/staff-progress.ts` (+ test), `apps/web/e2e/progress-staff.spec.ts`
- Modify: `apps/web/src/app/tutor/page.tsx`, `apps/web/src/lib/staff-homes.ts`, `apps/web/src/components/accounts/AccountsTable.tsx`, `apps/web/src/components/AppShell.tsx`, `apps/web/src/proxy.ts`, `apps/web/src/components/results/ResultDetail.tsx`

**Interfaces:**
- Consumes: Task 7 functions; Task 6's `parseProgress`, `ProgressCards`, `ProgressLineView`, `ResultScript`; `fetchResultPictures` (unchanged: the Edge Function picks the staff path); `StaffLayout`, `requireStaff`.
- Produces:
  - `lib/staff-progress.ts`: `parseStaffProgress(raw)` (`ProgressData` plus `viewer`), `parseStaffResult(raw)`, `parseTutorStudents(raw)`, `parseTeacherExams(raw)`, `parseTeacherResults(raw)`.
  - `ResultDetail` gains `viewer: "family" | "staff"` (default "family"); staff hide `StatementButton` and `RemarkBox` and see the child's full name.
  - Routes: `/staff/*` for active owner, admin, teacher and tutor (`AREAS` in `proxy.ts` and `StaffLayout`); `/teacher/results` and `/teacher/results/[examId]` for teachers.

- [ ] **Step 1: Failing tests.** Vitest: `parse_staff_answers_reject_unexpected_shapes`. Browser spec `progress-staff.spec.ts` (stand-in on 3006; three widths, no sideways scroll; the history of Task 6 plus a Maths teacher, a Physics tutor of the first child, and an admin): the teacher's "Results" lists the Maths exams; an exam shows names and index numbers; opening a child shows the Maths line only; a result shows the marked script with ticks drawn, and no "Download results statement" or "Ask for a re-mark" (`result_page_for_staff_has_no_statement_or_remark`); `physics_result_is_not_found_for_a_maths_teacher` (its URL → not found); the tutor's "My students" lists the child, whose dashboard shows every subject; the admin opens "Progress" from the accounts list; no network response on these pages carries a fee, a re-mark or a marker's name.
- [ ] **Step 2: Run** `npm test -w @stem/web`. Expected: fail.
- [ ] **Step 3: Pages.** `/staff/students/[studentId]`: the child's full name and index number, the progress cards (scoped), the latest results; no bookings, money or photos. The line and result pages reuse Task 6's views with staff links. `/tutor` gets a "My students" card. `/teacher/results` and `/teacher/results/[examId]`: per Task 7, each row linking to the result and to the child. `AccountsTable` adds "Progress" beside each student. Menus: teacher "Results". Run tests, `tsc`, lint; the browser spec if at least 2 GB is free. Expected: PASS.
- [ ] **Step 4: Commit** `feat(progress): staff progress and result pages, with the marked script`.

## Release 4: notes from teachers and tutors

### Task 9: Notes and their email

**Files:**
- Create: `supabase/migrations/20261129000005_notes.sql`, `supabase/tests/075_notes.test.sql`
- Modify: `supabase/functions/_shared/email.ts`, `supabase/functions/script-notify/{handler.ts,index.test.ts}`, `packages/shared/src/errors.ts`, `packages/shared/src/database.types.ts`

**Interfaces:**
- Consumes: Tasks 5 and 7; `script_notices`, `script_notices_kind_check` and `script_notices_owner` (latest `20261126000006`), `script_notice_recipients` and `script_notice_content` (latest `20261126000003`), the `TEMPLATES` map and `dataFor` in `script-notify/handler.ts`, `render` in `email.ts`.
- Produces:
  - `notes(id uuid primary key default gen_random_uuid(), student_id uuid not null references profiles on delete cascade, subject_id bigint not null references subjects, level public.exam_level not null, booking_id uuid references bookings on delete set null, author_id uuid references profiles on delete set null, author_role public.app_role not null check (author_role in ('teacher','tutor')), author_name text not null, version int not null default 1, created_at, updated_at, withdrawn_at timestamptz, hidden_at timestamptz, hidden_by uuid, hidden_reason text)`; `note_versions(note_id uuid references notes on delete cascade, version int, body text not null check (char_length(body) between 1 and 1000), made_at timestamptz not null, primary key (note_id, version))`, append-only as `result_versions` is. Both admin-only select.
  - `public.note_write(p_student uuid, p_subject bigint, p_level text, p_booking uuid, p_body text) returns jsonb` = `{ok, note_id}`: a teacher of `p_subject` when the child has a published result on an exam of that subject and level; or the child's tutor (any subject and level); nobody else (`forbidden`, admins and correctors included). `p_booking`, when given, must be the child's published result on that subject and level (`invalid_input`). Body trimmed, 1 to 1,000 characters (`invalid_input`). Queues one `note_written` notice. Audit `note_written`.
  - `public.note_edit(p_note uuid, p_body text)` (its author, while neither withdrawn nor hidden): a new version, no email. `public.note_withdraw(p_note uuid)` (its author). `public.note_hide(p_note uuid, p_reason text)` (admins; reason required). Each audited (`note_edited`, `note_withdrawn`, `note_hidden` with the reason).
  - Reads gain `notes:[{note_id, subject_id, level, booking_id, author_name, author_role, body, created_at, updated_at, edited}]`: `my_progress` and `my_result_extras` (that booking's notes) show notes neither withdrawn nor hidden, latest version; `staff_progress` and `staff_result_extras` show the notes on what the caller may see, plus `mine`, and for admins also `withdrawn`, `hidden`, `hidden_reason`. `viewer.can_write_notes` is true for a teacher or tutor who may write on that child.
  - `script_notices.note_id uuid references notes on delete cascade`; kind `note_written` (owner: `note_id` not null); a unique index on `note_id` for that kind; recipients: the note's student and linked parents, active at send time; content gains `{author_name, author_role, subject}`.
  - Template `note_written`: subject "New note from {author_name}", body "You have a new note from {author_name}, {subject} teacher." ("tutor" for a tutor) and a link to `{SITE_URL}/account/progress`. Never the note's text.
  - Messages (`notesMessageFor`): `invalid_input` "Write a note of 1 to 1,000 characters.", `forbidden` "You can't write notes for this child on this subject."

- [ ] **Step 1: Failing tests.** pgTAP (`075`): `teacher_writes_on_own_subject_with_a_published_result`; `tutor_writes_to_own_students_on_any_subject`; `admins_correctors_students_parents_cannot_write`; `note_on_a_result_must_match_its_subject_and_level`; `body_is_1_to_1000_characters` (blank after trimming and 1,001 refused; 1,000 accepted; HTML is stored as written); `edit_keeps_every_version_and_family_sees_the_latest_marked_edited`; `withdrawn_and_hidden_notes_leave_family_views` (hiding needs a reason and is audited; the admin still sees it with the reason); `one_notice_per_note_to_student_and_parents` (an edit adds none); `teacher_sees_notes_on_own_subjects_only`. Deno (`script-notify/index.test.ts`): `note_written_email_carries_no_note_text` (the writer's name, the subject and the link; not the body, even when the notice row's content carries it).
- [ ] **Step 2: Run** `npm run db:test:local` and `npm run fn:test:local`. Expected: fail.
- [ ] **Step 3: Migration 005, the template and the mapping.** Run tests. Expected: PASS. Regenerate the database types.
- [ ] **Step 4: Commit** `feat(notes): notes from teachers and tutors, every version kept, with an email that carries no text`.

### Task 10: Notes on the pages

**Files:**
- Create: `apps/web/src/app/staff/notes-actions.ts`, `apps/web/src/lib/notes.ts` (+ test), `apps/web/src/components/progress/{NotesList,NoteComposer}.tsx`
- Modify: the staff line and result pages, `FamilyHomeBody.tsx`, the family line page, `components/results/ResultDetail.tsx`, `lib/progress-data.ts` and `lib/staff-progress.ts` (notes), `apps/web/src/app/staff-actions-gate.test.ts`, `apps/web/e2e/progress-family.spec.ts`, `apps/web/e2e/progress-staff.spec.ts`

**Interfaces:**
- Consumes: Task 9 functions and messages.
- Produces:
  - `lib/notes.ts`: `NOTE_MAX = 1000`, `NOTE_NEW_DAYS = 14`, `isNewNote(createdAt: string, now: Date): boolean`, `signature(note): string` ("Raj Patel, Physics teacher" / "…, tutor"), `validateNote(body): {ok: true; body} | {ok: false; message}`.
  - `notes-actions.ts`: `writeNote({studentId, subjectId, level, bookingId, body})`, `editNote(noteId, body)`, `withdrawNote(noteId)`, `hideNote(noteId, reason)`, each `Promise<{ok: true} | {ok: false; message}>`.

- [ ] **Step 1: Failing tests.** Vitest: `is_new_note_for_14_days` (13 days 23 hours → new; 14 days → not), `signature_text`, `validate_note_length`, and the four actions in `staff-actions-gate.test.ts`. Browser additions: the teacher writes a note on a result, including `<b>bold</b>` and an emoji (`note_renders_as_text`: the family sees them as written, as text); the parent sees "New note" on the dashboard and the note on the line and the result page; the teacher edits it → "edited"; the admin hides it with a reason → the parent no longer sees it.
- [ ] **Step 2: Run** `npm test -w @stem/web`. Expected: fail.
- [ ] **Step 3: Pages.** Staff line and result pages: the notes, then "Write a note" (a 1,000-character box with a live count) when `can_write_notes`; "Edit" and "Withdraw note" on the caller's own; "Hide note" with a reason for admins. Family dashboard: "New note" items from the last 14 days (writer, subject, first line). Family line and result pages: the notes, each signed and marked "edited" where so. Run tests, `tsc`, lint; the browser additions if at least 2 GB is free. Expected: PASS.
- [ ] **Step 4: Commit** `feat(notes): write, edit, withdraw and hide notes; families see them where they belong`.

## Release 5: the progress report and "Tell parents"

### Task 11: "Tell parents" and its email

**Files:**
- Create: `supabase/migrations/20261129000006_report_ready.sql`, `supabase/tests/076_report_ready.test.sql`
- Modify: `supabase/functions/_shared/email.ts`, `supabase/functions/script-notify/{handler.ts,index.test.ts}`, `packages/shared/src/errors.ts`, `packages/shared/src/database.types.ts`

**Interfaces:**
- Consumes: Tasks 1 and 9 (the notice changes, latest definitions); `parent_children`.
- Produces:
  - `script_notices.student_id uuid references profiles on delete cascade`, `script_notices.series_id uuid references exam_series on delete cascade`; kind `report_ready` (owner: both set); a unique index on `(student_id, series_id)` for that kind; recipients: the student's linked parents, active at send time (not the student); content gains `{series_name, child_first_name}`.
  - `public.series_tell_parents_preview(p_series uuid) returns jsonb` (admins) = `{ok, children, parents, already_told}`: children with a published result on an exam of the series, not yet told, with at least one active linked parent.
  - `public.series_tell_parents(p_series uuid, p_children int) returns jsonb` (admins) = `{ok, queued}`: `not_finished` unless the series is finished; `count_changed` unless `p_children` equals the preview's `children`; one notice per child not yet told. Audit `series_parents_told` (target the series, the count in the reason).
  - Template `report_ready`: subject "Progress report ready", body "{child_first_name}'s progress report now includes {series_name}. Sign in to download it." and a link to `{SITE_URL}/account/progress`. No mark or grade.
  - Messages (`seriesMessageFor`): `not_finished` "Mark the series finished first.", `count_changed` "The number of children changed. Check it again."

- [ ] **Step 1: Failing tests.** pgTAP (`076`): `refused_until_the_series_is_finished`; `preview_counts_children_with_published_results_and_a_parent` (a child with no linked parent, a withdrawn result and an unpublished exam do not count); `count_must_match_the_preview`; `one_email_per_child_per_series` (a second press queues only children published since); `parents_only_not_the_student`; `admins_only`. Deno: `report_ready_email_carries_no_marks`.
- [ ] **Step 2: Run** `npm run db:test:local` and `npm run fn:test:local`. Expected: fail.
- [ ] **Step 3: Migration 006, the template and the mapping.** Run tests. Expected: PASS. Regenerate the database types.
- [ ] **Step 4: Commit** `feat(progress): "Tell parents" when a series is finished, one email per child`.

### Task 12: The progress report PDF and the buttons

**Files:**
- Create: `apps/web/src/lib/progress-report-pdf.ts` (+ test), `apps/web/src/components/progress/ReportButton.tsx`
- Modify: `apps/web/src/components/family/FamilyHomeBody.tsx`, `apps/web/src/app/admin/series/{page.tsx,actions.ts}`, `apps/web/src/components/progress/SeriesManager.tsx`, `apps/web/e2e/progress-family.spec.ts`

**Interfaces:**
- Consumes: Task 4 module; `ProgressData` (with notes); `safe()` and the font set-up in `lib/print-pack.ts` and `lib/result-statement-pdf.ts`; `saveBlob`; Task 11 functions.
- Produces:
  - `buildProgressReport(input: {data: ProgressData; now: Date}): Promise<Uint8Array>` — design §7: a summary page (first name and index number, the dates covered, each line with its latest grade or percentage, `lineSummary`, the forecast with `FORECAST_LABEL`, and "New" beside results of the most recently finished series), then a page per line (the chart drawn with pdf-lib, the points, topic strengths, the latest "Topics to revise", the notes, signed). With no published results, one page saying "No results yet."
  - `progressReportFileName(child, now): string` = `progress-report-{first name}-{index number}-{yyyy-mm-dd}.pdf`, made safe for a file name.
  - `ReportButton({data})` (client): "Download progress report".

- [ ] **Step 1: Failing tests.** Vitest: `report_has_a_summary_and_a_page_per_line` (parse the text: name, index number, each line, the forecast and its label, "New" on the latest finished series' results only); `report_with_no_results`; `report_survives_non_latin_names` (a name with "Ł" or an emoji is made safe, not a crash); `report_carries_no_marker_or_hidden_note`; `file_name_is_safe`. Browser additions: the parent downloads the report (a PDF is saved); the admin finishes a series, sees "This will email the parents of {n} children.", presses "Tell parents", and the page says how many were queued (with email off nothing is sent and nothing fails).
- [ ] **Step 2: Run** `npm test -w @stem/web`. Expected: fail.
- [ ] **Step 3: The report, the family button** (on the dashboard, for the chosen child) **and "Tell parents"** on `/admin/series` for finished series (preview count, confirm, then `series_tell_parents` with that count; `count_changed` shows its sentence and the new count). Run tests, `tsc`, lint; the browser additions if at least 2 GB is free. Expected: PASS.
- [ ] **Step 4: Commit** `feat(progress): the progress report PDF and "Tell parents"`.

### Task 13: Release notes and the whole-branch check

**Files:**
- Create: `docs/superpowers/<date written>-phase4b-release-notes.md`

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Release notes** for the owner in plain UK English, in the shape of the 4A notes: what changed for families, teachers, tutors and admins; the five releases and what each needs (migrations `20261129000001` to `…006` in order; `result-pictures` redeployed in release 3 and every function in releases 4 and 5 because `_shared/email.ts` changed; the website each time); deploy order (Phases 1A to 4A first); checks afterwards per release; owner actions (set the level of past exams, add topics and tag papers, create series, decide the calls above, above all 1, 5, 6, 11 and 12); known limits (no staff reports yet; topics need tagging before they show; no forecast without boundaries; email off on staging means no note or report emails); the builder's calls and any rulings made during the build.
- [ ] **Step 2: Whole-branch run, one suite at a time:** `npm run db:test:local` (with 2 GB free; otherwise each new file alone, and the full run listed as the owner gate; rebuild the local copy with `npx supabase db reset --local` first, per 4A R31), `npm run fn:test:local`, `npm test -w @stem/web`, `npm test -w @stem/shared`, `npx tsc --noEmit -p apps/web`, `npx tsc --noEmit -p packages/shared`, `npm run lint -w @stem/web`, `npm run build -w @stem/web` with the local stack's URL and anon key (only with 2 GB free), and the two progress specs plus `results-family.spec.ts` on the stand-in server. Expected: all pass (the build stops once on the Next.js notice; do not upgrade).
- [ ] **Step 3: Commit** `docs: Phase 4B family side release notes`.
