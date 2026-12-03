begin;
create extension if not exists pgtap with schema extensions;
select plan(55);
select tests.assert_no_owner();

-- ---------------------------------------------------------------------------------------------
-- Phase 4B, Task 1: a level and a series on exams (exam_series, exams.level, exams.series_id, exam_series_list,
-- exam_series_save, exam_series_finish, exam_level_series_set).
-- People: an admin, a teacher of subject 1 (teacher_subjects), a second teacher of no subject, a tutor, a corrector,
-- a student, a parent; at the end, a pending teacher of subject 1. Exams: d1 (draft, subject 1), p1 (published, subject 1),
-- d2 (draft, subject 2).
-- ---------------------------------------------------------------------------------------------
create temp table c (name text primary key, id uuid not null);
grant select on c to public;
create temp table kv (name text primary key, id uuid);
grant all on kv to public;
create temp table rx (id uuid);
grant all on rx to public;
create function pg_temp.uid(p text) returns uuid language sql stable as $$ select id from c where name = p $$;
create function pg_temp.k(p text) returns uuid language sql stable as $$ select id from kv where name = p $$;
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
create function pg_temp.save(p_who text, p_id uuid, p_name text) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.exam_series_save(%L::uuid, %L)', p_id, p_name)) $$;
create function pg_temp.fin(p_who text, p_id uuid, p_finished boolean) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.exam_series_finish(%L::uuid, %L::boolean)', p_id, p_finished)) $$;
create function pg_temp.setl(p_who text, p_exam uuid, p_level text, p_series uuid) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.exam_level_series_set(%L::uuid, %L, %L::uuid)', p_exam, p_level, p_series)) $$;
-- How many series rows someone can read directly.
create function pg_temp.seen(p_who text) returns bigint language plpgsql as $$
declare
  v bigint;
begin
  perform tests.as_user(pg_temp.uid(p_who));
  select count(*) into v from public.exam_series;
  perform tests.as_postgres();
  return v;
end $$;

insert into c values
  ('admin', tests.create_user('admin', 'active')),
  ('teacher', tests.create_user('teacher', 'active')),
  ('teacher2', tests.create_user('teacher', 'active')),
  ('tutor', tests.create_user('tutor', 'active')),
  ('corrector', tests.create_user('corrector', 'active')),
  ('student', tests.create_user('student', 'active')),
  ('parent', tests.create_user('parent', 'active'));
insert into public.teacher_subjects (teacher_id, subject_id) values (pg_temp.uid('teacher'), 1);

insert into public.exams (subject_id, title, paper, format, starts_at, duration_minutes, price_pence, price_confirmed,
  booking_deadline, status)
select s, t, 'Paper 1', 'both', now() + interval '30 days', 90, 0, true, now() + interval '20 days', st::public.exam_status
from (values (1, 'ZZ draft one', 'draft'), (1, 'ZZ published one', 'published'), (2, 'ZZ draft two', 'draft')) v(s, t, st);
insert into kv select n, (select id from public.exams where title = t)
from (values ('d1', 'ZZ draft one'), ('p1', 'ZZ published one'), ('d2', 'ZZ draft two')) v(n, t);

-- new_columns_and_admin_only_series
select has_column('public', 'exams', 'level', 'exams.level exists');
select has_column('public', 'exams', 'series_id', 'exams.series_id exists');
select enum_has_labels('public', 'exam_level', array['year_8', 'year_9', 'gcse', 'a_level', 'entrance'], 'levels');
select is(pg_temp.code(pg_temp.save('admin', null, 'Spring 2027 mocks')), 'ok', 'admin makes a series');
insert into kv select 'spring', id from public.exam_series where name = 'Spring 2027 mocks';
select is(pg_temp.seen('admin'), 1::bigint, 'an admin reads the series');
select is(pg_temp.seen('student'), 0::bigint, 'a student reads no series row');
select is(pg_temp.seen('parent'), 0::bigint, 'a parent reads no series row');
select is(pg_temp.seen('teacher'), 0::bigint, 'a teacher reads no series row directly');
select is(pg_temp.seen('corrector'), 0::bigint, 'a corrector reads no series row');
select is((select relrowsecurity from pg_class where oid = 'public.exam_series'::regclass), true, 'row-level security on');

