begin;
create extension if not exists pgtap with schema extensions;
select plan(56);
select tests.assert_no_owner();

-- ---------------------------------------------------------------------------------------------
-- Phase 4B, Task 5: what families read (my_children, my_progress, my_result_extras; progress_points is internal).
-- Fixtures (tests.progress_history makes the exams: five present home candidates each, the student the first; the paper of
-- tests.results_exam: Q1 10, Q2 with parts (a) 3 and (b) 5, Q3 6, Q4 5; maximum 24; Q2 to Q4 are "Answer 2 of 3"):
--   h:    student A's history, 4 exams of subject 1 at gcse, a month apart (A scores 12, 18, 24, 15; h:4 is last month).
--   sm:   an exam of 4 present candidates (a cohort under 5), A the first; published.
--   cor:  an exam A sat, published, then corrected to 'incomplete' (a new published version).
--   pw:   an exam A sat: prepared, scheduled, published, withdrawn, prepared and published again.
--   b:    student B's history, 2 exams of subject 2 at a_level.
--   t:    student T's history, 60 exams (the timing guard).
-- People: students A, B, T; A's parent (also linked to nobody else), B's parent, a parent linked to nobody, a suspended parent
-- linked to A, a teacher, a tutor (of A), a corrector, an admin, a marker.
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
create function pg_temp.exam_of(p_booking uuid) returns uuid language sql stable as $$
  select b.exam_id from public.bookings b where b.id = p_booking $$;
create function pg_temp.ver(p_exam uuid) returns int language sql stable as $$
  select coalesce((select x.version from public.exam_results x where x.exam_id = p_exam), 0) $$;
create function pg_temp.st(p_exam uuid) returns text language sql stable as $$
  select coalesce((select x.state::text from public.exam_results x where x.exam_id = p_exam), 'none') $$;
-- The admin's steps on an exam.
create function pg_temp.prep(p_exam uuid) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_prepare(%L)', p_exam)) $$;
create function pg_temp.pub(p_exam uuid, p_at timestamptz default null) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_publish(%L, %L, %L)', p_exam, pg_temp.ver(p_exam), p_at)) $$;
-- The first candidate of an exam (by script number) becomes the student; the exam is dated and given a level.
create function pg_temp.give(p_exam uuid, p_student text, p_days int) returns uuid language plpgsql as $$
declare
  v_b uuid;
begin
  select s.booking_id into v_b from public.scripts s where s.exam_id = p_exam order by s.number limit 1;
  update public.bookings set student_id = pg_temp.uid(p_student) where id = v_b;
  update public.exams set starts_at = now() - make_interval(days => p_days),
    booking_deadline = now() - make_interval(days => p_days + 7), level = 'gcse' where id = p_exam;
  return v_b;
end $$;
-- What a family is told.
create function pg_temp.prog(p_who text, p_student text) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.my_progress(%L::uuid)', pg_temp.uid(p_student))) $$;
create function pg_temp.mine(p_who text) returns jsonb language sql as $$ select pg_temp.as(p_who, 'select public.my_children()') $$;
create function pg_temp.extras(p_who text, p_booking uuid) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.my_result_extras(%L::uuid)', p_booking)) $$;
create function pg_temp.one(p_who text, p_booking uuid) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.my_result(%L::uuid)', p_booking)) $$;
-- One point of a my_progress answer, by booking.
create function pg_temp.pt(j jsonb, p_booking uuid) returns jsonb language sql immutable as $$
  select e from jsonb_array_elements(j -> 'points') e where e ->> 'booking_id' = p_booking::text $$;
create function pg_temp.bookings_of(j jsonb) returns uuid[] language sql immutable as $$
  select coalesce(array_agg((e ->> 'booking_id')::uuid order by o), '{}') from jsonb_array_elements(j -> 'points') with ordinality t(e, o) $$;
create function pg_temp.keys(j jsonb) returns text language sql immutable as $$
  select array_to_string(array(select k from jsonb_object_keys(j) k order by 1), ',') $$;
-- An exam's question id by label ("1", "2(a)").
create function pg_temp.q(p_exam uuid, p_label text) returns uuid language sql stable as $$
  select q.question_id from public.results_questions(p_exam) q where q.label = p_label $$;
