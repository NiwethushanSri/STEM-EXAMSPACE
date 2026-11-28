begin;
create extension if not exists pgtap with schema extensions;
select plan(47);
select tests.assert_no_owner();

-- ---------------------------------------------------------------------------------------------
-- Phase 4A, Task 9: re-marking a script (remark_markers, remark_assign, the re-mark pass on an approved exam, and the
-- submit that finishes it: final marks, the new result version, the request done, the email).
-- Fixtures (tests.results_exam; the paper's maximum is 24; leaves in paper order 1 (10), 2(a) (3), 2(b) (5), 3 (6),
-- 4 (5), and 2, 3 and 4 are "answer 2 of 3"; a candidate is kept as '<exam>:<n>' in the order the fixture made them):
--   x: results_exam(6, 0): six at home, 24, 22, 20, 18, 16, 14; boundaries A 20, B 15, C 10; published; fee £5.
--      Then its marking is closed (approval closes it), and double marking is on at 100% (a live piece would be
--      second-marked). x:1's piece has a submitted first marking (mA) and second marking (mB), each with a lead note
--      and an annotation, a difference review the lead closed, and its final marking is mA's; mP is paused on x, mC has
--      a declared conflict and mT a tutor link with x:1's candidate, mN saw a name on x:1's piece. x:3's piece has mA's
--      submitted first marking as its final marking, with a note on page 1 (the layer its family sees), not
--      second-marked.
--   q: results_exam(1, 0), marked by question: group G1 (question 1) and G2 (questions 2 to 4), one piece each;
--      published; fee £0.
--   w: results_exam(1, 0), published, fee £0: its results are withdrawn and published again around a re-mark.
--   t: as q (4A Ruling R22): its re-mark is taken back from ok1 and given to ok2.
--   l: an exam whose marking is open (tests.structure, one verified script): ok1's live piece, to compare with.
--   ab: results_exam(1, 0), published, fee £0: ab:1 is set absent after asking (the final review).
-- Markers of subject 1: the lead, mA, mB, mP, mC, mT, mN, ok1 ("Rema Onezq"), ok2 ("Remy Twozq"); 'other' is approved
-- for subject 2 only; 'corrector' for no subject.
-- ---------------------------------------------------------------------------------------------
create temp table c (name text primary key, id uuid not null);
grant select on c to public;
create temp table kv (name text primary key, id uuid);
grant all on kv to public;
create temp table res (name text primary key, j jsonb);
grant all on res to public;
create temp table snap (name text primary key, t text);
grant all on snap to public;
create function pg_temp.uid(p text) returns uuid language sql stable as $$ select id from c where name = p $$;
create function pg_temp.k(p text) returns uuid language sql stable as $$ select id from kv where name = p $$;
create function pg_temp.r(p text) returns jsonb language sql stable as $$ select j from res where name = p $$;
create function pg_temp.s(p text) returns text language sql stable as $$ select t from snap where name = p $$;
create function pg_temp.code(j jsonb) returns text language sql immutable as $$
  select case when (j ->> 'ok')::boolean then 'ok' else coalesce(j ->> 'code', 'none') end $$;
create function pg_temp.keys(j jsonb) returns text language sql immutable as $$
  select array_to_string(array(select k from jsonb_object_keys(j) k order by 1), ',') $$;
create function pg_temp.found_in(p_text text, p_needles text[]) returns text[] language sql immutable as $$
  select coalesce(array_agg(n order by n), '{}') from unnest(p_needles) n where n is not null and position(n in p_text) > 0 $$;
-- The candidates tests.results_exam made, as '<exam>:1', '<exam>:2', ... (their scripts' numbers give the order).
create function pg_temp.cands(p_exam text) returns void language sql as $$
  insert into kv select p_exam || ':' || row_number() over (order by s.number), s.booking_id
  from public.scripts s where s.exam_id = pg_temp.k(p_exam) $$;
create function pg_temp.stu(p text) returns uuid language sql stable as $$
  select b.student_id from public.bookings b where b.id = pg_temp.k(p) $$;
create function pg_temp.script(p text) returns uuid language sql stable as $$
  select s.id from public.scripts s where s.booking_id = pg_temp.k(p) $$;
create function pg_temp.ver(p_exam text) returns int language sql stable as $$
  select coalesce((select x.version from public.exam_results x where x.exam_id = pg_temp.k(p_exam)), 0) $$;
-- A candidate's piece (of question group p_group, or the whole script) and its script's pages in copy page order.
create function pg_temp.unit(p text, p_group text default null) returns uuid language sql stable as $$
  select u.id from public.marking_units u join public.scripts s on s.id = u.script_id
  left join public.question_groups g on g.id = u.group_id
  where s.booking_id = pg_temp.k(p) and g.label is not distinct from p_group $$;
create function pg_temp.pages(p text) returns uuid[] language sql stable as $$
  select coalesce(array_agg(l.page_id order by l.copy_page), '{}') from public.scripts s
  join public.script_page_links l on l.script_id = s.id and l.version = s.version where s.booking_id = pg_temp.k(p) $$;
-- Signed in as someone: a call's answer (p_sql is run as that user).
create function pg_temp.as(p_who text, p_sql text) returns jsonb language plpgsql as $$
declare
  v_r jsonb;
begin
  perform tests.as_user(pg_temp.uid(p_who));
  execute p_sql into v_r;
  perform tests.as_postgres();
  return v_r;
end $$;
-- The admin's results steps.
create function pg_temp.prep(p_exam text) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_prepare(%L)', pg_temp.k(p_exam))) $$;
create function pg_temp.pub(p_exam text) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_publish(%L, %L)', pg_temp.k(p_exam), pg_temp.ver(p_exam))) $$;
create function pg_temp.wdr(p_exam text) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_withdraw(%L, ''Checking a boundary'')', pg_temp.k(p_exam))) $$;
create function pg_temp.fee(p_exam text, p_fee int) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.remark_fee_set(%L::uuid, %L::int)', pg_temp.k(p_exam), p_fee)) $$;
-- Requests: asked for by a family member, paid by the admin; the candidate's request.
create function pg_temp.ask(p_who text, p text) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.remark_request(%L::uuid, ''SECRET-FAMILY-REASON'')', pg_temp.k(p))) $$;
create function pg_temp.rq(p text) returns uuid language sql stable as $$
  select q.id from public.remark_requests q where q.booking_id = pg_temp.k(p) $$;
create function pg_temp.rrow(p text) returns public.remark_requests language sql stable as $$
  select q from public.remark_requests q where q.booking_id = pg_temp.k(p) $$;
create function pg_temp.paid(p text) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.remark_mark_paid(%L::uuid, ''Paid at the desk'')', pg_temp.rq(p))) $$;
-- The two new functions, for a candidate's request (as the admin unless p_who says otherwise).
create function pg_temp.markers_id(p_request uuid, p_who text default 'admin') returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.remark_markers(%L::uuid)', p_request)) $$;
create function pg_temp.markers(p text, p_who text default 'admin') returns jsonb language sql as $$
  select pg_temp.markers_id(pg_temp.rq(p), p_who) $$;
create function pg_temp.assign_id(p_request uuid, p_marker uuid, p_who text default 'admin') returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.remark_assign(%L::uuid, %L::uuid)', p_request, p_marker)) $$;
create function pg_temp.assign(p text, p_marker text, p_who text default 'admin') returns jsonb language sql as $$
  select pg_temp.assign_id(pg_temp.rq(p), pg_temp.uid(p_marker), p_who) $$;
-- The names (of c) of the markers a remark_markers answer offers, in its order.
create function pg_temp.offered(j jsonb) returns text[] language sql stable as $$
  select coalesce(array_agg(c.name order by o), '{}') from jsonb_array_elements(j -> 'markers') with ordinality t(e, o)
  join c on c.id = (e ->> 'marker_id')::uuid $$;
-- The marker's work: open, save (with the marking's current rev), submit; the re-mark marking of a piece.
create function pg_temp.rmk(p_unit uuid) returns uuid language sql stable as $$
  select m.id from public.markings m where m.unit_id = p_unit and m.kind = 'remark' $$;
create function pg_temp.ops(p_unit uuid, p_marks numeric[]) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('op', 'mark', 'question_id', q.question_id, 'mark', coalesce(p_marks[q.n], 0),
           'na', false) order by q.n), '[]'::jsonb)
  from (select t.question_id, row_number() over (order by t.path) as n from public.marking_unit_questions(p_unit) t where t.leaf) q $$;
create function pg_temp.open(p_who text, p_unit uuid) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.marking_unit_open(%L::uuid)', p_unit)) $$;
create function pg_temp.save(p_who text, p_marking uuid, p_ops jsonb, p_reason text default null) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.marking_save(%L::uuid, %s, %L::jsonb, 0, %L)', p_marking,
    (select m.rev from public.markings m where m.id = p_marking), p_ops, p_reason)) $$;
create function pg_temp.submit(p_who text, p_marking uuid) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.marking_submit(%L::uuid, %s)', p_marking,
    (select m.rev from public.markings m where m.id = p_marking))) $$;
-- Open, save a mark for every question of the piece in paper order (plus p_extra operations) and submit: the last answer.
create function pg_temp.mark_all(p_who text, p_unit uuid, p_marks numeric[], p_extra jsonb default '[]') returns jsonb
language plpgsql as $$
declare
  v_r jsonb;
  v_m uuid;
