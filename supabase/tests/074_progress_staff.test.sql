begin;
create extension if not exists pgtap with schema extensions;
select plan(36);
select tests.assert_no_owner();

-- ---------------------------------------------------------------------------------------------
-- Phase 4B, Task 7: what staff read (staff_progress, staff_result, staff_result_extras, staff_result_script_get,
-- staff_result_picture_paths, tutor_students_list, teacher_results_exams, teacher_results; the helpers are internal).
-- Fixtures (tests.progress_history makes the exams: five present home candidates each, the student the first; the paper of
-- tests.results_exam: maximum 24):
--   h:1, h:2  student A's Maths (subject 1, gcse), a month apart. h:1 is in the series "Maths mocks". h:2 is marked right
--             through (two markings with lead and sent-back notes, a closed review with a reason, an annotation) and its
--             exam has a re-mark fee, so that my_result has a remark block.
--   p:1       A's Physics (subject 2, a_level), in the series "Physics mocks"; marked through.
--   b:1       student B's Maths; marked through.
--   dx        an exam of subject 2 that student D sat: prepared, then published, then withdrawn (read at each step).
-- Topics: Algebra (Maths, gcse) and Mechanics (Physics, a_level).
-- People: owner, admin; teacher tM (Maths), tP (Physics), tN (no subjects), tS (suspended, Maths); tutor (of A and C), tutor2
-- (of D); a corrector; two markers; students A, B, C (no results), D; parents of A and of B.
-- ---------------------------------------------------------------------------------------------
create temp table c (name text primary key, id uuid not null);
grant select on c to public;
create temp table kv (name text primary key, id uuid);
grant all on kv to public;
create temp table res (name text primary key, j jsonb);
grant all on res to public;
create function pg_temp.uid(p text) returns uuid language sql stable as $$ select id from c where name = p $$;
create function pg_temp.k(p text) returns uuid language sql stable as $$ select id from kv where name = p $$;
create function pg_temp.r(p text) returns jsonb language sql stable as $$ select j from res where name = p $$;
create function pg_temp.code(j jsonb) returns text language sql immutable as $$
  select case when (j ->> 'ok')::boolean then 'ok' else coalesce(j ->> 'code', 'none') end $$;
create function pg_temp.as(p_who text, p_sql text) returns jsonb language plpgsql as $$
declare
  v_r jsonb;
begin
  perform tests.as_user(pg_temp.uid(p_who));
  execute p_sql into v_r;
  perform tests.as_postgres();
  return v_r;
end $$;
create function pg_temp.exam_of(p_booking uuid) returns uuid language sql stable as $$
  select b.exam_id from public.bookings b where b.id = p_booking $$;
create function pg_temp.ver(p_exam uuid) returns int language sql stable as $$
  select coalesce((select x.version from public.exam_results x where x.exam_id = p_exam), 0) $$;
create function pg_temp.st(p_exam uuid) returns text language sql stable as $$
  select coalesce((select x.state::text from public.exam_results x where x.exam_id = p_exam), 'none') $$;
create function pg_temp.prep(p_exam uuid) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_prepare(%L)', p_exam)) $$;
create function pg_temp.pub(p_exam uuid) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_publish(%L, %L, null)', p_exam, pg_temp.ver(p_exam))) $$;
create function pg_temp.wdr(p_exam uuid) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_withdraw(%L, %L)', p_exam, 'Checking a mark.')) $$;
-- The first candidate of an exam (by script number) becomes the student; the exam is dated and given a level.
create function pg_temp.give(p_exam uuid, p_student text, p_days int, p_level text) returns uuid language plpgsql as $$
declare
  v_b uuid;
begin
  select s.booking_id into v_b from public.scripts s where s.exam_id = p_exam order by s.number limit 1;
  update public.bookings set student_id = pg_temp.uid(p_student) where id = v_b;
  update public.exams set starts_at = now() - make_interval(days => p_days),
    booking_deadline = now() - make_interval(days => p_days + 7), level = p_level::public.exam_level where id = p_exam;
  return v_b;
end $$;
-- A script's pages in order (current version).
create function pg_temp.pages(p_booking uuid) returns uuid[] language sql stable as $$
  select coalesce(array_agg(l.page_id order by l.copy_page), '{}') from public.scripts s
  join public.script_page_links l on l.script_id = s.id and l.version = s.version where s.booking_id = p_booking $$;
create function pg_temp.unit(p_booking uuid) returns uuid language sql stable as $$
  select u.id from public.marking_units u join public.scripts s on s.id = u.script_id
  where s.booking_id = p_booking and u.group_id is null $$;
-- A piece marked right through: a marking by a marker, with notes, an annotation, and it is the final marking.
create function pg_temp.finalise(p_name text, p_booking uuid, p_marker text) returns void language plpgsql as $$
declare
  v_unit uuid := pg_temp.unit(p_booking);
  v_m uuid;
begin
  insert into public.markings (unit_id, kind, marker_id, status, rev, total, lead_note, sent_back_note, submitted_at)
  values (v_unit, 'live', pg_temp.uid(p_marker), 'submitted', 4, 20, 'LEAD-NOTE-zq', 'SENT-BACK-zq', now()) returning id into v_m;
  insert into kv values ('m:' || p_name, v_m);
  insert into public.page_annotations (marking_id, page_id, page_rotation, kind, x, y, text)
  values (v_m, (pg_temp.pages(p_booking))[1], 0, 'text', 0.3, 0.3, 'Well set out'),
         (v_m, (pg_temp.pages(p_booking))[2], 0, 'tick', 0.4, 0.4, null);
  update public.marking_units set final_marking_id = v_m where id = v_unit;