-- The topics a point's question carries, as names ("Algebra,Geometry"), in the answer's order.
create function pg_temp.tags(p_point jsonb, p_label text, p_exam uuid) returns text language sql stable as $$
  select coalesce((select string_agg(t.name, ',' order by o)
    from jsonb_array_elements(q.e -> 'topic_ids') with ordinality x(tid, o) join public.topics t on t.id = (x.tid #>> '{}')::uuid), '')
  from (select e from jsonb_array_elements(p_point -> 'questions') e where e ->> 'question_id' = pg_temp.q(p_exam, p_label)::text) q(e) $$;
-- The number of points of an answer that differ from my_result, for the same booking, as the caller sees it (my_result
-- names the exam with its paper in exam_title; a point has the title and the paper apart, so they are not compared).
create function pg_temp.mismatches(p_who text, j jsonb) returns int language plpgsql as $$
declare
  v_e jsonb;
  v_m jsonb;
  v_n int := 0;
begin
  for v_e in select e from jsonb_array_elements(j -> 'points') e loop
    v_m := pg_temp.one(p_who, (v_e ->> 'booking_id')::uuid);
    if (v_e -> 'total', v_e -> 'max_total', v_e -> 'percentage', v_e -> 'grade', v_e -> 'rank', v_e -> 'rank_cohort', v_e -> 'cohort',
        v_e -> 'status', v_e -> 'sitting', v_e -> 'version', v_e -> 'published_at', v_e -> 'remarked',
        v_e -> 'subject', v_e -> 'starts_at')
       is distinct from
       (v_m -> 'total', v_m -> 'max_total', v_m -> 'percentage', v_m -> 'grade', v_m -> 'rank', v_m -> 'rank_cohort', v_m -> 'cohort',
        v_m -> 'status', v_m -> 'sitting', v_m -> 'version', v_m -> 'published_at', v_m -> 'remarked',
        v_m -> 'subject', v_m -> 'starts_at') then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------------------------
-- The fixtures.
-- ---------------------------------------------------------------------------------------------
insert into c values ('admin', tests.create_user('admin', 'active')), ('teacher', tests.create_user('teacher', 'active')),
  ('tutor', tests.create_user('tutor', 'active')), ('corrector', tests.create_user('corrector', 'active')),
  ('marker', tests.create_user('corrector', 'active')), ('marker2', tests.create_user('corrector', 'active')),
  ('stuA', tests.create_user('student', 'active')), ('stuB', tests.create_user('student', 'active')),
  ('stuT', tests.create_user('student', 'active')), ('stuE', tests.create_user('student', 'active')),
  ('parA', tests.create_user('parent', 'active')), ('parB', tests.create_user('parent', 'active')),
  ('parX', tests.create_user('parent', 'active')), ('parS', tests.create_user('parent', 'suspended'));
update public.profiles set first_name = 'Ava', last_name = 'Alpha' where id = pg_temp.uid('stuA');
update public.profiles set first_name = 'Bea', last_name = 'Bravo' where id = pg_temp.uid('stuB');
update public.profiles set first_name = 'Tia', last_name = 'Tango' where id = pg_temp.uid('stuT');
update public.profiles set first_name = 'Eve', last_name = 'Echo' where id = pg_temp.uid('stuE');
-- Distinct index numbers whose order differs from the order the students were made in (B before E).
update public.student_details set index_number = 'SE-2099-9003' where profile_id = pg_temp.uid('stuA');
update public.student_details set index_number = 'SE-2099-9002' where profile_id = pg_temp.uid('stuB');
update public.student_details set index_number = 'SE-2099-9001' where profile_id = pg_temp.uid('stuE');
update public.profiles set first_name = 'Mzqone', last_name = 'Markerone' where id = pg_temp.uid('marker');
update public.profiles set first_name = 'Mzqtwo', last_name = 'Markertwo' where id = pg_temp.uid('marker2');
update public.profiles set first_name = 'Pam', last_name = 'Parent' where id = pg_temp.uid('parA');
insert into public.parent_children (parent_id, student_id) values
  (pg_temp.uid('parA'), pg_temp.uid('stuA')), (pg_temp.uid('parA'), pg_temp.uid('stuE')),
  (pg_temp.uid('parB'), pg_temp.uid('stuB')), (pg_temp.uid('parS'), pg_temp.uid('stuA'));
insert into public.teacher_subjects (teacher_id, subject_id) values (pg_temp.uid('teacher'), 1);
insert into public.tutor_students (tutor_id, student_id) values (pg_temp.uid('tutor'), pg_temp.uid('stuA'));

-- h: A's history. Totals 12, 18, 24 and 15.
insert into kv select 'h:' || o, b from unnest(tests.progress_history(pg_temp.uid('stuA'), 4, 1, 'gcse', array[12, 18, 24, 15]::numeric[]))
  with ordinality t(b, o);
insert into kv select 'b:' || o, b from unnest(tests.progress_history(pg_temp.uid('stuB'), 2, 2, 'a_level', array[20, 10]::numeric[]))
  with ordinality t(b, o);

-- sm: 4 present candidates, A the first; the exam is the newest.
insert into kv values ('smx', tests.results_exam(4, 0));
insert into kv values ('sm', pg_temp.give(pg_temp.k('smx'), 'stuA', 5));
insert into res values ('prep_sm', pg_temp.prep(pg_temp.k('smx')));
insert into res values ('pub_sm', pg_temp.pub(pg_temp.k('smx')));
-- cor: published, then corrected to incomplete.
insert into kv values ('corx', tests.results_exam(5, 0));
insert into kv values ('cor', pg_temp.give(pg_temp.k('corx'), 'stuA', 8));
insert into res values ('prep_cor', pg_temp.prep(pg_temp.k('corx')));
insert into res values ('pub_cor', pg_temp.pub(pg_temp.k('corx')));
insert into res values ('cor_before', pg_temp.prog('stuA', 'stuA'));
insert into res values ('cor_set', pg_temp.as('admin', format('select public.result_status_set(%L, %L, %L)', pg_temp.k('cor'), 'incomplete', 'Missing pages.')));
insert into res values ('cor_after', pg_temp.prog('stuA', 'stuA'));
-- pw: prepared, scheduled, published, withdrawn, prepared and published again; A's view is read at each step.
insert into kv values ('pwx', tests.results_exam(5, 0));
insert into kv values ('pw', pg_temp.give(pg_temp.k('pwx'), 'stuA', 14));
insert into res values ('pw_none', pg_temp.prog('stuA', 'stuA'));
insert into res values ('prep_pw', pg_temp.prep(pg_temp.k('pwx')));
insert into res values ('pw_prepared', pg_temp.prog('stuA', 'stuA'));
insert into res values ('sched_pw', pg_temp.pub(pg_temp.k('pwx'), now() + interval '1 day'));
insert into res values ('pw_scheduled', pg_temp.prog('stuA', 'stuA'));
insert into res values ('cancel_pw', pg_temp.as('admin', format('select public.results_publish_cancel(%L)', pg_temp.k('pwx'))));
insert into res values ('pub_pw', pg_temp.pub(pg_temp.k('pwx')));
insert into res values ('pw_published', pg_temp.prog('stuA', 'stuA'));
insert into res values ('wdr_pw', pg_temp.as('admin', format('select public.results_withdraw(%L, %L)', pg_temp.k('pwx'), 'Checking a mark.')));
insert into res values ('pw_withdrawn', pg_temp.prog('stuA', 'stuA'));
insert into res values ('prep_pw2', pg_temp.prep(pg_temp.k('pwx')));
insert into res values ('pub_pw2', pg_temp.pub(pg_temp.k('pwx')));
insert into res values ('pw_again', pg_temp.prog('stuA', 'stuA'));

select is(array[pg_temp.code(pg_temp.r('prep_sm')), pg_temp.code(pg_temp.r('pub_sm')), pg_temp.code(pg_temp.r('prep_cor')),
    pg_temp.code(pg_temp.r('pub_cor')), pg_temp.code(pg_temp.r('cor_set')), pg_temp.code(pg_temp.r('prep_pw')),
    pg_temp.code(pg_temp.r('sched_pw')), pg_temp.code(pg_temp.r('cancel_pw')), pg_temp.code(pg_temp.r('pub_pw')),
    pg_temp.code(pg_temp.r('wdr_pw')), pg_temp.code(pg_temp.r('prep_pw2')), pg_temp.code(pg_temp.r('pub_pw2')),
    pg_temp.st(pg_temp.k('smx')), pg_temp.st(pg_temp.k('corx')), pg_temp.st(pg_temp.k('pwx')),
    (select count(*)::text from public.exam_results x where x.state = 'published' and x.exam_id = pg_temp.exam_of(pg_temp.k('h:1')))],
  array['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'published', 'published', 'published', '1'],
  'fixtures: the exams are prepared, corrected, scheduled and withdrawn as the header says');

-- ---------------------------------------------------------------------------------------------
-- family_reads_only_own_children: A and A's parent read A's progress and extras; nobody else does (not_found, as an id
-- that does not exist, with nothing else in the answer).
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.code(pg_temp.prog('stuA', 'stuA')), pg_temp.code(pg_temp.prog('parA', 'stuA')),
    pg_temp.code(pg_temp.extras('stuA', pg_temp.k('h:1'))), pg_temp.code(pg_temp.extras('parA', pg_temp.k('h:1')))],
  array['ok', 'ok', 'ok', 'ok'], 'family_reads_only_own_children: A and A''s parent read A''s progress and a result''s extras');
select is((select array_agg(pg_temp.code(pg_temp.prog(w, 'stuA')) order by w)
           from unnest(array['stuB', 'parB', 'parX', 'parS', 'teacher', 'tutor', 'corrector', 'admin']) w),
  array['not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found'],
  'family_reads_only_own_children: B, B''s parent, an unlinked parent, a suspended parent, a teacher, a tutor (of A), a corrector and an admin are given not_found for A''s progress');
select is((select array_agg(pg_temp.code(pg_temp.extras(w, pg_temp.k('h:1'))) order by w)
           from unnest(array['stuB', 'parB', 'parX', 'parS', 'teacher', 'tutor', 'corrector', 'admin']) w),
  array['not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found'],
  'family_reads_only_own_children: the same people are given not_found for A''s result''s extras');
select is((select array_agg(pg_temp.prog(w, 'stuA') order by w)
           from unnest(array['stuB', 'parX', 'parS', 'teacher', 'tutor', 'corrector']) w),
  array_fill('{"ok": false, "code": "not_found"}'::jsonb, array[6]),
  'family_reads_only_own_children: the not_found answer holds nothing else');
select is(array[pg_temp.prog('stuA', 'stuA') = pg_temp.prog('parA', 'stuA'),
    pg_temp.as('stuA', format('select public.my_progress(%L::uuid)', gen_random_uuid())) = '{"ok": false, "code": "not_found"}'::jsonb,
    pg_temp.as('parA', 'select public.my_progress(null::uuid)') = '{"ok": false, "code": "not_found"}'::jsonb,
    pg_temp.as('parA', format('select public.my_result_extras(%L::uuid)', gen_random_uuid())) = '{"ok": false, "code": "not_found"}'::jsonb,
    pg_temp.as('parA', format('select public.my_result_extras(%L::uuid)', pg_temp.k('b:1'))) = '{"ok": false, "code": "not_found"}'::jsonb],
  array[true, true, true, true, true],
  'family_reads_only_own_children: A and A''s parent are given the same answer; an unknown id, null and another family''s booking are not_found');
select is(array[pg_temp.code(pg_temp.as('teacher', format('select public.my_progress(%L::uuid)', pg_temp.uid('teacher')))),
    pg_temp.code(pg_temp.as('parA', format('select public.my_progress(%L::uuid)', pg_temp.uid('parA')))),
    pg_temp.code(pg_temp.as('admin', format('select public.my_progress(%L::uuid)', pg_temp.uid('admin'))))],
  array['not_found', 'not_found', 'not_found'], 'family_reads_only_own_children: a staff member or a parent asking for their own id is not_found');

-- ---------------------------------------------------------------------------------------------
-- my_children_for_student_and_parent.
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.keys(pg_temp.mine('stuA')), pg_temp.mine('stuA') -> 'children' -> 0 ->> 'first_name',
    pg_temp.mine('stuA') -> 'children' -> 0 ->> 'student_id', jsonb_array_length(pg_temp.mine('stuA') -> 'children')::text,
    pg_temp.mine('stuA') -> 'children' -> 0 ->> 'index_number',
    pg_temp.keys(pg_temp.mine('stuA') -> 'children' -> 0)],
  array['children,ok', 'Ava', pg_temp.uid('stuA')::text, '1',
    'SE-2099-9003',
    'first_name,index_number,student_id'],
  'my_children_for_student_and_parent: a student is given themself');