-- series_names_checked_and_unique
select is(pg_temp.code(pg_temp.save('admin', null, 'ab')), 'invalid_input', '2 characters refused');
select is(pg_temp.code(pg_temp.save('admin', null, repeat('x', 81))), 'invalid_input', '81 characters refused');
select is(pg_temp.code(pg_temp.save('admin', null, null)), 'invalid_input', 'no name refused');
select is(pg_temp.code(pg_temp.save('admin', null, 'Autumn 2026 mocks')), 'ok', 'a name is saved');
select is(pg_temp.code(pg_temp.save('admin', null, ' autumn 2026 MOCKS ')), 'conflict', 'the same name in another case conflicts');
select is(pg_temp.code(pg_temp.save('admin', gen_random_uuid(), 'Unknown one')), 'not_found', 'renaming an unknown series');
select is(pg_temp.code(pg_temp.save('admin', pg_temp.k('spring'), 'Spring 2027 mocks (resit)')), 'ok', 'a series is renamed');
select is((select name from public.exam_series where id = pg_temp.k('spring')), 'Spring 2027 mocks (resit)', 'the new name is kept');
select is((select count(*)::int from public.audit_log where action = 'exam_series_saved' and target_type = 'exam_series'), 3,
  'two creations and a rename are audited');

-- teacher_sets_level_on_own_draft_only
select is(pg_temp.code(pg_temp.setl('teacher', pg_temp.k('d1'), 'gcse', pg_temp.k('spring'))), 'ok', 'a teacher sets a level and series on their draft');
select is((select e.level::text || '/' || (e.series_id = pg_temp.k('spring'))::text from public.exams e where e.id = pg_temp.k('d1')),
  'gcse/true', 'both are kept');
select is(pg_temp.code(pg_temp.setl('teacher', pg_temp.k('p1'), 'gcse', null)), 'forbidden', 'not on a published exam');
select is(pg_temp.code(pg_temp.setl('teacher', pg_temp.k('d2'), 'gcse', null)), 'forbidden', 'not on another subject''s draft');
select is(pg_temp.code(pg_temp.setl('teacher2', pg_temp.k('d1'), 'gcse', null)), 'forbidden', 'a teacher of no subject');
select is(pg_temp.code(pg_temp.setl('teacher', pg_temp.k('d1'), null, null)), 'ok', 'null clears both');
select is((select e.level is null and e.series_id is null from public.exams e where e.id = pg_temp.k('d1')), true, 'cleared');

-- admin_sets_level_on_any_exam_any_time (an exam with published results)
insert into rx select tests.results_exam(2, 1);
select is(pg_temp.code(pg_temp.as('admin', format('select public.results_prepare(%L)', (select id from rx)))), 'ok', 'results prepared');
select is(pg_temp.code(pg_temp.as('admin', format('select public.results_publish(%L, %L, null)', (select id from rx),
  (select version from public.exam_results where exam_id = (select id from rx))))), 'ok', 'results published');
select is(pg_temp.code(pg_temp.setl('admin', (select id from rx), 'a_level', pg_temp.k('spring'))), 'ok', 'an admin sets them after publication');
select is((select e.level::text from public.exams e where e.id = (select id from rx)), 'a_level', 'the level is kept');
select is(pg_temp.code(pg_temp.setl('admin', pg_temp.k('p1'), 'entrance', null)), 'ok', 'an admin sets a published exam');

-- unknown_level_and_series_refused
select is(pg_temp.code(pg_temp.setl('admin', pg_temp.k('d1'), 'year_10', null)), 'invalid_input', 'unknown level');
select is(pg_temp.code(pg_temp.setl('admin', pg_temp.k('d1'), 'gcse', gen_random_uuid())), 'not_found', 'unknown series');
select is(pg_temp.code(pg_temp.setl('admin', gen_random_uuid(), 'gcse', null)), 'not_found', 'unknown exam');