end $$;
-- Calls: one id-taking function as someone; the paths as [{page_id, path}] in their order.
create function pg_temp.f1(p_who text, p_fn text, p_id uuid) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.%s(%L::uuid)', p_fn, p_id)) $$;
create function pg_temp.paths(p_who text, p_fn text, p_booking uuid, p_pages uuid[]) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select coalesce(jsonb_agg(jsonb_build_object(''page_id'', x.page_id, ''path'', x.path) order by x.o), '
    || '''[]''::jsonb) from public.%s(%L::uuid, %L::uuid[]) with ordinality x(page_id, path, o)', p_fn, p_booking, p_pages)) $$;
create function pg_temp.sp(p_who text, p_student text) returns jsonb language sql as $$ select pg_temp.f1(p_who, 'staff_progress', pg_temp.uid(p_student)) $$;
create function pg_temp.sr(p_who text, p_booking uuid) returns jsonb language sql as $$ select pg_temp.f1(p_who, 'staff_result', p_booking) $$;
create function pg_temp.se(p_who text, p_booking uuid) returns jsonb language sql as $$ select pg_temp.f1(p_who, 'staff_result_extras', p_booking) $$;
create function pg_temp.ss(p_who text, p_booking uuid) returns jsonb language sql as $$ select pg_temp.f1(p_who, 'staff_result_script_get', p_booking) $$;
create function pg_temp.tr(p_who text, p_exam uuid) returns jsonb language sql as $$ select pg_temp.f1(p_who, 'teacher_results', p_exam) $$;
create function pg_temp.sp_paths(p_who text, p_booking uuid) returns jsonb language sql as $$
  select pg_temp.paths(p_who, 'staff_result_picture_paths', p_booking, pg_temp.pages(p_booking)) $$;
create function pg_temp.ids(j jsonb) returns uuid[] language sql immutable as $$
  select coalesce(array_agg((e ->> 'page_id')::uuid order by o), '{}') from jsonb_array_elements(j) with ordinality t(e, o) $$;
create function pg_temp.keys(j jsonb) returns text language sql immutable as $$
  select array_to_string(array(select k from jsonb_object_keys(j) k order by 1), ',') $$;
create function pg_temp.bookings_of(j jsonb) returns uuid[] language sql immutable as $$
  select coalesce(array_agg((e ->> 'booking_id')::uuid order by o), '{}') from jsonb_array_elements(j -> 'points') with ordinality t(e, o) $$;
create function pg_temp.names_of(j jsonb, p_key text) returns text language sql immutable as $$
  select coalesce(string_agg(e ->> 'name', ',' order by o), '') from jsonb_array_elements(j -> p_key) with ordinality t(e, o) $$;
create function pg_temp.found_in(p_text text, p_needles text[]) returns text[] language sql immutable as $$
  select coalesce(array_agg(n order by n), '{}') from unnest(p_needles) n where n is not null and position(n in p_text) > 0 $$;
-- The codes a function gives to each of these people, in order.
create function pg_temp.codes_of(p_fn text, p_id uuid, p_who text[]) returns text[] language sql as $$
  select array_agg(pg_temp.code(pg_temp.f1(w, p_fn, p_id)) order by o) from unnest(p_who) with ordinality t(w, o) $$;

-- ---------------------------------------------------------------------------------------------
-- The fixtures.
-- ---------------------------------------------------------------------------------------------
insert into c values ('owner', tests.create_user('owner', 'active')), ('admin', tests.create_user('admin', 'active')),
  ('tM', tests.create_user('teacher', 'active')), ('tP', tests.create_user('teacher', 'active')),
  ('tN', tests.create_user('teacher', 'active')), ('tS', tests.create_user('teacher', 'suspended')),
  ('tutor', tests.create_user('tutor', 'active')), ('tutor2', tests.create_user('tutor', 'active')),
  ('corrector', tests.create_user('corrector', 'active')),
  ('marker', tests.create_user('corrector', 'active')), ('marker2', tests.create_user('corrector', 'active')),
  ('stuA', tests.create_user('student', 'active')), ('stuB', tests.create_user('student', 'active')),
  ('stuC', tests.create_user('student', 'active')), ('stuD', tests.create_user('student', 'active')),
  ('parA', tests.create_user('parent', 'active')), ('parB', tests.create_user('parent', 'active'));
update public.profiles set first_name = 'Ava', last_name = 'Alpha' where id = pg_temp.uid('stuA');
update public.profiles set first_name = 'Bea', last_name = 'Bravo' where id = pg_temp.uid('stuB');
update public.profiles set first_name = 'Cleo', last_name = 'Abbott' where id = pg_temp.uid('stuC');
update public.profiles set first_name = 'Dan', last_name = 'Delta' where id = pg_temp.uid('stuD');
update public.profiles set first_name = 'Mzqone', last_name = 'Markerone' where id = pg_temp.uid('marker');
update public.profiles set first_name = 'Mzqtwo', last_name = 'Markertwo' where id = pg_temp.uid('marker2');
-- Index numbers: all set, in an order that differs from the order the students were made in.
update public.student_details set index_number = 'SE-2099-9003' where profile_id = pg_temp.uid('stuA');
update public.student_details set index_number = 'SE-2099-9002' where profile_id = pg_temp.uid('stuB');
update public.student_details set index_number = 'SE-2099-9001' where profile_id = pg_temp.uid('stuC');
update public.student_details set index_number = 'SE-2099-9004' where profile_id = pg_temp.uid('stuD');
insert into public.parent_children (parent_id, student_id) values (pg_temp.uid('parA'), pg_temp.uid('stuA')), (pg_temp.uid('parB'), pg_temp.uid('stuB'));
insert into public.teacher_subjects (teacher_id, subject_id) values (pg_temp.uid('tM'), 1), (pg_temp.uid('tP'), 2), (pg_temp.uid('tS'), 1);
insert into public.tutor_students (tutor_id, student_id) values (pg_temp.uid('tutor'), pg_temp.uid('stuA')),
  (pg_temp.uid('tutor'), pg_temp.uid('stuC')), (pg_temp.uid('tutor2'), pg_temp.uid('stuD'));
insert into public.topics (subject_id, level, name, position) values (1, 'gcse', 'Algebra', 1), (2, 'a_level', 'Mechanics', 1);
insert into public.exam_series (name) values ('Maths mocks'), ('Physics mocks');

insert into kv select 'h:' || o, b from unnest(tests.progress_history(pg_temp.uid('stuA'), 2, 1, 'gcse', array[12, 18]::numeric[])) with ordinality t(b, o);
insert into kv select 'p:' || o, b from unnest(tests.progress_history(pg_temp.uid('stuA'), 1, 2, 'a_level', array[20]::numeric[])) with ordinality t(b, o);
insert into kv select 'b:' || o, b from unnest(tests.progress_history(pg_temp.uid('stuB'), 1, 1, 'gcse', array[16]::numeric[])) with ordinality t(b, o);
update public.exams set series_id = (select id from public.exam_series where name = 'Maths mocks') where id = pg_temp.exam_of(pg_temp.k('h:1'));
update public.exams set series_id = (select id from public.exam_series where name = 'Physics mocks') where id = pg_temp.exam_of(pg_temp.k('p:1'));
update public.exams set starts_at = now() - interval '45 days', booking_deadline = now() - interval '52 days' where id = pg_temp.exam_of(pg_temp.k('p:1'));
update public.exams set starts_at = now() - interval '20 days', booking_deadline = now() - interval '27 days' where id = pg_temp.exam_of(pg_temp.k('b:1'));
update public.exam_results set remark_fee_pence = 1500 where exam_id = pg_temp.exam_of(pg_temp.k('h:2'));

-- The other four candidates of h:2 get names and index numbers (two share a surname; their index numbers run the other way).
with o as (select s.booking_id, row_number() over (order by s.number) n from public.scripts s where s.exam_id = pg_temp.exam_of(pg_temp.k('h:2')))
update public.profiles p set first_name = x.f, last_name = x.l
from o join (values (2, 'Zed', 'Zulu'), (3, 'Zed', 'Zulu'), (4, 'Xia', 'Xray'), (5, 'Wes', 'Whiskey')) x(n, f, l) on x.n = o.n
join public.bookings b on b.id = o.booking_id where p.id = b.student_id;
with o as (select s.booking_id, row_number() over (order by s.number) n from public.scripts s where s.exam_id = pg_temp.exam_of(pg_temp.k('h:2')))
update public.student_details d set index_number = x.i
from o join (values (2, 'SE-2099-0302'), (3, 'SE-2099-0301'), (4, 'SE-2099-0304'), (5, 'SE-2099-0305')) x(n, i) on x.n = o.n
join public.bookings b on b.id = o.booking_id where d.profile_id = b.student_id;

-- Marking, after publication (as Phase 4A's tests do): h:2 with two markings and a closed review, p:1 and b:1 with one.
select pg_temp.finalise('h2', pg_temp.k('h:2'), 'marker');
insert into public.markings (unit_id, kind, marker_id, status, rev, total, lead_note, sent_back_note, submitted_at)
values (pg_temp.unit(pg_temp.k('h:2')), 'second', pg_temp.uid('marker2'), 'submitted', 4, 20, 'LEAD-NOTE-SECOND-zq', 'SENT-BACK-SECOND-zq', now());
insert into kv select 'm:h2b', m.id from public.markings m where m.lead_note = 'LEAD-NOTE-SECOND-zq';
insert into kv values ('lead', tests.marker(1, true));
insert into public.marking_reviews (exam_id, unit_id, kind, marking_id, second_marking_id, state, outcome, reason, opened_at, closed_by, closed_at)
values (pg_temp.exam_of(pg_temp.k('h:2')), pg_temp.unit(pg_temp.k('h:2')), 'difference', pg_temp.k('m:h2'), pg_temp.k('m:h2b'), 'closed',
  'first_stands', 'REVIEW-REASON-zq', now(), pg_temp.k('lead'), now());
select pg_temp.finalise('p1', pg_temp.k('p:1'), 'marker');
select pg_temp.finalise('b1', pg_temp.k('b:1'), 'marker');

-- dx: prepared, published, withdrawn; D's view by staff is read at each step.
insert into kv values ('dxx', tests.results_exam(5, 0, null, 2));
insert into kv values ('dx', pg_temp.give(pg_temp.k('dxx'), 'stuD', 3, 'gcse'));
insert into res values ('prep_dx', pg_temp.prep(pg_temp.k('dxx')));
insert into res values ('dx_prepared', jsonb_build_object('sr', pg_temp.sr('admin', pg_temp.k('dx')), 'srP', pg_temp.sr('tP', pg_temp.k('dx')),
  'spP', pg_temp.sp('tP', 'stuD'), 'spAdmin', pg_temp.sp('admin', 'stuD'), 'spTutor', pg_temp.sp('tutor2', 'stuD'),
  'tr', pg_temp.tr('admin', pg_temp.k('dxx')), 'trP', pg_temp.tr('tP', pg_temp.k('dxx'))));
insert into res values ('pub_dx', pg_temp.pub(pg_temp.k('dxx')));
select pg_temp.finalise('dx', pg_temp.k('dx'), 'marker');
insert into res values ('dx_published', jsonb_build_object('sr', pg_temp.sr('admin', pg_temp.k('dx')), 'srP', pg_temp.sr('tP', pg_temp.k('dx')),
  'srM', pg_temp.sr('tM', pg_temp.k('dx')), 'spP', pg_temp.sp('tP', 'stuD'), 'spM', pg_temp.sp('tM', 'stuD'),
  'tr', pg_temp.tr('tP', pg_temp.k('dxx')), 'trM', pg_temp.tr('tM', pg_temp.k('dxx')),
  'ss', pg_temp.ss('tP', pg_temp.k('dx')), 'paths', pg_temp.sp_paths('tP', pg_temp.k('dx'))));
insert into res values ('wdr_dx', pg_temp.wdr(pg_temp.k('dxx')));
insert into res values ('dx_withdrawn', jsonb_build_object('sr', pg_temp.sr('admin', pg_temp.k('dx')), 'srP', pg_temp.sr('tP', pg_temp.k('dx')),
  'se', pg_temp.se('admin', pg_temp.k('dx')), 'ss', pg_temp.ss('admin', pg_temp.k('dx')), 'paths', pg_temp.sp_paths('admin', pg_temp.k('dx')),
  'spP', pg_temp.sp('tP', 'stuD'), 'spAdmin', pg_temp.sp('admin', 'stuD'), 'tr', pg_temp.tr('admin', pg_temp.k('dxx'))));
insert into res values ('prep_dx2', pg_temp.prep(pg_temp.k('dxx')));
insert into res values ('pub_dx2', pg_temp.pub(pg_temp.k('dxx')));

select is(array[pg_temp.code(pg_temp.r('prep_dx')), pg_temp.code(pg_temp.r('pub_dx')), pg_temp.code(pg_temp.r('wdr_dx')),
    pg_temp.code(pg_temp.r('prep_dx2')), pg_temp.code(pg_temp.r('pub_dx2')), pg_temp.st(pg_temp.k('dxx')),
    pg_temp.st(pg_temp.exam_of(pg_temp.k('h:1'))), pg_temp.st(pg_temp.exam_of(pg_temp.k('p:1'))),
    (select count(*)::text from public.markings m where m.unit_id = pg_temp.unit(pg_temp.k('h:2')))],
  array['ok', 'ok', 'ok', 'ok', 'ok', 'published', 'published', 'published', '2'],
  'fixtures: the exams are prepared, published and withdrawn as the header says');

-- ---------------------------------------------------------------------------------------------
-- teacher_sees_own_subjects_only: a Maths teacher sees A's Maths points and result; A's Physics points are absent and the
-- Physics result, extras, script and pictures are not_found. The topics, series and option groups are those of the points shown.
-- ---------------------------------------------------------------------------------------------
insert into res values ('sp_tM', pg_temp.sp('tM', 'stuA'));
insert into res values ('sp_tP', pg_temp.sp('tP', 'stuA'));
insert into res values ('sp_admin', pg_temp.sp('admin', 'stuA'));
select is(array[pg_temp.code(pg_temp.r('sp_tM')), array_to_string(pg_temp.bookings_of(pg_temp.r('sp_tM')), ','),
    array_to_string(pg_temp.bookings_of(pg_temp.r('sp_tP')), ','), array_to_string(pg_temp.bookings_of(pg_temp.r('sp_admin')), ',')],
  array['ok', pg_temp.k('h:1')::text || ',' || pg_temp.k('h:2')::text, pg_temp.k('p:1')::text,
    pg_temp.k('h:1')::text || ',' || pg_temp.k('p:1')::text || ',' || pg_temp.k('h:2')::text],
  'teacher_sees_own_subjects_only: the Maths teacher is given A''s two Maths points, the Physics teacher the Physics one, an admin all three');
select is(array[pg_temp.names_of(pg_temp.r('sp_tM'), 'topics'), pg_temp.names_of(pg_temp.r('sp_tP'), 'topics'), pg_temp.names_of(pg_temp.r('sp_admin'), 'topics'),
    pg_temp.names_of(pg_temp.r('sp_tM'), 'series'), pg_temp.names_of(pg_temp.r('sp_tP'), 'series'), pg_temp.names_of(pg_temp.r('sp_admin'), 'series'),
    jsonb_array_length(pg_temp.r('sp_tM') -> 'option_groups')::text, jsonb_array_length(pg_temp.r('sp_tP') -> 'option_groups')::text,
    jsonb_array_length(pg_temp.r('sp_admin') -> 'option_groups')::text],
  array['Algebra', 'Mechanics', 'Algebra,Mechanics', 'Maths mocks', 'Physics mocks', 'Maths mocks,Physics mocks', '2', '1', '3'],
  'teacher_sees_own_subjects_only: only the topics, series and option groups of the points shown (R10)');
select is(array[pg_temp.code(pg_temp.sr('tM', pg_temp.k('h:2'))), pg_temp.code(pg_temp.se('tM', pg_temp.k('h:2'))),
    pg_temp.code(pg_temp.ss('tM', pg_temp.k('h:2'))), jsonb_array_length(pg_temp.sp_paths('tM', pg_temp.k('h:2')))::text,
    pg_temp.code(pg_temp.sr('tM', pg_temp.k('p:1'))), pg_temp.code(pg_temp.se('tM', pg_temp.k('p:1'))),
    pg_temp.code(pg_temp.ss('tM', pg_temp.k('p:1'))), jsonb_array_length(pg_temp.sp_paths('tM', pg_temp.k('p:1')))::text,
    pg_temp.code(pg_temp.tr('tM', pg_temp.exam_of(pg_temp.k('p:1')))), pg_temp.code(pg_temp.tr('tM', pg_temp.exam_of(pg_temp.k('h:2'))))],
  array['ok', 'ok', 'ok', '3', 'not_found', 'not_found', 'not_found', '0', 'not_found', 'ok'],
  'teacher_sees_own_subjects_only: the Maths teacher opens the Maths result, extras, script, three pictures and exam; the Physics ones are not_found or empty');
select is(pg_temp.r('sp_tM') -> 'student', jsonb_build_object('student_id', pg_temp.uid('stuA'), 'first_name', 'Ava', 'last_name', 'Alpha',
    'index_number', 'SE-2099-9003'),
  'teacher_sees_own_subjects_only: the student block names the child');

-- ---------------------------------------------------------------------------------------------
-- teacher_needs_a_published_result_in_the_subject.
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.code(pg_temp.r('dx_prepared') -> 'spP'), pg_temp.code(pg_temp.r('dx_prepared') -> 'srP'),
    pg_temp.code(pg_temp.r('dx_published') -> 'spP'), pg_temp.code(pg_temp.r('dx_published') -> 'srP'),
    pg_temp.code(pg_temp.r('dx_published') -> 'spM'), pg_temp.code(pg_temp.r('dx_published') -> 'srM'),
    pg_temp.code(pg_temp.r('dx_withdrawn') -> 'spP'), pg_temp.code(pg_temp.r('dx_withdrawn') -> 'srP')],
  array['not_found', 'not_found', 'ok', 'ok', 'not_found', 'not_found', 'not_found', 'not_found'],
  'teacher_needs_a_published_result_in_the_subject: the Physics teacher is given D''s progress and result only while the Physics result is published; the Maths teacher never');
select is(array[pg_temp.code(pg_temp.sp('tP', 'stuB')), pg_temp.code(pg_temp.sp('tM', 'stuC')), pg_temp.code(pg_temp.sp('tN', 'stuA')),
    pg_temp.code(pg_temp.sr('tN', pg_temp.k('h:2'))), pg_temp.code(pg_temp.sp('tS', 'stuA')), pg_temp.code(pg_temp.sr('tS', pg_temp.k('h:2'))),
    pg_temp.code(pg_temp.ss('tS', pg_temp.k('h:2'))), jsonb_array_length(pg_temp.sp_paths('tS', pg_temp.k('h:2')))::text,
    pg_temp.code(pg_temp.tr('tS', pg_temp.exam_of(pg_temp.k('h:2')))),
    pg_temp.as('tS', 'select public.teacher_results_exams()') ->> 'code', pg_temp.code(pg_temp.as('tN', 'select public.teacher_results_exams()'))],
  array['not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', '0', 'not_found', 'forbidden', 'ok'],
  'teacher_needs_a_published_result_in_the_subject: a Physics teacher for a Maths-only child, a Maths teacher for a child with no results, a teacher with no subjects and a suspended teacher get nothing');

-- ---------------------------------------------------------------------------------------------
-- tutor_sees_own_students_in_every_subject.
-- ---------------------------------------------------------------------------------------------
insert into res values ('sp_tutor', pg_temp.sp('tutor', 'stuA'));
select is(array[pg_temp.code(pg_temp.r('sp_tutor')), array_to_string(pg_temp.bookings_of(pg_temp.r('sp_tutor')), ','),
    pg_temp.r('sp_tutor') #>> '{viewer,role}', pg_temp.code(pg_temp.sp('tutor', 'stuC')),
    jsonb_array_length(pg_temp.sp('tutor', 'stuC') -> 'points')::text, pg_temp.code(pg_temp.sp('tutor2', 'stuD')),
    pg_temp.code(pg_temp.sp('tutor', 'stuB')), pg_temp.code(pg_temp.sp('tutor', 'stuD')), pg_temp.code(pg_temp.sp('tutor2', 'stuA'))],
  array['ok', pg_temp.k('h:1')::text || ',' || pg_temp.k('p:1')::text || ',' || pg_temp.k('h:2')::text, 'tutor', 'ok', '0', 'ok',
    'not_found', 'not_found', 'not_found'],
  'tutor_sees_own_students_in_every_subject: the tutor is given A''s Maths and Physics points and C''s empty progress; B, D (another tutor''s) and A (for the other tutor) are not_found');
select is(array[pg_temp.code(pg_temp.sr('tutor', pg_temp.k('h:2'))), pg_temp.code(pg_temp.sr('tutor', pg_temp.k('p:1'))),
    pg_temp.code(pg_temp.se('tutor', pg_temp.k('p:1'))), pg_temp.code(pg_temp.ss('tutor', pg_temp.k('p:1'))),
    jsonb_array_length(pg_temp.sp_paths('tutor', pg_temp.k('p:1')))::text,
    pg_temp.code(pg_temp.sr('tutor', pg_temp.k('b:1'))), pg_temp.code(pg_temp.se('tutor', pg_temp.k('b:1'))),
    pg_temp.code(pg_temp.ss('tutor', pg_temp.k('b:1'))), jsonb_array_length(pg_temp.sp_paths('tutor', pg_temp.k('b:1')))::text,
    pg_temp.code(pg_temp.tr('tutor', pg_temp.exam_of(pg_temp.k('h:2')))), pg_temp.code(pg_temp.sr('tutor2', pg_temp.k('h:2')))],
  array['ok', 'ok', 'ok', 'ok', '3', 'not_found', 'not_found', 'not_found', '0', 'not_found', 'not_found'],
  'tutor_sees_own_students_in_every_subject: the tutor opens A''s Physics result, extras, script and pictures; B''s are not_found; a tutor cannot list an exam');
insert into res values ('list_tutor', pg_temp.as('tutor', 'select public.tutor_students_list()'));
select is(array[pg_temp.keys(pg_temp.r('list_tutor')), pg_temp.keys(pg_temp.r('list_tutor') -> 'students' -> 0),
    (select string_agg(e ->> 'last_name' || ':' || (e ->> 'index_number') || ':' || (e ->> 'results'), ',' order by o)
     from jsonb_array_elements(pg_temp.r('list_tutor') -> 'students') with ordinality t(e, o)),
    pg_temp.r('list_tutor') ->> 'more',
    (select string_agg(e ->> 'student_id', ',') from jsonb_array_elements(pg_temp.as('tutor2', 'select public.tutor_students_list()') -> 'students') e),
    (select e ->> 'results' from jsonb_array_elements(pg_temp.as('tutor2', 'select public.tutor_students_list()') -> 'students') e)],
  array['more,ok,students', 'first_name,index_number,last_name,results,student_id', 'Abbott:SE-2099-9001:0,Alpha:SE-2099-9003:3', 'false',
    pg_temp.uid('stuD')::text, '1'],
  'tutor_students_list: the tutor''s students by surname with their published results (withdrawn D then published again counts once); another tutor''s list holds only D');

-- ---------------------------------------------------------------------------------------------
-- admin_and_owner_see_every_child.
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.code(pg_temp.sp('admin', 'stuA')), pg_temp.code(pg_temp.sp('owner', 'stuA')), pg_temp.code(pg_temp.sp('owner', 'stuB')),
    pg_temp.code(pg_temp.sp('admin', 'stuC')), jsonb_array_length(pg_temp.sp('owner', 'stuC') -> 'points')::text,
    pg_temp.code(pg_temp.sr('owner', pg_temp.k('b:1'))), pg_temp.code(pg_temp.se('admin', pg_temp.k('p:1'))),
    pg_temp.code(pg_temp.ss('owner', pg_temp.k('b:1'))), jsonb_array_length(pg_temp.sp_paths('admin', pg_temp.k('b:1')))::text,
    pg_temp.code(pg_temp.tr('owner', pg_temp.exam_of(pg_temp.k('p:1')))), pg_temp.code(pg_temp.tr('admin', pg_temp.exam_of(pg_temp.k('b:1'))))],
  array['ok', 'ok', 'ok', 'ok', '0', 'ok', 'ok', 'ok', '3', 'ok', 'ok'],
  'admin_and_owner_see_every_child: an admin and the owner open every child''s progress, result, extras, script, pictures and exam');
select is(array[pg_temp.code(pg_temp.sp('admin', 'admin')), pg_temp.code(pg_temp.sp('admin', 'tM')),
    pg_temp.code(pg_temp.as('admin', format('select public.staff_progress(%L::uuid)', gen_random_uuid()))),
    pg_temp.code(pg_temp.as('admin', 'select public.staff_progress(null::uuid)')),
    pg_temp.code(pg_temp.as('admin', 'select public.staff_result(null::uuid)')),
    pg_temp.code(pg_temp.as('admin', format('select public.staff_result(%L::uuid)', gen_random_uuid()))),
    pg_temp.code(pg_temp.as('admin', 'select public.teacher_results(null::uuid)'))],
  array['not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found'],
  'admin_and_owner_see_every_child: a staff member''s own id, an unknown id and null are not_found, even for an admin');

-- ---------------------------------------------------------------------------------------------
-- correctors_students_parents_get_nothing: not_found (or no rows) for each id-taking function, forbidden for the two lists.
-- ---------------------------------------------------------------------------------------------
select is((select array_agg(pg_temp.code(pg_temp.sp(w, 'stuA')) || ' ' || pg_temp.code(pg_temp.sp(w, w)) order by w)
           from unnest(array['corrector', 'marker', 'stuA', 'stuB', 'parA', 'parB']) w),
  array(select 'not_found not_found' from generate_series(1, 6)),
  'correctors_students_parents_get_nothing: staff_progress is not_found for a corrector, a marker, a student (their own too) and a parent');
select is(array[(select array_agg(x order by x) from (select unnest(pg_temp.codes_of('staff_result', pg_temp.k('h:2'), array['corrector', 'marker', 'stuA', 'stuB', 'parA', 'parB'])) x) y),
    (select array_agg(x order by x) from (select unnest(pg_temp.codes_of('staff_result_extras', pg_temp.k('h:2'), array['corrector', 'marker', 'stuA', 'stuB', 'parA', 'parB'])) x) y),
    (select array_agg(x order by x) from (select unnest(pg_temp.codes_of('staff_result_script_get', pg_temp.k('h:2'), array['corrector', 'marker', 'stuA', 'stuB', 'parA', 'parB'])) x) y),
    (select array_agg(x order by x) from (select unnest(pg_temp.codes_of('teacher_results', pg_temp.exam_of(pg_temp.k('h:2')), array['corrector', 'marker', 'stuA', 'stuB', 'parA', 'parB'])) x) y)],
  array[array_fill('not_found'::text, array[6]), array_fill('not_found'::text, array[6]), array_fill('not_found'::text, array[6]),
        array_fill('not_found'::text, array[6])],
  'correctors_students_parents_get_nothing: staff_result, its extras, its script and teacher_results are not_found for them (A and A''s parent included)');
select is(array[(select sum(jsonb_array_length(pg_temp.sp_paths(w, pg_temp.k('h:2'))))::text from unnest(array['corrector', 'marker', 'stuA', 'stuB', 'parA', 'parB']) w),
    (select string_agg(pg_temp.as(w, 'select public.tutor_students_list()')::text, ' ' order by w) from unnest(array['corrector', 'stuA', 'parA', 'admin', 'owner', 'tM']) w),
    (select string_agg(pg_temp.as(w, 'select public.teacher_results_exams()')::text, ' ' order by w) from unnest(array['corrector', 'stuA', 'parA', 'tutor']) w)],
  array['0', array_to_string(array_fill('{"ok": false, "code": "forbidden"}'::text, array[6]), ' '),
        array_to_string(array_fill('{"ok": false, "code": "forbidden"}'::text, array[4]), ' ')],
  'correctors_students_parents_get_nothing: no picture paths for them; tutor_students_list serves tutors only and teacher_results_exams teachers, admins and the owner only (forbidden, nothing else)');
select is((select array_agg(x order by x) from (select unnest(pg_temp.codes_of('staff_result', pg_temp.k('h:2'), array['tutor2', 'tN'])) x) y),
  array['not_found', 'not_found'],
  'correctors_students_parents_get_nothing: and a tutor who does not teach the child, and a teacher with no subject, are not_found too');
select is(array[pg_temp.r('sp_tM') -> 'viewer', pg_temp.sp('corrector', 'stuA'), pg_temp.sr('parA', pg_temp.k('h:2')), pg_temp.ss('stuA', pg_temp.k('h:2'))],
  array['{"role": "teacher", "can_write_notes": true}'::jsonb, '{"ok": false, "code": "not_found"}'::jsonb, '{"ok": false, "code": "not_found"}'::jsonb,
        '{"ok": false, "code": "not_found"}'::jsonb],
  'correctors_students_parents_get_nothing: a refusal holds nothing else; the viewer block names the role and the right to write notes');

-- ---------------------------------------------------------------------------------------------
-- staff_see_what_families_see.
-- ---------------------------------------------------------------------------------------------
insert into res values ('my_h2', pg_temp.f1('stuA', 'my_result', pg_temp.k('h:2')));
insert into res values ('st_h2', pg_temp.sr('tM', pg_temp.k('h:2')));
select is(array[(pg_temp.r('my_h2') ? 'remark')::text, (pg_temp.r('my_h2') -> 'remark' ->> 'fee_pence'), (pg_temp.r('st_h2') ? 'remark')::text,
    ((pg_temp.r('my_h2') - 'remark') || jsonb_build_object('student_id', pg_temp.uid('stuA'), 'last_name', 'Alpha') = pg_temp.r('st_h2'))::text,
    (pg_temp.sr('tutor', pg_temp.k('h:2')) = pg_temp.r('st_h2') and pg_temp.sr('admin', pg_temp.k('h:2')) = pg_temp.r('st_h2'))::text],
  array['true', '1500', 'false', 'true', 'true'],
  'staff_see_what_families_see: staff_result is my_result without its remark block, plus student_id and last_name, whoever of the staff asks');
select is(array[(pg_temp.f1('stuA', 'result_script_get', pg_temp.k('h:2')) = pg_temp.ss('tM', pg_temp.k('h:2')))::text,
    pg_temp.code(pg_temp.f1('stuA', 'result_script_get', pg_temp.k('h:2'))), jsonb_array_length(pg_temp.ss('tM', pg_temp.k('h:2')) -> 'annotations')::text,
    (pg_temp.f1('parA', 'my_result_extras', pg_temp.k('h:2')) = (pg_temp.se('tM', pg_temp.k('h:2')) - 'viewer'))::text,
    (pg_temp.paths('stuA', 'result_picture_paths', pg_temp.k('h:2'), pg_temp.pages(pg_temp.k('h:2')))
       = pg_temp.sp_paths('tM', pg_temp.k('h:2')))::text,
    jsonb_array_length(pg_temp.sp_paths('tM', pg_temp.k('h:2')))::text],
  array['true', 'ok', '2', 'true', 'true', '3'],
  'staff_see_what_families_see: the script, the extras and the picture paths staff are given are those the family is given');
select is(array[((pg_temp.r('sp_admin') - 'viewer') || jsonb_build_object('student', (pg_temp.r('sp_admin') -> 'student') - 'last_name')
      = pg_temp.f1('stuA', 'my_progress', pg_temp.uid('stuA')))::text,
    ((pg_temp.sp('owner', 'stuA') - 'viewer') = (pg_temp.r('sp_admin') - 'viewer'))::text, pg_temp.keys(pg_temp.r('sp_admin')),
    pg_temp.keys(pg_temp.r('sp_admin') -> 'viewer')],
  array['true', 'true', 'more,notes,ok,option_groups,points,series,student,topics,viewer', 'can_write_notes,role'],
  'staff_see_what_families_see: an admin''s staff_progress is my_progress plus the viewer block (and the child''s last name)');
select is(array[(pg_temp.sr('tM', pg_temp.k('h:1')) ->> 'state'), pg_temp.code(pg_temp.f1('stuB', 'my_result', pg_temp.k('b:1'))),
    pg_temp.sr('tM', pg_temp.k('h:1')) ->> 'rank', pg_temp.sr('tM', pg_temp.k('h:1')) #>> '{cohort,present}'],
  array['published', 'ok', '5', '5'],
  'staff_see_what_families_see: rank and cohort are hidden or shown by the same rule (shown here: five present)');

-- ---------------------------------------------------------------------------------------------
-- staff_answers_carry_no_money_or_marking_detail.
-- ---------------------------------------------------------------------------------------------
select is(pg_temp.found_in(
    (select string_agg(x::text, ' ') from (values
      (pg_temp.sp('admin', 'stuA')), (pg_temp.sp('tM', 'stuA')), (pg_temp.sp('tutor', 'stuA')),
      (pg_temp.sr('admin', pg_temp.k('h:2'))), (pg_temp.sr('tM', pg_temp.k('h:1'))), (pg_temp.sr('tP', pg_temp.k('p:1'))),
      (pg_temp.se('admin', pg_temp.k('h:2'))), (pg_temp.ss('admin', pg_temp.k('h:2'))), (pg_temp.ss('tP', pg_temp.k('p:1'))),
      (pg_temp.sp_paths('admin', pg_temp.k('h:2'))), (pg_temp.as('tutor', 'select public.tutor_students_list()')),
      (pg_temp.as('tM', 'select public.teacher_results_exams()')), (pg_temp.as('admin', 'select public.teacher_results_exams()')),
      (pg_temp.tr('tM', pg_temp.exam_of(pg_temp.k('h:2'))))) v(x)),
    array['pence', 'amount', 'price', '"remark"', 'photo', 'lead_note', 'sent_back_note', 'reason', 'audit', 'marker', 'marker_id',
      'LEAD-NOTE-zq', 'SENT-BACK-zq', 'LEAD-NOTE-SECOND-zq', 'SENT-BACK-SECOND-zq', 'REVIEW-REASON-zq', 'Mzqone', 'Markerone', 'Mzqtwo', 'Markertwo',
      pg_temp.uid('marker')::text, pg_temp.uid('marker2')::text, pg_temp.uid('lead')::text, pg_temp.k('m:h2')::text, pg_temp.k('m:h2b')::text,
      pg_temp.k('m:p1')::text, (select p.email from public.profiles p where p.id = pg_temp.uid('marker'))]),
  '{}'::text[],
  'staff_answers_carry_no_money_or_marking_detail: no fee, price, remark block, photo, marker id or name or email, lead or sent-back note, review note or reason anywhere');
select is(pg_temp.found_in(
    (select string_agg(x::text, ' ') from (values
      (pg_temp.sp('tM', 'stuA')), (pg_temp.sr('tM', pg_temp.k('h:2'))), (pg_temp.se('tM', pg_temp.k('h:2'))), (pg_temp.ss('tM', pg_temp.k('h:2'))),
      (pg_temp.sp('tutor', 'stuA')), (pg_temp.sp_paths('tM', pg_temp.k('h:2')))) v(x)),
    array(select v from (
      select pr.first_name v from public.scripts s join public.bookings b on b.id = s.booking_id join public.profiles pr on pr.id = b.student_id
      where s.exam_id = pg_temp.exam_of(pg_temp.k('h:2')) and s.booking_id <> pg_temp.k('h:2')
      union all select pr.last_name from public.scripts s join public.bookings b on b.id = s.booking_id join public.profiles pr on pr.id = b.student_id
      where s.exam_id = pg_temp.exam_of(pg_temp.k('h:2')) and s.booking_id <> pg_temp.k('h:2')
      union all select b.student_id::text from public.scripts s join public.bookings b on b.id = s.booking_id
      where s.exam_id = pg_temp.exam_of(pg_temp.k('h:2')) and s.booking_id <> pg_temp.k('h:2')
      union all select b.id::text from public.scripts s join public.bookings b on b.id = s.booking_id
      where s.exam_id = pg_temp.exam_of(pg_temp.k('h:2')) and s.booking_id <> pg_temp.k('h:2')
      union all select d.index_number from public.scripts s join public.bookings b on b.id = s.booking_id
      join public.student_details d on d.profile_id = b.student_id
      where s.exam_id = pg_temp.exam_of(pg_temp.k('h:2')) and s.booking_id <> pg_temp.k('h:2')) z)),
  '{}'::text[],
  'staff_answers_carry_no_money_or_marking_detail: a child''s progress, result, extras and script name no other candidate of the exam');

-- ---------------------------------------------------------------------------------------------
-- each_staff_script_opening_is_audited: one row each time the script is returned, by that actor; none for a refusal, for
-- a script not available, or for a family's own call.
-- ---------------------------------------------------------------------------------------------
-- Earlier steps opened scripts too: what each person has opened so far is counted first.
create temp table audit_before as select a.actor_id, count(*) n from public.audit_log a where a.action = 'result_script_viewed' group by a.actor_id;
grant select on audit_before to public;
create temp table audit_mark as select coalesce(max(a.id), 0) id from public.audit_log a;
grant select on audit_mark to public;
create function pg_temp.opened(p_who text) returns bigint language sql stable as $$
  select (select count(*) from public.audit_log a where a.action = 'result_script_viewed' and a.actor_id = pg_temp.uid(p_who))
       - coalesce((select b.n from audit_before b where b.actor_id = pg_temp.uid(p_who)), 0) $$;
insert into res values ('open1', pg_temp.ss('admin', pg_temp.k('h:2')));
insert into res values ('open2', pg_temp.ss('admin', pg_temp.k('h:2')));
insert into res values ('open3', pg_temp.ss('tutor', pg_temp.k('p:1')));
insert into res values ('open_refused', pg_temp.ss('tM', pg_temp.k('p:1')));
insert into res values ('open_refused2', pg_temp.ss('corrector', pg_temp.k('h:2')));
insert into res values ('open_none', pg_temp.ss('admin', pg_temp.k('h:1')));
insert into res values ('open_family', pg_temp.f1('stuA', 'result_script_get', pg_temp.k('h:2')));
select is(array[pg_temp.code(pg_temp.r('open1')), pg_temp.code(pg_temp.r('open2')), pg_temp.code(pg_temp.r('open3')),
    pg_temp.code(pg_temp.r('open_refused')), pg_temp.code(pg_temp.r('open_refused2')), pg_temp.code(pg_temp.r('open_none')),
    pg_temp.code(pg_temp.r('open_family'))],
  array['ok', 'ok', 'ok', 'not_found', 'not_found', 'not_available', 'ok'],
  'each_staff_script_opening_is_audited: the answers (h:1 has no final marking: not_available)');
select is(array[pg_temp.opened('admin')::text, pg_temp.opened('tutor')::text, pg_temp.opened('tM')::text, pg_temp.opened('corrector')::text,
    pg_temp.opened('stuA')::text,
    (select string_agg(a.action || ' ' || a.target_type || ' ' || coalesce(a.reason, 'no reason') || ' ' || (a.created_at is not null)::text
       || ' ' || (case a.actor_id when pg_temp.uid('admin') then 'admin' when pg_temp.uid('tutor') then 'tutor' else '?' end)
       || ' ' || (case a.target_id when pg_temp.k('h:2') then 'h2' when pg_temp.k('p:1') then 'p1' else '?' end), ',' order by a.id)
     from public.audit_log a where a.id > (select id from audit_mark))],
  array['2', '1', '0', '0', '0',
    'result_script_viewed booking no reason true admin h2,result_script_viewed booking no reason true admin h2,result_script_viewed booking no reason true tutor p1'],
  'each_staff_script_opening_is_audited: two calls by the admin write two rows, the tutor''s one writes one; refusals, a script not available and a family''s own call write none');
select is((select p.provolatile::text || ' ' || p.prosecdef::text from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname = 'staff_result_script_get'),
  'v true', 'each_staff_script_opening_is_audited: staff_result_script_get is volatile (it writes)');

-- ---------------------------------------------------------------------------------------------
-- unpublished_and_withdrawn_are_not_found_for_staff.
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.code(pg_temp.r('dx_prepared') -> 'sr'), pg_temp.code(pg_temp.r('dx_prepared') -> 'spAdmin'),
    jsonb_array_length(pg_temp.r('dx_prepared') -> 'spAdmin' -> 'points')::text, pg_temp.code(pg_temp.r('dx_prepared') -> 'spTutor'),
    pg_temp.code(pg_temp.r('dx_prepared') -> 'tr'), pg_temp.code(pg_temp.r('dx_prepared') -> 'trP'),
    pg_temp.code(pg_temp.r('dx_published') -> 'sr'), pg_temp.code(pg_temp.r('dx_published') -> 'ss'),
    jsonb_array_length(pg_temp.r('dx_published') -> 'paths')::text, pg_temp.code(pg_temp.r('dx_published') -> 'tr'),
    pg_temp.code(pg_temp.r('dx_published') -> 'trM')],
  array['not_found', 'ok', '0', 'ok', 'not_found', 'not_found', 'ok', 'ok', '3', 'ok', 'not_found'],
  'unpublished_and_withdrawn_are_not_found_for_staff: while prepared the result and exam are not_found for an admin and the progress is empty; published, they open');
select is(array[pg_temp.code(pg_temp.r('dx_withdrawn') -> 'sr'), pg_temp.code(pg_temp.r('dx_withdrawn') -> 'se'), pg_temp.code(pg_temp.r('dx_withdrawn') -> 'ss'),
    jsonb_array_length(pg_temp.r('dx_withdrawn') -> 'paths')::text, pg_temp.code(pg_temp.r('dx_withdrawn') -> 'tr'),
    jsonb_array_length(pg_temp.r('dx_withdrawn') -> 'spAdmin' -> 'points')::text,
    (select count(*)::text from public.audit_log a where a.action = 'result_script_viewed' and a.target_id = pg_temp.k('dx') and a.actor_id <> pg_temp.uid('tP')),
    (select count(*)::text from public.audit_log a where a.action = 'result_script_viewed' and a.target_id = pg_temp.k('dx'))],
  array['not_found', 'not_found', 'not_found', '0', 'not_found', '0', '0', '1'],
  'unpublished_and_withdrawn_are_not_found_for_staff: withdrawn, the result, extras, script, pictures and exam are not_found, the progress holds no point, and the refused script wrote no row (only the published opening did)');
select is(array[pg_temp.code(pg_temp.sr('tP', pg_temp.k('dx'))), pg_temp.code(pg_temp.sp('tP', 'stuD')), pg_temp.code(pg_temp.tr('tP', pg_temp.exam_of(pg_temp.k('dx'))))],
  array['ok', 'ok', 'ok'], 'unpublished_and_withdrawn_are_not_found_for_staff: published again, they open again');

-- ---------------------------------------------------------------------------------------------
-- teacher_results_names_for_own_subjects.
-- ---------------------------------------------------------------------------------------------
insert into res values ('tr_h2', pg_temp.tr('tM', pg_temp.exam_of(pg_temp.k('h:2'))));
select is(array[pg_temp.keys(pg_temp.r('tr_h2')), pg_temp.keys(pg_temp.r('tr_h2') -> 'exam'), pg_temp.keys(pg_temp.r('tr_h2') -> 'rows' -> 0),
    pg_temp.r('tr_h2') #>> '{exam,subject}', pg_temp.r('tr_h2') #>> '{exam,level}', pg_temp.r('tr_h2') ->> 'more',
    (select string_agg(e ->> 'last_name' || ':' || (e ->> 'index_number'), ',' order by o)
     from jsonb_array_elements(pg_temp.r('tr_h2') -> 'rows') with ordinality t(e, o))],
  array['exam,more,ok,rows', 'exam_id,level,starts_at,subject,title', 'booking_id,first_name,grade,index_number,last_name,max_total,percentage,sitting,status,student_id,total',
    (select s.name from public.subjects s where s.id = 1), 'gcse', 'false',
    'Alpha:SE-2099-9003,Whiskey:SE-2099-0305,Xray:SE-2099-0304,Zulu:SE-2099-0301,Zulu:SE-2099-0302'],
  'teacher_results_names_for_own_subjects: the exam and each candidate''s name, index number and published figures, by surname then first name then index number');
select is(array[(select e ->> 'total' || '/' || (e ->> 'max_total') || '/' || (e ->> 'status') || '/' || (e ->> 'sitting') || '/' || (e ->> 'percentage')
                 from jsonb_array_elements(pg_temp.r('tr_h2') -> 'rows') e where e ->> 'booking_id' = pg_temp.k('h:2')::text),
    (select e ->> 'student_id' from jsonb_array_elements(pg_temp.r('tr_h2') -> 'rows') e where e ->> 'booking_id' = pg_temp.k('h:2')::text)],
  array['18.0/24.0/present/home/75.0', pg_temp.uid('stuA')::text],
  'teacher_results_names_for_own_subjects: A''s row is the published snapshot (18 of 24)');
insert into res values ('ex_tM', pg_temp.as('tM', 'select public.teacher_results_exams()'));
insert into res values ('ex_tP', pg_temp.as('tP', 'select public.teacher_results_exams()'));
insert into res values ('ex_admin', pg_temp.as('admin', 'select public.teacher_results_exams()'));
select is(array[pg_temp.keys(pg_temp.r('ex_tM')), pg_temp.keys(pg_temp.r('ex_tM') -> 'exams' -> 0),
    (select string_agg(e ->> 'exam_id', ',' order by o) from jsonb_array_elements(pg_temp.r('ex_tM') -> 'exams') with ordinality t(e, o)),
    (select string_agg(e ->> 'exam_id', ',' order by o) from jsonb_array_elements(pg_temp.r('ex_tP') -> 'exams') with ordinality t(e, o)),
    jsonb_array_length(pg_temp.r('ex_admin') -> 'exams')::text,
    (select string_agg(e ->> 'candidates', ',') from jsonb_array_elements(pg_temp.r('ex_tM') -> 'exams') e),
    pg_temp.r('ex_tM') ->> 'more'],
  array['exams,more,ok', 'candidates,exam_id,level,published_at,starts_at,subject,title',
    pg_temp.exam_of(pg_temp.k('b:1'))::text || ',' || pg_temp.exam_of(pg_temp.k('h:2'))::text || ',' || pg_temp.exam_of(pg_temp.k('h:1'))::text,
    pg_temp.k('dxx')::text || ',' || pg_temp.exam_of(pg_temp.k('p:1'))::text,
    '5', '5,5,5', 'false'],
  'teacher_results_names_for_own_subjects: a teacher''s exam list holds their subject''s published exams newest first, an admin''s every one (h:1, h:2, b:1, p:1 and dx)');
select is(array[(select (e ->> 'candidates')::int from jsonb_array_elements(pg_temp.r('ex_admin') -> 'exams') e where e ->> 'exam_id' = pg_temp.exam_of(pg_temp.k('h:2'))::text),
    jsonb_array_length(pg_temp.r('tr_h2') -> 'rows')],
  array[5, 5], 'teacher_results_names_for_own_subjects: candidates is the number of rows teacher_results gives');

-- ---------------------------------------------------------------------------------------------
-- Privileges: the staff functions for signed-in users, not anon; the internal helpers for no client role.
-- ---------------------------------------------------------------------------------------------
select is((select array_agg(p.proname::text || ' ' || r.rolname || ' ' || has_function_privilege(r.rolname, p.oid, 'execute') order by p.proname, r.rolname)
           from pg_proc p cross join (values ('anon'), ('authenticated')) r(rolname)
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('staff_progress', 'staff_result', 'staff_result_extras', 'staff_result_script_get', 'staff_result_picture_paths',
                               'tutor_students_list', 'teacher_results_exams', 'teacher_results')),
  array['staff_progress anon false', 'staff_progress authenticated true', 'staff_result anon false', 'staff_result authenticated true',
        'staff_result_extras anon false', 'staff_result_extras authenticated true', 'staff_result_picture_paths anon false',
        'staff_result_picture_paths authenticated true', 'staff_result_script_get anon false', 'staff_result_script_get authenticated true',
        'teacher_results anon false', 'teacher_results authenticated true', 'teacher_results_exams anon false',
        'teacher_results_exams authenticated true', 'tutor_students_list anon false', 'tutor_students_list authenticated true'],
  'privileges: signed-in users can call the staff functions, anon cannot');
select is((select array_agg(p.proname::text || ' ' || r.rolname order by p.proname, r.rolname)
           from pg_proc p cross join (values ('anon'), ('authenticated'), ('service_role')) r(rolname)
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('result_view', 'result_script_of', 'result_script_view', 'result_picture_paths_of', 'staff_can_see', 'staff_can_see_result')
             and has_function_privilege(r.rolname, p.oid, 'execute')),
  null::text[],
  'privileges: the internal helpers are callable by no client role, the service role included');
select is((select array_agg(p.proname::text || ' ' || p.prosecdef || ' ' || array_to_string(p.proconfig, ';') order by p.proname)
           from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('result_view', 'result_script_of', 'result_script_view', 'result_picture_paths_of', 'staff_can_see', 'staff_can_see_result',
               'staff_progress', 'staff_result', 'staff_result_extras', 'staff_result_script_get', 'staff_result_picture_paths',
               'tutor_students_list', 'teacher_results_exams', 'teacher_results', 'my_result', 'result_script_get', 'result_picture_paths')),
  array['my_result true search_path=""', 'result_picture_paths true search_path=""', 'result_picture_paths_of true search_path=""',
        'result_script_get true search_path=""', 'result_script_of true search_path=""', 'result_script_view true search_path=""',
        'result_view true search_path=""', 'staff_can_see true search_path=""', 'staff_can_see_result true search_path=""',
        'staff_progress true search_path=""', 'staff_result true search_path=""', 'staff_result_extras true search_path=""',
        'staff_result_picture_paths true search_path=""', 'staff_result_script_get true search_path=""',
        'teacher_results true search_path=""', 'teacher_results_exams true search_path=""', 'tutor_students_list true search_path=""'],
  'privileges: every one is security definer with an empty search path');

select * from finish();
rollback;