select is(array[(select string_agg(e ->> 'first_name', ',' order by o) from jsonb_array_elements(pg_temp.mine('parA') -> 'children') with ordinality t(e, o)),
    jsonb_array_length(pg_temp.mine('parB') -> 'children')::text, pg_temp.mine('parB') -> 'children' -> 0 ->> 'first_name',
    jsonb_array_length(pg_temp.mine('parX') -> 'children')::text],
  array['Ava,Eve', '1', 'Bea', '0'],
  'my_children_for_student_and_parent: a parent is given their linked children by first name; one linked to nobody gets an empty list');
select is(array[pg_temp.code(pg_temp.mine('teacher')), pg_temp.code(pg_temp.mine('tutor')), pg_temp.code(pg_temp.mine('corrector')),
    pg_temp.code(pg_temp.mine('admin')), pg_temp.code(pg_temp.mine('parS'))],
  array['forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden'],
  'my_children_for_student_and_parent: staff and a suspended parent are forbidden');
select is(pg_temp.mine('teacher'), '{"ok": false, "code": "forbidden"}'::jsonb, 'my_children_for_student_and_parent: forbidden holds nothing else');
-- Two children with the same first name are told apart by their index numbers, in that order.
insert into public.parent_children (parent_id, student_id) values (pg_temp.uid('parB'), pg_temp.uid('stuE'));
update public.profiles set first_name = 'Bea' where id = pg_temp.uid('stuE');
select is((select string_agg(e ->> 'index_number', ',' order by o) from jsonb_array_elements(pg_temp.mine('parB') -> 'children') with ordinality t(e, o)),
  'SE-2099-9001,SE-2099-9002',
  'my_children_for_student_and_parent: children with the same first name come by index number');
delete from public.parent_children where parent_id = pg_temp.uid('parB') and student_id = pg_temp.uid('stuE');
update public.profiles set first_name = 'Eve' where id = pg_temp.uid('stuE');

-- ---------------------------------------------------------------------------------------------
-- The shape of the answer: points oldest first; a point's keys; a question's keys; the student; options, topics, series.
-- ---------------------------------------------------------------------------------------------
insert into res values ('a_now', pg_temp.prog('stuA', 'stuA'));
select is(array[pg_temp.keys(pg_temp.r('a_now')), pg_temp.keys(pg_temp.r('a_now') -> 'student'),
    pg_temp.r('a_now') -> 'student' ->> 'first_name', (pg_temp.r('a_now') ->> 'more'),
    jsonb_array_length(pg_temp.r('a_now') -> 'points')::text, pg_temp.r('a_now') -> 'student' ->> 'index_number',
    pg_temp.r('a_now') -> 'student' ->> 'student_id'],
  array['more,notes,ok,option_groups,points,series,student,topics', 'first_name,index_number,student_id', 'Ava', 'false', '7',
    'SE-2099-9003', pg_temp.uid('stuA')::text],
  'shape: the answer''s keys; the student; 7 points (4 history, sm, cor and pw)');
