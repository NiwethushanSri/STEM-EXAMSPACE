# Phase 4B release notes: progress for families

Written 1 December 2026 for the owner. Nothing in this part has been deployed. Everything below was built and tested on the local test copy of the system only, with made-up results (see "How it was tested" and "Known limits").

Phase 4A got each published result to its family. Phase 4B joins a child's results up. Each child gets one progress line per subject and level, with "Topics to revise" after every result, a forecast labelled as an estimate, notes from teachers and tutors, a parent dashboard with a switch between children, and a progress report to download. Teachers, tutors and admins can now see the published results they need, including the marked script. Late in the build you asked for "perfect report templates", so the progress report and the 4A results statement are now drawn in the brand font, and every email shares one branded layout.

The staff side of 4B (the operations dashboard, academic reports and exports) is a separate design that comes next.

## What changed

### For families (students and parents)

- **The parent dashboard** (/parent). A switch at the top shows each child's first name, with the index number added when two children share a first name. For the chosen child:
  - the next exam and bookings, as before;
  - "New notes": each note written in the last 14 days, marked "New note", with the writer, the subject and the first line;
  - a "Your progress" card with one card per subject and level: the trend (for example "Grade 5 → 6 → 6", or "62% → 71%"), the forecast with "(estimate)", and "Topics to revise" from the latest result. "Download progress report" sits at its foot;
  - the latest results, as before;
  - the index card, "Book an exam" and "Delete my account", as before.

  Until a child has a published result, the progress card does not show. A student's home (/student) shows the same for themself, without the switch.
- **A progress page for each subject and level** (from each card):
  - a chart of the percentages, each point labelled with its grade, and under it: "Papers differ in difficulty. Grades allow for that; percentages do not.";
  - every result on the line: paper, series, date, home or centre, percentage, grade (or "different paper" when the exam had no grade boundaries), the exam's average and middle half or "Too few candidates to compare.", and the rank as published. Raw marks (for example 54 out of 80) show only when the same paper appears twice;
  - the forecast, once there are 3 graded results on the same grade names: "Likely 6 to 7" (or "Likely 6"), always with "An estimate from mock results, not a prediction of the real exam";
  - the strongest and weakest topics across the line;
  - the notes on that subject;
  - results with no marks (absent, incomplete, withdrawn, disqualified) listed under the line, with no point on the chart.
- **Exams with no level** join no line. Their results show on their own, as before.
- **The result page** gains "Topics to revise": up to 3 topics, each with at least 3 marks available on the paper, never one scored at 80% or more, lowest first. If none qualifies: "No topics to revise on this paper." If the paper has no topics yet, the section does not show. Notes about that result show there too.
- **Notes** are signed, for example "Raj Patel, Physics teacher" or "…, tutor", and marked "edited" when changed. They are shown exactly as written, as plain text.
- **Two new emails**, each with a link and no marks:
  - "New note from {name}": "You have a new note from {name}, {subject} teacher." (or "…, tutor."), to the student and their linked parents. It never carries the note itself. Editing a note sends nothing.
  - "Progress report ready": "{child}'s progress report now includes {series}. Sign in to download it.", to linked parents only, once per child per series.