begin
  v_r := pg_temp.open(p_who, p_unit);
  if not coalesce((v_r ->> 'ok')::boolean, false) then
    return v_r;
  end if;
  v_m := (v_r #>> '{marking,id}')::uuid;
  v_r := pg_temp.save(p_who, v_m, pg_temp.ops(p_unit, p_marks) || p_extra);
  if not coalesce((v_r ->> 'ok')::boolean, false) then
    return v_r;
  end if;
  return pg_temp.submit(p_who, v_m);
end $$;
-- A submitted marking left on a piece, as postgres (its marks are the piece's final marks).
create function pg_temp.marking(p_name text, p_unit uuid, p_kind public.marking_kind, p_marker text, p_lead_note text,
  p_sent_back text) returns void language plpgsql as $$
declare
  v uuid;
begin
  insert into public.markings (unit_id, kind, marker_id, status, rev, lead_note, sent_back_note, started_at, submitted_at)
  values (p_unit, p_kind, pg_temp.uid(p_marker), 'submitted', 3, p_lead_note, p_sent_back, now() - interval '3 hours',
    now() - interval '2 hours')
  returning id into v;
  insert into public.question_marks (marking_id, question_id, mark, not_attempted)
  select v, f.question_id, f.mark, f.not_attempted from public.final_marks f where f.unit_id = p_unit;
  update public.markings set total = public.marking_total(v) where id = v;
  insert into kv values (p_name, v);
end $$;
create function pg_temp.ann(p_marking text, p_page uuid, p_x numeric, p_text text) returns void language sql as $$
  insert into public.page_annotations (marking_id, page_id, page_rotation, kind, x, y, text)
  values (pg_temp.k(p_marking), p_page, 0, 'text', p_x, p_x, p_text) $$;
-- What the family is told.
create function pg_temp.one(p_who text, p text) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.my_result(%L::uuid)', pg_temp.k(p))) $$;
create function pg_temp.scr(p_who text, p text) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.result_script_get(%L::uuid)', pg_temp.k(p))) $$;
create function pg_temp.texts(j jsonb) returns text[] language sql immutable as $$
  select coalesce(array_agg(e ->> 'text' order by o), '{}') from jsonb_array_elements(j -> 'annotations') with ordinality t(e, o)
  where e ->> 'kind' = 'text' $$;
-- A candidate's result row; its published versions as 'version:total:reason'; its remark_done notices.
create function pg_temp.res_row(p text) returns public.results language sql stable as $$
  select r from public.results r where r.booking_id = pg_temp.k(p) $$;
create function pg_temp.versions(p text) returns text[] language sql stable as $$
  select coalesce(array_agg(format('%s:%s:%s', v.version, v.snapshot ->> 'total', coalesce(v.reason, '-')) order by v.version), '{}')
  from public.result_versions v join public.results r on r.id = v.result_id where r.booking_id = pg_temp.k(p) $$;
create function pg_temp.notices(p text) returns int language sql stable as $$
  select count(*)::int from public.script_notices n where n.kind = 'remark_done' and n.booking_id = pg_temp.k(p) $$;
-- A piece's final marks as 'label=mark/source' in paper order.
create function pg_temp.finals(p_unit uuid) returns text[] language sql stable as $$
  select coalesce(array_agg(format('%s=%s/%s', q.label, f.mark, f.source) order by q.path), '{}')
  from public.final_marks f join public.marking_unit_questions(p_unit) q on q.question_id = f.question_id where f.unit_id = p_unit $$;
-- The piece of a my_work answer, of an open answer's lists.
create function pg_temp.piece(j jsonb, p_unit uuid) returns jsonb language sql immutable as $$
  select e from jsonb_array_elements(j -> 'pieces') e where e ->> 'unit_id' = p_unit::text $$;
create function pg_temp.exam_of(j jsonb, p_exam uuid) returns jsonb language sql immutable as $$
  select e from jsonb_array_elements(j -> 'exams') e where e ->> 'exam_id' = p_exam::text $$;
-- An open answer's shape: its keys and the keys of its unit, marking, structure and first page.
create function pg_temp.shape(j jsonb) returns text[] language sql immutable as $$
  select array[pg_temp.keys(j), pg_temp.keys(j -> 'unit'), pg_temp.keys(j -> 'marking'), pg_temp.keys(j -> 'structure'),
               pg_temp.keys(j -> 'pages' -> 0)] $$;

-- ---------------------------------------------------------------------------------------------
-- The fixtures.
-- ---------------------------------------------------------------------------------------------
-- Re-marks the local database already holds (the browser tests leave their published results behind): the database-wide
-- counts below are compared with these.
create temp table before0 as select
  (select count(*)::int from public.script_notices n where n.kind = 'remark_done') as notices,
  (select count(*)::int from public.final_marks f where f.source = 'remark') as finals,
  (select count(*)::int from public.final_mark_history h where h.source = 'remark' and h.reason = 'Re-mark') as history;
insert into c values ('admin', tests.create_user('admin', 'active')), ('teacher', tests.create_user('teacher', 'active')),
  ('corrector', tests.create_user('corrector', 'active')), ('lead', tests.marker(1, true)), ('mA', tests.marker(1)),
  ('mB', tests.marker(1)), ('mP', tests.marker(1)), ('mC', tests.marker(1)), ('mT', tests.marker(1)), ('mN', tests.marker(1)),
  ('ok1', tests.marker(1)), ('ok2', tests.marker(1)), ('other', tests.marker(2)), ('parX3', tests.create_user('parent', 'active'));
update public.profiles set first_name = 'Rema', last_name = 'Onezq' where id = pg_temp.uid('ok1');
update public.profiles set first_name = 'Remy', last_name = 'Twozq' where id = pg_temp.uid('ok2');

insert into kv values ('x', tests.results_exam(6, 0));
select pg_temp.cands('x');
insert into kv values ('q', tests.results_exam(1, 0));
select pg_temp.cands('q');
insert into kv values ('w', tests.results_exam(1, 0));
select pg_temp.cands('w');
insert into c values ('stuX1', pg_temp.stu('x:1')), ('stuX2', pg_temp.stu('x:2')), ('stuX3', pg_temp.stu('x:3')),
  ('stuX4', pg_temp.stu('x:4')), ('stuX5', pg_temp.stu('x:5')), ('stuQ1', pg_temp.stu('q:1')), ('stuW1', pg_temp.stu('w:1'));
insert into public.parent_children (parent_id, student_id) values (pg_temp.uid('parX3'), pg_temp.uid('stuX3'));

-- q is marked by question: G1 holds question 1, G2 questions 2 to 4; q:1's script gets a piece for each, with its
-- final marks.
-- (t, made the same way, is for remark_taken_back_and_given_to_another_marker.)
create function pg_temp.by_question(p_exam text) returns void language plpgsql as $$
begin
  insert into public.question_groups (exam_id, label, position) values (pg_temp.k(p_exam), 'G1', 1), (pg_temp.k(p_exam), 'G2', 2);
  update public.exam_questions x set group_id = (select g.id from public.question_groups g
                                                 where g.exam_id = x.exam_id and g.label = case when x.label = '1' then 'G1' else 'G2' end)
  where x.exam_id = pg_temp.k(p_exam) and x.parent_id is null;
  update public.exam_marking set mode = 'by_question' where exam_id = pg_temp.k(p_exam);
  update public.marking_units set group_id = (select g.id from public.question_groups g where g.exam_id = pg_temp.k(p_exam) and g.label = 'G1')
  where id = pg_temp.unit(p_exam || ':1');
  insert into public.marking_units (script_id, exam_id, group_id, state, check_state, checked_at)
  select pg_temp.script(p_exam || ':1'), pg_temp.k(p_exam), g.id, 'submitted', 'checked', now()
  from public.question_groups g where g.exam_id = pg_temp.k(p_exam) and g.label = 'G2';
  update public.final_marks f set unit_id = pg_temp.unit(p_exam || ':1', 'G2')
  where f.unit_id = pg_temp.unit(p_exam || ':1', 'G1')
    and f.question_id in (select x.id from public.exam_questions x where x.exam_id = pg_temp.k(p_exam) and x.label <> '1');
end $$;
insert into kv values ('t', tests.results_exam(1, 0));
select pg_temp.cands('t');
insert into c values ('stuT1', pg_temp.stu('t:1'));
select pg_temp.by_question('q');
select pg_temp.by_question('t');

-- Prepared and published (x with its boundaries), each with its fee.
insert into res values ('prep_x', pg_temp.prep('x'));
insert into res values ('bounds_x', pg_temp.as('admin', format(
  'select public.grade_boundaries_set(%L, ''[{"grade": "A", "min_mark": 20}, {"grade": "B", "min_mark": 15}, {"grade": "C", "min_mark": 10}]''::jsonb, null)',
  pg_temp.k('x'))));
insert into res values ('pub_x', pg_temp.pub('x'));
insert into res values ('prep_q', pg_temp.prep('q'));
insert into res values ('pub_q', pg_temp.pub('q'));
insert into res values ('prep_w', pg_temp.prep('w'));
insert into res values ('pub_w', pg_temp.pub('w'));
insert into res values ('prep_t', pg_temp.prep('t'));
insert into res values ('pub_t', pg_temp.pub('t'));
insert into res values ('fee_x', pg_temp.fee('x', 500)), ('fee_q', pg_temp.fee('q', 0)), ('fee_w', pg_temp.fee('w', 0)),
  ('fee_t', pg_temp.fee('t', 0));
-- Approval closes marking; x would second-mark every live piece.
update public.exam_marking set closed_at = now(), closed_by = pg_temp.uid('admin')
where exam_id in (pg_temp.k('x'), pg_temp.k('q'), pg_temp.k('w'), pg_temp.k('t'));
update public.exam_marking set double_marking = true, sample_percent = 100 where exam_id = pg_temp.k('x');

-- x:1's history: first and second markings with their notes and annotations, the lead's settle, and the markers
-- Call 17 leaves out. x:3's first marking is its final marking.
insert into kv values ('ux1', pg_temp.unit('x:1')), ('ux3', pg_temp.unit('x:3'));
select pg_temp.marking('mkA1', pg_temp.k('ux1'), 'live', 'mA', 'SECRET-LEAD-NOTE-A1', 'SECRET-SENT-BACK-A1');
select pg_temp.marking('mkB1', pg_temp.k('ux1'), 'second', 'mB', 'SECRET-LEAD-NOTE-B1', null);
select pg_temp.ann('mkA1', (pg_temp.pages('x:1'))[1], 0.11, 'SECRET-ANN-A1');
select pg_temp.ann('mkB1', (pg_temp.pages('x:1'))[2], 0.21, 'SECRET-ANN-B1');
update public.marking_units set final_marking_id = pg_temp.k('mkA1'), second_wanted = true where id = pg_temp.k('ux1');
insert into public.marking_reviews (exam_id, unit_id, kind, marking_id, second_marking_id, state, outcome, reason, opened_at,
  closed_by, closed_at)
values (pg_temp.k('x'), pg_temp.k('ux1'), 'difference', pg_temp.k('mkA1'), pg_temp.k('mkB1'), 'closed', 'first_stands',
  'SECRET-REVIEW-REASON', now() - interval '1 hour', pg_temp.uid('lead'), now() - interval '1 hour');
insert into public.exam_markers (exam_id, marker_id, paused_at, pause_applied_at) values (pg_temp.k('x'), pg_temp.uid('mP'), now(), now());
insert into public.marker_conflicts (marker_id, student_id, recorded_at) values (pg_temp.uid('mC'), pg_temp.uid('stuX1'), now());
insert into public.tutor_students (tutor_id, student_id) values (pg_temp.uid('mT'), pg_temp.uid('stuX1'));
insert into public.marking_unit_exclusions (unit_id, marker_id, reason) values (pg_temp.k('ux1'), pg_temp.uid('mN'), 'name_seen');
select pg_temp.marking('mkA3', pg_temp.k('ux3'), 'live', 'mA', null, null);
select pg_temp.ann('mkA3', (pg_temp.pages('x:3'))[1], 0.31, 'FIRST-LAYER-X3');
update public.marking_units set final_marking_id = pg_temp.k('mkA3'), second_wanted = false where id = pg_temp.k('ux3');
-- x's mark scheme, stored.
insert into kv values ('scheme', gen_random_uuid());
insert into public.exam_mark_scheme_files (id, exam_id, storage_path, byte_size, state, uploaded_by, uploaded_at)
values (pg_temp.k('scheme'), pg_temp.k('x'), pg_temp.k('x')::text || '/' || pg_temp.k('scheme')::text || '.pdf', 1000, 'stored',
  pg_temp.uid('admin'), now());

-- l: an exam whose marking is open, with one script; ok1 is handed its piece by Next script.
insert into kv values ('l', tests.marking_exam(1));
select tests.structure(pg_temp.k('l'));
select tests.verified_script(pg_temp.k('l'));
select tests.open_marking(pg_temp.k('l'));

-- The requests: x:1 and x:3 paid (x:3 asked for by a parent), x:2 left unpaid, q:1 and w:1 free (paid at once).
insert into res values ('ask_x1', pg_temp.ask('stuX1', 'x:1')), ('ask_x2', pg_temp.ask('stuX2', 'x:2')),
  ('ask_x3', pg_temp.ask('parX3', 'x:3')), ('ask_q1', pg_temp.ask('stuQ1', 'q:1')), ('ask_w1', pg_temp.ask('stuW1', 'w:1')),
  ('ask_t1', pg_temp.ask('stuT1', 't:1'));
insert into res values ('paid_x1', pg_temp.paid('x:1')), ('paid_x3', pg_temp.paid('x:3'));

select is(array[pg_temp.code(pg_temp.r('prep_x')), pg_temp.code(pg_temp.r('bounds_x')), pg_temp.code(pg_temp.r('pub_x')),
    pg_temp.code(pg_temp.r('prep_q')), pg_temp.code(pg_temp.r('pub_q')), pg_temp.code(pg_temp.r('prep_w')),
    pg_temp.code(pg_temp.r('pub_w')), pg_temp.code(pg_temp.r('fee_x')), pg_temp.code(pg_temp.r('ask_x1')),
    pg_temp.code(pg_temp.r('ask_x2')), pg_temp.code(pg_temp.r('ask_x3')), pg_temp.code(pg_temp.r('ask_q1')),
    pg_temp.code(pg_temp.r('ask_w1')), pg_temp.code(pg_temp.r('paid_x1')), pg_temp.code(pg_temp.r('paid_x3')),
    (pg_temp.rrow('x:1')).state::text, (pg_temp.rrow('x:2')).state::text, (pg_temp.rrow('q:1')).state::text,
    (pg_temp.res_row('x:3')).total::text, (pg_temp.res_row('x:3')).rank::text, (pg_temp.res_row('x:3')).grade,
    pg_temp.code(pg_temp.r('prep_t')), pg_temp.code(pg_temp.r('pub_t')), pg_temp.code(pg_temp.r('ask_t1')), (pg_temp.rrow('t:1')).state::text],
  array['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'paid', 'requested', 'paid',
        '20.0', '3', 'A', 'ok', 'ok', 'ok', 'paid'],
  'fixtures: prepared, published, fees set, the requests asked for and paid');

-- What must not move: the other candidates' rows and the exam's cohort figures and version, before any re-mark.
insert into snap select 'others', string_agg(format('%s:%s:%s:%s:%s', x.name, r.rank, r.rank_cohort, r.total, r.version), ','
  order by x.name)
from kv x join public.results r on r.booking_id = x.id where x.name in ('x:2', 'x:4', 'x:5', 'x:6');
insert into snap select 'cohort', x.cohort::text || '|' || x.version from public.exam_results x where x.exam_id = pg_temp.k('x');

-- ---------------------------------------------------------------------------------------------
-- remarker_never_marked_or_reviewed_the_script
-- ---------------------------------------------------------------------------------------------
insert into res values ('markers_x1', pg_temp.markers('x:1'));
select is(array[pg_temp.code(pg_temp.r('markers_x1')), pg_temp.keys(pg_temp.r('markers_x1')),
    pg_temp.keys(pg_temp.r('markers_x1') -> 'markers' -> 0), array_to_string(pg_temp.offered(pg_temp.r('markers_x1')), ','),
    (select string_agg(e ->> 'name', ',' order by o) from jsonb_array_elements(pg_temp.r('markers_x1') -> 'markers') with ordinality t(e, o)
     where (e ->> 'marker_id')::uuid in (pg_temp.uid('ok1'), pg_temp.uid('ok2')))],
  array['ok', 'markers,ok', 'marker_id,name', 'ok1,ok2', 'Rema Onezq,Remy Twozq'],
  'remarker_never_marked_or_reviewed_the_script: only markers approved for the subject who never saw the script are offered');

select is(array[pg_temp.code(pg_temp.assign('x:1', 'mA')), pg_temp.code(pg_temp.assign('x:1', 'mB')),
    pg_temp.code(pg_temp.assign('x:1', 'lead')), pg_temp.code(pg_temp.assign('x:1', 'mP')), pg_temp.code(pg_temp.assign('x:1', 'mC')),
    pg_temp.code(pg_temp.assign('x:1', 'mT')), pg_temp.code(pg_temp.assign('x:1', 'mN')),
    pg_temp.code(pg_temp.assign('x:1', 'corrector')), pg_temp.code(pg_temp.assign('x:1', 'other')),
    (pg_temp.rrow('x:1')).state::text,
    (select count(*)::text from public.marking_assignments a where a.unit_id = pg_temp.k('ux1') and a.kind = 'remark')],
  array['marker_not_allowed', 'marker_not_allowed', 'marker_not_allowed', 'marker_not_allowed', 'marker_not_allowed',
        'marker_not_allowed', 'marker_not_allowed', 'marker_not_allowed', 'marker_not_allowed', 'paid', '0'],
  'remarker_never_marked_or_reviewed_the_script: the first and second markers, the lead who settled it, a paused marker, a conflict, a tutor, a name seen, the unapproved are refused');

select is(array[pg_temp.code(pg_temp.assign('x:2', 'ok1')), pg_temp.code(pg_temp.markers('x:2')),
    pg_temp.code(pg_temp.assign_id(null, pg_temp.uid('ok1'))), pg_temp.code(pg_temp.assign_id(pg_temp.rq('x:1'), null)),
    pg_temp.code(pg_temp.assign_id(gen_random_uuid(), pg_temp.uid('ok1'))), pg_temp.code(pg_temp.markers_id(gen_random_uuid())),
    pg_temp.code(pg_temp.markers_id(null)),
    pg_temp.code(pg_temp.assign('x:1', 'ok1', 'teacher')), pg_temp.code(pg_temp.assign('x:1', 'ok1', 'lead')),
    pg_temp.code(pg_temp.assign('x:1', 'ok1', 'ok1')), pg_temp.code(pg_temp.assign('x:1', 'ok1', 'stuX1')),
    pg_temp.code(pg_temp.markers('x:1', 'teacher')), pg_temp.code(pg_temp.markers('x:1', 'lead')),
    pg_temp.code(pg_temp.markers('x:1', 'parX3')), pg_temp.code(pg_temp.markers('x:1', 'corrector'))],
  array['invalid_state', 'invalid_state', 'invalid_input', 'invalid_input', 'not_found', 'not_found', 'invalid_input',
        'forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden'],
  'remarker_never_marked_or_reviewed_the_script: an unpaid request, no request, an unknown one and anyone but an admin are refused');

insert into res values ('assign_x1', pg_temp.assign('x:1', 'ok1'));
insert into res values ('again_x1', pg_temp.assign('x:1', 'ok2'));
select is(array[pg_temp.code(pg_temp.r('assign_x1')), pg_temp.r('assign_x1') ->> 'state', pg_temp.r('assign_x1') ->> 'pieces',
    pg_temp.code(pg_temp.r('again_x1')), (pg_temp.rrow('x:1')).state::text, ((pg_temp.rrow('x:1')).marker_id = pg_temp.uid('ok1'))::text,
    ((pg_temp.rrow('x:1')).assigned_at is not null)::text,
    (select string_agg(format('%s/%s/%s/%s', a.how, a.hold_until is null, a.assigned_by = pg_temp.uid('admin'), a.ended_at is null), ',')
     from public.marking_assignments a where a.unit_id = pg_temp.k('ux1') and a.kind = 'remark' and a.marker_id = pg_temp.uid('ok1')),
    (select string_agg(m.status, ',') from public.markings m where m.unit_id = pg_temp.k('ux1') and m.kind = 'remark'),
    (select string_agg(a.action || ' ' || coalesce(a.reason, '-'), ';') from public.audit_log a
     where a.target_id = pg_temp.rq('x:1') and a.action = 'remark_assigned' and a.actor_id = pg_temp.uid('admin'))],
  array['ok', 'marking', '1', 'invalid_state', 'marking', 'true', 'true', 'assigned/t/t/t', 'in_progress',
        'remark_assigned Rema Onezq: 1 piece'],
  'remarker_never_marked_or_reviewed_the_script: a paid request goes to the fresh marker, held with no time limit, once');

-- ---------------------------------------------------------------------------------------------
-- remark_is_blind
-- ---------------------------------------------------------------------------------------------
insert into res values ('next_l', pg_temp.as('ok1', format('select public.marking_next(%L)', pg_temp.k('l'))));
insert into kv values ('ul', (pg_temp.r('next_l') ->> 'unit_id')::uuid);
insert into res values ('open_live', pg_temp.open('ok1', pg_temp.k('ul')));
insert into res values ('open_rm', pg_temp.open('ok1', pg_temp.k('ux1')));
insert into res values ('work_ok1', pg_temp.as('ok1', 'select public.marking_my_work()'));
select is(pg_temp.shape(pg_temp.r('open_rm')), pg_temp.shape(pg_temp.r('open_live')),
  'remark_is_blind: the re-marker''s screen has the keys of a live piece');
select is(array[pg_temp.code(pg_temp.r('open_rm')), pg_temp.r('open_rm') #>> '{marking,id}', pg_temp.r('open_rm') #>> '{marking,status}',
    (pg_temp.r('open_rm') -> 'marks')::text, (pg_temp.r('open_rm') -> 'annotations')::text,
    coalesce(pg_temp.r('open_rm') #>> '{marking,lead_note}', 'null'), coalesce(pg_temp.r('open_rm') #>> '{marking,total}', 'null'),
    coalesce(pg_temp.r('open_rm') #>> '{marking,sent_back_note}', 'null'), pg_temp.r('open_rm') #>> '{marking,practice}',
    pg_temp.r('open_rm') #>> '{unit,closed}', jsonb_array_length(pg_temp.r('open_rm') #> '{structure,questions}')::text,
    jsonb_array_length(pg_temp.r('open_rm') -> 'pages')::text,
    array_to_string(pg_temp.found_in(pg_temp.r('open_rm')::text,
      array['SECRET', pg_temp.k('mkA1')::text, pg_temp.k('mkB1')::text, pg_temp.uid('mA')::text, pg_temp.uid('mB')::text]), ',')],
  array['ok', pg_temp.rmk(pg_temp.k('ux1'))::text, 'in_progress', '[]', '[]', 'null', 'null', 'null', 'false', 'false', '6', '3', ''],
  'remark_is_blind: it opens on the re-mark alone, with no earlier mark, total, annotation or note, and is not read only');
select is(array[pg_temp.keys(pg_temp.piece(pg_temp.r('work_ok1'), pg_temp.k('ux1'))),
    pg_temp.keys(pg_temp.exam_of(pg_temp.r('work_ok1'), pg_temp.k('x'))),
    pg_temp.piece(pg_temp.r('work_ok1'), pg_temp.k('ux1')) ->> 'state', pg_temp.piece(pg_temp.r('work_ok1'), pg_temp.k('ux1')) ->> 'how',
    pg_temp.piece(pg_temp.r('work_ok1'), pg_temp.k('ux1')) ->> 'practice', pg_temp.piece(pg_temp.r('work_ok1'), pg_temp.k('ux1')) ->> 'sent_back',
    array_to_string(pg_temp.found_in(pg_temp.r('work_ok1')::text, array['SECRET', pg_temp.k('mkA1')::text, pg_temp.uid('mA')::text]), ',')],
  array[pg_temp.keys(pg_temp.piece(pg_temp.r('work_ok1'), pg_temp.k('ul'))), pg_temp.keys(pg_temp.exam_of(pg_temp.r('work_ok1'), pg_temp.k('l'))),
        'taken', 'assigned', 'false', 'false', ''],
  'remark_is_blind: the re-marker''s list shows it with the keys of a live piece, and nothing of the earlier marking');

-- ---------------------------------------------------------------------------------------------
-- remark_works_on_an_approved_exam_and_nothing_else_does
-- ---------------------------------------------------------------------------------------------
insert into res values ('save_live', pg_temp.save('ok1', (pg_temp.r('open_live') #>> '{marking,id}')::uuid,
  pg_temp.ops(pg_temp.k('ul'), array[2, 1, 4])));
insert into res values ('save_rm1', pg_temp.save('ok1', pg_temp.rmk(pg_temp.k('ux1')), pg_temp.ops(pg_temp.k('ux1'), array[10, 3, 5, 6, 5])));
insert into res values ('open_mA', pg_temp.open('mA', pg_temp.k('ux1')));
select is(array[pg_temp.code(pg_temp.r('save_rm1')), pg_temp.r('save_rm1') ->> 'total', pg_temp.keys(pg_temp.r('save_rm1')),
    pg_temp.code(pg_temp.r('open_mA')), pg_temp.r('open_mA') #>> '{unit,closed}', pg_temp.r('open_mA') #>> '{marking,id}',
    pg_temp.code(pg_temp.save('mA', pg_temp.k('mkA1'), pg_temp.ops(pg_temp.k('ux1'), array[9, 3, 5, 6, 0]), 'A late change')),
    pg_temp.code(pg_temp.as('mA', format('select public.marking_next(%L)', pg_temp.k('x')))),
    pg_temp.code(pg_temp.as('admin', format('select public.marking_assign(array[%L]::uuid[], %L, ''Re-mark it'', ''remark'')',
      pg_temp.k('ux1'), pg_temp.uid('ok2')))),
    ((select string_agg(q.mark::text, ',' order by q.question_id) from public.question_marks q where q.marking_id = pg_temp.k('mkA1')) =
      (select string_agg(f.mark::text, ',' order by f.question_id) from public.final_marks f where f.unit_id = pg_temp.k('ux1')))::text],
  array['ok', '24.0', pg_temp.keys(pg_temp.r('save_live')), 'ok', 'true', pg_temp.k('mkA1')::text, 'marking_closed', 'marking_closed',
        'invalid_input', 'true'],
  'remark_works_on_an_approved_exam_and_nothing_else_does: the re-marker saves; a live marker''s change, Next script and a re-mark through marking_assign are refused (the re-marker''s give-back: remarker_gives_back_and_another_marker_finishes)');
select is(array[pg_temp.code(pg_temp.as('ok1', format('select public.marking_picture_paths(%L, %L::uuid[])', pg_temp.k('ux1'), pg_temp.pages('x:1')))),
    pg_temp.code(pg_temp.as('mA', format('select public.marking_picture_paths(%L, %L::uuid[])', pg_temp.k('ux1'), pg_temp.pages('x:1')))),
    pg_temp.code(pg_temp.as('ok1', format('select public.marking_unit_open(%L)', pg_temp.unit('x:2')))),
    pg_temp.as('ok1', format('select to_jsonb(public.mark_scheme_path_allowed(%L))',
      pg_temp.k('x')::text || '/' || pg_temp.k('scheme')::text || '.pdf'))::text,
    pg_temp.as('mA', format('select to_jsonb(public.mark_scheme_path_allowed(%L))',
      pg_temp.k('x')::text || '/' || pg_temp.k('scheme')::text || '.pdf'))::text,
    pg_temp.as('ok2', format('select to_jsonb(public.mark_scheme_path_allowed(%L))',
      pg_temp.k('x')::text || '/' || pg_temp.k('scheme')::text || '.pdf'))::text,
    (select (m.approved_at is not null and m.closed_at is not null)::text from public.exam_marking m where m.exam_id = pg_temp.k('x'))],
  array['ok', 'marking_closed', 'forbidden', 'true', 'false', 'false', 'true'],
  'remark_works_on_an_approved_exam_and_nothing_else_does: the re-marker alone gets the pictures and the mark scheme of the closed exam');

-- ---------------------------------------------------------------------------------------------
-- remark_never_comes_through_next_script (named risk c)
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.code(pg_temp.r('next_l')), (pg_temp.k('ul') <> pg_temp.k('ux1'))::text,
    (select u.exam_id::text from public.marking_units u where u.id = pg_temp.k('ul')),
    pg_temp.code(pg_temp.as('ok1', format('select public.marking_next(%L)', pg_temp.k('x')))),
    pg_temp.code(pg_temp.as('ok2', format('select public.marking_next(%L)', pg_temp.k('l')))),
    pg_temp.exam_of(pg_temp.r('work_ok1'), pg_temp.k('x')) ->> 'closed', pg_temp.exam_of(pg_temp.r('work_ok1'), pg_temp.k('x')) ->> 'left'],
  array['ok', 'true', pg_temp.k('l')::text, 'marking_closed', 'nothing_left', 'true', '0'],
  'remark_never_comes_through_next_script: Next script gives the re-mark to nobody, its marker included');

-- ---------------------------------------------------------------------------------------------
-- remark_never_makes_the_approval_stale (named risk a), while a re-mark is under way
-- ---------------------------------------------------------------------------------------------
insert into res values ('approval_during', pg_temp.as('admin', format('select public.marking_approval_get(%L)', pg_temp.k('x'))));
select is(array[pg_temp.r('approval_during') ->> 'stale', (pg_temp.r('approval_during') -> 'blocks')::text,
    (pg_temp.r('approval_during') #>> '{scripts,checked}')],
  array['false', '[]', '6'],
  'remark_never_makes_the_approval_stale: a re-mark assigned and in progress blocks nothing');

-- ---------------------------------------------------------------------------------------------
-- x:1 finished, with the same total (24: question 4 now counts 5 where 3 counted 6 before, the best two of three).
-- ---------------------------------------------------------------------------------------------
insert into res values ('submit_live', pg_temp.submit('ok1', (pg_temp.r('open_live') #>> '{marking,id}')::uuid));
insert into res values ('submit_x1', pg_temp.submit('ok1', pg_temp.rmk(pg_temp.k('ux1'))));
select is(array[pg_temp.code(pg_temp.r('submit_x1')), pg_temp.keys(pg_temp.r('submit_x1')), pg_temp.r('submit_x1') ->> 'total'],
  array['ok', pg_temp.keys(pg_temp.r('submit_live')), '24.0'],
  'remark_is_blind: the submit answers with the keys of a live submit');

-- ---------------------------------------------------------------------------------------------
-- remark_with_same_total_owes_no_refund
-- ---------------------------------------------------------------------------------------------
select is(array[(pg_temp.rrow('x:1')).state::text, ((pg_temp.rrow('x:1')).done_at is not null)::text,
    (pg_temp.rrow('x:1')).total_before::text, (pg_temp.rrow('x:1')).total_after::text, (pg_temp.rrow('x:1')).changed::text,
    (pg_temp.rrow('x:1')).refund_due::text, (pg_temp.rrow('x:1')).fee_pence::text],
  array['done', 'true', '24.0', '24.0', 'false', 'false', '500'],
  'remark_with_same_total_owes_no_refund: done, unchanged, nothing owed though a fee was paid');
select is(array[array_to_string(pg_temp.versions('x:1'), ' '), (pg_temp.res_row('x:1')).remarked::text,
    (pg_temp.res_row('x:1')).rank::text, array_to_string(pg_temp.finals(pg_temp.k('ux1')), ' '),
    pg_temp.one('stuX1', 'x:1') ->> 'version', pg_temp.one('stuX1', 'x:1') ->> 'remarked', pg_temp.one('stuX1', 'x:1') #>> '{remark,state}',
    pg_temp.one('stuX1', 'x:1') #>> '{remark,changed}'],
  array['1:24.0:- 2:24.0:Re-mark', 'true', '1', '1=10.0/remark 2(a)=3.0/remark 2(b)=5.0/remark 3=6.0/remark 4=5.0/remark',
        '2', 'true', 'done', 'false'],
  'remark_with_same_total_owes_no_refund: still a new version, re-marked, with the re-mark''s marks');

-- ---------------------------------------------------------------------------------------------
-- x:3 re-marked lower (20 -> 15), with a note of the re-marker's own on page 1.
-- ---------------------------------------------------------------------------------------------
insert into res values ('markers_x3', pg_temp.markers('x:3'));
insert into res values ('assign_x3', pg_temp.assign('x:3', 'ok2'));
insert into res values ('scr_before', pg_temp.scr('parX3', 'x:3'));
insert into res values ('open_x3', pg_temp.open('ok2', pg_temp.k('ux3')));
insert into res values ('save_x3', pg_temp.save('ok2', pg_temp.rmk(pg_temp.k('ux3')), pg_temp.ops(pg_temp.k('ux3'), array[10, 3, 2, 0, 0])
  || jsonb_build_array(jsonb_build_object('op', 'ann_put', 'id', gen_random_uuid(), 'page_id', (pg_temp.pages('x:3'))[1], 'kind', 'text',
       'x', 0.61, 'y', 0.62, 'text', 'REMARK-LAYER-X3'))));
-- Ruling R16 and R21: nothing of the re-mark shows until it is finished.
insert into res values ('scr_midway', pg_temp.scr('parX3', 'x:3'));
insert into res values ('one_midway', pg_temp.one('parX3', 'x:3'));
insert into snap select 'finals_midway', array_to_string(pg_temp.finals(pg_temp.k('ux3')), ' ');
insert into res values ('submit_x3', pg_temp.submit('ok2', pg_temp.rmk(pg_temp.k('ux3'))));
select is(array[array_to_string(array(select n from unnest(pg_temp.offered(pg_temp.r('markers_x3'))) n
                                      where n in ('ok1', 'ok2', 'mA', 'mP') order by n), ','), pg_temp.code(pg_temp.r('assign_x3')),
    pg_temp.code(pg_temp.r('open_x3')), pg_temp.code(pg_temp.r('save_x3')), pg_temp.r('save_x3') ->> 'total',
    array_to_string(pg_temp.texts(pg_temp.r('scr_before')), ','), array_to_string(pg_temp.texts(pg_temp.r('scr_midway')), ','),
    pg_temp.r('one_midway') ->> 'version', pg_temp.r('one_midway') ->> 'total', pg_temp.r('one_midway') #>> '{remark,state}',
    coalesce(pg_temp.r('one_midway') #>> '{remark,changed}', 'null'), pg_temp.s('finals_midway'), pg_temp.code(pg_temp.r('submit_x3'))],
  array['ok1,ok2', 'ok', 'ok', 'ok', '15.0', 'FIRST-LAYER-X3', 'FIRST-LAYER-X3', '1', '20.0', 'marking', 'null',
        '1=10.0/first 2(a)=3.0/first 2(b)=5.0/first 3=2.0/first 4=0.0/first', 'ok'],
  'remark_lower_mark_stands_and_history_is_kept: until the last submit the family sees the published result and its layer');

-- ---------------------------------------------------------------------------------------------
-- remark_lower_mark_stands_and_history_is_kept
-- ---------------------------------------------------------------------------------------------
select is(array[(pg_temp.res_row('x:3')).total::text, (pg_temp.res_row('x:3')).percentage::text, (pg_temp.res_row('x:3')).grade,
    (pg_temp.res_row('x:3')).version::text, (pg_temp.res_row('x:3')).remarked::text, (pg_temp.res_row('x:3')).rank::text,
    (pg_temp.res_row('x:3')).rank_cohort::text, array_to_string(pg_temp.versions('x:3'), ' ')],
  array['15.0', '62.5', 'B', '2', 'true', '5', '6', '1:20.0:- 2:15.0:Re-mark'],
  'remark_lower_mark_stands_and_history_is_kept: the lower mark stands as version 2; version 1 is kept');
select is((select array_agg(pg_temp.keys(v.snapshot) order by v.version) from public.result_versions v
           where v.result_id = (pg_temp.res_row('x:3')).id),
  (select array[pg_temp.keys(v.snapshot), pg_temp.keys(v.snapshot)] from public.result_versions v
   where v.result_id = (pg_temp.res_row('x:2')).id and v.version = 1),
  'remark_lower_mark_stands_and_history_is_kept: the new snapshot has exactly the keys of a published one (Ruling R13)');
insert into res values ('one_after', pg_temp.one('parX3', 'x:3'));
insert into res values ('scr_after', pg_temp.scr('parX3', 'x:3'));
select is(array[pg_temp.r('one_after') ->> 'version', pg_temp.r('one_after') ->> 'total', pg_temp.r('one_after') ->> 'percentage',
    pg_temp.r('one_after') ->> 'grade', pg_temp.r('one_after') ->> 'rank', pg_temp.r('one_after') ->> 'remarked',
    pg_temp.r('one_after') #>> '{remark,state}', pg_temp.r('one_after') #>> '{remark,changed}',
    ((pg_temp.r('one_after') #>> '{remark,done_at}') is not null)::text,
    array_to_string(pg_temp.texts(pg_temp.r('scr_after')), ','),
    array_to_string(pg_temp.found_in(pg_temp.r('one_after')::text || pg_temp.r('scr_after')::text,
      array[pg_temp.uid('ok2')::text, pg_temp.uid('mA')::text, 'Remy', 'Twozq', 'SECRET', 'FIRST-LAYER-X3']), ',')],
  array['2', '15.0', '62.5', 'B', '5', 'true', 'done', 'true', 'true', 'REMARK-LAYER-X3', ''],
  'remark_lower_mark_stands_and_history_is_kept: my_result shows version 2 and remarked; the script shows the re-mark''s layer only');
select is(array[array_to_string(pg_temp.finals(pg_temp.k('ux3')), ' '),
    ((select u.final_marking_id from public.marking_units u where u.id = pg_temp.k('ux3')) = pg_temp.rmk(pg_temp.k('ux3')))::text,
    (select count(*)::text from public.final_mark_history h where h.unit_id = pg_temp.k('ux3') and h.reason = 'Re-mark' and h.source = 'remark'
       and h.changed_by = pg_temp.uid('ok2')),
    (select count(*)::text from public.final_mark_history h where h.unit_id = pg_temp.k('ux3') and h.reason = 'fixture'),
    (pg_temp.rrow('x:3')).state::text, (pg_temp.rrow('x:3')).total_before::text, (pg_temp.rrow('x:3')).total_after::text,
    (pg_temp.rrow('x:3')).changed::text, (pg_temp.rrow('x:3')).refund_due::text,
    (select a.reason from public.audit_log a where a.target_id = pg_temp.rq('x:3') and a.action = 'remark_done' and a.actor_id = pg_temp.uid('ok2'))],
  array['1=10.0/remark 2(a)=3.0/remark 2(b)=2.0/remark 3=0.0/remark 4=0.0/remark', 'true', '5', '5', 'done', '20.0', '15.0', 'true',
        'true', 'Total 20.0 -> 15.0; £5.00 to refund'],
  'remark_lower_mark_stands_and_history_is_kept: the final marks are the re-mark''s ("Re-mark"), their history kept; the fee is owed back');

-- ---------------------------------------------------------------------------------------------
-- remark_leaves_other_ranks_alone
-- ---------------------------------------------------------------------------------------------
select is(array[(select string_agg(format('%s:%s:%s:%s:%s', x.name, r.rank, r.rank_cohort, r.total, r.version), ',' order by x.name)
                 from kv x join public.results r on r.booking_id = x.id where x.name in ('x:2', 'x:4', 'x:5', 'x:6')),
    (select x.cohort::text || '|' || x.version from public.exam_results x where x.exam_id = pg_temp.k('x')),
    (select count(*)::text from public.result_versions v join public.results r on r.id = v.result_id
     join kv x on x.id = r.booking_id where x.name in ('x:2', 'x:4', 'x:5', 'x:6'))],
  array[pg_temp.s('others'), pg_temp.s('cohort'), '4'],
  'remark_leaves_other_ranks_alone: no other row, rank, version or cohort figure moves (x:3 is now 5th beside x:5''s published 5th)');

-- ---------------------------------------------------------------------------------------------
-- remark_is_never_second_marked_or_sent_to_the_lead
-- ---------------------------------------------------------------------------------------------
insert into res values ('reviews_lead', pg_temp.as('lead', format('select public.marking_review_list(%L)', pg_temp.k('x'))));
select is(array[(select string_agg(format('%s:%s', u.check_state, u.second_wanted), ',' order by x.name)
                 from kv x join public.marking_units u on u.id = x.id where x.name in ('ux1', 'ux3')),
    (select count(*)::text from public.marking_reviews r where r.exam_id = pg_temp.k('x')),
    (select count(*)::text from public.marking_reviews r where r.exam_id = pg_temp.k('x') and r.state = 'open'),
    (select count(*)::text from public.markings m join public.marking_units u on u.id = m.unit_id
     where u.exam_id = pg_temp.k('x') and m.kind = 'second'),
    (select count(*)::text from public.marking_assignments a join public.marking_units u on u.id = a.unit_id
     where u.exam_id = pg_temp.k('x') and a.kind = 'second'),
    (pg_temp.r('reviews_lead') -> 'items')::text, (select string_agg(s.state::text, ',') from public.scripts s where s.exam_id = pg_temp.k('x'))],
  array['checked:t,checked:f', '1', '0', '1', '0', '[]', 'checked,checked,checked,checked,checked,checked'],
  'remark_is_never_second_marked_or_sent_to_the_lead: no second marking, no review, every script still checked');
-- Worked out again (as nothing in an approved exam does), a finished re-mark still stands: x:1 by the lead's settle,
-- x:3 by its first marking not being second-marked.
select is(array[public.marking_check_evaluate(pg_temp.k('ux1')), public.marking_check_evaluate(pg_temp.k('ux3')),
    public.script_final_total(pg_temp.script('x:1'))::text, public.script_final_total(pg_temp.script('x:3'))::text,
    (select string_agg(((u.final_marking_id = pg_temp.rmk(u.id)))::text, ',' order by x.name)
     from kv x join public.marking_units u on u.id = x.id where x.name in ('ux1', 'ux3')),
    array_to_string(pg_temp.finals(pg_temp.k('ux3')), ' '),
    (select count(*)::text from public.marking_reviews r where r.exam_id = pg_temp.k('x'))],
  array['checked', 'checked', '24.0', '15.0', 'true,true',
        '1=10.0/remark 2(a)=3.0/remark 2(b)=2.0/remark 3=0.0/remark 4=0.0/remark', '1'],
  'remark_is_never_second_marked_or_sent_to_the_lead: checking the pieces again keeps the re-mark''s marks and opens no review');

-- ---------------------------------------------------------------------------------------------
-- remark_never_makes_the_approval_stale (named risk a), once re-marks are done: a correction still publishes.
-- ---------------------------------------------------------------------------------------------
insert into res values ('approval_after', pg_temp.as('admin', format('select public.marking_approval_get(%L)', pg_temp.k('x'))));
insert into res values ('correct_x6', pg_temp.as('admin', format('select public.result_status_set(%L, ''absent'', ''Not at the exam'')',
  pg_temp.k('x:6'))));
select is(array[pg_temp.r('approval_after') ->> 'stale', (pg_temp.r('approval_after') -> 'blocks')::text,
    pg_temp.code(pg_temp.r('correct_x6')), pg_temp.r('correct_x6') ->> 'result_version'],
  array['false', '[]', 'ok', '2'],
  'remark_never_makes_the_approval_stale: after re-marks the approval is fresh and a correction is published');

-- ---------------------------------------------------------------------------------------------
-- remark_by_question_waits_for_every_unit
-- ---------------------------------------------------------------------------------------------
insert into res values ('assign_q1', pg_temp.assign('q:1', 'ok1'));
insert into res values ('submit_g1', pg_temp.mark_all('ok1', pg_temp.unit('q:1', 'G1'), array[8]));
insert into res values ('one_q_midway', pg_temp.one('stuQ1', 'q:1'));
select is(array[pg_temp.code(pg_temp.r('assign_q1')), pg_temp.r('assign_q1') ->> 'pieces',
    (select count(*)::text from public.marking_assignments a join public.marking_units u on u.id = a.unit_id
     where u.script_id = pg_temp.script('q:1') and a.kind = 'remark'),
    pg_temp.code(pg_temp.r('submit_g1')), (pg_temp.rrow('q:1')).state::text, (pg_temp.res_row('q:1')).version::text,
    array_to_string(pg_temp.finals(pg_temp.unit('q:1', 'G1')), ' '), pg_temp.notices('q:1')::text,
    pg_temp.r('one_q_midway') ->> 'version', pg_temp.r('one_q_midway') #>> '{remark,state}',
    (select string_agg(m.status, ',' order by g.label) from public.markings m join public.marking_units u on u.id = m.unit_id
     join public.question_groups g on g.id = u.group_id where u.script_id = pg_temp.script('q:1') and m.kind = 'remark')],
  array['ok', '2', '2', 'ok', 'marking', '1', '1=10.0/first', '0', '1', 'marking', 'submitted,in_progress'],
  'remark_by_question_waits_for_every_unit: one piece submitted finishes nothing');
insert into res values ('submit_g2', pg_temp.mark_all('ok1', pg_temp.unit('q:1', 'G2'), array[3, 5, 6, 0]));
select is(array[pg_temp.code(pg_temp.r('submit_g2')), (pg_temp.rrow('q:1')).state::text, (pg_temp.rrow('q:1')).total_before::text,
    (pg_temp.rrow('q:1')).total_after::text, (pg_temp.rrow('q:1')).changed::text, (pg_temp.rrow('q:1')).refund_due::text,
    array_to_string(pg_temp.versions('q:1'), ' '),
    array_to_string(pg_temp.finals(pg_temp.unit('q:1', 'G1')) || pg_temp.finals(pg_temp.unit('q:1', 'G2')), ' '),
    (select string_agg((u.final_marking_id = pg_temp.rmk(u.id))::text, ',') from public.marking_units u
     where u.script_id = pg_temp.script('q:1')),
    pg_temp.notices('q:1')::text],
  array['ok', 'done', '24.0', '22.0', 'true', 'false', '1:24.0:- 2:22.0:Re-mark',
        '1=8.0/remark 2(a)=3.0/remark 2(b)=5.0/remark 3=6.0/remark 4=0.0/remark', 'true,true', '1'],
  'remark_by_question_waits_for_every_unit: the last piece finishes it; a free re-mark owes nothing back');

-- ---------------------------------------------------------------------------------------------
-- remark_waits_while_results_are_withdrawn (named risk b): no re-marker while the results are withdrawn, no work on
-- the re-mark then, and no version or email until they are published again.
-- ---------------------------------------------------------------------------------------------
insert into res values ('wdr_w', pg_temp.wdr('w'));
insert into res values ('markers_w_off', pg_temp.markers('w:1'));
insert into res values ('assign_w_off', pg_temp.assign('w:1', 'ok2'));
insert into res values ('prep_w2', pg_temp.prep('w'));
insert into res values ('pub_w2', pg_temp.pub('w'));
insert into res values ('assign_w', pg_temp.assign('w:1', 'ok2'));
insert into kv values ('uw1', pg_temp.unit('w:1'));
insert into res values ('open_w', pg_temp.open('ok2', pg_temp.k('uw1')));
insert into res values ('save_w', pg_temp.save('ok2', pg_temp.rmk(pg_temp.k('uw1')), pg_temp.ops(pg_temp.k('uw1'), array[10, 3, 5, 6, 0])));
insert into res values ('wdr_w2', pg_temp.wdr('w'));
insert into res values ('open_w_off', pg_temp.open('ok2', pg_temp.k('uw1')));
insert into res values ('save_w_off', pg_temp.save('ok2', pg_temp.rmk(pg_temp.k('uw1')), pg_temp.ops(pg_temp.k('uw1'), array[10, 3, 5, 6, 1])));
insert into res values ('submit_w_off', pg_temp.submit('ok2', pg_temp.rmk(pg_temp.k('uw1'))));
select is(array[pg_temp.code(pg_temp.r('wdr_w')), pg_temp.code(pg_temp.r('markers_w_off')), pg_temp.code(pg_temp.r('assign_w_off')),
    pg_temp.code(pg_temp.r('prep_w2')), pg_temp.code(pg_temp.r('pub_w2')), pg_temp.code(pg_temp.r('assign_w')),
    pg_temp.code(pg_temp.r('open_w')), pg_temp.code(pg_temp.r('save_w')), pg_temp.code(pg_temp.r('wdr_w2')),
    pg_temp.code(pg_temp.r('open_w_off')), pg_temp.code(pg_temp.r('save_w_off')), pg_temp.code(pg_temp.r('submit_w_off')),
    (pg_temp.rrow('w:1')).state::text, (pg_temp.res_row('w:1')).version::text, pg_temp.notices('w:1')::text,
    (select m.status from public.markings m where m.id = pg_temp.rmk(pg_temp.k('uw1')))],
  array['ok', 'being_checked', 'being_checked', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'marking_closed', 'marking_closed',
        'marking_closed', 'marking', '1', '0', 'in_progress'],
  'remark_waits_while_results_are_withdrawn: refused while withdrawn; nothing is finished, recorded or emailed meanwhile');
insert into res values ('prep_w3', pg_temp.prep('w'));
insert into res values ('pub_w3', pg_temp.pub('w'));
insert into snap select 'w_versions_republished', array_to_string(pg_temp.versions('w:1'), ' ');
insert into res values ('submit_w', pg_temp.submit('ok2', pg_temp.rmk(pg_temp.k('uw1'))));
select is(array[pg_temp.code(pg_temp.r('prep_w3')), pg_temp.code(pg_temp.r('pub_w3')), pg_temp.s('w_versions_republished'),
    pg_temp.code(pg_temp.r('submit_w')), (pg_temp.rrow('w:1')).state::text, (pg_temp.rrow('w:1')).changed::text,
    array_to_string(pg_temp.versions('w:1'), ' '), pg_temp.notices('w:1')::text],
  array['ok', 'ok', '1:24.0:-', 'ok', 'done', 'false', '1:24.0:- 2:24.0:Re-mark', '1'],
  'remark_waits_while_results_are_withdrawn: published again, the re-mark is finished and recorded once');

-- ---------------------------------------------------------------------------------------------
-- remark_taken_back_and_given_to_another_marker (4A Ruling R22): t:1's re-mark goes to ok1, who submits G1; an admin
-- takes it back with a reason and gives it to ok2, who re-marks both pieces.
-- ---------------------------------------------------------------------------------------------
create function pg_temp.take_id(p_request uuid, p_reason text, p_who text default 'admin') returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.remark_take_back(%L::uuid, %L)', p_request, p_reason)) $$;
create function pg_temp.take(p text, p_reason text, p_who text default 'admin') returns jsonb language sql as $$
  select pg_temp.take_id(pg_temp.rq(p), p_reason, p_who) $$;
select is(array[pg_temp.code(pg_temp.take('t:1', 'The marker is away')), pg_temp.code(pg_temp.take('x:2', 'The marker is away')),
    pg_temp.code(pg_temp.take('x:1', 'The marker is away')), pg_temp.code(pg_temp.take_id(null, 'The marker is away')),
    pg_temp.code(pg_temp.take('t:1', null)), pg_temp.code(pg_temp.take('t:1', '  x ')),
    pg_temp.code(pg_temp.take_id(gen_random_uuid(), 'The marker is away')),
    pg_temp.code(pg_temp.take('t:1', 'The marker is away', 'teacher')), pg_temp.code(pg_temp.take('t:1', 'The marker is away', 'lead')),
    pg_temp.code(pg_temp.take('t:1', 'The marker is away', 'ok1')), pg_temp.code(pg_temp.take('t:1', 'The marker is away', 'stuT1'))],
  array['invalid_state', 'invalid_state', 'invalid_state', 'invalid_input', 'reason_required', 'reason_required', 'not_found',
        'forbidden', 'forbidden', 'forbidden', 'forbidden'],
  'remark_taken_back_and_given_to_another_marker: only a re-mark under way is taken back, with a reason, by an admin (done is final)');

insert into res values ('assign_t_ok1', pg_temp.assign('t:1', 'ok1'));
insert into res values ('submit_t_g1_ok1', pg_temp.mark_all('ok1', pg_temp.unit('t:1', 'G1'), array[7]));
insert into snap select 'ok1_t_markings', string_agg(m.id::text, ',' order by m.id) from public.markings m
  join public.marking_units u on u.id = m.unit_id where u.script_id = pg_temp.script('t:1') and m.kind = 'remark';
insert into res values ('take_t', pg_temp.take('t:1', 'The marker is away'));
insert into res values ('markers_t', pg_temp.markers('t:1'));
insert into res values ('open_t_ok1', pg_temp.open('ok1', pg_temp.unit('t:1', 'G2')));
select is(array[pg_temp.code(pg_temp.r('assign_t_ok1')), pg_temp.code(pg_temp.r('submit_t_g1_ok1')),
    pg_temp.code(pg_temp.r('take_t')), pg_temp.r('take_t') ->> 'state', pg_temp.r('take_t') ->> 'taken_back',
    (pg_temp.rrow('t:1')).state::text, coalesce((pg_temp.rrow('t:1')).marker_id::text, 'null'),
    coalesce((pg_temp.rrow('t:1')).assigned_at::text, 'null'),
    (select string_agg(format('%s/%s', m.status, m.set_aside_reason), ',' order by m.id) from public.markings m
     join public.marking_units u on u.id = m.unit_id where u.script_id = pg_temp.script('t:1') and m.kind = 'remark'),
    (select string_agg(format('%s/%s', a.ended_at is not null, a.end_reason), ',' order by a.end_reason) from public.marking_assignments a
     join public.marking_units u on u.id = a.unit_id where u.script_id = pg_temp.script('t:1') and a.kind = 'remark'),
    array_to_string(array(select n from unnest(pg_temp.offered(pg_temp.r('markers_t'))) n where n in ('ok1', 'ok2') order by n), ','),
    (select count(*)::text from public.marker_payable(now() + interval '1 day') p
     where p.marking_id::text = any (string_to_array(pg_temp.s('ok1_t_markings'), ','))),
    pg_temp.code(pg_temp.r('open_t_ok1')), (pg_temp.res_row('t:1')).version::text,
    array_to_string(pg_temp.finals(pg_temp.unit('t:1', 'G1')), ' '),
    (select a.reason from public.audit_log a where a.target_id = pg_temp.rq('t:1') and a.action = 'remark_taken_back'
       and a.actor_id = pg_temp.uid('admin'))],
  array['ok', 'ok', 'ok', 'paid', '2', 'paid', 'null', 'null', 'set_aside/taken_back,set_aside/taken_back',
        't/submitted,t/taken_back', 'ok2', '0', 'hold_expired', '1', '1=10.0/first',
        'Rema Onezq: The marker is away'],
  'remark_taken_back_and_given_to_another_marker: taken back, the request is paid again, the marker is not offered again and their piece is not paid');

insert into res values ('assign_t_ok1_again', pg_temp.assign('t:1', 'ok1'));
insert into res values ('assign_t_ok2', pg_temp.assign('t:1', 'ok2'));
insert into res values ('submit_t_g1', pg_temp.mark_all('ok2', pg_temp.unit('t:1', 'G1'), array[9]));
insert into res values ('submit_t_g2', pg_temp.mark_all('ok2', pg_temp.unit('t:1', 'G2'), array[3, 5, 6, 0]));
select is(array[pg_temp.code(pg_temp.r('assign_t_ok1_again')), pg_temp.code(pg_temp.r('assign_t_ok2')),
    pg_temp.code(pg_temp.r('submit_t_g1')), pg_temp.code(pg_temp.r('submit_t_g2')), (pg_temp.rrow('t:1')).state::text,
    ((pg_temp.rrow('t:1')).marker_id = pg_temp.uid('ok2'))::text, (pg_temp.rrow('t:1')).total_after::text,
    array_to_string(pg_temp.versions('t:1'), ' '),
    array_to_string(pg_temp.finals(pg_temp.unit('t:1', 'G1')) || pg_temp.finals(pg_temp.unit('t:1', 'G2')), ' '),
    (select string_agg((m.marker_id = pg_temp.uid('ok2'))::text, ',') from public.marking_units u
     join public.markings m on m.id = u.final_marking_id where u.script_id = pg_temp.script('t:1')),
    pg_temp.notices('t:1')::text],
  array['marker_not_allowed', 'ok', 'ok', 'ok', 'done', 'true', '23.0', '1:24.0:- 2:23.0:Re-mark',
        '1=9.0/remark 2(a)=3.0/remark 2(b)=5.0/remark 3=6.0/remark 4=0.0/remark', 'true,true', '1'],
  'remark_taken_back_and_given_to_another_marker: the second marker finishes it, recorded once as version 2');

-- ---------------------------------------------------------------------------------------------
-- remark_name_visible_leaves_the_approval_and_result_alone (fix round 1, F1): x:5's re-marker (ok1) reports a visible
-- name on page 1 of the published exam's script. The name is recorded as today; the re-mark goes back to the admin as a
-- take-back does; the script, its final marks, the result and the approval stay as they were.
-- ---------------------------------------------------------------------------------------------
insert into kv values ('ux5', pg_temp.unit('x:5')), ('ux4', pg_temp.unit('x:4')), ('ux2', pg_temp.unit('x:2'));
insert into res values ('ask_x5', pg_temp.ask('stuX5', 'x:5'));
insert into res values ('paid_x5', pg_temp.paid('x:5'));
insert into res values ('assign_x5_ok1', pg_temp.assign('x:5', 'ok1'));
insert into res values ('open_x5_ok1', pg_temp.open('ok1', pg_temp.k('ux5')));
insert into snap select 'x5_finals', array_to_string(pg_temp.finals(pg_temp.k('ux5')), ' ');
insert into snap select 'x5_versions', array_to_string(pg_temp.versions('x:5'), ' ');
insert into snap select 'x5_marking', pg_temp.rmk(pg_temp.k('ux5'))::text;
insert into res values ('name_x5', pg_temp.as('ok1', format('select public.marking_name_visible(%L, %L)', pg_temp.k('ux5'),
  (pg_temp.pages('x:5'))[1])));
insert into res values ('approval_x5', pg_temp.as('admin', format('select public.marking_approval_get(%L)', pg_temp.k('x'))));
insert into res values ('markers_x5', pg_temp.markers('x:5'));
select is(array[pg_temp.code(pg_temp.r('assign_x5_ok1')), pg_temp.code(pg_temp.r('open_x5_ok1')), pg_temp.code(pg_temp.r('name_x5')),
    pg_temp.r('approval_x5') ->> 'stale', (pg_temp.r('approval_x5') -> 'blocks')::text,
    (select format('%s/%s', s.state, s.taken_back_at is null) from public.scripts s where s.id = pg_temp.script('x:5')),
    (select string_agg(format('%s/%s/%s', u.on_hold, u.check_state, coalesce(u.final_marking_id::text, 'none')), ',')
     from public.marking_units u where u.script_id = pg_temp.script('x:5')),
    (array_to_string(pg_temp.finals(pg_temp.k('ux5')), ' ') = pg_temp.s('x5_finals'))::text,
    array_to_string(pg_temp.versions('x:5'), ' '), (pg_temp.res_row('x:5')).version::text,
    (pg_temp.rrow('x:5')).state::text, coalesce((pg_temp.rrow('x:5')).marker_id::text, 'null'),
    (select m.status from public.markings m where m.id = pg_temp.s('x5_marking')::uuid),
    (select count(*)::text from public.script_exceptions e where e.page_id = (pg_temp.pages('x:5'))[1] and e.kind = 'name_visible'
       and e.state = 'open' and e.details ->> 'from' = 'marker'),
    (select count(*)::text from public.marking_unit_exclusions x where x.unit_id = pg_temp.k('ux5') and x.marker_id = pg_temp.uid('ok1')
       and x.reason = 'name_seen'),
    (select count(*)::text from public.marking_alerts a where a.script_id = pg_temp.script('x:5')),
    (select count(*)::text from public.audit_log a where a.action = 'marking_name_visible' and a.target_id = pg_temp.k('ux5')
       and a.actor_id = pg_temp.uid('ok1')),
    public.remark_marker_ok(pg_temp.script('x:5'), pg_temp.uid('ok1'))::text, public.remark_marker_ok(pg_temp.script('x:5'), pg_temp.uid('ok2'))::text,
    pg_temp.one('stuX5', 'x:5') #>> '{remark,state}'],
  array['ok', 'ok', 'ok', 'false', '[]', 'checked/t', 'f/checked/none', 'true', '1:16.0:-', '1', 'paid', 'null',
        'set_aside', '1', '1', '0', '1', 'false', 'true', 'paid'],
  'remark_name_visible_leaves_the_approval_and_result_alone: the name is recorded and the re-mark goes back to the admin; nothing else moves');
-- Step 1 (Ruling R25): while the name is not masked, nobody is offered or given the re-mark.
insert into res values ('assign_x5_open', pg_temp.assign('x:5', 'ok2'));
select is(array[pg_temp.code(pg_temp.r('markers_x5')), pg_temp.code(pg_temp.r('assign_x5_open')), (pg_temp.rrow('x:5')).state::text,
    (select count(*)::text from public.marking_assignments a where a.unit_id = pg_temp.k('ux5') and a.marker_id = pg_temp.uid('ok2'))],
  array['name_visible_open', 'name_visible_open', 'paid', '0'],
  'remark_name_visible_leaves_the_approval_and_result_alone: while the name shows, remark_markers and remark_assign refuse name_visible_open');
-- Step 2: staff mask it as they do today. The page editor refuses a checked script's page (script_locked), so the mask
-- staff draw is put on the page as postgres; then staff confirm the exception (script_exception_confirm, which queues a
-- remask), the worker finishes the remask (as postgres, the picture as it was), and staff check the picture ("The name is
-- hidden", script_page_marking_checked).
insert into res values ('areas_x5', pg_temp.as('admin', format(
  'select public.script_page_set_hidden_areas(%L, ''[{"x": 0.6, "y": 0.02, "w": 0.35, "h": 0.06}]''::jsonb, ''Name box'')',
  (pg_temp.pages('x:5'))[1])));
insert into public.script_page_hidden_areas (page_id, x, y, w, h, created_by)
values ((pg_temp.pages('x:5'))[1], 0.6, 0.02, 0.35, 0.06, pg_temp.uid('admin'));
insert into res values ('confirm_x5', pg_temp.as('admin', format('select public.script_exception_confirm(%L, ''Masked again'')',
  (select e.id from public.script_exceptions e where e.page_id = (pg_temp.pages('x:5'))[1] and e.kind = 'name_visible' and e.state = 'open'))));
insert into snap select 'x5_remask', count(*)::text from public.processing_jobs j
  join public.script_pages p on p.upload_id = j.upload_id where p.id = (pg_temp.pages('x:5'))[1] and j.kind = 'remask' and j.state = 'queued';
update public.processing_jobs j set state = 'done', finished_at = now()
where j.kind = 'remask' and j.state = 'queued' and j.upload_id = (select p.upload_id from public.script_pages p where p.id = (pg_temp.pages('x:5'))[1]);
insert into res values ('checked_x5', pg_temp.as('admin', format('select public.script_page_marking_checked(%L, %L)', (pg_temp.pages('x:5'))[1],
  (select p.marking_path from public.script_pages p where p.id = (pg_temp.pages('x:5'))[1]))));
-- Step 3: the re-mark goes to another marker, who finishes it.
insert into res values ('markers_x5_masked', pg_temp.markers('x:5'));
insert into res values ('assign_x5_ok2', pg_temp.assign('x:5', 'ok2'));
insert into res values ('submit_x5', pg_temp.mark_all('ok2', pg_temp.k('ux5'), array[10, 3, 3, 0, 0]));
insert into res values ('approval_x5_after', pg_temp.as('admin', format('select public.marking_approval_get(%L)', pg_temp.k('x'))));
select is(array[pg_temp.code(pg_temp.r('areas_x5')), pg_temp.code(pg_temp.r('confirm_x5')), pg_temp.s('x5_remask'),
    pg_temp.code(pg_temp.r('checked_x5')),
    (select count(*)::text from public.script_exceptions e where e.page_id = (pg_temp.pages('x:5'))[1] and e.kind = 'name_visible' and e.state = 'open'),
    array_to_string(array(select n from unnest(pg_temp.offered(pg_temp.r('markers_x5_masked'))) n where n in ('ok1', 'ok2') order by n), ','),
    pg_temp.code(pg_temp.r('assign_x5_ok2')), pg_temp.code(pg_temp.r('submit_x5')), (pg_temp.rrow('x:5')).state::text,
    array_to_string(pg_temp.versions('x:5'), ' '), pg_temp.r('approval_x5_after') ->> 'stale', pg_temp.notices('x:5')::text,
    (select s.state::text from public.scripts s where s.id = pg_temp.script('x:5'))],
  array['script_locked', 'ok', '1', 'ok', '0', 'ok2', 'ok', 'ok', 'done', '1:16.0:- 2:16.0:Re-mark', 'false', '1', 'checked'],
  'remark_name_visible_leaves_the_approval_and_result_alone: once staff have masked it, a second marker is assigned and finishes it');

-- ---------------------------------------------------------------------------------------------
-- remarker_gives_back_and_another_marker_finishes (fix round 1, F2): x:4's re-marker (ok1) gives it back on the closed
-- exam; a live piece's give-back there is still refused (mB holds x:2's live pass, made as postgres; mA's x:1 marking is
-- submitted and holds nothing).
-- ---------------------------------------------------------------------------------------------
insert into public.marking_assignments (unit_id, kind, marker_id, how, assigned_by)
values (pg_temp.k('ux2'), 'live', pg_temp.uid('mB'), 'assigned', pg_temp.uid('admin'));
insert into res values ('ask_x4', pg_temp.ask('stuX4', 'x:4'));
insert into res values ('paid_x4', pg_temp.paid('x:4'));
insert into res values ('assign_x4_ok1', pg_temp.assign('x:4', 'ok1'));
insert into res values ('open_x4_ok1', pg_temp.open('ok1', pg_temp.k('ux4')));
insert into res values ('save_x4_ok1', pg_temp.save('ok1', pg_temp.rmk(pg_temp.k('ux4')), pg_temp.ops(pg_temp.k('ux4'), array[10, 3, 5, 0, 0])));
insert into snap select 'x4_marking', pg_temp.rmk(pg_temp.k('ux4'))::text;
insert into res values ('give_x4', pg_temp.as('ok1', format('select public.marking_give_back(%L, ''Not able to finish it'')', pg_temp.k('ux4'))));
insert into res values ('give_live', pg_temp.as('mB', format('select public.marking_give_back(%L)', pg_temp.k('ux2'))));
insert into res values ('give_submitted', pg_temp.as('mA', format('select public.marking_give_back(%L)', pg_temp.k('ux1'))));
insert into res values ('markers_x4', pg_temp.markers('x:4'));
select is(array[pg_temp.code(pg_temp.r('assign_x4_ok1')), pg_temp.code(pg_temp.r('save_x4_ok1')), pg_temp.code(pg_temp.r('give_x4')),
    pg_temp.keys(pg_temp.r('give_x4')), (pg_temp.rrow('x:4')).state::text, coalesce((pg_temp.rrow('x:4')).marker_id::text, 'null'),
    (select m.status from public.markings m where m.id = pg_temp.s('x4_marking')::uuid),
    (select count(*)::text from public.marker_payable(now() + interval '1 day') p where p.marking_id = pg_temp.s('x4_marking')::uuid),
    (select count(*)::text from public.marking_assignments a where a.unit_id = pg_temp.k('ux4') and a.kind = 'remark' and a.ended_at is null),
    array_to_string(array(select n from unnest(pg_temp.offered(pg_temp.r('markers_x4'))) n where n in ('ok1', 'ok2') order by n), ','),
    (select a.reason from public.audit_log a where a.action = 'marking_given_back' and a.target_id = pg_temp.k('ux4')
       and a.actor_id = pg_temp.uid('ok1')),
    pg_temp.code(pg_temp.r('give_live')), pg_temp.code(pg_temp.r('give_submitted')),
    (select count(*)::text from public.marking_assignments a where a.unit_id = pg_temp.k('ux2') and a.kind = 'live' and a.ended_at is null),
    (pg_temp.res_row('x:4')).version::text,
    (select format('%s/%s', s.state, s.taken_back_at is null) from public.scripts s where s.id = pg_temp.script('x:4'))],
  array['ok', 'ok', 'ok', 'ok', 'paid', 'null', 'set_aside', '0', '0', 'ok2', 'Not able to finish it', 'marking_closed', 'forbidden',
        '1', '1', 'checked/t'],
  'remarker_gives_back_and_another_marker_finishes: the re-mark goes back to the admin, unpaid, and its marker is not offered it again; a live give-back stays refused');
insert into res values ('assign_x4_ok2', pg_temp.assign('x:4', 'ok2'));
insert into res values ('submit_x4', pg_temp.mark_all('ok2', pg_temp.k('ux4'), array[10, 3, 5, 0, 0]));
select is(array[pg_temp.code(pg_temp.r('assign_x4_ok2')), pg_temp.code(pg_temp.r('submit_x4')), (pg_temp.rrow('x:4')).state::text,
    (pg_temp.rrow('x:4')).changed::text, array_to_string(pg_temp.versions('x:4'), ' '), pg_temp.notices('x:4')::text],
  array['ok', 'ok', 'done', 'false', '1:18.0:- 2:18.0:Re-mark', '1'],
  'remarker_gives_back_and_another_marker_finishes: another marker finishes it');

-- ---------------------------------------------------------------------------------------------
-- remark_done_email_once
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.notices('x:1'), pg_temp.notices('x:2'), pg_temp.notices('x:3'), pg_temp.notices('q:1'), pg_temp.notices('w:1'),
    (select count(*)::int from public.script_notices n where n.kind = 'remark_done') - (select b.notices from before0 b),
    (select count(*)::int from public.script_notices n where n.kind = 'remark_done' and n.exam_id = pg_temp.k('x'))],
  array[1, 0, 1, 1, 1, 7, 4],
  'remark_done_email_once: one remark_done notice per finished re-mark, about its booking and exam');
select throws_ok(format($$insert into public.script_notices (kind, booking_id, exam_id) values ('remark_done', %L, %L)$$,
    pg_temp.k('x:3'), pg_temp.k('x')),
  '23505', null, 'remark_done_email_once: a second notice for the booking is refused');
select throws_ok($$insert into public.script_notices (kind, exam_id) select 'remark_done', id from kv where name = 'x'$$,
  '23514', null, 'remark_done_email_once: the notice needs its booking');
insert into res values ('handed_out', public.script_notice_next(100));
select is(array[(select string_agg(e ->> 'kind', ',') from jsonb_array_elements(pg_temp.r('handed_out')) e
                 where (e ->> 'id')::bigint = (select n.id from public.script_notices n where n.kind = 'remark_done' and n.booking_id = pg_temp.k('x:3'))),
    (select string_agg(r ->> 'profile_id', ',' order by r ->> 'profile_id') from jsonb_array_elements(pg_temp.r('handed_out')) e
     cross join lateral jsonb_array_elements(e -> 'recipients') r
     where (e ->> 'id')::bigint = (select n.id from public.script_notices n where n.kind = 'remark_done' and n.booking_id = pg_temp.k('x:3'))),
    (select e ->> 'exam' from jsonb_array_elements(pg_temp.r('handed_out')) e
     where (e ->> 'id')::bigint = (select n.id from public.script_notices n where n.kind = 'remark_done' and n.booking_id = pg_temp.k('x:3'))),
    (select pg_temp.keys(e) from jsonb_array_elements(pg_temp.r('handed_out')) e
     where (e ->> 'id')::bigint = (select n.id from public.script_notices n where n.kind = 'remark_done' and n.booking_id = pg_temp.k('x:3')))],
  array['remark_done', (select string_agg(x::text, ',' order by x::text) from unnest(array[pg_temp.uid('stuX3'), pg_temp.uid('parX3')]) x),
        'ZZ Marking exam Paper 1',
        (select pg_temp.keys(e) from jsonb_array_elements(pg_temp.r('handed_out')) e where e ->> 'kind' = 'results_published' limit 1)],
  'remark_done_email_once: it goes to the student and the parent, about the exam only, as the results email does');

-- ---------------------------------------------------------------------------------------------
-- remark_is_paid_as_a_marking
-- ---------------------------------------------------------------------------------------------
select is((select array_agg(format('%s:%s', c.name, p.kind) order by c.name, p.marking_id)
           from public.marker_payable(now() + interval '1 day') p join c on c.id = p.marker_id
           where p.marking_id in (select m.id from public.markings m where m.kind = 'remark')),
  array['ok1:remark', 'ok1:remark', 'ok1:remark', 'ok2:remark', 'ok2:remark', 'ok2:remark', 'ok2:remark', 'ok2:remark', 'ok2:remark'],
  'remark_is_paid_as_a_marking: every submitted re-mark that stands is payable to its marker (not the one taken back)');

-- ---------------------------------------------------------------------------------------------
-- remark_refused_once_the_candidate_is_not_present (the final review): a correction after the request that makes the
-- candidate absent stops the re-mark from being given to a marker ("Only a marked script can be re-marked."). The
-- request stays paid, for the admin to refuse; nothing is held, started or audited as assigned.
-- ---------------------------------------------------------------------------------------------
insert into kv values ('ab', tests.results_exam(1, 0));
select pg_temp.cands('ab');
insert into c values ('stuAB1', pg_temp.stu('ab:1'));
insert into res values ('prep_ab', pg_temp.prep('ab'));
insert into res values ('pub_ab', pg_temp.pub('ab'));
insert into res values ('fee_ab', pg_temp.fee('ab', 0));
update public.exam_marking set closed_at = now(), closed_by = pg_temp.uid('admin') where exam_id = pg_temp.k('ab');
insert into res values ('ask_ab1', pg_temp.ask('stuAB1', 'ab:1'));
insert into res values ('absent_ab1', pg_temp.as('admin', format('select public.result_status_set(%L, %L, %L)', pg_temp.k('ab:1'),
  'absent', 'Was not in the room after all.')));
insert into res values ('assign_ab1', pg_temp.assign('ab:1', 'ok1'));
select is(array[pg_temp.code(pg_temp.r('prep_ab')), pg_temp.code(pg_temp.r('pub_ab')), pg_temp.code(pg_temp.r('fee_ab')),
    pg_temp.code(pg_temp.r('ask_ab1')), pg_temp.r('ask_ab1') ->> 'state', pg_temp.code(pg_temp.r('absent_ab1')),
    (pg_temp.res_row('ab:1')).status::text, pg_temp.code(pg_temp.r('assign_ab1')), (pg_temp.rrow('ab:1')).state::text,
    coalesce((pg_temp.rrow('ab:1')).marker_id::text, 'none'),
    (select count(*)::text from public.marking_assignments a where a.unit_id = pg_temp.unit('ab:1') and a.kind = 'remark'),
    (select count(*)::text from public.markings m where m.unit_id = pg_temp.unit('ab:1') and m.kind = 'remark'),
    (select count(*)::text from public.audit_log a where a.target_id = pg_temp.rq('ab:1') and a.action = 'remark_assigned')],
  array['ok', 'ok', 'ok', 'ok', 'paid', 'ok', 'absent', 'not_present', 'paid', 'none', '0', '0', '0'],
  'remark_refused_once_the_candidate_is_not_present: set absent after asking, the candidate''s re-mark is given to nobody; '
  || 'the request stays paid');

-- ---------------------------------------------------------------------------------------------
-- Privileges and the constraints the re-mark widened.
-- ---------------------------------------------------------------------------------------------
select is(array[has_function_privilege('anon', 'public.remark_markers(uuid)', 'execute'),
    has_function_privilege('anon', 'public.remark_assign(uuid, uuid)', 'execute'),
    has_function_privilege('anon', 'public.remark_take_back(uuid, text)', 'execute'),
    has_function_privilege('authenticated', 'public.remark_markers(uuid)', 'execute'),
    has_function_privilege('authenticated', 'public.remark_assign(uuid, uuid)', 'execute'),
    has_function_privilege('authenticated', 'public.remark_take_back(uuid, text)', 'execute')],
  array[false, false, false, true, true, true], 'privileges: the admin functions for signed-in users only');
select is((select array_agg(has_function_privilege(r, f, 'execute') order by f, r)
           from unnest(array['anon', 'authenticated', 'service_role']) r,
                unnest(array['public.remark_marker_ok(uuid, uuid)', 'public.remark_finish(uuid)', 'public.remark_return(uuid)',
                             'public.remark_name_showing(uuid)']) f),
  array[false, false, false, false, false, false, false, false, false, false, false, false],
  'privileges: no client role calls the internal helpers');
select is((select array_agg(format('%s:%s:%s', p.proname, p.prosecdef, array_to_string(p.proconfig, ';')) order by p.proname)
           from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('remark_markers', 'remark_assign', 'remark_take_back', 'remark_marker_ok', 'remark_finish',
                               'remark_return', 'remark_name_showing')),
  array['remark_assign:t:search_path=""', 'remark_finish:t:search_path=""', 'remark_marker_ok:t:search_path=""',
        'remark_markers:t:search_path=""', 'remark_name_showing:t:search_path=""', 'remark_return:t:search_path=""',
        'remark_take_back:t:search_path=""'],
  'privileges: security definer with an empty search path');
select is(array[(select count(*)::int from public.final_marks f where f.source = 'remark') - (select b.finals from before0 b),
    (select count(*)::int from public.final_mark_history h where h.source = 'remark' and h.reason = 'Re-mark')
      - (select b.history from before0 b)],
  array[35, 35], 'the final marks of the seven re-marked scripts are recorded as "Re-mark"');
select throws_ok(format($$update public.final_marks set source = 'bogus' where unit_id = %L$$, pg_temp.k('ux3')),
  '23514', null, 'final_marks: source stays first, second, lead or remark');

select * from finish();
rollback;