select is(pg_temp.bookings_of(pg_temp.r('a_now')),
  array[pg_temp.k('h:1'), pg_temp.k('h:2'), pg_temp.k('h:3'), pg_temp.k('h:4'), pg_temp.k('pw'), pg_temp.k('cor'), pg_temp.k('sm')],
  'shape: points come oldest first (a month apart, then pw 14 days ago, cor 8 days ago, sm 5 days ago)');
select is(array[pg_temp.keys(pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1'))),
    pg_temp.keys(pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) -> 'questions' -> 0),
    pg_temp.keys(pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) -> 'cohort')],
  array['booking_id,cohort,exam_id,exam_title,grade,grades,level,max_total,paper,percentage,published_at,questions,rank,rank_cohort,remarked,series_id,sitting,starts_at,status,subject,subject_id,total,version',
    'mark,max_mark,not_attempted,option_group_id,parent_id,position,question_id,topic_ids',
    'average,lower_quartile,present,upper_quartile'],
  'shape: a point''s keys, a question''s keys and the cohort''s keys');
select is(array[pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) ->> 'exam_title', pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) ->> 'paper',
    pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) ->> 'subject', pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) ->> 'level',
    pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) ->> 'sitting', pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) ->> 'status',
    pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) ->> 'total', pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) ->> 'max_total',
    pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) ->> 'rank', pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:4')) ->> 'rank',
    pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) ->> 'rank_cohort', pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) #>> '{cohort,present}',
    pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) ->> 'version', pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) ->> 'remarked',
    pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) ->> 'series_id'],
  array['ZZ Marking exam', 'Paper 1', (select s.name from public.subjects s where s.id = 1), 'gcse', 'home', 'present', '12.0', '24.0', '5', '5',
    '5', '5', '1', 'false', null],
  'shape: a point''s figures are the published ones (A 12 of 24, 5th of 5, as is 15 of 24)');
select is(array[(select count(*) from jsonb_array_elements(pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) -> 'questions'))::text,
    (select string_agg(coalesce(q ->> 'mark', 'null'), ',' order by o)
     from jsonb_array_elements(pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) -> 'questions') with ordinality t(q, o)),
    (select string_agg(coalesce(q ->> 'max_mark', 'null'), ',' order by o)
     from jsonb_array_elements(pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) -> 'questions') with ordinality t(q, o)),
    (select string_agg(coalesce(q ->> 'parent_id', 'top'), ',' order by o)
     from jsonb_array_elements(pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) -> 'questions') with ordinality t(q, o))],
  array['6', '10.0,null,2.0,0.0,0.0,0.0', '10.0,null,3.0,5.0,6.0,5.0',
    'top,top,' || pg_temp.q(pg_temp.exam_of(pg_temp.k('h:1')), '2') || ',' || pg_temp.q(pg_temp.exam_of(pg_temp.k('h:1')), '2') || ',top,top'],
  'shape: every question of the paper in paper order, with the published leaf marks (Q1 10, 2(a) 2, the rest 0) and none on Q2, which has parts');
select is((select count(*) from jsonb_array_elements(pg_temp.pt(pg_temp.r('a_now'), pg_temp.k('h:1')) -> 'questions') q
           where q ->> 'option_group_id' is not null)::int,
  3, 'shape: questions 2, 3 and 4 carry the option group');
select is(array[(pg_temp.r('a_now') -> 'option_groups' -> 0 ->> 'choose'), pg_temp.keys(pg_temp.r('a_now') -> 'option_groups' -> 0),
    jsonb_array_length(pg_temp.r('a_now') -> 'option_groups')::text],
  array['2', 'choose,id', '7'], 'shape: option groups of the exams as {id, choose} (one per exam)');

-- grades: the exam's boundary labels, best first; null without boundaries.
insert into public.grade_boundaries (exam_id, position, grade, min_mark)
select pg_temp.exam_of(pg_temp.k('h:2')), g.p, g.l, g.m from (values (1, '9', 20), (2, '5', 12), (3, '1', 0)) g(p, l, m);
insert into res values ('a_graded', pg_temp.prog('stuA', 'stuA'));
select is(array[(pg_temp.pt(pg_temp.r('a_graded'), pg_temp.k('h:2')) -> 'grades')::text,
    (pg_temp.pt(pg_temp.r('a_graded'), pg_temp.k('h:1')) -> 'grades')::text, pg_temp.pt(pg_temp.r('a_graded'), pg_temp.k('h:2')) ->> 'grade'],
  array['["9", "5", "1"]', 'null', null],
  'grades: the exam''s labels best first, or null; the published grade is the snapshot''s (none was set when it was published)');

-- Series and levels.
insert into public.exam_series (name) values ('Summer mocks');
update public.exams set series_id = (select id from public.exam_series where name = 'Summer mocks') where id = pg_temp.exam_of(pg_temp.k('h:3'));
insert into res values ('a_series', pg_temp.prog('stuA', 'stuA'));
select is(array[((pg_temp.r('a_series') -> 'series')::text = jsonb_build_array(jsonb_build_object('id', (select id from public.exam_series where name = 'Summer mocks'),
        'name', 'Summer mocks', 'finished_at', null))::text)::text,
    pg_temp.pt(pg_temp.r('a_series'), pg_temp.k('h:3')) ->> 'series_id', pg_temp.pt(pg_temp.r('a_series'), pg_temp.k('h:1')) ->> 'series_id',
    pg_temp.keys(pg_temp.r('a_series') -> 'series' -> 0)],
  array['true', (select id::text from public.exam_series where name = 'Summer mocks'), null, 'finished_at,id,name'],
  'series: the series the points refer to, with their name and finish');

-- ---------------------------------------------------------------------------------------------
-- published_only: no point while prepared, scheduled or withdrawn; back when published again.
-- ---------------------------------------------------------------------------------------------
select is(array[(pg_temp.pt(pg_temp.r('pw_none'), pg_temp.k('pw')) is null)::text, (pg_temp.pt(pg_temp.r('pw_prepared'), pg_temp.k('pw')) is null)::text,
    (pg_temp.pt(pg_temp.r('pw_scheduled'), pg_temp.k('pw')) is null)::text, (pg_temp.pt(pg_temp.r('pw_published'), pg_temp.k('pw')) is null)::text,
    (pg_temp.pt(pg_temp.r('pw_withdrawn'), pg_temp.k('pw')) is null)::text, (pg_temp.pt(pg_temp.r('pw_again'), pg_temp.k('pw')) is null)::text],
  array['true', 'true', 'true', 'false', 'true', 'false'],
  'published_only: nothing before preparing, prepared or scheduled, a point when published, none withdrawn, a point again once published again');
