-- ---------------------------------------------------------------------------------------------
-- Phase 4A, Task 9: re-marking a script. Blind re-marking by a fresh marker; the new mark stands as a new result version.
--
-- The re-marker (Call 17) is chosen by an admin, for a paid request (Task 8), from the markers of the exam's subject who
-- may re-mark the script now (remark_marker_ok): approved for the subject (an active corrector or teacher,
-- is_marker_for), not paused on the exam, with no declared conflict or tutor link and no "name seen" for the candidate
-- (a name_seen exclusion on any piece of any script of theirs), who never had a marking or a hold of any other kind on
-- any piece of the script, in any state (first, second, practice or seeded marking, taken back or set aside included),
-- nor a re-mark of it taken back from them (4A Ruling R22: they have seen the script), closed no review of it, and are
-- not the subject's lead when the script has any review (Ruling R14, as for a second pass: the lead may have seen its
-- marking through a review). Admins are never markers (is_marker_for).
--
-- The re-mark is one remark assignment and marking per piece of the script, held by the re-marker with no time limit
-- (as an admin's assignment). It never comes through Next script, nor through marking_assign (Phase 3: live and second
-- only). It goes back to the admin in three ways, all through one helper (remark_return), so they cannot drift apart:
-- an admin takes it back with a reason (remark_take_back, 4A Ruling R22: say the marker is away, lost their approval or
-- declared a conflict); the re-marker gives it back (marking_give_back); or the re-marker reports a visible name
-- (marking_name_visible: the name is recorded as for any marker, but the checked script is not taken back and no
-- marking alert is raised). Each time, every remark piece of the request is taken back and not paid (as Phase 3B's
-- take-back), the request is paid again with no marker, the marker is not offered the script again (they have seen
-- it), and the script, its final marks, the published result and the approval are untouched, so an admin can give it
-- to another marker (remark_assign): at once, except that (4A Ruling R25: a blind re-mark stays blind) while a name
-- shows on the script (an open name_visible exception, remark_name_showing) it is offered and given to nobody
-- (name_visible_open) until staff have masked it. The re-marker marks blind on the usual screen: a remark pass works on
-- the exam's approved, closed marking while its re-mark may still be given to them (the remark branch of
-- marking_units_allowed: the request is marking and theirs, the results are published, the script is checked and not
-- taken back, the piece not on hold, and they still meet Call 17), and is closed as marking is otherwise
-- (marking_closed): its screen, list and answers have the keys of a live piece, and nothing of the script's earlier
-- markings (marks, total, annotations, notes) reaches them. A re-mark is not second-marked, compared, sampled or sent
-- to the lead (design 7.3: the new mark stands); it is paid as any marking (marker_payable already counts remark).
--
-- The submit that completes the last piece's re-mark finishes it (remark_finish), in that transaction (Rulings R16 and
-- R21): each piece's final marks become the re-mark's (source remark, reason "Re-mark", each with its history row) and
-- its final marking is the re-mark; the candidate's results row is worked out again from the final marks as preparing
-- does (results_write: total, marks per question, percentage and grade by the saved boundaries), ranked against the
-- other present candidates' published totals in the same sitting mode (result_rank; rank_cohort, every other row and
-- the cohort figures stay as published), re-marked, and recorded as a new published version with reason "Re-mark"
-- (result_versions_record); the request is done with the totals before and after, changed (the total changed) and
-- refund_due (changed and a fee above 0); one remark_done email (owner booking_id); audit remark_done. Until then the
-- request stays marking and the final marks, the final marking and the result are as published, so a family never
-- sees the re-mark's layer, marks or "changed" before its result is published. The re-mark markings are then read only:
-- their request is done, so their pass is closed (marking_closed; a submitted marking opens read only).
--
-- Named risks (the controller's decisions 4a to 4c):
--   (a) A re-mark never makes the approval stale: nothing marking_approval_blocks counts moves (the script stays
--       checked, its pieces checked, no review, alert or hold is made), so a correction and a later publication still
--       pass.
--   (b) Results that are not published (withdrawn, or prepared or scheduled again): remark_markers and remark_assign
--       refuse being_checked; the re-marker's work on the re-mark (open, save, submit, pictures, mark scheme) is closed
--       (marking_closed) until the results are published again, so no re-mark finishes, records a version or sends an
--       email meanwhile. remark_finish asks again under the exam's results row and raises rather than finish on results
--       that are not published.
--   (c) Next script refuses a closed exam before anything (marking_closed), and a remark pass is never one of the kinds
--       it hands out; marking_assign refuses the kind remark (invalid_input).
--
-- Added:
--   remark_markers(p_request) (admins): {ok, markers: [{marker_id, name}]}, by name. Refused forbidden, invalid_input,
--     not_found, invalid_state (not paid), being_checked (results not published), name_visible_open (a name shows on
--     the script, 4A Ruling R25: the same refusal as remark_assign, not an empty list).
--   remark_assign(p_request, p_marker) (admins): paid -> marking; {ok, state, pieces}. Refused forbidden, invalid_input,
--     not_found, invalid_state (not paid: requested, already marking, done, refused, cancelled), being_checked, not_ready
--     (the script is not checked, was taken back, has no piece or a piece on hold), name_visible_open (a name shows on
--     the script, 4A Ruling R25), marker_not_allowed (Call 17).
--     Audited remark_assigned ("<marker name>: <n> piece(s)").
--   remark_take_back(p_request, p_reason) (admins, 4A Ruling R22): marking -> paid; {ok, state, taken_back} (the pieces
--     whose remark pass was taken back). Refused, in this order: forbidden, invalid_input, reason_required (3 to 300
--     characters, script_resolution_reason), not_found, invalid_state (not marking: done is final). On each piece of the
--     script, in id order, Phase 3's take-back of a pass (marking_unit_take_back, kind remark; marking_take_back itself
--     takes live and second passes only and refuses an approved exam): the re-marker's holds end and their remark
--     markings in progress or submitted are set aside (taken_back), so they are not paid. The request loses its marker
--     and assigned_at; the marker is not offered it again (remark_marker_ok). Audited remark_taken_back
--     ("<marker name>: <reason>").
--   Internal (no client role, the service role included): remark_marker_ok(p_script, p_marker) (Call 17, above);
--     remark_finish(p_script) (the finish, above; the caller holds the locks); remark_return(p_request) (the re-mark
--     back to the admin, above; the caller holds the locks, checks the request is marking and writes the audit row);
--     remark_name_showing(p_script) (4A Ruling R25, above).
--   script_notices kind remark_done (booking_id and exam_id), once per booking (script_notices_once_per_remark). It is a
--     family notice, handed out as results_published is (script_notice_recipients and script_notice_content already
--     serve any notice with a booking_id; script_notice_next, script_notice_given_up, script_notice_count and
--     script_family_notices_* treat every kind but the staff ones as a family notice).
--   final_marks.source: remark (final_marks_source_check widened).
-- Changed, each from its latest definition, adding only what is said:
--   marking_units_allowed (20261123000012): the remark branch (above), a separate part of the union; nothing else.
--   marking_work_blocked (20261123000006): for a remark pass, the last test (marking open and not closed) is the remark
--     branch of marking_units_allowed instead (marking_closed when it has no row for the piece).
--   marking_unit_open (20261123000006): unit.closed for a remark pass is whether its work is closed (a refusal of
--     marking_work_blocked), not the exam's closed_at, so the re-marker's screen is not read only. Same keys.
--   mark_scheme_path_allowed (20261123000004): also the holder of a remark pass of the exam that may still be worked.
--   marking_submit (20261123000004): for a remark marking, the exam's results row (for update) and the booking's
--     advisory lock before the script's row, and every piece of the script and their remark markings, in id order,
--     after it; then remark_finish after marking_after_submit. Live, second, practice and seeded submits are unchanged.
--   marking_final_marks_from (20261123000005): a remark marking's final marks have source remark.
--   marking_check_evaluate (20261123000007): it still reads only the live and second markings (a re-mark is never
--     sampled, compared or sent to the lead); and a finished re-mark (its request done) stands: wherever the first
--     marking's marks would be written as the final marks (rules 3 accepted, 5 within tolerance, 6), the re-mark's are,
--     with the reason "Re-mark", and the final marking is the re-mark. (An approved exam evaluates nothing; this
--     matters once its results are withdrawn and its approval too, when checks or a marker's change would otherwise
--     put the first marks back.)
--   marking_review_accept (20261123000007): only its comment that "a later re-mark of the piece is second-marked as it
--     was drawn" is corrected (a later live marking is; a re-mark never is). The function is otherwise word for word.
--   marking_name_visible (20261123000004, fix round 1): for a remark pass, the exception for the page and the marker's
--     name_seen exclusions are recorded as today (a seen name stays reportable, Phase 3B's Ruling R22), with the same
--     audit row; then, while the re-mark is marking and theirs, remark_return. The script is not taken back
--     (marking_script_take_back_as would leave it needing attention and on hold) and no name_visible alert is raised
--     (an open alert blocks the approval): named risk (a). Every other pass is as before.
--   marking_give_back (20261123000006, fix round 1): the re-marker's own remark pass, held, on the approved, closed
--     exam: remark_return for the whole re-mark, audited marking_given_back with the reason, as today. Any other pass on
--     a closed exam is still refused (marking_closed).
-- Looked at and left alone: marking_next, marking_units_offered, marking_units_free, marking_units_pick (live, second,
--   practice and seed only; a closed exam is refused first); marking_assign (live and second only); marking_my_work (a
--   held remark pass lists its exam, closed, with no Next script, and the piece to open, with the keys of any piece);
--   marking_save (its refusals come from marking_work_blocked; after submit it calls marking_after_change, which does
--   nothing for a re-mark); marking_after_submit (nothing for a re-mark); marking_picture_paths (its first branch is
--   marking_work_blocked); marking_approval_blocks, marking_approval_get; marker_payable.
-- Nothing family-facing carries a mark, a marker or another candidate: the email names the exam only, and my_result
--   reads the published snapshot (Ruling R13) and the request's state (Ruling R21).
--
-- Lock order (Phase 4A): marker advisory key -> exam_marking -> exam_results -> booking advisory lock -> script rows in
-- id order -> units in id order -> assignments and markings -> marking_reviews -> final_marks -> results (in booking id
-- order) -> result_versions -> remark_requests -> exam_markers; the email is queued last.
--   remark_markers: reads only.
--   remark_assign: the marker's key (shared, as marking_assign), the exam's marking row (share), its results row
--     (share: a withdrawal waits), the booking's lock, the script's row, its pieces in id order, then the request (for
--     update); then the assignments and markings it makes.
--   remark_take_back: the re-marker's key (shared), the exam's marking row (share), its results row (share), the
--     booking's lock, the script's row, its pieces in id order, their remark markings in id order (for update), then the
--     request (for update); the assignments and markings are then ended and set aside. A completing submit and a
--     take-back take turns on these: whichever is second finds the request done (invalid_state) or its marking set aside
--     (conflict).
--   marking_name_visible of a remark pass: as before (the marker's key exclusive, marking_script_lock: the exam's
--     marking row, the booking's lock, the script's row and its pieces in id order; their markings of the script in id
--     order), then the request (for update).
--   marking_give_back of a remark pass: the exam's marking row (share), the booking's lock, the script's row, its pieces
--     in id order, their remark markings in id order, then the request (for update). Other passes: as before.
--   marking_submit of a remark marking (the completing submit): the marker's key (shared), the exam's marking row
--     (share), its results row (update: a withdrawal, a correction or another re-mark's finish of the exam waits), the
--     booking's lock, the script's row, its pieces in id order, their remark markings in id order (its own among them);
--     its assignment ends; then remark_finish: final_marks, the candidate's results row (update), result_versions,
--     the request (update), the notice. Other submits are as before.
--   marking_work_blocked, marking_unit_open, mark_scheme_path_allowed, marking_check_evaluate,
--     marking_final_marks_from: as before (the remark branch reads, and locks nothing).
-- ---------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------
-- Final marks may come from a re-mark.
-- ---------------------------------------------------------------------------------------------
alter table public.final_marks drop constraint final_marks_source_check;
alter table public.final_marks add constraint final_marks_source_check check (source in ('first', 'second', 'lead', 'remark'));

-- ---------------------------------------------------------------------------------------------
-- Notices: the kind remark_done, about a booking and its exam, once per booking.
-- ---------------------------------------------------------------------------------------------
alter table public.script_notices drop constraint script_notices_kind_check;
alter table public.script_notices add constraint script_notices_kind_check
  check (kind in ('receipt', 'needs_attention', 'rejected', 'staff_alert', 'marking_alert', 'marker_paused', 'results_published',
                  'remark_done'));
alter table public.script_notices drop constraint script_notices_owner;
alter table public.script_notices add constraint script_notices_owner check (
  (kind = 'staff_alert' and exam_id is not null and exception_kind is not null)
  or (kind = 'marking_alert' and exam_id is not null and alert_id is not null)
  or (kind = 'marker_paused' and exam_id is not null)
  or (kind in ('results_published', 'remark_done') and booking_id is not null and exam_id is not null)
  or (kind not in ('staff_alert', 'marking_alert', 'marker_paused', 'results_published', 'remark_done') and submission_id is not null));
create unique index script_notices_once_per_remark on public.script_notices (booking_id) where kind = 'remark_done';

-- ---------------------------------------------------------------------------------------------
-- Internal (4A Ruling R25): a name shows on the script: an open name_visible exception of the script, or of a page it
-- shows (marking_script_pages), so staff have not yet masked it. A blind re-mark is offered and given to nobody then.
-- ---------------------------------------------------------------------------------------------
create function public.remark_name_showing(p_script uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.script_exceptions e
    where e.kind = 'name_visible' and e.state = 'open'
      and (e.script_id = p_script or e.page_id in (select x.page_id from public.marking_script_pages(p_script) x)))
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal (Call 17): p_marker may re-mark the script now (see the header). False for a script that does not exist.
-- ---------------------------------------------------------------------------------------------
create function public.remark_marker_ok(p_script uuid, p_marker uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.is_marker_for(p_marker, e.subject_id)
      and not public.marking_marker_paused(s.exam_id, p_marker)
      and not public.marking_marker_blocked(p_marker, b.student_id)
      -- No name seen for the candidate: on no piece of any script of theirs.
      and not exists (select 1 from public.marking_unit_exclusions x
                      join public.marking_units w on w.id = x.unit_id
                      join public.scripts ws on ws.id = w.script_id
                      join public.bookings wb on wb.id = ws.booking_id
                      where x.marker_id = p_marker and x.reason = 'name_seen' and wb.student_id = b.student_id)
      -- Never marked, second-marked or held the script: no marking and no hold of theirs of any other kind on any of
      -- its pieces, in any state; and (4A Ruling R22) no re-mark of it taken from them: only their re-mark that stands
      -- (in progress or submitted, held until submitted) does not count.
      and not exists (select 1 from public.markings m join public.marking_units w on w.id = m.unit_id
                      where w.script_id = s.id and m.marker_id = p_marker and (m.kind <> 'remark' or m.status = 'set_aside'))
      and not exists (select 1 from public.marking_assignments a join public.marking_units w on w.id = a.unit_id
                      where w.script_id = s.id and a.marker_id = p_marker
                        and (a.kind <> 'remark' or (a.ended_at is not null and a.end_reason is distinct from 'submitted')))
      -- Never reviewed it: no review of it closed by them, and (Ruling R14) not the subject's lead when it has a review.
      and not exists (select 1 from public.marking_reviews r join public.marking_units w on w.id = r.unit_id
                      where w.script_id = s.id and r.closed_by = p_marker)
      and not (public.is_lead_for(p_marker, e.subject_id)
               and exists (select 1 from public.marking_reviews r join public.marking_units w on w.id = r.unit_id
                           where w.script_id = s.id))
    from public.scripts s
    join public.bookings b on b.id = s.booking_id
    join public.exams e on e.id = s.exam_id
    where s.id = p_script), false)
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal: as 20261123000012, the one rule, and (Phase 4A Task 9) the remark branch, a part of its own: a re-mark pass
-- is only ever a piece of a script whose re-mark request is marking and given to p_marker, while the exam's results are
-- published (and its marking approved), the script is checked and not taken back, the piece is not on hold, and the
-- marker may still re-mark the script (remark_marker_ok, Call 17). The exam's marking being closed does not stop it
-- (approval closes marking); nothing else of the rule applies to it. The rest is word for word: the pieces of the exam
-- (p_unit: that one only) that p_marker may be given as a p_kind pass, whatever the piece's own state and its live
-- holder. Each piece comes with its group and its script.
--   Every kind (live, second, practice, seed): the exam's marking is open and not closed, the marker is approved for its
--   subject and not paused on the exam (read once); the piece is not on hold; its script was not taken back; the marker
--   has no declared conflict or tutor link with the candidate; they hold no open assignment of another kind on it and
--   no marking of theirs of another kind stands on it (one pass per marker).
--   live, second and seed: the marker is cleared for live marking on the exam (marking_marker_cleared).
--   live: the script is ready to mark or being marked; for Next script only (p_next), they did not see a name on it.
--   second: the script is being marked, marked or checked; the piece waits for a second marking (check_state); nobody
--   else holds its second pass and no second marking of another marker is submitted on it; they did not see a name on
--   it, whoever hands it out; (Ruling R14) they are not the subject's lead or a staff admin when the piece has a
--   review (read once per call: whether they are is asked once, the piece's reviews only then); and they closed no
--   review of it.
--   practice and seed: the script is being marked, marked or checked; the piece is a standard of that use, not retired
--   and not set by this marker; no attempt of theirs on it is submitted; they never had a marking or a hold of another
--   kind on it, in any state (one who held the script live would know it again); they did not see a name on it.
--   remark: above.
-- One piece is found by its key, a practice or seeded one from the exam's standards, a re-mark from its request: the
-- exam's pieces are scanned only for a live or second pass with p_unit null.
-- ---------------------------------------------------------------------------------------------
create or replace function public.marking_units_allowed(p_exam uuid, p_marker uuid, p_kind public.marking_kind, p_next boolean,
  p_unit uuid default null)
returns table (unit_id uuid, group_id uuid, script_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.group_id, u.script_id
  from (
    select v.id, v.group_id, v.script_id, v.on_hold, v.check_state from public.marking_units v
    where p_unit is null and p_kind in ('live', 'second') and v.exam_id = p_exam
    union all
    -- A practice or seeded pass is only ever one of the exam's standards: the exam's pieces are not scanned for it.
    select v.id, v.group_id, v.script_id, v.on_hold, v.check_state
    from public.marking_standards st join public.marking_units v on v.id = st.unit_id
    where p_unit is null and p_kind in ('practice', 'seed') and st.exam_id = p_exam and st.use = p_kind::text
      and st.retired_at is null and v.exam_id = p_exam
    union all
    select v.id, v.group_id, v.script_id, v.on_hold, v.check_state from public.marking_units v
    where v.id = p_unit and v.exam_id = p_exam
  ) u
  join public.scripts s on s.id = u.script_id
  join public.bookings b on b.id = s.booking_id
  where p_kind in ('live', 'second', 'practice', 'seed')
    and not u.on_hold
    and s.taken_back_at is null
    and case when p_kind = 'live' then s.state in ('ready_to_mark', 'marking')
             when p_kind = 'second' then s.state in ('marking', 'marked', 'checked') and u.check_state = 'waiting_second'
                  -- Nobody else has the second pass: no other holder, no other second marking submitted.
                  and not exists (select 1 from public.marking_assignments x
                                  where x.unit_id = u.id and x.kind = 'second' and x.ended_at is null and x.marker_id <> p_marker)
                  and not exists (select 1 from public.markings k
                                  where k.unit_id = u.id and k.kind = 'second' and k.marker_id <> p_marker
                                    and k.status = 'submitted')
                  -- 3B Task 7 (Ruling R14): the subject's lead or a staff admin may have seen its first marking through
                  -- a review: no second pass for them on a piece with any review.
                  and not ((select public.is_lead_for(p_marker, e.subject_id)
                                   or exists (select 1 from public.profiles p where p.id = p_marker and p.role in ('owner', 'admin'))
                            from public.exams e where e.id = p_exam)
                           and exists (select 1 from public.marking_reviews r where r.unit_id = u.id))
                  -- The final review's issue 12: nor for one who closed a review of it (a lead then, not now, too).
                  and not exists (select 1 from public.marking_reviews r where r.unit_id = u.id and r.closed_by = p_marker)
             -- 3B Task 5: a practice or seeded pass: the piece is a standard of that use, not retired and not set by
             -- this marker, and no attempt of theirs on it is submitted (each once per marker); nor did they ever have
             -- a marking or a hold of another kind on it, in any state (one who held the script live would know it).
             else s.state in ('marking', 'marked', 'checked')
                  and exists (select 1 from public.marking_standards st
                              where st.unit_id = u.id and st.use = p_kind::text and st.retired_at is null and st.set_by <> p_marker)
                  and not exists (select 1 from public.markings k
                                  where k.unit_id = u.id and k.marker_id = p_marker and k.kind = p_kind and k.status = 'submitted')
                  and not exists (select 1 from public.markings k
                                  where k.unit_id = u.id and k.marker_id = p_marker and k.kind <> p_kind)
                  and not exists (select 1 from public.marking_assignments x
                                  where x.unit_id = u.id and x.marker_id = p_marker and x.kind <> p_kind) end
    -- Read once: the exam's marking is open and not closed, and the marker is approved for its subject; 3B Task 5: they
    -- are not paused on the exam and, for every kind but practice, are cleared for live marking on it.
    and exists (select 1 from public.exams e join public.exam_marking m on m.exam_id = e.id
                where e.id = p_exam and m.opened_at is not null and m.closed_at is null
                  and public.is_marker_for(p_marker, e.subject_id)
                  and not public.marking_marker_paused(p_exam, p_marker)
                  and (p_kind = 'practice' or public.marking_marker_cleared(p_exam, p_marker)))
    -- marking_marker_blocked: a declared conflict or a tutor link.
    and not exists (select 1 from public.marker_conflicts c where c.marker_id = p_marker and c.student_id = b.student_id)
    and not exists (select 1 from public.tutor_students t where t.tutor_id = p_marker and t.student_id = b.student_id)
    -- A name they saw: Next script never offers the piece; nobody gives them any other kind of pass on it.
    and not ((p_next or p_kind <> 'live')
             and exists (select 1 from public.marking_unit_exclusions x where x.unit_id = u.id and x.marker_id = p_marker))
    -- One pass on a piece per marker: no marking of theirs of another kind stands on it, and they hold no other kind.
    and not exists (select 1 from public.markings k
                    where k.unit_id = u.id and k.marker_id = p_marker and k.kind <> p_kind and k.status <> 'set_aside')
    and not exists (select 1 from public.marking_assignments x
                    where x.unit_id = u.id and x.marker_id = p_marker and x.kind <> p_kind and x.ended_at is null)
  union all
  -- Phase 4A Task 9: a re-mark pass (see above), found from its request.
  select u.id, u.group_id, u.script_id
  from public.remark_requests q
  join public.exam_results er on er.exam_id = q.exam_id
  join public.exam_marking em on em.exam_id = q.exam_id
  join public.scripts s on s.booking_id = q.booking_id
  join public.marking_units u on u.script_id = s.id
  where p_kind = 'remark' and q.exam_id = p_exam and q.state = 'marking' and q.marker_id = p_marker
    and er.state = 'published' and em.approved_at is not null
    and (p_unit is null or u.id = p_unit) and u.exam_id = p_exam and not u.on_hold
    and s.state = 'checked' and s.taken_back_at is null
    and public.remark_marker_ok(s.id, p_marker)
$$;

-- ---------------------------------------------------------------------------------------------
-- marking_work_blocked: as 20261123000006, and (Phase 4A Task 9) for a remark pass the last test is whether its re-mark
-- may still be worked (the remark branch of marking_units_allowed), not whether the exam's marking is open: the re-mark
-- is worked on an approved, closed exam, and is closed (marking_closed) once it may not. Why the caller may not work on
-- the piece at p_now (null: they may), the first of:
--   not_found;
--   forbidden: they neither hold it nor have a marking on it that is not set aside, and no marking of theirs on it was
--     set aside; or they are no longer approved for the subject (is_marker_for), or are now blocked for the candidate
--     (marking_marker_blocked);
--   paused;
--   on_hold;
--   hold_expired: their marking was set aside and they have no pass on it, or it is in progress and they hold the
--     piece no more or their hold ran out (a submitted marking needs no hold);
--   forbidden: the script is not ready to mark, being marked, marked or checked (or was taken back);
--   pictures_updating: a file holding its pages is being prepared or remasked (marking_script_busy);
--   marking_closed (a remark pass: its re-mark may not be worked now).
-- ---------------------------------------------------------------------------------------------
create or replace function public.marking_work_blocked(p_unit uuid, p_user uuid, p_now timestamptz)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := public.paper_clock(p_now);
  v_u public.marking_units%rowtype;
  v_x public.scripts%rowtype;
  v_hold timestamptz;
  v_held boolean;
  v_status text;
  v_kind public.marking_kind;
  v_subject bigint;
  v_student uuid;
  v_m public.exam_marking%rowtype;
begin
  select * into v_u from public.marking_units u where u.id = p_unit;
  if not found then
    return 'not_found';
  end if;
  select p.assignment_id is not null, p.hold_until, p.status, p.kind into v_held, v_hold, v_status, v_kind
  from public.marking_pass(p_unit, p_user) p;
  v_held := coalesce(v_held, false);
  if not v_held and v_status is null then
    -- No pass: a marking of theirs set aside is told its hold ended, as before.
    select m.status into v_status from public.markings m where m.unit_id = p_unit and m.marker_id = p_user limit 1;
  end if;
  if not v_held and v_status is null then
    return 'forbidden';
  end if;
  select * into v_x from public.scripts s where s.id = v_u.script_id;
  select e.subject_id into v_subject from public.exams e where e.id = v_u.exam_id;
  select b.student_id into v_student from public.bookings b where b.id = v_x.booking_id;
  if not public.is_marker_for(p_user, v_subject) or public.marking_marker_blocked(p_user, v_student) then
    return 'forbidden';
  end if;
  -- 3B Task 5: the pause stops a marker's work on the exam at once: every pass of theirs that is not submitted.
  if v_status is distinct from 'submitted' and public.marking_marker_paused(v_u.exam_id, p_user) then
    return 'paused';
  end if;
  if v_u.on_hold then
    return 'on_hold';
  end if;
  if v_status is not distinct from 'set_aside'
     or (v_status is distinct from 'submitted' and (not v_held or coalesce(v_hold < v_now, false))) then
    return 'hold_expired';
  end if;
  if v_x.state not in ('ready_to_mark', 'marking', 'marked', 'checked') or v_x.taken_back_at is not null then
    return 'forbidden';
  end if;
  if public.marking_script_busy(v_u.script_id) then
    return 'pictures_updating';
  end if;
  -- Phase 4A Task 9: a re-mark is worked on the approved, closed exam while its re-mark may still be given to them.
  if v_kind = 'remark' then
    if not exists (select 1 from public.marking_units_allowed(v_u.exam_id, p_user, 'remark', false, p_unit)) then
      return 'marking_closed';
    end if;
    return null;
  end if;
  select * into v_m from public.exam_marking m where m.exam_id = v_u.exam_id;
  if v_m.opened_at is null or v_m.closed_at is not null then
    return 'marking_closed';
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- marking_unit_open: as 20261123000006, and (Phase 4A Task 9) unit.closed for a remark pass says whether its work is
-- closed (marking_work_blocked refused it: a re-mark finished, or one whose results are not published), not whether the
-- exam's marking closed, so the re-marker's screen is not read only on the approved exam. The piece for its holder
-- (the first open makes their marking, of the kind of their assignment, with the pages key; a Next script hold is
-- renewed to 2 hours from now) or for the marker of its submitted marking (read only once marking has closed:
-- unit.closed). The answer has the same keys for every kind of pass, and carries only the caller's own marking: never
-- another marker's marks, total, annotations or note; a seeded pass answers as a live one does. Refusals
-- (marking_work_blocked): invalid_input, not_found, forbidden, paused, on_hold, hold_expired, pictures_updating,
-- marking_closed. Returns {ok, unit:{id, exam_title, paper, subject, script_number, index_number, group_label,
-- deadline, hold_until, closed}, marking:{id, rev, status, lead_note, total, max_total, pages_changed, practice,
-- sent_back_note}, structure:{version, questions, option_groups, mark_scheme_file}, pages:[{n, page_id, copy_page,
-- extra, rotation, has_picture}], marks:[{question_id, mark, na}], annotations:[{id, page_id, kind, x, y, points, text,
-- question_id}]}. Nothing in it names the candidate.
-- ---------------------------------------------------------------------------------------------
create or replace function public.marking_unit_open(p_unit uuid, p_now timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := public.paper_clock(p_now);
  v_u public.marking_units%rowtype;
  v_x public.scripts%rowtype;
  v_e public.exams%rowtype;
  v_m public.exam_marking%rowtype;
  v_p record;
  v_a public.marking_assignments%rowtype;
  v_mk public.markings%rowtype;
  v_why text;
  v_pages jsonb;
begin
  if p_unit is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('marker:' || v_actor::text, 0));
  select * into v_u from public.marking_units u where u.id = p_unit;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- Ruling R9: the exam's marking row, the script's row, the piece's, then its assignment and marking.
  select * into v_m from public.exam_marking m where m.exam_id = v_u.exam_id for share;
  select * into v_x from public.scripts s where s.id = v_u.script_id for no key update;
  select * into v_u from public.marking_units u where u.id = p_unit for update;
  select * into v_p from public.marking_pass(p_unit, v_actor);
  select * into v_mk from public.markings m where m.id = v_p.marking_id for update;
  v_why := public.marking_work_blocked(p_unit, v_actor, v_now);
  if v_why is not null and not (v_why = 'marking_closed' and v_mk.status = 'submitted') then
    return jsonb_build_object('ok', false, 'code', v_why);
  end if;

  select * into v_a from public.marking_assignments a where a.id = v_p.assignment_id for update;
  if v_mk.id is null then
    insert into public.markings (unit_id, kind, marker_id, pages_key)
    values (p_unit, v_p.kind, v_actor, public.marking_pages_key(v_u.script_id))
    returning * into v_mk;
    if v_p.kind = 'live' then
      perform public.marking_script_state(v_u.script_id);
    end if;
  end if;
  if v_a.how = 'next' then
    update public.marking_assignments set hold_until = v_now + interval '2 hours' where id = v_a.id returning * into v_a;
  end if;
  select * into v_e from public.exams e where e.id = v_u.exam_id;

  select coalesce(jsonb_agg(jsonb_build_object('n', x.n, 'page_id', x.page_id, 'copy_page', x.copy_page, 'extra', x.extra,
                                               'rotation', x.rotation, 'has_picture', x.marking_path is not null) order by x.n), '[]'::jsonb)
  into v_pages
  from public.marking_script_pages(v_u.script_id) x;

  return jsonb_build_object(
    'ok', true,
    'unit', jsonb_build_object(
      'id', v_u.id,
      'exam_title', v_e.title,
      'paper', v_e.paper,
      'subject', (select s.name from public.subjects s where s.id = v_e.subject_id),
      'script_number', v_x.number,
      'index_number', (select d.index_number from public.bookings b join public.student_details d on d.profile_id = b.student_id
                       where b.id = v_x.booking_id),
      'group_label', (select g.label from public.question_groups g where g.id = v_u.group_id),
      'deadline', v_m.deadline,
      'hold_until', v_a.hold_until,
      -- Phase 4A Task 9: a re-mark is read only once its work is closed, not because the approved exam's marking is.
      'closed', case when v_mk.kind = 'remark' then v_why is not null else v_m.closed_at is not null end),
    'marking', jsonb_build_object(
      'id', v_mk.id, 'rev', v_mk.rev, 'status', v_mk.status, 'lead_note', v_mk.lead_note, 'total', v_mk.total,
      'max_total', public.marking_unit_max_total(p_unit), 'pages_changed', v_mk.pages_changed_at is not null,
      'practice', v_mk.kind = 'practice', 'sent_back_note', v_mk.sent_back_note),
    'structure', jsonb_build_object(
      'version', coalesce(v_m.structure_version, 0),
      'questions', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', q.id, 'parent_id', q.parent_id, 'label', q.label, 'position', q.position, 'max_mark', q.max_mark,
            'mark_step', q.mark_step, 'levels', q.levels, 'pages', to_jsonb(q.pages), 'areas', q.areas, 'group_id', q.group_id,
            'option_group_id', q.option_group_id, 'guidance', q.guidance, 'alternatives', q.alternatives,
            'points', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'marks', p.marks,
                                                                    'marks_to', p.marks_to, 'text', p.text) order by p.position)
                                from public.mark_scheme_points p where p.question_id = q.id), '[]'::jsonb))
          order by t.path)
        from public.marking_unit_questions(p_unit) t join public.exam_questions q on q.id = t.question_id), '[]'::jsonb),
      'option_groups', coalesce((
        select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'choose', o.choose) order by o.label, o.id)
        from public.exam_option_groups o
        where o.id in (select q.option_group_id from public.marking_unit_questions(p_unit) t
                       join public.exam_questions q on q.id = t.question_id)), '[]'::jsonb),
      'mark_scheme_file', (select jsonb_build_object('id', f.id, 'storage_path', f.storage_path)
                           from public.exam_mark_scheme_files f where f.exam_id = v_u.exam_id and f.state = 'stored'
                           order by f.uploaded_at desc limit 1)),
    'pages', v_pages,
    'marks', coalesce((
      select jsonb_agg(jsonb_build_object('question_id', m.question_id, 'mark', m.mark, 'na', m.not_attempted) order by t.path)
      from public.question_marks m join public.marking_unit_questions(p_unit) t on t.question_id = m.question_id
      where m.marking_id = v_mk.id), '[]'::jsonb),
    'annotations', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'page_id', a.page_id, 'kind', a.kind, 'x', a.x, 'y', a.y, 'points', a.points,
                                          'text', a.text, 'question_id', a.question_id) order by a.created_at, a.id)
      from public.page_annotations a
      where a.marking_id = v_mk.id and a.deleted_at is null
        and exists (select 1 from jsonb_array_elements(v_pages) p
                    where (p ->> 'page_id')::uuid = a.page_id and (p ->> 'rotation')::int = a.page_rotation)), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- mark_scheme_path_allowed: as 20261123000004, and (Phase 4A Task 9) the holder of a remark pass of the exam that may
