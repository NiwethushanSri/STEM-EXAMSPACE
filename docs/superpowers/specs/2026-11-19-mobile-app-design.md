# Stem Examspace phone app for students and parents — Design

Date: 2026-11-19
Status: Draft for the owner's review. The prototype direction was approved 2026-11-19. Updated 2026-12-09 to match the website as launched: the one sign-in, Phase 4A results and Phase 4B progress, the live address, no staging, and card payment built last (see section 9).
Master plan: the owner's functional specification (`docs/owner/2026-11-functional-specification.pdf`). Owner decision 2026-11-18: the website comes first, and the phone apps and the iPad marking app come later. This app is built **after the 1 Dec 2026 launch** and does not take time from it.
Builds on: Part 1, Part 2 and Phase 1A (`2026-11-07-crm-foundation-design.md`, `2026-11-10-part2-exams-bookings-design.md`, `2026-11-17-phase1-papers-design.md`). Their rules still apply: row-level security on every table, writes only through checked SQL functions or Edge Functions, closed default privileges with explicit grants, an audit row with every staff change, no personal data in logs, and no service-role key in any client.
Prototype: the Design canvas "Stem Examspace mobile" (private artifact, screens for iPhone and Android). On 9 Dec it gained the parent's subject progress screen, and the family dashboard, result and sign-in screens were redrawn to match the website.
Also builds on: Phase 4A results and Phase 4B family progress (`2026-11-29-phase4b-family-progress-design.md`).

## 1. Why

Students and parents check exams, bookings and cards on their phones, not at a desk. The website already does everything they need, but on a phone it is a page to find and sign in to each time. An app keeps them signed in, puts the next exam and anything unpaid on the first screen, and keeps the candidate card one tap away on exam day.

Success for the first release:
- A student or parent signs in once and stays signed in on that phone.
- A new family can register, and a parent can add a child. Both wait for staff approval, as on the website.
- The first screen shows the next exam and the list of things to do (pay, print a home paper).
- The timetable shows every published exam with the family's booking state on each one.
- A family books an exam and pays the way the website does at the time: offline payment today, and the same Stripe page once the website has it.
- The candidate card with its QR code opens without signal on exam day.
- A parent switches between children without signing out.

## 2. Who it is for

Students and parents only. Staff (admins, teachers, tutors, correctors, the Super administrator) keep using the website. There is one sign-in for everyone, as on the website, so staff can sign in to the app; they then see only "Staff use the website" with a link to it.

## 3. Scope