select is(array[jsonb_array_length(pg_temp.r('pw_none') -> 'points')::text, jsonb_array_length(pg_temp.r('pw_withdrawn') -> 'points')::text,
    jsonb_array_length(pg_temp.r('pw_again') -> 'points')::text, pg_temp.code(pg_temp.extras('stuA', pg_temp.k('pw')))],
  array['6', '6', '7', 'ok'], 'published_only: the other exams'' points stay while one is withdrawn');
-- While withdrawn, the extras of that booking are empty (as my_result answers it: being checked).
insert into res values ('wdr2', pg_temp.as('admin', format('select public.results_withdraw(%L, %L)', pg_temp.k('pwx'), 'Checking again.')));
select is(array[pg_temp.code(pg_temp.r('wdr2')), pg_temp.extras('stuA', pg_temp.k('pw'))::text],
  array['ok', '{"ok": true, "notes": [], "topics": [], "questions": [], "option_groups": []}'],
  'published_only: a withdrawn result''s extras are empty');
insert into res values ('prep_pw3', pg_temp.prep(pg_temp.k('pwx')));
insert into res values ('pub_pw3', pg_temp.pub(pg_temp.k('pwx')));
select is(array[pg_temp.code(pg_temp.r('prep_pw3')), pg_temp.code(pg_temp.r('pub_pw3')),
    (pg_temp.pt(pg_temp.prog('stuA', 'stuA'), pg_temp.k('pw')) is not null)::text],
  array['ok', 'ok', 'true'], 'published_only: published again, the point is back');

-- ---------------------------------------------------------------------------------------------
-- progress_matches_my_result: every point's figures are my_result's for that booking, for A and for A's parent, including
-- a cohort under 5 (no rank, no cohort figure).
-- ---------------------------------------------------------------------------------------------
insert into res values ('a_all', pg_temp.prog('stuA', 'stuA'));
insert into res values ('a_all_par', pg_temp.prog('parA', 'stuA'));
select is(array[pg_temp.mismatches('stuA', pg_temp.r('a_all')), pg_temp.mismatches('parA', pg_temp.r('a_all_par')),
    jsonb_array_length(pg_temp.r('a_all') -> 'points')],
  array[0, 0, 7], 'progress_matches_my_result: for all 7 points, as A and as A''s parent');
select is(array[pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('sm')) -> 'rank', pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('sm')) -> 'rank_cohort',
    pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('sm')) -> 'cohort', pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('sm')) -> 'total'],
  array['null'::jsonb, 'null'::jsonb, 'null'::jsonb, '24.0'::jsonb],
  'progress_matches_my_result: a cohort of 4 shows A''s own total but no rank, no rank_cohort and no cohort');
select is(array[pg_temp.one('stuA', pg_temp.k('sm')) -> 'rank', pg_temp.one('stuA', pg_temp.k('sm')) -> 'cohort'],
  array['null'::jsonb, 'null'::jsonb], 'progress_matches_my_result: my_result hides the same figures for it');
select is(array[pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('h:1')) -> 'rank', pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('h:1')) -> 'rank_cohort',
    pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('h:1')) #> '{cohort,present}'],
  array['5'::jsonb, '5'::jsonb, '5'::jsonb], 'progress_matches_my_result: a cohort of 5 shows the rank and the cohort');

-- ---------------------------------------------------------------------------------------------
-- latest_published_version_wins / other_statuses_carry_no_marks: cor was corrected to incomplete.
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.pt(pg_temp.r('cor_before'), pg_temp.k('cor')) ->> 'version', pg_temp.pt(pg_temp.r('cor_before'), pg_temp.k('cor')) ->> 'status',
    pg_temp.pt(pg_temp.r('cor_after'), pg_temp.k('cor')) ->> 'version', pg_temp.pt(pg_temp.r('cor_after'), pg_temp.k('cor')) ->> 'status',
    jsonb_array_length(pg_temp.r('cor_after') -> 'points')::text],
  array['1', 'present', '2', 'incomplete', '6'],
  'latest_published_version_wins: after a correction is published the point shows version 2 (one point per result)');
select is(array[pg_temp.mismatches('stuA', pg_temp.r('cor_after')), (select count(*)::int from jsonb_array_elements(pg_temp.r('a_all') -> 'points') e
    where e ->> 'booking_id' = pg_temp.k('cor')::text and e ->> 'version' = '2')],
  array[0, 1], 'latest_published_version_wins: the corrected point equals my_result''s');
select is(array[(select count(*) from jsonb_array_elements(pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('cor')) -> 'questions'))::text,
    (pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('cor')) -> 'total')::text, (pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('cor')) -> 'percentage')::text,
    (pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('cor')) -> 'grade')::text, (pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('cor')) -> 'rank')::text,
    (pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('cor')) -> 'rank_cohort')::text, ((pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('cor')) -> 'cohort' ->> 'present'))::text,
    (pg_temp.pt(pg_temp.r('a_all'), pg_temp.k('cor')) -> 'questions')::text],
  array['0', 'null', 'null', 'null', 'null', 'null', '5', '[]'],
  'other_statuses_carry_no_marks: an incomplete result has no questions, total, percentage, grade or rank (the cohort is the exam''s, as my_result shows it)');
select is(pg_temp.extras('stuA', pg_temp.k('cor')), '{"ok": true, "notes": [], "topics": [], "questions": [], "option_groups": []}'::jsonb,
  'other_statuses_carry_no_marks: its extras are empty');

-- ---------------------------------------------------------------------------------------------
-- topics_read_as_they_are_now: tags are those of the questions now, not as at publication; retired topics are kept, flagged.
-- ---------------------------------------------------------------------------------------------
insert into res values ('topics_none', pg_temp.prog('stuA', 'stuA'));
select is(array[jsonb_array_length(pg_temp.r('topics_none') -> 'topics')::text, pg_temp.tags(pg_temp.pt(pg_temp.r('topics_none'), pg_temp.k('h:1')), '1', pg_temp.exam_of(pg_temp.k('h:1')))],
  array['0', ''], 'topics_read_as_they_are_now: an untagged paper has no topics');