-- still be worked (the remark branch of marking_units_allowed) reads its stored PDF, though the approved exam's marking
-- is closed. Editors (structure_can_edit) keep their access; an approved marker of the exam's subject reads the stored
-- PDF only while its marking is open, and only as the subject's lead or with a piece they hold, or a marking of theirs
-- not set aside, of any kind, of that exam.
-- ---------------------------------------------------------------------------------------------
create or replace function public.mark_scheme_path_allowed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.exam_mark_scheme_files f
    join public.exams e on e.id = f.exam_id
    where f.storage_path = p_name and f.state = 'stored'
      and (public.structure_can_edit((select auth.uid()), f.exam_id)
           or (public.is_marker_for((select auth.uid()), e.subject_id)
               and exists (select 1 from public.exam_marking m
                           where m.exam_id = f.exam_id and m.opened_at is not null and m.closed_at is null)
               and (public.is_lead_for((select auth.uid()), e.subject_id)
                    or exists (select 1 from public.marking_assignments a
                               join public.marking_units u on u.id = a.unit_id
                               where u.exam_id = f.exam_id and a.marker_id = (select auth.uid()) and a.ended_at is null)
                    or exists (select 1 from public.markings x
                               join public.marking_units u on u.id = x.unit_id
                               where u.exam_id = f.exam_id and x.marker_id = (select auth.uid()) and x.status <> 'set_aside')))
           -- Phase 4A Task 9: a re-mark of the exam the caller holds and may still work.
           or exists (select 1 from public.marking_assignments a
                      join public.marking_units u on u.id = a.unit_id
                      where u.exam_id = f.exam_id and a.marker_id = (select auth.uid()) and a.kind = 'remark' and a.ended_at is null
                        and exists (select 1 from public.marking_units_allowed(f.exam_id, (select auth.uid()), 'remark', false, u.id)))))
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal: as 20261123000005, and (Phase 4A Task 9) a remark marking's final marks have source remark. The piece's
-- final marks become p_marking's (source first for a live marking, second for a second one, remark for a re-mark), for
-- each leaf of the piece the marking has a mark or NR for; set by the caller, for p_reason. Only what differs is
-- written, each write with its history row; a final mark the marking does not give is removed (a reason set around this
-- call is put back afterwards).
-- ---------------------------------------------------------------------------------------------
create or replace function public.marking_final_marks_from(p_unit uuid, p_marking uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source text;
  v_outer text := current_setting('stem.final_marks_reason', true);
begin
  select case m.kind when 'live' then 'first' when 'second' then 'second' when 'remark' then 'remark' end into v_source
  from public.markings m where m.id = p_marking;
  insert into public.final_marks as f (unit_id, question_id, mark, not_attempted, source, set_by, set_at, reason)
  select p_unit, q.question_id, m.mark, m.not_attempted, v_source, auth.uid(), now(), p_reason
  from public.marking_unit_questions(p_unit) q
  join public.question_marks m on m.marking_id = p_marking and m.question_id = q.question_id
  where q.leaf
  on conflict (unit_id, question_id) do update
  set mark = excluded.mark, not_attempted = excluded.not_attempted, source = excluded.source, set_by = excluded.set_by,
    set_at = excluded.set_at, reason = excluded.reason
  where (f.mark, f.not_attempted, f.source) is distinct from (excluded.mark, excluded.not_attempted, excluded.source);
  if exists (select 1 from public.final_marks f
             where f.unit_id = p_unit
               and not exists (select 1 from public.marking_unit_questions(p_unit) q
                               join public.question_marks m on m.marking_id = p_marking and m.question_id = q.question_id
                               where q.leaf and q.question_id = f.question_id)) then
    perform set_config('stem.final_marks_reason', p_reason, true);
    delete from public.final_marks f
    where f.unit_id = p_unit
      and not exists (select 1 from public.marking_unit_questions(p_unit) q
                      join public.question_marks m on m.marking_id = p_marking and m.question_id = q.question_id
                      where q.leaf and q.question_id = f.question_id);
    perform set_config('stem.final_marks_reason', coalesce(v_outer, ''), true);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal: as 20261123000007, the piece's check, worked out again (20261123000005's header, rules 1 to 6), and (Phase
-- 4A Task 9) a finished re-mark stands: it reads the live and second markings only, so a re-mark is never sampled,
-- compared or sent to the lead; and when the piece's re-mark is done (the booking's request is done and its remark
-- marking of this piece submitted), the final marks written where the first marking's would be (rules 3 accepted, 5
-- within tolerance, 6) are the re-mark's, with the reason "Re-mark", and the final marking is the re-mark. The rest is
-- word for word: rule 1 also withdraws an open sample review; rule 3 also finds a closed sample review with outcome
-- lead_marks (as marking_unit_settled); accepted writes the first marks as final marks only when it makes the piece
-- checked, so a final mark the lead changed afterwards stands; and (Ruling R15) an open paused marker's review is kept
-- on the piece's submitted second marking, one submitted while it is open included. Sets the piece's check_state,
-- second_wanted (decided once), checked_at (when it became checked) and final_marking_id (the marking its final marks
-- came from; null unless checked), writes or removes its final marks, opens or withdraws its reviews, and then its
-- script's state follows. The caller holds the script's and the piece's rows. Returns the check state.
-- ---------------------------------------------------------------------------------------------
create or replace function public.marking_check_evaluate(p_unit uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_u public.marking_units%rowtype;
  v_m public.exam_marking%rowtype;
  v_first public.markings%rowtype;
  v_second public.markings%rowtype;
  v_r public.marking_reviews%rowtype;
  v_wanted boolean;
  v_state text;
  v_final uuid;
  v_remark uuid;
begin
  select * into v_u from public.marking_units u where u.id = p_unit;
  if not found then
    return null;
  end if;
  select * into v_first from public.markings m where m.unit_id = p_unit and m.kind = 'live' and m.status <> 'set_aside';
  select * into v_second from public.markings m where m.unit_id = p_unit and m.kind = 'second' and m.status = 'submitted';
  -- Phase 4A Task 9: the piece's finished re-mark, which stands in place of the first marking's marks.
  select m.id into v_remark
  from public.markings m
  join public.scripts s on s.id = v_u.script_id
  join public.remark_requests q on q.booking_id = s.booking_id and q.state = 'done'
  where m.unit_id = p_unit and m.kind = 'remark' and m.status = 'submitted';
  v_wanted := v_u.second_wanted;

  -- The piece's own state counts too: a take-back opens the piece before it sets its marking aside, and the check run
  -- between the two must not see a submitted piece.
  if v_first.id is null or v_first.status <> 'submitted' or v_u.state <> 'submitted' then
    -- (1) Nothing to check: what waited for the lead is withdrawn (3B Task 7: a sample review too).
    update public.marking_reviews r set state = 'closed', outcome = 'withdrawn', closed_by = v_actor, closed_at = now()
    where r.unit_id = p_unit and r.state = 'open' and r.kind in ('difference', 'paused_marker', 'sample');
    v_state := null;
  else
    -- A difference whose markings no longer both stand has nothing left to settle.
    update public.marking_reviews r set state = 'closed', outcome = 'withdrawn', closed_by = v_actor, closed_at = now()
    where r.unit_id = p_unit and r.state = 'open' and r.kind = 'difference'
      and (r.marking_id <> v_first.id or r.second_marking_id is distinct from v_second.id);
    -- 3B Task 7 (Ruling R15): an open paused marker's review follows the piece's submitted second marking, so the lead
    -- sees one submitted while the review waits for them.
    update public.marking_reviews r set second_marking_id = v_second.id
    where r.unit_id = p_unit and r.state = 'open' and r.kind = 'paused_marker' and r.second_marking_id is distinct from v_second.id;
    -- A settle covers only the submission it reviewed (as marking_unit_settled): one closed before this submission does not.
    select r.* into v_r from public.marking_reviews r
    where r.unit_id = p_unit and r.marking_id = v_first.id and r.state = 'closed'
      and ((r.kind in ('difference', 'paused_marker') and r.outcome in ('first_stands', 'second_stands', 'lead_marks', 'accepted'))
           or (r.kind = 'sample' and r.outcome = 'lead_marks'))
      and r.closed_at >= v_first.submitted_at
    order by r.closed_at desc, r.id
    limit 1;
    if exists (select 1 from public.marking_reviews r
               where r.unit_id = p_unit and r.state = 'open' and r.kind in ('difference', 'paused_marker')) then
      v_state := 'to_lead';  -- (2)
    elsif v_r.id is not null then
      -- (3) Settled: the final marks are as the settle wrote them; accepted, the first marks stand, written when the
      -- acceptance makes the piece checked (3B Task 7: a final mark the lead changed afterwards stands).
      v_state := 'checked';
      if v_r.outcome = 'accepted' and v_u.check_state is distinct from 'checked' then
        perform public.marking_final_marks_from(p_unit, coalesce(v_remark, v_first.id),
          case when v_remark is not null then 'Re-mark' else 'Checked: the lead marker accepted the first marking.' end);
        v_final := coalesce(v_remark, v_first.id);
      else
        v_final := coalesce(v_u.final_marking_id, case when v_r.outcome = 'second_stands' then v_r.second_marking_id else v_first.id end);
      end if;
    elsif exists (select 1 from public.exam_markers x
                  where x.exam_id = v_u.exam_id and x.marker_id = v_first.marker_id and x.paused_at is not null) then
      -- (4) The first marker is paused on the exam: the lead looks at it.
      insert into public.marking_reviews (exam_id, unit_id, kind, marking_id, second_marking_id)
      values (v_u.exam_id, p_unit, 'paused_marker', v_first.id, v_second.id);
      v_state := 'to_lead';
    else
      -- (5) Second-marked or not: decided once, from the stored draw, and kept.
      if v_wanted is null then
        select * into v_m from public.exam_marking m where m.exam_id = v_u.exam_id;
        v_wanted := coalesce(v_m.double_marking, true) and v_u.sample_draw < coalesce(v_m.sample_percent, 10) / 100.0;
      end if;
      if not v_wanted then
        -- (6)
        v_state := 'checked';
        perform public.marking_final_marks_from(p_unit, coalesce(v_remark, v_first.id),
          case when v_remark is not null then 'Re-mark' else 'Checked: not second-marked.' end);
        v_final := coalesce(v_remark, v_first.id);
      elsif v_second.id is null then
        v_state := 'waiting_second';
      elsif coalesce((public.marking_compare(v_first.id, v_second.id) ->> 'within')::boolean, false) then
        v_state := 'checked';
        perform public.marking_final_marks_from(p_unit, coalesce(v_remark, v_first.id),
          case when v_remark is not null then 'Re-mark' else 'Checked: the second marking is within tolerance.' end);
        v_final := coalesce(v_remark, v_first.id);
      else
        insert into public.marking_reviews (exam_id, unit_id, kind, marking_id, second_marking_id)
        values (v_u.exam_id, p_unit, 'difference', v_first.id, v_second.id);
        v_state := 'to_lead';
      end if;
    end if;
  end if;

  -- Only a checked piece has final marks.
  if v_state is distinct from 'checked' then
    perform public.marking_final_marks_remove(p_unit,
      case when v_state is null then 'The first marking is no longer submitted.'
           when v_state = 'waiting_second' then 'Waiting for a second marker.'
           else 'With the lead marker.' end);
  end if;
  update public.marking_units u
  set check_state = v_state, second_wanted = v_wanted,
    checked_at = case when v_state = 'checked' then coalesce(case when u.check_state = 'checked' then u.checked_at end, now()) end,
    final_marking_id = case when v_state = 'checked' then v_final end
  where u.id = p_unit
    and (u.check_state, u.second_wanted, u.final_marking_id)
        is distinct from (v_state, v_wanted, case when v_state = 'checked' then v_final end);
  perform public.marking_script_state(v_u.script_id);
  return v_state;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- marking_review_accept: as 20261123000007, word for word but for one comment, corrected (a later live marking of the
-- piece is second-marked as it was drawn; a Phase 4A re-mark never is). The lead (or an admin) accepts an open
-- paused-marker or sample review; the reason is optional and, given, 3 to 300 characters (reason_required). The review
-- closes as accepted. A paused marker's piece is then evaluated: rule 3 checks it on its first marks, without a second
-- marking; first (Ruling R15) a second pass not yet submitted ends (its hold ends and its marking in progress is set
-- aside, switched_off; audited marking_second_ended), second_wanted is kept and a submitted second marking stands. A
-- sample review leaves the piece and its script as they are. Refused: invalid_input; not_found; forbidden,
-- conflict_of_interest; reason_required; wrong_kind (a difference is settled instead); marking_approved; conflict with
-- reason settled (the review is closed). Audited marking_review_accepted. Returns {ok, check_state}.
-- ---------------------------------------------------------------------------------------------
create or replace function public.marking_review_accept(p_review uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_given text := nullif(btrim(coalesce(p_reason, '')), '');
  v_reason text := public.script_resolution_reason(p_reason);
  v_r public.marking_reviews%rowtype;
  v_u public.marking_units%rowtype;
  v_why text;
  v_state text;
  v_ended boolean;
begin
  if p_review is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  select * into v_r from public.marking_reviews r where r.id = p_review;
  if not found then
    return jsonb_build_object('ok', false, 'code', case when public.is_staff_admin() then 'not_found' else 'forbidden' end);
  end if;
  v_why := public.marking_review_refusal(v_r.unit_id);
  if v_why is not null then
    return jsonb_build_object('ok', false, 'code', v_why);
  end if;
  if v_given is not null and v_reason is null then
    return jsonb_build_object('ok', false, 'code', 'reason_required');
  end if;
  if v_r.kind not in ('paused_marker', 'sample') then
    return jsonb_build_object('ok', false, 'code', 'wrong_kind');
  end if;

  -- Ruling R9: the exam's marking row, the booking's lock, the script's row and its pieces, every marking of the piece
  -- (Ruling R15), the review.
  select * into v_u from public.marking_units u where u.id = v_r.unit_id;
  perform public.marking_script_lock(v_u.script_id);
  perform 1 from public.markings m where m.unit_id = v_r.unit_id order by m.id for update;
  select * into v_r from public.marking_reviews r where r.id = p_review for update;
  if exists (select 1 from public.exam_marking m where m.exam_id = v_r.exam_id and m.approved_at is not null) then
    return jsonb_build_object('ok', false, 'code', 'marking_approved');
  end if;
  if v_r.state <> 'open' then
    return jsonb_build_object('ok', false, 'code', 'conflict', 'reason', 'settled');
  end if;

  -- Ruling R15: a paused marker's piece is checked without a second marking. A second pass not submitted ends: its hold
  -- ends and its marking in progress is set aside (switched_off; unpaid, Ruling R1). A submitted one stands. Whether a
  -- second marking is wanted is kept: a later live marking of the piece (after a take-back, say) is second-marked as it
  -- was drawn. A Phase 4A re-mark (kind remark) is never second-marked.
  if v_r.kind = 'paused_marker' then
    with ended as (
      update public.marking_assignments a set ended_at = now(), end_reason = 'switched_off'
      where a.unit_id = v_r.unit_id and a.kind = 'second' and a.ended_at is null
      returning a.marker_id
    ),
    set_aside as (
      update public.markings m set status = 'set_aside', set_aside_at = now(), set_aside_reason = 'switched_off'
      where m.unit_id = v_r.unit_id and m.kind = 'second' and m.status = 'in_progress'
      returning m.marker_id
    )
    select (select count(*) from ended) + (select count(*) from set_aside) > 0 into v_ended;
    if v_ended then
      insert into public.audit_log (actor_id, action, target_type, target_id, reason)
      values (v_actor, 'marking_second_ended', 'marking_unit', v_r.unit_id,
        'The lead marker accepted a paused marker''s script: its second marking in progress is no longer needed.');
    end if;
  end if;
  update public.marking_reviews r
  set state = 'closed', outcome = 'accepted', reason = v_reason, closed_by = v_actor, closed_at = now()
  where r.id = p_review;
  if v_r.kind = 'paused_marker' then
    v_state := public.marking_check_evaluate(v_r.unit_id);
  else
    select u.check_state into v_state from public.marking_units u where u.id = v_r.unit_id;
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'marking_review_accepted', 'marking_unit', v_r.unit_id, v_r.kind || coalesce('; reason: ' || v_reason, ''));
  return jsonb_build_object('ok', true, 'check_state', v_state);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal: the re-mark of the script is finished, when every piece of it has its remark marking submitted by the
-- request's marker (see the header); otherwise nothing is done. The caller (marking_submit) holds, in this order, the
-- exam's marking row, its results row (for update), the booking's lock, the script's row, its pieces and their remark
-- markings; this takes the final marks, the candidate's results row, result_versions and the request, then queues the
-- email. It raises, so the submit is undone, rather than finish while the exam's results are not published (the
-- re-mark's work is closed then, so this is not reached). Returns whether it finished the re-mark.
-- ---------------------------------------------------------------------------------------------
create function public.remark_finish(p_script uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_x public.scripts%rowtype;
  v_q public.remark_requests%rowtype;
  v_r public.results%rowtype;
  v_before numeric;
  v_totals numeric[];
  v_rank int;
  v_changed boolean;
  v_due boolean;
  u record;
begin
  select * into v_x from public.scripts s where s.id = p_script;
  select * into v_q from public.remark_requests q where q.booking_id = v_x.booking_id;
  if v_q.id is null or v_q.state <> 'marking' then
    return false;
  end if;
  -- Every piece of the script has its re-mark submitted by the request's marker.
  if exists (select 1 from public.marking_units w
             where w.script_id = p_script
               and not exists (select 1 from public.markings m
                               where m.unit_id = w.id and m.kind = 'remark' and m.marker_id = v_q.marker_id and m.status = 'submitted')) then
    return false;
  end if;
  if not exists (select 1 from public.exam_results er where er.exam_id = v_x.exam_id and er.state = 'published') then
    raise exception 'remark_finish: the results of the exam are not published';
  end if;

  -- The re-mark's marks become the final marks ("Re-mark"), piece by piece, and its marking each piece's final marking.
  for u in
    select w.id, m.id as marking_id
    from public.marking_units w
    join public.markings m on m.unit_id = w.id and m.kind = 'remark' and m.marker_id = v_q.marker_id and m.status = 'submitted'
    where w.script_id = p_script
    order by w.id
  loop
    perform public.marking_final_marks_from(u.id, u.marking_id, 'Re-mark');
    update public.marking_units w set final_marking_id = u.marking_id where w.id = u.id;
  end loop;

  -- The candidate's result, worked out again from the final marks as preparing does; ranked against the other present
  -- candidates' published totals in the same sitting mode (theirs and the cohort figures stay as published).
  select * into v_r from public.results r where r.booking_id = v_x.booking_id for update;
  v_before := v_r.total;
  perform public.results_write(v_x.exam_id, array[v_x.booking_id]);
  select * into v_r from public.results r where r.id = v_r.id;
  if v_r.status = 'present' and v_r.total is not null then
    select array_agg(t.total) into v_totals from (
      select (v.snapshot ->> 'total')::numeric as total
      from public.results o
      join public.result_versions v on v.result_id = o.id and v.version = o.version
      where o.exam_id = v_x.exam_id and o.id <> v_r.id
        and v.snapshot ->> 'sitting' = v_r.sitting::text and v.snapshot ->> 'status' = 'present' and v.snapshot ->> 'total' is not null
      union all
      select v_r.total) t;
    v_rank := public.result_rank(v_r.total, v_totals);
  end if;
  update public.results r set rank = v_rank, remarked = true where r.id = v_r.id;
  perform public.result_versions_record(v_x.exam_id, array[v_x.booking_id], 'Re-mark', auth.uid(), now());

  -- The request is done; the fee is owed back when the total changed.
  v_changed := v_before is distinct from v_r.total;
  v_due := v_changed and v_q.fee_pence > 0;
  perform 1 from public.remark_requests q where q.id = v_q.id for update;
  update public.remark_requests q
  set state = 'done', done_at = now(), total_before = v_before, total_after = v_r.total, changed = v_changed, refund_due = v_due
  where q.id = v_q.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (auth.uid(), 'remark_done', 'remark_request', v_q.id,
    format('Total %s -> %s', coalesce(v_before::text, 'none'), coalesce(v_r.total::text, 'none'))
      || case when v_due then '; ' || public.remark_pounds(v_q.fee_pence) || ' to refund' else '' end);
  insert into public.script_notices (kind, booking_id, exam_id) values ('remark_done', v_x.booking_id, v_x.exam_id)
  on conflict do nothing;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- marking_submit: as 20261123000004, and (Phase 4A Task 9) a remark marking's submit takes the exam's results row (for
-- update) and the booking's lock before the script's row, and every piece of the script and their remark markings, in
-- id order, after it (the lock order); once the marking is submitted, the submit that completes the last piece's re-mark
-- finishes it (remark_finish). The caller's own marking of any kind: every question of the piece has a mark or NR
-- (incomplete, with missing: their labels). The marking is submitted (with the structure version and the total;
-- pages_changed_at cleared) and its rev moves on; their hold ends (submitted); a live piece is submitted and its script
-- follows (marking_script_state); then marking_after_submit, whose answer is the feedback, while the script's and the
-- piece's rows are held. Refused: invalid_input, forbidden, conflict (set_aside or submitted already, or rev), the
-- refusals of marking_work_blocked, incomplete. Returns {ok, rev, total, max_total, feedback}: the same for every kind.
-- ---------------------------------------------------------------------------------------------
create or replace function public.marking_submit(p_marking uuid, p_rev int, p_now timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := public.paper_clock(p_now);
  v_mk public.markings%rowtype;
  v_u public.marking_units%rowtype;
  v_version int;
  v_why text;
  v_missing jsonb;
  v_feedback text;
begin
  if p_marking is null or p_rev is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('marker:' || v_actor::text, 0));
  select * into v_mk from public.markings m where m.id = p_marking;
  if not found or v_mk.marker_id is distinct from v_actor then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  select * into v_u from public.marking_units u where u.id = v_mk.unit_id;
  -- Ruling R9: the exam's marking row, the script's row, the piece's, then the marking's.
  select m.structure_version into v_version from public.exam_marking m where m.exam_id = v_u.exam_id for share;
  -- Phase 4A Task 9: a re-mark's submit may finish it: the exam's results row and the booking's lock first.
  if v_mk.kind = 'remark' then
    perform 1 from public.exam_results r where r.exam_id = v_u.exam_id for update;
    perform public.script_bookings_lock(array[(select s.booking_id from public.scripts s where s.id = v_u.script_id)]);
  end if;
  perform 1 from public.scripts s where s.id = v_u.script_id for no key update;
  -- Phase 4A Task 9: then every piece of the script, and their re-mark markings (its own among them), in id order.
  if v_mk.kind = 'remark' then
    perform 1 from public.marking_units u where u.script_id = v_u.script_id order by u.id for update;
    perform 1 from public.markings m
    where m.kind = 'remark' and m.unit_id in (select u.id from public.marking_units u where u.script_id = v_u.script_id)
    order by m.id
    for update;
  end if;
  select * into v_u from public.marking_units u where u.id = v_mk.unit_id for update;
  select * into v_mk from public.markings m where m.id = p_marking for update;
  if v_mk.status in ('set_aside', 'submitted') then
    return jsonb_build_object('ok', false, 'code', 'conflict', 'reason', v_mk.status);
  end if;
  v_why := public.marking_work_blocked(v_u.id, v_actor, v_now);
  if v_why is not null then
    return jsonb_build_object('ok', false, 'code', v_why);
  end if;
  if p_rev <> v_mk.rev then
    return jsonb_build_object('ok', false, 'code', 'conflict', 'reason', 'rev', 'rev', v_mk.rev);
  end if;
  v_missing := public.marking_missing(v_mk.id, v_u.id);
  if jsonb_array_length(v_missing) > 0 then
    return jsonb_build_object('ok', false, 'code', 'incomplete', 'missing', v_missing);
  end if;

  update public.markings
  set status = 'submitted', rev = rev + 1, submitted_at = now(), structure_version = coalesce(v_version, 0),
    total = public.marking_total(id), pages_changed_at = null
  where id = v_mk.id
  returning * into v_mk;
  update public.marking_assignments a set ended_at = now(), end_reason = 'submitted'
  where a.unit_id = v_u.id and a.kind = v_mk.kind and a.marker_id = v_actor and a.ended_at is null;
  if v_mk.kind = 'live' then
    update public.marking_units set state = 'submitted' where id = v_u.id;
    perform public.marking_script_state(v_u.script_id);
  end if;
  v_feedback := public.marking_after_submit(v_mk.id);
  -- Phase 4A Task 9: the submit that completes the last piece's re-mark finishes it.
  if v_mk.kind = 'remark' then
    perform public.remark_finish(v_u.script_id);
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id)
  values (v_actor, 'marking_submitted', 'marking', v_mk.id);
  return jsonb_build_object('ok', true, 'rev', v_mk.rev, 'total', v_mk.total, 'max_total', public.marking_unit_max_total(v_u.id),
    'feedback', v_feedback);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- remark_markers: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.remark_markers(p_request uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q public.remark_requests%rowtype;
  v_script uuid;
  v_subject bigint;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_request is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  select * into v_q from public.remark_requests q where q.id = p_request;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_q.state <> 'paid' then
    return jsonb_build_object('ok', false, 'code', 'invalid_state');
  end if;
  if not exists (select 1 from public.exam_results er where er.exam_id = v_q.exam_id and er.state = 'published') then
    return jsonb_build_object('ok', false, 'code', 'being_checked');
  end if;
  select s.id into v_script from public.scripts s where s.booking_id = v_q.booking_id;
  -- 4A Ruling R25: a blind re-mark stays blind: nobody is offered it while a name shows on the script.
  if public.remark_name_showing(v_script) then
    return jsonb_build_object('ok', false, 'code', 'name_visible_open');
  end if;
  select e.subject_id into v_subject from public.exams e where e.id = v_q.exam_id;
  return jsonb_build_object('ok', true, 'markers', coalesce((
    select jsonb_agg(jsonb_build_object('marker_id', t.id, 'name', t.name) order by t.name, t.id)
    from (
      select p.id, coalesce(nullif(btrim(p.first_name || ' ' || p.last_name), ''), 'Marker ' || left(p.id::text, 8)) as name
      from public.marker_approvals a
      join public.profiles p on p.id = a.marker_id
      where a.subject_id = v_subject and public.remark_marker_ok(v_script, a.marker_id)
    ) t), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- remark_assign: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.remark_assign(p_request uuid, p_marker uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_q public.remark_requests%rowtype;
  v_state public.results_state;
  v_x public.scripts%rowtype;
  v_n int := 0;
  u record;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_request is null or p_marker is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  select * into v_q from public.remark_requests q where q.id = p_request;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- The locks (see the header), then every check on what they hold.
  perform pg_advisory_xact_lock_shared(hashtextextended('marker:' || p_marker::text, 0));
  perform 1 from public.exam_marking m where m.exam_id = v_q.exam_id for share;
  select er.state into v_state from public.exam_results er where er.exam_id = v_q.exam_id for share;
  perform public.script_bookings_lock(array[v_q.booking_id]);
  select * into v_x from public.scripts s where s.booking_id = v_q.booking_id for no key update;
  perform 1 from public.marking_units w where w.script_id = v_x.id order by w.id for update;
  select * into v_q from public.remark_requests q where q.id = p_request for update;
  if v_q.state <> 'paid' then
    return jsonb_build_object('ok', false, 'code', 'invalid_state');
  end if;
  if v_state is distinct from 'published' then
    return jsonb_build_object('ok', false, 'code', 'being_checked');
  end if;
  if v_x.id is null or v_x.state <> 'checked' or v_x.taken_back_at is not null
     or not exists (select 1 from public.marking_units w where w.script_id = v_x.id)
     or exists (select 1 from public.marking_units w where w.script_id = v_x.id and w.on_hold) then
    return jsonb_build_object('ok', false, 'code', 'not_ready');
  end if;
  -- 4A Ruling R25: a blind re-mark stays blind: nobody is given it while a name shows on the script.
  if public.remark_name_showing(v_x.id) then
    return jsonb_build_object('ok', false, 'code', 'name_visible_open');
  end if;
  if not public.remark_marker_ok(v_x.id, p_marker) then
    return jsonb_build_object('ok', false, 'code', 'marker_not_allowed');
  end if;

  -- One remark assignment (no time limit, as an admin's) and one remark marking per piece.
  for u in select w.id from public.marking_units w where w.script_id = v_x.id order by w.id loop
    perform public.marking_unit_take(u.id, p_marker, 'assigned', v_actor, null, 'remark');
    insert into public.markings (unit_id, kind, marker_id, pages_key)
    values (u.id, 'remark', p_marker, public.marking_pages_key(v_x.id));
    v_n := v_n + 1;
  end loop;
  update public.remark_requests q set state = 'marking', marker_id = p_marker, assigned_at = now() where q.id = v_q.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'remark_assigned', 'remark_request', v_q.id,
    format('%s: %s %s',
      (select coalesce(nullif(btrim(p.first_name || ' ' || p.last_name), ''), 'Marker ' || left(p.id::text, 8))
       from public.profiles p where p.id = p_marker),
      v_n, case when v_n = 1 then 'piece' else 'pieces' end));
  return jsonb_build_object('ok', true, 'state', 'marking', 'pieces', v_n);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal (4A Ruling R22, fix round 1): the re-mark of the request goes back to the admin, the one way an admin's
-- take-back (remark_take_back), the re-marker's give-back (marking_give_back) and their "Name visible"
-- (marking_name_visible) return it. On each piece of the request's script, in id order, Phase 3's take-back of a pass
-- (marking_unit_take_back, kind remark): the re-marker's holds end and their remark markings in progress or submitted
-- are set aside (taken_back), so they are not paid (marker_payable) and the marker is not offered the script again
-- (remark_marker_ok). The request is paid again, with no marker and no assigned_at. The script, its final marks and
-- final markings, the result and the approval are not touched. The caller holds, in the lock order, the booking's lock,
-- the script's row, its pieces, their remark markings and the request, has checked the request is marking, and writes
-- its own audit row. Returns how many pieces were taken back.
-- ---------------------------------------------------------------------------------------------
create function public.remark_return(p_request uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int := 0;
  u record;
begin
  for u in
    select w.id from public.remark_requests q
    join public.scripts s on s.booking_id = q.booking_id
    join public.marking_units w on w.script_id = s.id
    where q.id = p_request
    order by w.id
  loop
    if public.marking_unit_take_back(u.id, 'remark') then
      v_n := v_n + 1;
    end if;
  end loop;
  update public.remark_requests q set state = 'paid', marker_id = null, assigned_at = null where q.id = p_request;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- remark_take_back (4A Ruling R22): see the header.
-- ---------------------------------------------------------------------------------------------
create function public.remark_take_back(p_request uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := public.script_resolution_reason(p_reason);
  v_q public.remark_requests%rowtype;
  v_x public.scripts%rowtype;
  v_n int := 0;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_request is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if v_reason is null then
    return jsonb_build_object('ok', false, 'code', 'reason_required');
  end if;
  select * into v_q from public.remark_requests q where q.id = p_request;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- The locks (see the header), then the request's state on what they hold.
  if v_q.marker_id is not null then
    perform pg_advisory_xact_lock_shared(hashtextextended('marker:' || v_q.marker_id::text, 0));
  end if;
  perform 1 from public.exam_marking m where m.exam_id = v_q.exam_id for share;
  perform 1 from public.exam_results er where er.exam_id = v_q.exam_id for share;
  perform public.script_bookings_lock(array[v_q.booking_id]);
  select * into v_x from public.scripts s where s.booking_id = v_q.booking_id for no key update;
  perform 1 from public.marking_units w where w.script_id = v_x.id order by w.id for update;
  perform 1 from public.markings m
  where m.kind = 'remark' and m.unit_id in (select w.id from public.marking_units w where w.script_id = v_x.id)
  order by m.id
  for update;
  select * into v_q from public.remark_requests q where q.id = p_request for update;
  if v_q.state <> 'marking' then
    return jsonb_build_object('ok', false, 'code', 'invalid_state');
  end if;

  -- Back to the admin (remark_return): the re-marker's pieces are taken back, unpaid; the request is paid again.
  v_n := public.remark_return(v_q.id);
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'remark_taken_back', 'remark_request', v_q.id,
    format('%s: %s',
      coalesce((select coalesce(nullif(btrim(p.first_name || ' ' || p.last_name), ''), 'Marker ' || left(p.id::text, 8))
                from public.profiles p where p.id = v_q.marker_id), 'no marker'),
      v_reason));
  return jsonb_build_object('ok', true, 'state', 'paid', 'taken_back', v_n);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- marking_name_visible: as 20261123000004, and (Phase 4A Task 9, fix round 1) a remark pass does not take the script
-- back: the name is recorded as today (the name_visible exception for the page, from the marker, unless one is open;
-- the marker's name_seen exclusion on every piece of the script; the audit row), and then, while the re-mark is marking
-- and theirs, it goes back to the admin as a take-back does (remark_return: their remark pieces are set aside and not
-- paid, the request is paid again, and they are not offered the script again). The script is not taken back and no
-- marking alert is raised, so the script, its final marks and final markings, the published result and the approval
-- stay as they are (named risk a; a re-mark already done is only recorded). For every other pass, word for word: a name a
-- marker saw is always reportable: the caller holds the piece, or has a marking on it that is not set aside (in
-- progress or submitted), of any kind. Refused: invalid_input (also a page the piece does not show), not_found,
-- forbidden (no such claim). In one transaction:
--   a name_visible exception for the page ({"from": "marker"}), unless one is open for it already;
--   on every piece of the script, the caller's holds of every kind end (name_seen), their markings in progress are
--     set aside (name_seen) and Next script never offers them the piece again (an exclusion, which also bars them from
--     its second pass); their marking of the reported piece is set aside whatever its state; their submitted markings
--     of other pieces stand; the pieces whose live pass they no longer hold, or whose live marking of theirs was set
--     aside, are open (another kind of pass leaves the piece's state alone);
--   the script (ready to mark, being marked, marked or checked) is taken back from the markers
--     (marking_script_take_back_as), unless it was already;
--   a name_visible alert; audit marking_name_visible.
-- Returns {ok}. Locks: the marker's key (exclusive), marking_script_lock (the exam's marking row, the booking's lock,
-- the script's row, its pieces in id order), the caller's markings of the script in id order, and for a re-mark then
-- the request (for update).
-- ---------------------------------------------------------------------------------------------
create or replace function public.marking_name_visible(p_unit uuid, p_page uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_u public.marking_units%rowtype;
  v_x public.scripts%rowtype;
  v_p record;
  v_ended uuid[];
  v_q public.remark_requests%rowtype;
begin
  if p_unit is null or p_page is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  -- Ruling R10: the marker's advisory lock, exclusive (exclusions are added), first of all.
  perform pg_advisory_xact_lock(hashtextextended('marker:' || v_actor::text, 0));
  select * into v_u from public.marking_units u where u.id = p_unit;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  perform public.marking_script_lock(v_u.script_id);
  select * into v_x from public.scripts s where s.id = v_u.script_id;
  perform 1 from public.markings m
  where m.marker_id = v_actor
    and m.unit_id in (select u.id from public.marking_units u where u.script_id = v_x.id)
  order by m.id
  for update;
  select * into v_p from public.marking_pass(p_unit, v_actor);
  if v_p.assignment_id is null and v_p.marking_id is null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if not exists (select 1 from public.marking_script_pages(v_x.id) x where x.page_id = p_page) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  insert into public.script_exceptions (exam_id, kind, booking_id, script_id, page_id, upload_id, details)
  select v_x.exam_id, 'name_visible', v_x.booking_id, v_x.id, p.id, p.upload_id, '{"from": "marker"}'::jsonb
  from public.script_pages p
  where p.id = p_page
    and not exists (select 1 from public.script_exceptions e where e.page_id = p_page and e.kind = 'name_visible' and e.state = 'open');

  -- Phase 4A Task 9: a re-mark goes back to the admin; the checked script and the approval are left alone.
  if v_p.kind = 'remark' then
    insert into public.marking_unit_exclusions (unit_id, marker_id, reason)
    select u.id, v_actor, 'name_seen' from public.marking_units u where u.script_id = v_x.id
    on conflict do nothing;
    select * into v_q from public.remark_requests q where q.booking_id = v_x.booking_id for update;
    if v_q.state = 'marking' and v_q.marker_id = v_actor then
      perform public.remark_return(v_q.id);
    end if;
    insert into public.audit_log (actor_id, action, target_type, target_id)
    values (v_actor, 'marking_name_visible', 'marking_unit', p_unit);
    return jsonb_build_object('ok', true);
  end if;

  with ended as (
    update public.marking_assignments a set ended_at = now(), end_reason = 'name_seen'
    where a.marker_id = v_actor and a.ended_at is null
      and a.unit_id in (select u.id from public.marking_units u where u.script_id = v_x.id)
    returning a.unit_id, a.kind
  )
  select coalesce(array_agg(e.unit_id) filter (where e.kind = 'live'), '{}') into v_ended from ended e;
  update public.markings m set status = 'set_aside', set_aside_at = now(), set_aside_reason = 'name_seen'
  where m.marker_id = v_actor
    and m.unit_id in (select u.id from public.marking_units u where u.script_id = v_x.id)
    and (m.status = 'in_progress' or (m.unit_id = p_unit and m.status = 'submitted'));
  update public.marking_units u set state = 'open'
  where ((u.id = p_unit and v_p.kind = 'live') or u.id = any (v_ended)) and u.state <> 'open';
  insert into public.marking_unit_exclusions (unit_id, marker_id, reason)
  select u.id, v_actor, 'name_seen' from public.marking_units u where u.script_id = v_x.id
  on conflict do nothing;
  if v_x.state in ('ready_to_mark', 'marking', 'marked', 'checked') and v_x.taken_back_at is null then
    perform public.marking_script_take_back_as(v_x.id, v_actor, 'name_visible');
  end if;
  perform public.marking_alert_raise(v_x.id, 'name_visible', p_unit, p_page);
  insert into public.audit_log (actor_id, action, target_type, target_id)
  values (v_actor, 'marking_name_visible', 'marking_unit', p_unit);
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- marking_give_back: as 20261123000006, and (Phase 4A Task 9, fix round 1) the re-marker gives their re-mark back,
-- though the approved exam's marking is closed: the whole re-mark goes back to the admin as a take-back does
-- (remark_return: every remark piece of the request is set aside and not paid, the request is paid again, and the
-- marker, who has seen the script, is not offered it again). It needs the booking's lock and every piece of the script,
-- so for a remark pass those are taken in the lock order. Any other pass on a closed exam is still refused
-- (marking_closed). For every other pass, word for word: for the caller's pass of any kind (marking_pass): the holder
-- gives it back (or the marker whose hold on it ran out, while nobody holds that pass; for a practice or seeded piece,
-- which has many holders, while they hold it no more): their hold ends (given_back), their marking in progress is set
-- aside (given_back), and a live piece is open again. Another kind leaves the piece, the script and the first marking
-- alone. The reason is optional; given, it is 3 to 300 characters (invalid_input). Refused once marking has closed.
-- Audited marking_given_back, with the reason. Returns {ok}: the same for every kind. Locks: the exam's marking row
-- (share), for a remark pass the booking's lock, the script's row, for a remark pass every piece of the script in id
-- order and their remark markings in id order, the piece's row, and for a remark pass then the request (for update).
-- ---------------------------------------------------------------------------------------------
create or replace function public.marking_give_back(p_unit uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := public.script_resolution_reason(p_reason);
  v_u public.marking_units%rowtype;
  v_closed timestamptz;
  v_p record;
  v_held boolean;
  v_remark boolean;
  v_q public.remark_requests%rowtype;
begin
  if p_unit is null or (btrim(coalesce(p_reason, '')) <> '' and v_reason is null) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  select * into v_u from public.marking_units u where u.id = p_unit;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- Phase 4A Task 9: is it the caller's re-mark? (A pass's kind never changes; it is read again under the locks.)
  select coalesce(p.kind = 'remark', false) into v_remark from public.marking_pass(p_unit, v_actor) p;
  v_remark := coalesce(v_remark, false);
  -- Ruling R9: the exam's marking row, the script's row, then the piece's (a re-mark: the booking's lock before the
  -- script's row, and every piece of the script and their remark markings after it).
  select m.closed_at into v_closed from public.exam_marking m where m.exam_id = v_u.exam_id for share;
  if v_remark then
    perform public.script_bookings_lock(array[(select s.booking_id from public.scripts s where s.id = v_u.script_id)]);
  end if;
  perform 1 from public.scripts s where s.id = v_u.script_id for no key update;
  if v_remark then
    perform 1 from public.marking_units u where u.script_id = v_u.script_id order by u.id for update;
    perform 1 from public.markings m
    where m.kind = 'remark' and m.unit_id in (select u.id from public.marking_units u where u.script_id = v_u.script_id)
    order by m.id
    for update;
  end if;
  select * into v_u from public.marking_units u where u.id = p_unit for update;

  select * into v_p from public.marking_pass(p_unit, v_actor);
  v_held := v_p.assignment_id is not null;
  -- 3B Task 5: a practice or seeded piece has many holders: the caller's own hold having ended is enough.
  if not v_held and not (v_p.status is not distinct from 'in_progress' and (v_p.kind in ('practice', 'seed') or not exists (
       select 1 from public.marking_assignments a where a.unit_id = p_unit and a.kind = v_p.kind and a.ended_at is null))) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  -- Phase 4A Task 9: the re-mark goes back to the admin, whole, while it is marking and theirs (a re-mark handed to them
  -- since this call began, without its locks taken, is refused).
  if v_p.kind = 'remark' then
    if not v_remark then
      return jsonb_build_object('ok', false, 'code', 'forbidden');
    end if;
    select * into v_q from public.remark_requests q
    where q.booking_id = (select s.booking_id from public.scripts s where s.id = v_u.script_id)
    for update;
    if v_q.state is distinct from 'marking' or v_q.marker_id is distinct from v_actor then
      return jsonb_build_object('ok', false, 'code', 'marking_closed');
    end if;
    perform public.remark_return(v_q.id);
    insert into public.audit_log (actor_id, action, target_type, target_id, reason)
    values (v_actor, 'marking_given_back', 'marking_unit', p_unit, v_reason);
    return jsonb_build_object('ok', true);
  end if;
  if v_closed is not null then
    return jsonb_build_object('ok', false, 'code', 'marking_closed');
  end if;

  if v_held then
    if v_p.kind = 'live' then
      update public.marking_units u set state = 'open' where u.id = p_unit and u.state = 'taken';
    end if;
    update public.marking_assignments a set ended_at = now(), end_reason = 'given_back' where a.id = v_p.assignment_id;
  end if;
  update public.markings m set status = 'set_aside', set_aside_at = now(), set_aside_reason = 'given_back'
  where m.id = v_p.marking_id and m.status = 'in_progress';
  if v_p.kind = 'live' then
    perform public.marking_script_state(v_u.script_id);
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'marking_given_back', 'marking_unit', p_unit, v_reason);
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Privileges. The internal functions are for definer callers only; the admin functions for signed-in users (each
-- checks for an admin). Functions made again by create or replace keep theirs (restated).
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.remark_marker_ok(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.remark_finish(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.remark_return(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.remark_name_showing(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.marking_name_visible(uuid, uuid) from public, anon;
revoke execute on function public.marking_give_back(uuid, text) from public, anon;
grant execute on function public.marking_name_visible(uuid, uuid) to authenticated;
grant execute on function public.marking_give_back(uuid, text) to authenticated;
revoke execute on function public.marking_units_allowed(uuid, uuid, public.marking_kind, boolean, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.marking_work_blocked(uuid, uuid, timestamptz) from public, anon, authenticated, service_role;
revoke execute on function public.marking_final_marks_from(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.marking_check_evaluate(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.marking_unit_open(uuid, timestamptz) from public, anon;
revoke execute on function public.mark_scheme_path_allowed(text) from public, anon;
revoke execute on function public.marking_review_accept(uuid, text) from public, anon;
revoke execute on function public.marking_submit(uuid, int, timestamptz) from public, anon;
revoke execute on function public.remark_markers(uuid) from public, anon;
revoke execute on function public.remark_assign(uuid, uuid) from public, anon;
revoke execute on function public.remark_take_back(uuid, text) from public, anon;
grant execute on function public.marking_unit_open(uuid, timestamptz) to authenticated;
grant execute on function public.mark_scheme_path_allowed(text) to authenticated;
grant execute on function public.marking_review_accept(uuid, text) to authenticated;
grant execute on function public.marking_submit(uuid, int, timestamptz) to authenticated;
grant execute on function public.remark_markers(uuid) to authenticated;
grant execute on function public.remark_assign(uuid, uuid) to authenticated;
grant execute on function public.remark_take_back(uuid, text) to authenticated;