**First release (accounts and bookings):**
- Sign in, sign out, forgotten password (opens the website's reset page). The sign-in screen carries the website's "One sign-in for everyone" guide: students use their email or index number; parents use the email they gave when they registered their child. Under it: "Register a student · Tutors and staff use the website."
- Register a student or parent (pending approval), and a parent adds a child.
- Exam desk (the first screen): next exam card with a countdown, the to-do list.
- Timetable: published exams grouped by date, filtered by subject, with Booked, Held, Full and Book.
- Exam entry sheet: exam details, choice of child for parents, home or centre (and which centre) from Phase 1A, then pay.
- Bookings: each booking with its state, and cancellation requests.
- Candidate card: name, index number, QR code holding only the index number, kept on the phone for offline use.
- Family (parents): one folder tab per child.
- Me: account details, sign out, links to the website for anything else.

**Later releases, each after its website phase is built:**
- Home paper download at the release time (Phase 1A must be live on the website first).
- Upload script, page by page, with the blur check and the receipt (Phase 2).
- Supervisor's declaration for home sittings (Phase 2).
- Results and progress (Phases 4A and 4B, both live on the website). This is the first later release to build, because the website already has everything it needs:
  - **Result:** the mark stamp (percentage and grade), marks by question, "Topics to revise on this paper" (the 3 lowest topics with at least 3 marks available, never one at 80% or above), the notes about that result, and a link to the subject's progress.
  - **Subject progress:** one per subject and level. The grade trend (for example "Grade 5 → 6 → 6"); the forecast once there are 3 graded results, as the range from the lowest to the highest of the last three grades, always with "An estimate from mock results, not a prediction of the real exam"; a chart of percentages labelled with each grade, with "Papers differ in difficulty. Grades allow for that; percentages do not."; every result, at home or at the centre, each opening its result; topic strengths across all the papers; and the notes.
  - **Family dashboard (parents) and exam desk (students):** a Progress section with the newest note ("New note" for 14 days), one card per subject and level (trend, forecast, topics to revise) opening its progress, and "Progress report (PDF)". Students see the same without the child switch.
  - **Notes** are signed with the teacher's or tutor's name and role (for example "Mr Patel, Physics teacher"). Nothing a family sees says who marked a script; the word "examiner" is not used.
  - **Progress report:** the same PDF as the website's, made on the phone by the same code (moved into `@stem/shared`), and handed to the phone's share sheet to save or send.
  - All of this reads the website's family functions (`my_results`, `my_result`, `my_result_extras`, `my_progress`, `my_children`) and the maths in `@stem/shared` (`buildLines`, `forecast`, `lineSummary`, `topicScores`, `topicsToRevise`), so the app and the website always show the same figures.
- Push reminders (exam tomorrow, payment hold ending, results out).
- Add to Apple Wallet and Google Wallet.

**Not in the app:** anything staff do, marking, money reports.

**Anti-goals (a failure even if it works):**
- The app showing or doing anything the website would refuse for the same person. The app never decides who can see what; the database does.
- A candidate's name in the QR code.
- A paper reachable before its release time.
- Card details entered anywhere except Stripe's own page.

## 4. Design

The look is the approved prototype: an exam paper and ink identity, not a generic app.
- Colours: paper `#F7F5EF`, card `#FFFFFF`, hairline `#E3DFD3`, ink `#16213E`, muted `#5A6273`, action blue `#2556D9`, amber `#8A4B00` on `#FBEFD9` for anything waiting, green `#1F6B3A` for done. Examiner red `#C8372D` is used only for marks and stamps.
- Subject colours, the same everywhere: Maths `#2556D9`, Physics `#6D3FD1`, Chemistry `#0E7C66`, Biology `#3F7D1F`. New subjects get a colour chosen by an admin on the website.
- Type: Space Grotesk for headings, IBM Plex Mono for index numbers, times, dates and countdowns, the system font for body text (SF on iPhone, Roboto on Android).
- The next exam is drawn as an exam cover: subject band, then Date, Start and Room boxes with an ink border.
- Navigation is native on each phone: the standard iPhone tab bar and Android's Material 3 navigation bar. Students: Desk, Timetable, Papers, Results, Me. Parents: Family, Timetable, Bookings, Results, Me. Tabs whose phase is not built yet are hidden, not shown empty, so the first release has Desk, Timetable and Me for students (their bookings show on the desk and the timetable) and Family, Timetable, Bookings and Me for parents.
- Fees show the real price from the exam. Text sizes follow the phone's text size setting, and every control is at least 44 points.

## 5. How it is built

- **Expo (React Native) app** in the same repository at `apps/mobile`, one code base for iPhone and Android. It uses `@stem/shared` for types, error codes and messages, so the app and website say the same thing for the same error.
- **Same back end.** The app talks to the same Supabase project with the public anon key and the signed-in user's session. It calls the same SQL functions and Edge Functions as the website (for example `create-booking`). No new tables are needed for the first release.
- **Session** stored in the phone's secure storage (Keychain on iPhone, Keystore on Android), never in plain storage.
- **Payment:** until the website has card payment (built last, owner 25 Nov), the app books exactly as the website does today: the booking waits for offline payment, and the desk says so. Once Stripe is live, the app calls `create-booking`, opens the returned Stripe Checkout address in the phone's secure in-app browser, and Stripe returns to the app through a link the app owns. The app then reads the booking state from the database, as the website's success page does. Only Stripe's webhook marks a booking paid. Apple and Google allow outside payment for real-world services such as an exam sitting; this is confirmed when the app is submitted.
- **Offline:** the candidate card and the family's upcoming bookings are kept on the phone and refreshed when there is signal. Booking and paying need signal and say so.
- **Deep links:** links in emails (for example "your seat is confirmed") open the matching screen in the app when it is installed, and the website when it is not.

## 6. Errors

- No signal: a banner "Offline. Showing what was saved at 09:12." Actions that need signal are disabled with that reason.
- Session expired: back to sign in, then back to the screen the person was on.
- Account pending or rejected: the same messages as the website.
- Booking refused (full, deadline passed, too many unpaid): the shared message for that code.
- Stripe page closed without paying: the booking stays held until its hold ends, with "Pay now" on the desk.

## 7. Testing

- Shared logic (formatting, booking states, error messages) is tested once in `@stem/shared`.
- App screens: component tests with mocked Supabase responses.
- End-to-end on a real iPhone first (the owner's test phone), then Android: sign in, register, add a child, book (and pay in Stripe test mode once Stripe exists), card offline in airplane mode, open a result and a subject's progress.
- All testing uses a local Supabase database seeded with test accounts (as the website's `npm run e2e:local` does), never the live one. The app is pointed at the local database through its environment settings.

## 8. Before building

- A local Supabase database with seed accounts for a student, a parent with two children, and published results on three graded papers of one subject (enough for a forecast).
- Stripe (Part 2 Task 11) only for the payment task; everything else can be built before it.
- Apple Developer and Google Play developer accounts, created by the owner in the institution's name.
- App name, icon and store listing text, approved by the owner.

## 9. What changed on 9 December 2026

The website moved on after this design was written. These changes follow it; the owner can overturn any of them.
- **One sign-in.** The website now has one sign-in page for students, parents and staff, with a guide to which identifier each uses. The app's sign-in matches it.
- **Results and progress are live** on the website (Phases 4A and 4B), so "Results and progress" in section 3 is now fully specified and is the first later release to build.
- **No test project.** The separate test Supabase project (launch item L1) was never kept: the owner had staging deleted on 8 Dec and tests locally before live. The app tests the same way, against a local database.
- **Card payment is built last** (owner, 25 Nov). The first release books on offline payment, as the website does; paying on Stripe is added when the website has it.
- **The website's address** is `https://www.stemexamspace.co.uk`. Links from the app, and the app's associated domain for deep links, use it.