insert into kv values ('alg', (pg_temp.as('admin', format('select public.topic_save(null::uuid, 1::bigint, %L, %L)', 'gcse', 'Algebra')) ->> 'id')::uuid);
insert into kv values ('geo', (pg_temp.as('admin', format('select public.topic_save(null::uuid, 1::bigint, %L, %L)', 'gcse', 'Geometry')) ->> 'id')::uuid);
insert into kv values ('phy', (pg_temp.as('admin', format('select public.topic_save(null::uuid, 2::bigint, %L, %L)', 'a_level', 'Waves')) ->> 'id')::uuid);
insert into kv values ('oth', (pg_temp.as('admin', format('select public.topic_save(null::uuid, 1::bigint, %L, %L)', 'a_level', 'Calculus')) ->> 'id')::uuid);
insert into res values ('tag1', pg_temp.as('admin', format('select public.exam_topics_save(%L::uuid, %L::jsonb)', pg_temp.exam_of(pg_temp.k('h:1')),
  jsonb_build_array(jsonb_build_object('question_id', pg_temp.q(pg_temp.exam_of(pg_temp.k('h:1')), '1'), 'topic_ids', jsonb_build_array(pg_temp.k('alg'))),
                    jsonb_build_object('question_id', pg_temp.q(pg_temp.exam_of(pg_temp.k('h:1')), '2(a)'), 'topic_ids', jsonb_build_array(pg_temp.k('geo')))))));
insert into res values ('topics_1', pg_temp.prog('stuA', 'stuA'));
select is(array[pg_temp.code(pg_temp.r('tag1')), pg_temp.tags(pg_temp.pt(pg_temp.r('topics_1'), pg_temp.k('h:1')), '1', pg_temp.exam_of(pg_temp.k('h:1'))),
    pg_temp.tags(pg_temp.pt(pg_temp.r('topics_1'), pg_temp.k('h:1')), '2(a)', pg_temp.exam_of(pg_temp.k('h:1'))),
    pg_temp.tags(pg_temp.pt(pg_temp.r('topics_1'), pg_temp.k('h:1')), '3', pg_temp.exam_of(pg_temp.k('h:1')))],
  array['ok', 'Algebra', 'Geometry', ''], 'topics_read_as_they_are_now: tagged after publication, the tags are read');
select is((select string_agg(t ->> 'name' || ':' || (t ->> 'retired') || ':' || (t ->> 'level'), ',' order by o)
           from jsonb_array_elements(pg_temp.r('topics_1') -> 'topics') with ordinality x(t, o)),
  'Algebra:false:gcse,Geometry:false:gcse',
  'topics_read_as_they_are_now: only the topics of the subjects and levels among the points (not subject 2, not other levels)');
select is(pg_temp.keys(pg_temp.r('topics_1') -> 'topics' -> 0), 'id,level,name,position,retired,subject_id',
  'topics_read_as_they_are_now: a topic''s keys');
insert into res values ('tag2', pg_temp.as('admin', format('select public.exam_topics_save(%L::uuid, %L::jsonb)', pg_temp.exam_of(pg_temp.k('h:1')),
  jsonb_build_array(jsonb_build_object('question_id', pg_temp.q(pg_temp.exam_of(pg_temp.k('h:1')), '1'), 'topic_ids', jsonb_build_array(pg_temp.k('geo'), pg_temp.k('alg'))),
                    jsonb_build_object('question_id', pg_temp.q(pg_temp.exam_of(pg_temp.k('h:1')), '2(a)'), 'topic_ids', '[]'::jsonb)))));
insert into res values ('retire', pg_temp.as('admin', format('select public.topic_retire(%L::uuid, true)', pg_temp.k('alg'))));
insert into res values ('topics_2', pg_temp.prog('stuA', 'stuA'));
select is(array[pg_temp.code(pg_temp.r('tag2')), pg_temp.code(pg_temp.r('retire')),
    pg_temp.tags(pg_temp.pt(pg_temp.r('topics_2'), pg_temp.k('h:1')), '1', pg_temp.exam_of(pg_temp.k('h:1'))),
    pg_temp.tags(pg_temp.pt(pg_temp.r('topics_2'), pg_temp.k('h:1')), '2(a)', pg_temp.exam_of(pg_temp.k('h:1'))),
    (select string_agg(t ->> 'name' || ':' || (t ->> 'retired'), ',' order by o)
     from jsonb_array_elements(pg_temp.r('topics_2') -> 'topics') with ordinality x(t, o))],
  array['ok', 'ok', 'Algebra,Geometry', '', 'Algebra:true,Geometry:false'],
  'topics_read_as_they_are_now: after a retag the new tags (in topic order), and a retired topic is kept with retired true');
select is(array[pg_temp.extras('stuA', pg_temp.k('h:1')) -> 'topics' = pg_temp.r('topics_2') -> 'topics',
    jsonb_array_length(pg_temp.extras('stuA', pg_temp.k('h:1')) -> 'questions') = 6,
    pg_temp.extras('stuA', pg_temp.k('h:1')) -> 'questions' = pg_temp.pt(pg_temp.r('topics_2'), pg_temp.k('h:1')) -> 'questions',
    pg_temp.keys(pg_temp.extras('stuA', pg_temp.k('h:1')))::text = 'notes,ok,option_groups,questions,topics',
    jsonb_array_length(pg_temp.extras('stuA', pg_temp.k('h:1')) -> 'option_groups') = 1],
  array[true, true, true, true, true],
  'my_result_extras: the questions, option groups and topics of that one result (6 questions; one option group; its subject and level''s topics)');
select is((select count(*)::int from jsonb_array_elements(pg_temp.extras('stuA', pg_temp.k('sm')) -> 'questions')), 6,
  'my_result_extras: a present result in a small cohort gives its questions too');

-- ---------------------------------------------------------------------------------------------
-- level_change_leaves_old_topics_out (final review I1): h:2's Q1 is tagged at GCSE, then the exam is set to A level. The
-- point carries no GCSE topic (the tag is kept, not read), the result page's extras agree, and set back the tag is read again.
-- ---------------------------------------------------------------------------------------------
insert into res values ('lv_tag', pg_temp.as('admin', format('select public.exam_topics_save(%L::uuid, %L::jsonb)', pg_temp.exam_of(pg_temp.k('h:2')),
  jsonb_build_array(jsonb_build_object('question_id', pg_temp.q(pg_temp.exam_of(pg_temp.k('h:2')), '1'), 'topic_ids', jsonb_build_array(pg_temp.k('geo')))))));
insert into res values ('lv_tagged', pg_temp.prog('stuA', 'stuA'));
insert into res values ('lv_set', pg_temp.as('admin', format('select public.exam_level_series_set(%L::uuid, %L, null::uuid)',
  pg_temp.exam_of(pg_temp.k('h:2')), 'a_level')));