- **The progress report** (PDF, made in the browser): a summary page (the child's first name and index number, the dates covered, each subject with its latest grade or percentage, trend and forecast, and the results of the most recently finished series marked "New"), then a page per subject and level (the chart, every result, topic strengths, the latest "Topics to revise", the notes). It is named `progress-report-{first name}-{index number}-{date}.pdf`.
- **The 4A results statement is redrawn** in the same style as the report. Same figures as before; where it was sat now reads "At the centre" or "At home", as on the website.
- **Every email** (all 17, family and staff) now has one branded layout: the logo, the message in a white card, a blue button where there is a link, the link written out under it, and a short footer. Each message keeps its words. What is new is the button labels ("See the results", "See the result", "Read the note", "Download the report"), "Or copy this link:" above the written-out link, and the footer. The sign-in links (in the invitation, set-up and sign-up emails) are now also written out as visible text.
- **What families never see, as in 4A:** anything about another child, marker names or ids, marking notes, or anything not published. A withdrawn result drops off the line until it is published again. Another family's child or result answers "page not found".

### For teachers

- **"Results" in the menu** (/teacher/results): the exams of your subjects with published results. Each exam lists its candidates by name, index number, where they sat, status, total, percentage and grade.
- From there, a child's progress **in your subject only**, and each result with the marked script (the ticks, crosses and notes drawn on the page). No statement, no re-mark button, no money, no photos.
- **"Write a note"** on a child's subject page or result (up to 1,000 characters, with a live count), then "Edit" or "Withdraw note" on your own notes. A teacher can write to any child with a published result in one of their subjects, once that exam has a level.
- **"Topics"** in the menu (/teacher/topics) for your subjects, and the topic chips on your exams' structure pages. You can set the level and series on your own subjects' drafts.

### For tutors

- **"My students"** on /tutor: your students, with how many published results each has. Each opens the child's progress in every subject, their results and the marked scripts.
- **"Write a note"** to your own students, on any subject. The email says "…, tutor."

### For admins

- **Level and series on every exam.** The exam form has "Level" and "Series" ("Not set" first). /admin/exams/{exam} has the same two fields in their own box, for any exam at any time. The /admin/exams list shows "No level" beside each exam without one, and "{n} exams with published results have no level yet." when any do.
- **Series** (menu: "Series", /admin/series): add and rename a series (3 to 80 characters, no two alike), "Finished" and "Reopen". A finished series has "Tell parents": you first see "This will email the parents of {n} children.", then confirm. Pressing it again later reaches only children not yet told. If the count changed meanwhile: "The number of children changed. Check it again."
- **Topics** (menu: "Topics", /admin/topics): choose a subject and level, then add, rename, move up and down, retire and restore topics (1 to 60 characters, at most 200 per subject and level). A retired topic stays on old questions but can't be added to new ones.
- **The structure page** has a "Topics" box: each question that carries marks, with its topics as large chips (fit for a Pencil and a thumb), up to 5 per question, and "Save topics". Tagging works at any time, before or after publication, and changes the topic figures of old results straight away. The marks never change. Without a level: "Set this exam's level first."
- **"Progress"** beside each student in the accounts list: that child's progress in every subject, their published results and the marked scripts.
- **"Hide note"** with a reason (3 to 300 characters). You see withdrawn and hidden notes, labelled, with the reason. Admins do not write notes.
- **Every staff opening of a marked script is recorded** in the audit log (`result_script_viewed`: who, and which result). Families' own openings are not.
- **/admin/results** no longer shows the "Preview — sample data" banner (a 4A slip).

### For markers

Nothing changes. Correctors cannot open these pages or write notes. Nothing a family sees says who marked a script.

## Calls for you to confirm or change

The plan's table is in docs/superpowers/plans/2026-11-29-phase4b-family-progress.md ("Builder's calls in this plan"), numbered 1 to 14. They stand until you say otherwise. Please look above all at **1, 5, 6, 11 and 12**; each costs a small change if you decide otherwise:

- **1. Releases 3 and 4 swapped.** What staff see (release 3) comes before notes (release 4), because a note is written from the staff view of a child.
- **5. One set of staff progress pages under /staff** for teachers, tutors, admins and you. The database decides what each sees. The ways in are "My students" on /tutor, "Results" on /teacher and "Progress" in the admin accounts list.
- **6. Staff script pictures go through the same `result-pictures` function** as families'. It asks a separate, scoped question for staff. Correctors are still refused.
- **11. A note keeps its writer's name as it was when written**, so a note survives the writer's account being removed. Editing a note sends no email; only a new note does.
- **12. "Tell parents" emails parents only**, not the student: one email per child per series.

The others, in one line each: (2) the maths lives in one shared module used by the pages and the PDF; (3) topics are saved apart from the structure, so they can change after publication, up to 5 per question; (4) level and series are saved by their own step after the exam; (7) the forecast is text beside the chart, not drawn on it; (8) the trend uses grades only when each of the last three results has one; (9) an optional question the child did not choose counts for no topic; (10) the size limits above; (13) email links go to /account/progress, which sends a student to /student and a parent to /parent; (14) /admin/results joins the live admin pages.

### Choices made while building

Rulings R1 to R44 are in the build log (`.superpowers/sdd/2026-11-29-phase4b-family-progress/progress.md`). Most are technical. The ones you might notice, grouped:

- **Who sees what.**
  - Anything a person may not see answers "not found", whatever their role (R8).
  - A tutor sees their own students in every subject; a teacher sees only children with a published result in one of their subjects, and only those subjects (R10, R11).
  - The staff child page names the child in full (R12). Families still see first names only.
  - A staff opening is recorded only when the script is actually shown. Links to staff result pages never load ahead, so nothing is recorded for a page nobody opened (R9, R13). A page refresh after writing a note shows the script again, so it counts as another opening (R25).
- **The progress line.**
  - A subject and level with only absent or other no-mark results still gets a line, with no points, so nothing published goes missing (R6).
  - "New" marks the child's own most recently finished series (R31).
- **Notes.**
  - Teachers and tutors see live notes only; admins see every note, with withdrawn and hidden ones labelled (R16).
  - A teacher can write only once the exam has a level (R19).
  - A writer who loses the child can't edit their note, but can still withdraw it (R20).
  - A tutor's email reads "from {name}, tutor." with no subject, since a tutor may cover every subject (R21).
  - A note withdrawn or hidden before its email goes gets no email (R22).
  - Notes are trimmed at both ends; length counts letters, so an emoji counts once (R17, R26).
- **"Tell parents."** A child counts once they have a published result in the series, an active linked parent, and have not been told yet. If two admins press at once, each child is still emailed only once; this is built in but has not been tested (R27).
- **The documents** (your "perfect report templates", 30 November).
  - The report task grew into five pieces of work: the shared document style with the report (12), the font (12f), letter spacing and a smaller logo (12k), the statement (12b) and the emails (12c) (R28).
  - The PDFs use Plus Jakarta Sans, as you agreed ("Yes, add the font"), so names like "Łukasz" print correctly (R33, R34). Letters are spaced as the font intends, so bold titles have no odd gaps (R38).
  - A hyphen between digits prints as a hyphen, so index numbers and exam codes read exactly as typed (R36).
  - The PDFs use a smaller copy of the logo, cropped and with its exact colours (R39, R40). The report is about 130 to 165 KB, down from about 350 KB.
  - Curly quotes and dashes from notes typed on an iPad print as typed. A note the font cannot draw at all (only emoji, for example) prints "This note can only be read on the website." (R30, R35).
  - The statement says "At the centre", as the site does (R41).
- **The emails.**
  - They show the document copy of the logo (R42).
  - Every link, including the plain link under the button and the reset-password link, is Logo Blue (R43, R44).

### Questions for you

1. **The footer of every email** reads "You're receiving this because this email address is registered with Stem Examspace." The brief's example said "…because you have a Stem Examspace account", which would be untrue for someone who got a sign-up email they didn't ask for. Is the wording right?
2. **A topic can show as "Strong" and also be listed under "Topics to revise".** "Strong" starts at 70%; "Topics to revise" takes topics under 80%. Should "Topics to revise" stop at 70%, or should "Strong" start at 80%?
3. **The progress report names the child by first name and index number**, like the statement. Your answer to 4A's question 11 (full name on the statement) will apply to both.
4. **The progress report leaves out "Re-marked"**, which the website shows beside a re-marked result. Should the report show it too?

## Deploy order

Do not deploy until you give the go-ahead.

Every command to type in these notes is for PowerShell on your Windows computer. Type it in the repository root (the folder that holds `package.json` and `supabase`) of the copy you deploy from, unless it says otherwise. The SQL checks are the exception: they go in the Supabase dashboard (see "Check afterwards").

**Before you start**

- **Phases 1A to 4A go first.** They are merged to main. This branch was built on 4A (commit 78a2d1e). Main has since gained the new staff menu (pull request #9) and a fix for staff tables on phones (pull request #8). Main, with both, is merged into this branch at commit c29605c. One file conflicted, the staff menu (`AppShell.tsx`). It was resolved by hand: main's menu was kept, and this part's Series, Topics and Results entries were added and checked. The website deploy (step 2) carries main's changes too, if they are not live yet.
- **Nothing has been deployed** to the live project, the website host or the processing server.
- **Take a backup, or confirm point-in-time recovery is on,** for the live database.
- **Pick a time with no exam running and no marking open.**
- **Never run `supabase config push` from this repository.** Its settings point sign-in links at the local test copy.
- **Never run `npm run db:reset`: it wipes the live database.** To rebuild the local test copy, the command is:

  ```powershell
  npx supabase db reset --local
  ```

- **Check which project your copy is linked to.** `npm run db:push` and `npm run fn:deploy` act on that project at once, with no question asked (the dry run below only looks at it). To see it:

  ```powershell
  Get-Content supabase\.temp\linked-project.json
  ```

  Its `name` must be the live project's, not the staging one's.
- **Gates before any deploy:** see "Owner gates" below.

**The five releases.** They go out in this order: the database (all six migrations in one push, then the checks of releases 1 to 5); then the website, once; then the Edge Functions. All of it comes from the latest commit of this branch, the one that carries these notes (it contains main), or from main once this branch is merged into it. The website goes once because the commits of releases 1 to 4 do not have main's new staff menu or the fix for staff tables on phones, so a website deployed from them would take those off the live site. The migrations and the functions come from the latest commit too: the final review's fixes changed four of the migrations in place, so each release's own commit holds an older copy. The website goes before the functions because it must serve `/images/stem-examspace-logo-document.png` before any new-style email is sent.

| Release | What it brings | Migrations | Edge Functions |
|---|---|---|---|
| 1 | Level, series and topics (staff only) | 20261129000001, 20261129000002 | none |
| 2 | Family progress pages and the parent dashboard | 20261129000003 | none |
| 3 | What teachers, tutors and admins see, with the marked script | 20261129000004 | `result-pictures` |
| 4 | Notes from teachers and tutors | 20261129000005 | every function (`_shared/email.ts` changed) |
| 5 | The progress report, "Tell parents", the new statement and email layout | 20261129000006 | every function again (`_shared/email.ts` changed) |

You can stop after the database step. The live website calls none of the new functions, so it keeps working as it is. The new pages appear when the website goes out, and that needs all six migrations.

**Step 1: the database, all six migrations in one push, by your go-ahead only.** First see what the push would do. This changes nothing:

```powershell
npx supabase db push --remote --dry-run
```

It must list exactly the six files 20261129000001 to 20261129000006, and nothing else. If it lists anything else, stop. Then push. `npm run db:push` runs `supabase db push --remote --yes` on the linked project. **It changes the live database at once, with no question asked.**

```powershell
npm run db:push
```

Then do the checks of releases 1 to 5 in turn (see "Check afterwards").

**Step 2: the website, once,** from the same latest commit (or main, once this branch is merged). Deploy it as usual. Then check that `{site}/images/stem-examspace-logo-document.png` opens in a browser.

Until the functions are deployed, new staff features wait: the marked script's pictures on the staff pages, and the notes and report emails. Families' existing emails keep working, and the old `script-notify` retries the new notices rather than sending them blank. So go on to step 3 straight away.

**Step 3: the Edge Functions, straight after the website.** One command deploys every function, which covers every release. No new secret is needed.

```powershell
npm run fn:deploy
```

It changes the live functions at once, with no question asked. Not every function sends email, but all are redeployed on purpose: one command, so nothing is missed.

**Release 5 also brings:**
- the brand font files in `apps/web/public/fonts/` (Plus Jakarta Sans, six small files), with their licence (`OFL.txt`, the SIL Open Font Licence, which allows this use);
- one new package, `@pdf-lib/fontkit` (MIT licence), in `apps/web/package.json` and the lock file. The website host installs it as usual;
- the document logo, `apps/web/public/images/stem-examspace-logo-document.png`;
- the restyled results statement;
- the new email layout, `supabase/functions/_shared/email-layout.ts`. Because `_shared/email.ts` changed, every function that sends email is redeployed (with `npm run fn:deploy`, every function is). The website goes first (step 2 above), so the logo is there before any new-style email is sent.

The processing server did not change in this part.

**Check afterwards**

Run the SQL below in the live project's SQL editor (the Supabase dashboard, "SQL Editor"), not in PowerShell.

**After the database step** (the live website is still the old one):

- **Every release.**
  - This still shows `statement_timeout=8s` and `statement_timeout=5min`:

    ```sql
    select rolconfig from pg_roles where rolname in ('authenticated', 'service_role');
    ```
  - The live site still works: a test parent opens a published result and its script's pictures, and an admin opens /admin/exams.
- **Release 1.** Note this count. Once the website is out, /admin/exams must show the same number (it is the owner gate on `countUnlevelled`, below):

  ```sql
  select count(*) from public.exams e join public.exam_results r on r.exam_id = e.id where r.state = 'published' and e.level is null;
  ```
- **Release 3.** Note this count. Once the website is out, it goes up by one for each staff opening of a script:

  ```sql
  select count(*) from public.audit_log where action = 'result_script_viewed';
  ```

**After the website and the functions** (steps 2 and 3):

- **Release 1.**
  - On /admin/exams, see "No level" and the count line, with the number you noted.
  - Set a level and a series on a test exam. Add a test series and a topic. Tag a question on the test exam's structure page and save.
- **Release 2.**
  - A test parent with a published result on a levelled test exam sees the "Your progress" card and its subject page.
  - Signed in as a second test parent, open the first child's progress page by its address: "This page could not be found."
- **Release 3.**
  - A test teacher sees "Results" with their subjects' exams only, and a result's marked script with its pictures.
  - The count you noted goes up by one for each opening.
  - A result of another subject, opened by its address: "This page could not be found."
- **Release 4.**
  - A test teacher writes a note on a test child. The test parent sees it on the dashboard ("New note"), the subject page and the result. With email on, the email arrives and does not carry the note's words.
  - Hide it as admin, with a reason: the parent no longer sees it.
- **Release 5.**
  - A test parent downloads the progress report and the results statement. Both open and use the brand font.
  - `{site}/images/stem-examspace-logo-document.png` and `{site}/fonts/plus-jakarta-sans-latin-400-normal.woff` open in a browser.
  - Mark a test series finished and press "Tell parents": the count shows before you confirm, and the page says how many were queued.
  - Send yourself a real test email and look at it in Gmail, Outlook and Apple Mail (owner gate, below).

**Staging.** Email is off on staging, so no note or report emails go there; the notes still show. You push to staging yourself; both commands below need staging's database password. First see what it holds (without `--remote`, this command lists only the local test copy):

```powershell
npx supabase migration list --remote=tamhmcceowunlwbcxaoq
```

Then push. **This changes the staging database at once, with no question asked.**

```powershell
npx supabase db push --remote=tamhmcceowunlwbcxaoq --yes
```

**Optional: the database one release at a time.** Not recommended: it takes about a dozen steps, and one slip cannot be undone. If you want it, do this instead of step 1. Set the later migrations aside in a folder next to the repository, and bring one release's file back before each push. **Take care: `npm run db:push` pushes every file in `supabase\migrations` that the live database lacks, at once, with no question asked, so a skipped step pushes held files too.** Run the dry run before every push. The folder, then the files set aside:

```powershell
New-Item -ItemType Directory -Force ..\held-migrations
```

```powershell
Move-Item supabase\migrations\20261129000003_*.sql, supabase\migrations\20261129000004_*.sql, supabase\migrations\20261129000005_*.sql, supabase\migrations\20261129000006_*.sql ..\held-migrations
```

Then for each release: the dry run (for release 1 it must list 20261129000001 and 20261129000002 only; for each later release, its one file only), `npm run db:push`, and that release's checks. Before releases 2, 3, 4 and 5, bring that release's file back, with the matching one of these:

```powershell
Move-Item ..\held-migrations\20261129000003_*.sql supabase\migrations
```

```powershell
Move-Item ..\held-migrations\20261129000004_*.sql supabase\migrations
```

```powershell
Move-Item ..\held-migrations\20261129000005_*.sql supabase\migrations
```

```powershell
Move-Item ..\held-migrations\20261129000006_*.sql supabase\migrations
```

When all are back, `git status` shows no change under `supabase\migrations`. Remove the empty folder, then go on to step 2:

```powershell
Remove-Item ..\held-migrations
```

## Owner gates

Before any deploy:

1. **The browser tests. None of this part's browser tests has been run yet.** The computer never had the 2 GB of memory free they need. With at least 2 GB of memory free and the local test copy running, from the repository root:

   ```powershell
   $env:E2E_PORT = "3006"; npm run e2e:local -w @stem/web -- e2e/progress-family.spec.ts e2e/progress-staff.spec.ts e2e/results-family.spec.ts
   ```

   It builds the site, starts its own copy on port 3006 with the processing server and the Edge Functions, and runs the three files (35 tests). They cover: a parent switching between two children, the forecast and trend words, a withdrawn result leaving the line and coming back, a teacher's and a tutor's view, a Maths teacher refused a Physics result, each staff opening recorded, notes written, edited and hidden and shown as plain text, the report download and "Tell parents", and no sideways scroll at 390, 820 and 1440 pixels. Because they have never run, a first run may find mistakes in the tests themselves, as 4A's first run did. Then run every browser test once, with port 3005 free and at least 3 GB of memory free, in a new PowerShell window (so the port setting above no longer applies):

   ```powershell
   npm run e2e:local -w @stem/web
   ```

   Do not deploy until both pass.
2. **The website build** was not run either, for the same reason (the browser run above builds the site too). On its own:

   ```powershell
   npm run build -w @stem/web
   ```

   Expect it to stop once on Next.js's security notice and build on the second run, as before. Upgrading Next.js is its own step, with your go-ahead. The build also clears the one type-check error left (see "How it was tested").
3. **One full database test run with at least 2 GB of memory free.** It passed here in one run (see "How it was tested"), but with only about 1 GB free, and the timing checks are only trusted with 2 GB. With the local test copy running, rebuild it first, then run the tests:

   ```powershell
   npx supabase db reset --local
   ```

   ```powershell
   npm run db:test:local
   ```
4. **Look at the new pages at 390, 820 and 1440 pixels wide**, on a phone, an iPad and a computer if you can: the parent and student homes, a subject's progress page, a result page with "Topics to revise" and notes, /admin/series, /admin/topics, an exam's structure page with the topic chips, the exam form, and the staff pages (/staff/students/…, /teacher/results, "My students"). The browser tests check that nothing scrolls sideways at those widths in a test browser, but nobody has yet looked at these pages, in any browser or on any device.
5. **`countUnlevelled` on its first live load.** The count on /admin/exams ("{n} exams with published results have no level yet.") was checked by reading the code. On its first live load, compare it with the SQL under "Check afterwards".
6. **A real test email in Gmail, Outlook and Apple Mail.** Only headless Edge was used here. Outlook on a desktop will draw square corners on the card and the button; that is expected.
7. **A two-person test**, as in 4A: a parent on one device and a teacher on another. The teacher writes a note; the parent sees it; a second parent of another child sees nothing.

## Owner actions

1. **Set the level of past exams**, once. /admin/exams shows which still need one. Until then their results stay off the lines.
2. **Add topics and tag papers.** For each subject and level, add its topics (/admin/topics), then tag each paper's questions on its structure page. "Topics to revise" and topic strengths only show for tagged papers. Tagging an old paper gives its old results topics straight away.
3. **Create series** (/admin/series) and put exams in them. When a series ends, mark it finished and press "Tell parents".
4. **Decide the calls and questions above**, above all calls 1, 5, 6, 11 and 12.
5. **The owner gates** above.
6. **Supabase Auth's own emails** (for example password reset) still use the hosted project's plain templates. Restyling them is a separate step in the project's settings, which needs your go-ahead.
7. **A transparent logo**, if you want one: see "Known limits".
8. **The Next.js upgrade**, as its own step.

## How it was tested

**While building.** Each task was tested as it was built, then read by a separate reviewer; the ones that touch who sees what (what families read, what staff read, notes, "Tell parents", the report) by the strongest model. Any fix went back through review. Samples of the progress report, the results statement and every family email, with made-up data, were sent to you and looked at as rendered pages before each was counted as done.

**The whole branch, on 1 December 2026,** on the local test copy only, one suite at a time, on a computer with between 0.3 and 1.7 GB of memory free:

- **The local database was rebuilt from nothing** with every migration in order (`npx supabase db reset --local`), 20261129000001 to 20261129000006 included. That worked first time.
- **Database tests: 76 files and 5,126 checks, all passing, in one run** of `npm run db:test:local`, with about 0.9 to 1.2 GB free. The new files are 071 to 076 (levels and series 53, topics 111, what families read 52, what staff read 36, notes 36, "Tell parents" 21). 064 to 070, 4A's results tests, pass unchanged. The timing checks passed too, but are only trusted with 2 GB free (owner gate 3).
- **After the final review's fixes**, the local database was rebuilt again and the tests run again: **76 files and 5,142 checks, all passing** (levels and series now 55, topics 121, what families read 56), and **774 website tests passed**.
- **Edge Function tests: 211 passed, 0 failed, 1 skipped,** with the local functions server running (it was stopped afterwards). A first run had 6 failures, all in `paper-release-notify`, which this part did not change: this copy's local test settings file had no `CRON_SECRET`. A made-up local value was added to that file (it is never committed) and the second run passed.
- **Website tests: 771 passed** (2 sample writers are skipped by design). **Shared code tests: 273 passed.**
- **Type checks:** the shared code is clean. The website has one error, `LayoutProps` in `app/layout.tsx`. That name comes from types Next.js writes when it builds, and this copy has never been built, so it is not a fault in the code; the build gate clears it.
- **The linter:** no errors, and the same 2 old warnings about `<img>`.
- **Main is merged into this branch** at commit c29605c (pull requests #8 and #9). One file, the staff menu (`AppShell.tsx`), conflicted and was resolved by hand; the menu entries were checked.
- **Not run:** the website build and the browser tests (owner gates 1 and 2); a real phone, iPad or mail client.
- **Emails** were looked at in headless Edge only, at 600 and 375 pixels wide, without the brand font installed (they fall back to Segoe UI or Helvetica, as planned).

## Known limits

- **No staff reports yet.** The operations dashboard, academic reports, exports and your monthly email are the staff side of 4B, designed next.
- **Topics need tagging before they show.** An untagged paper has no "Topics to revise" section and adds nothing to topic strengths.
- **No forecast without grade boundaries.** A line of exams without boundaries shows percentages, marked "different paper", and no forecast.
- **Exams without a level join no line.** Their results show on their own until you set a level.
- **Email is off on staging**, so no note or "report ready" emails are sent there. Notes still show on the pages.
- **Supabase Auth's own emails are not restyled** (password reset and the like). They come from the hosted project's settings; changing them is a separate step you must approve.
- **The logo file has a near-white background, not a transparent one.** On screen, at some zoom levels, a very faint box can show round the logo in the PDFs and emails. A transparent version from your designer would remove it.
- **The PDFs fall back to Helvetica if the font files can't load.** The download still works, but letters outside plain English (for example "Ł") then print as "?".
- **Emoji do not print in the PDFs.** A note that is only emoji prints "This note can only be read on the website."
- **The report button shows once a child has a published result.** Before that the progress card, with its button, is hidden; the design said "at any time", but a report would only say "No results yet."
- **Lists are capped:** a family's or a staff member's lists at 500, a teacher's exam results at 2,000 candidates, each saying so when it hits the limit.
- **A refresh of a staff result page counts as another opening** of the script in the audit log.
- **The audit row records when staff open a script** on its result page. Links to pictures for page ids someone already holds (an admin from the scripts pages, or a teacher who marked the script) are not audited separately.
- **The new pages have not been opened in a browser yet.** The browser tests (owner gate 1) will be the first time, then your own look (owner gate 4). The PDFs and the emails were looked at as samples.

## Not in this part

- The staff side of 4B: the operations dashboard, academic reports, scheduled reports, CSV and PDF exports, fee tracking and your monthly email.
- Weighting several papers into one result.
- Card payment. **The family card payment gateway (Stripe) stays the last build** (your note of 25 November).
- AI advice, a comments library and audio feedback (Phase 5).
- The Next.js upgrade (a separate step, with your go-ahead).