-- series_finish_and_reopen_audited
select is(pg_temp.code(pg_temp.fin('admin', pg_temp.k('spring'), true)), 'ok', 'a series is finished');
select is((select finished_at is not null and finished_by = pg_temp.uid('admin') from public.exam_series where id = pg_temp.k('spring')),
  true, 'finished_at and finished_by set');
select is(pg_temp.code(pg_temp.setl('admin', pg_temp.k('d1'), 'gcse', pg_temp.k('spring'))), 'ok', 'a finished series can still be chosen');
select is(pg_temp.code(pg_temp.fin('admin', pg_temp.k('spring'), false)), 'ok', 'a series is reopened');
select is((select count(*)::int from public.audit_log where action in ('exam_series_finished', 'exam_series_reopened')), 2,
  'finishing and reopening are audited');
select is((select count(*)::int from public.audit_log where action = 'exam_level_series_set' and target_type = 'exam'), 5,
  'every successful level and series change is audited');
select is((select jsonb_agg(x.exams order by x.name) from jsonb_to_recordset(
    pg_temp.as('admin', 'select public.exam_series_list()') -> 'series') x(name text, exams int)),
  '[0, 2]'::jsonb, 'the list counts exams per series');

-- admins_only_for_series_writes
select is(pg_temp.code(pg_temp.save('teacher', null, 'Teacher series')), 'forbidden', 'a teacher cannot save a series');
select is(pg_temp.code(pg_temp.fin('teacher', pg_temp.k('spring'), true)), 'forbidden', 'a teacher cannot finish one');
select is(pg_temp.code(pg_temp.save('tutor', null, 'Tutor series')), 'forbidden', 'a tutor cannot save a series');
select is(pg_temp.code(pg_temp.save('corrector', null, 'Corrector series')), 'forbidden', 'a corrector cannot');
select is(pg_temp.code(pg_temp.save('student', null, 'Student series')), 'forbidden', 'a student cannot');
select is(pg_temp.code(pg_temp.save('parent', null, 'Parent series')), 'forbidden', 'a parent cannot');
select is(pg_temp.code(pg_temp.setl('tutor', pg_temp.k('d1'), 'gcse', null)), 'forbidden', 'a tutor cannot set a level');
select is(pg_temp.code(pg_temp.setl('student', pg_temp.k('d1'), 'gcse', null)), 'forbidden', 'a student cannot set a level');
select is(pg_temp.code(pg_temp.fin('student', pg_temp.k('spring'), true)), 'forbidden', 'a student cannot finish a series');
select is(pg_temp.code(pg_temp.as('teacher', 'select public.exam_series_list()')), 'ok', 'a teacher lists series');
select is(pg_temp.code(pg_temp.as('parent', 'select public.exam_series_list()')), 'forbidden', 'a parent cannot list series');
select is(pg_temp.code(pg_temp.as('tutor', 'select public.exam_series_list()')), 'forbidden', 'a tutor cannot list series');

-- pending_teacher_is_not_a_teacher (final review M2): a teacher who is not active yet, with a subject, is refused as anyone
-- else is, as save_exam refuses them.
insert into c values ('teacherp', tests.create_user('teacher', 'pending'));
insert into public.teacher_subjects (teacher_id, subject_id) values (pg_temp.uid('teacherp'), 1);
select is(array[pg_temp.as('teacherp', 'select public.exam_series_list()'), pg_temp.setl('teacherp', pg_temp.k('d1'), 'year_9', null),
    pg_temp.as('parent', 'select public.exam_series_list()'), pg_temp.setl('parent', pg_temp.k('d1'), 'year_9', null)],
  array_fill('{"ok": false, "code": "forbidden"}'::jsonb, array[4]),
  'a pending teacher of the subject cannot list series or set a draft''s level: the same answer as a parent''s');
select is((select e.level::text from public.exams e where e.id = pg_temp.k('d1')), 'gcse', 'and the draft''s level is unchanged');

select * from finish();
rollback;