insert into res values ('lv_prog', pg_temp.prog('stuA', 'stuA'));
select is(array[pg_temp.code(pg_temp.r('lv_tag')), pg_temp.code(pg_temp.r('lv_set')),
    pg_temp.tags(pg_temp.pt(pg_temp.r('lv_tagged'), pg_temp.k('h:2')), '1', pg_temp.exam_of(pg_temp.k('h:2'))),
    pg_temp.pt(pg_temp.r('lv_prog'), pg_temp.k('h:2')) ->> 'level',
    pg_temp.tags(pg_temp.pt(pg_temp.r('lv_prog'), pg_temp.k('h:2')), '1', pg_temp.exam_of(pg_temp.k('h:2'))),
    (select count(*)::text from public.question_topics qt where qt.question_id = pg_temp.q(pg_temp.exam_of(pg_temp.k('h:2')), '1'))],
  array['ok', 'ok', 'Geometry', 'a_level', '', '1'],
  'level_change_leaves_old_topics_out: tagged Geometry at GCSE, then set to A level, the point''s Q1 carries no topic, though the tag is kept');
select is((select count(*)::int from jsonb_array_elements(pg_temp.r('lv_prog') -> 'points') p, jsonb_array_elements(p -> 'questions') q,
             jsonb_array_elements(q -> 'topic_ids') x, public.topics t
           where t.id = (x #>> '{}')::uuid and (t.subject_id::text <> p ->> 'subject_id' or t.level::text <> p ->> 'level')),
  0, 'level_change_leaves_old_topics_out: no point carries a topic of another subject or level');
select is(array[pg_temp.extras('stuA', pg_temp.k('h:2')) -> 'questions' = pg_temp.pt(pg_temp.r('lv_prog'), pg_temp.k('h:2')) -> 'questions',
    (select string_agg(t ->> 'name' || ':' || (t ->> 'level'), ',') from jsonb_array_elements(pg_temp.extras('stuA', pg_temp.k('h:2')) -> 'topics') t)
      = 'Calculus:a_level'],
  array[true, true], 'level_change_leaves_old_topics_out: the result page''s extras agree: the same questions, and only the A level topics');
insert into res values ('lv_back', pg_temp.as('admin', format('select public.exam_level_series_set(%L::uuid, %L, null::uuid)',
  pg_temp.exam_of(pg_temp.k('h:2')), 'gcse')));
select is(array[pg_temp.code(pg_temp.r('lv_back')),
    pg_temp.tags(pg_temp.pt(pg_temp.prog('stuA', 'stuA'), pg_temp.k('h:2')), '1', pg_temp.exam_of(pg_temp.k('h:2')))],
  array['ok', 'Geometry'], 'level_change_leaves_old_topics_out: set back to GCSE, the kept tag is read again');
-- The fixtures as they were for what follows.
delete from public.question_topics where question_id = pg_temp.q(pg_temp.exam_of(pg_temp.k('h:2')), '1');

-- ---------------------------------------------------------------------------------------------
-- no_marker_or_note_anywhere, answers_carry_no_other_candidate.
-- ---------------------------------------------------------------------------------------------
-- A's piece in h:1 gets two markings with notes, a review with a reason and annotations after publication.
insert into kv select 'uA', u.id from public.marking_units u join public.scripts s on s.id = u.script_id where s.booking_id = pg_temp.k('h:1');
with m as (
  insert into public.markings (unit_id, kind, marker_id, status, rev, total, lead_note, sent_back_note, submitted_at)
  values (pg_temp.k('uA'), 'live', pg_temp.uid('marker'), 'submitted', 4, 12, 'LEAD-NOTE-zq', 'SENT-BACK-zq', now()) returning id)
insert into kv select 'mk1', id from m;
with m as (
  insert into public.markings (unit_id, kind, marker_id, status, rev, total, lead_note, sent_back_note, submitted_at)
  values (pg_temp.k('uA'), 'second', pg_temp.uid('marker2'), 'submitted', 4, 12, 'LEAD-NOTE-TWO-zq', 'SENT-BACK-TWO-zq', now()) returning id)
insert into kv select 'mk2', id from m;
with m as (
  insert into public.marking_reviews (exam_id, unit_id, kind, marking_id, second_marking_id, state, outcome, reason, opened_at, closed_by, closed_at)
  values (pg_temp.exam_of(pg_temp.k('h:1')), pg_temp.k('uA'), 'difference', pg_temp.k('mk1'), pg_temp.k('mk2'), 'closed', 'second_stands',
    'REVIEW-REASON-zq', now(), pg_temp.uid('admin'), now()) returning id)
insert into kv select 'review', id from m;
insert into res values ('leak_prog', pg_temp.prog('stuA', 'stuA'));
insert into res values ('leak_par', pg_temp.prog('parA', 'stuA'));
insert into res values ('leak_extras', pg_temp.extras('stuA', pg_temp.k('h:1')));
insert into res values ('leak_children', pg_temp.mine('parA'));
select is(array[((pg_temp.r('leak_prog') - 'notes')::text ~* '(marker|lead_note|sent_back|review|note|audit|reason|zq)')::text,
    ((pg_temp.r('leak_par') - 'notes')::text ~* '(marker|lead_note|sent_back|review|note|audit|reason|zq)')::text,
    ((pg_temp.r('leak_extras') - 'notes')::text ~* '(marker|lead_note|sent_back|review|note|audit|reason|zq)')::text,
    (pg_temp.r('leak_children')::text ~* '(marker|lead_note|sent_back|review|note|audit|reason|zq)')::text,
    ((pg_temp.r('leak_prog') -> 'points' -> 0 ->> 'booking_id') = pg_temp.k('h:1')::text)::text,
    (pg_temp.r('leak_prog')::text ~ '"mark"')::text],
  array['false', 'false', 'false', 'false', 'true', 'true'],
  'no_marker_or_note_anywhere: no key or value naming a marker, lead_note, sent_back_note, a review or a note, in any answer, bar the notes list a family now gets (with such notes on A''s piece)');
-- No value naming a marker or the staff behind the marking: their ids, names, the markings' and the review's ids.
select is((select coalesce(array_agg(n order by n), '{}') from (
    select x.v as n from (
      select pg_temp.uid('marker')::text as v union all select pg_temp.uid('marker2')::text
      union all select pg_temp.uid('admin')::text union all select pg_temp.k('mk1')::text union all select pg_temp.k('mk2')::text
      union all select pg_temp.k('review')::text union all select pg_temp.k('uA')::text
      union all select 'Mzqone' union all select 'Mzqtwo' union all select 'Markerone' union all select 'Markertwo') x
    where position(x.v in pg_temp.r('leak_prog')::text || pg_temp.r('leak_par')::text || pg_temp.r('leak_extras')::text
      || pg_temp.r('leak_children')::text) > 0) y),
  '{}'::text[], 'no_marker_or_note_anywhere: no marker, marking, review or admin id or name appears as a value in any answer');
-- Everything that names a candidate other than A: other students' ids, bookings, index numbers and names.
select is((select coalesce(array_agg(n order by n), '{}') from (
    select x.v as n from (
      select b.id::text as v from public.bookings b where b.student_id <> pg_temp.uid('stuA')
      union all select b.student_id::text from public.bookings b where b.student_id <> pg_temp.uid('stuA')
      union all select d.index_number from public.student_details d where d.profile_id not in (pg_temp.uid('stuA'), pg_temp.uid('stuE'))
      union all select 'Bea' union all select 'Bravo' union all select 'Quarterfield' union all select 'Wilhelmina'
      union all select 'Tia') x
    where x.v is not null and position(x.v in pg_temp.r('leak_prog')::text || pg_temp.r('leak_extras')::text || pg_temp.r('leak_children')::text) > 0) y),
  '{}'::text[], 'answers_carry_no_other_candidate: no other booking id, student id, index number or name in A''s answers');
select is((select coalesce(array_agg(n order by n), '{}') from (
    select x.v as n from (
      select b.id::text as v from public.bookings b where b.student_id <> pg_temp.uid('stuB')
      union all select b.student_id::text from public.bookings b where b.student_id <> pg_temp.uid('stuB')
      union all select d.index_number from public.student_details d where d.profile_id <> pg_temp.uid('stuB')
      union all select 'Ava' union all select 'Alpha' union all select 'Quarterfield' union all select 'Wilhelmina') x
    where x.v is not null and position(x.v in pg_temp.prog('parB', 'stuB')::text || pg_temp.extras('parB', pg_temp.k('b:1'))::text
      || pg_temp.mine('parB')::text) > 0) y),
  '{}'::text[], 'answers_carry_no_other_candidate: nor in B''s parent''s answers');
select is((select coalesce(array_agg(distinct e ->> 'booking_id'), '{}') from jsonb_array_elements(pg_temp.r('a_all') -> 'points') e
           where (e ->> 'booking_id')::uuid <> all (array[pg_temp.k('h:1'), pg_temp.k('h:2'), pg_temp.k('h:3'), pg_temp.k('h:4'), pg_temp.k('pw'),
             pg_temp.k('cor'), pg_temp.k('sm')])),
  '{}'::text[], 'answers_carry_no_other_candidate: every point is one of A''s own bookings');

-- ---------------------------------------------------------------------------------------------
-- B's progress is B's own; the internal function is closed to every client role; grants.
-- ---------------------------------------------------------------------------------------------
insert into res values ('b_now', pg_temp.prog('parB', 'stuB'));
select is(array[jsonb_array_length(pg_temp.r('b_now') -> 'points')::text, pg_temp.mismatches('parB', pg_temp.r('b_now'))::text,
    (select string_agg(t ->> 'name', ',') from jsonb_array_elements(pg_temp.r('b_now') -> 'topics') t),
    pg_temp.r('b_now') -> 'student' ->> 'first_name'],
  array['2', '0', 'Waves', 'Bea'], 'B''s parent reads B''s two published results and the topics of subject 2 at a_level');
select is(array[has_function_privilege('anon', 'public.progress_points(uuid, uuid)', 'execute')::text,
    has_function_privilege('authenticated', 'public.progress_points(uuid, uuid)', 'execute')::text,
    has_function_privilege('service_role', 'public.progress_points(uuid, uuid)', 'execute')::text,
    has_function_privilege('anon', 'public.my_children()', 'execute')::text, has_function_privilege('anon', 'public.my_progress(uuid)', 'execute')::text,
    has_function_privilege('anon', 'public.my_result_extras(uuid)', 'execute')::text,
    has_function_privilege('authenticated', 'public.my_children()', 'execute')::text,
    has_function_privilege('authenticated', 'public.my_progress(uuid)', 'execute')::text,
    has_function_privilege('authenticated', 'public.my_result_extras(uuid)', 'execute')::text],
  array['false', 'false', 'false', 'false', 'false', 'false', 'true', 'true', 'true'],
  'grants: progress_points is closed to every client role; the family functions are for signed-in users only');
select is(array[(select p.prosecdef::text from pg_proc p where p.oid = 'public.progress_points(uuid, uuid)'::regprocedure),
    (select p.prosecdef::text from pg_proc p where p.oid = 'public.my_progress(uuid)'::regprocedure),
    (select p.prosecdef::text from pg_proc p where p.oid = 'public.my_children()'::regprocedure),
    (select p.prosecdef::text from pg_proc p where p.oid = 'public.my_result_extras(uuid)'::regprocedure),
    (select (p.proconfig @> array['search_path=""'])::text from pg_proc p where p.oid = 'public.progress_points(uuid, uuid)'::regprocedure)],
  array['true', 'true', 'true', 'true', 'true'], 'grants: security definer with an empty search path');

-- ---------------------------------------------------------------------------------------------
-- The timing guard: a child with 60 published results.
-- ---------------------------------------------------------------------------------------------
select is(cardinality(tests.progress_history(pg_temp.uid('stuT'), 60, 1, 'gcse')), 60, 'timing guard: 60 results are published for T');
analyze public.results;
analyze public.result_versions;
analyze public.exam_results;
analyze public.exams;
analyze public.bookings;
analyze public.exam_questions;
analyze public.question_topics;
analyze public.topics;
analyze public.grade_boundaries;
analyze public.exam_option_groups;
analyze public.profiles;
analyze public.parent_children;
create temp table timing (ms numeric, n int, more boolean);
grant all on timing to public;
create function pg_temp.time_it() returns void language plpgsql as $$
declare
  v_t timestamptz;
  v_j jsonb;
  v_u uuid := pg_temp.uid('stuT');
begin
  perform tests.as_user(v_u);
  v_t := clock_timestamp();
  v_j := public.my_progress(v_u);
  insert into timing select extract(epoch from clock_timestamp() - v_t) * 1000, jsonb_array_length(v_j -> 'points'), (v_j ->> 'more')::boolean;
  perform tests.as_postgres();
end $$;
select pg_temp.time_it();
select is((select n from timing), 60, 'timing guard: T''s progress holds all 60 results');
select ok((select ms from timing) <= 1000,
  (select format('timing guard: my_progress for a child with 60 results takes at most 1 second (took %s ms)', round(ms))
   from timing));
select is((select more from timing), false, 'timing guard: more is false below the cap');

select * from finish();
rollback;
