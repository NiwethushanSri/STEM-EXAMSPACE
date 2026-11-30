begin;
create extension if not exists pgtap with schema extensions;
select plan(36);
select tests.assert_no_owner();

-- ---------------------------------------------------------------------------------------------
-- Phase 4B, Task 9: notes (note_write, note_edit, note_withdraw, note_hide), the notes in the four reads (my_progress,
-- my_result_extras, staff_progress, staff_result_extras) and the note_written notice.
-- Fixtures (tests.progress_history makes the exams: five present home candidates each, the student the first):
--   h:1, h:2  student A's Maths (subject 1, gcse), a month apart.   p:1  A's Physics (subject 2, a_level).
--   b:1       student B's Maths (gcse). B has no published Physics result.   Student C has no results at all.
-- People: owner, admin; teachers tM (Maths), tP (Physics), tN (no subjects), tS (suspended, Maths); tutor (of A and C), tutor2
-- (of B); a corrector; students A, B, C; parents parA (of A), parA2 (of A, suspended) and parB (of B).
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
create function pg_temp.nid(p text) returns uuid language sql stable as $$ select (j ->> 'note_id')::uuid from res where name = p $$;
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
create function pg_temp.prep(p_exam uuid) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_prepare(%L)', p_exam)) $$;
create function pg_temp.pub(p_exam uuid) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_publish(%L, %L, null)', p_exam, pg_temp.ver(p_exam))) $$;
create function pg_temp.wdr(p_exam uuid) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_withdraw(%L, %L)', p_exam, 'Checking a mark.')) $$;
-- Writes: a note as someone (a null booking is written as null).
create function pg_temp.nw(p_who text, p_student text, p_subject bigint, p_level text, p_booking uuid, p_body text) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.note_write(%L, %s, %L, %L, %L)', pg_temp.uid(p_student), p_subject, p_level, p_booking, p_body)) $$;
create function pg_temp.ne(p_who text, p_note uuid, p_body text) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.note_edit(%L, %L)', p_note, p_body)) $$;
create function pg_temp.nwd(p_who text, p_note uuid) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.note_withdraw(%L)', p_note)) $$;
create function pg_temp.nh(p_who text, p_note uuid, p_reason text) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.note_hide(%L, %L)', p_note, p_reason)) $$;
-- Reads.
create function pg_temp.f1(p_who text, p_fn text, p_id uuid) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.%s(%L::uuid)', p_fn, p_id)) $$;
create function pg_temp.fp(p_who text, p_student text) returns jsonb language sql as $$ select pg_temp.f1(p_who, 'my_progress', pg_temp.uid(p_student)) $$;
create function pg_temp.sp(p_who text, p_student text) returns jsonb language sql as $$ select pg_temp.f1(p_who, 'staff_progress', pg_temp.uid(p_student)) $$;
create function pg_temp.fe(p_who text, p_booking uuid) returns jsonb language sql as $$ select pg_temp.f1(p_who, 'my_result_extras', p_booking) $$;
create function pg_temp.se(p_who text, p_booking uuid) returns jsonb language sql as $$ select pg_temp.f1(p_who, 'staff_result_extras', p_booking) $$;
create function pg_temp.keys(j jsonb) returns text language sql immutable as $$
  select array_to_string(array(select k from jsonb_object_keys(j) k order by 1), ',') $$;
-- The notes of an answer: bodies sorted (joined with |), or in the order given.
create function pg_temp.bodies(j jsonb) returns text language sql immutable as $$
  select coalesce(array_to_string(array(select e ->> 'body' from jsonb_array_elements(j -> 'notes') e order by 1), '|'), 'none') $$;
create function pg_temp.in_order(j jsonb) returns text language sql immutable as $$
  select coalesce(string_agg(e ->> 'body', '|' order by o), 'none') from jsonb_array_elements(j -> 'notes') with ordinality t(e, o) $$;
create function pg_temp.flag(j jsonb, p_body text, p_key text) returns text language sql immutable as $$
  select e ->> p_key from jsonb_array_elements(j -> 'notes') e where e ->> 'body' = p_body $$;
create function pg_temp.sqlstate_of(p_who text, p_sql text) returns text language plpgsql as $$
begin
  perform tests.as_user(pg_temp.uid(p_who));
  begin
    execute p_sql;
  exception when others then
    reset role;
    return sqlstate;
  end;
  reset role;
  return 'none';
end $$;
create function pg_temp.codes(p_fn text, p_who text[], p_arg uuid) returns text[] language sql as $$
  select array_agg(pg_temp.code(pg_temp.f1(w, p_fn, p_arg)) order by o) from unnest(p_who) with ordinality t(w, o) $$;

-- ---------------------------------------------------------------------------------------------
-- The fixtures.
-- ---------------------------------------------------------------------------------------------
insert into c values ('owner', tests.create_user('owner', 'active')), ('admin', tests.create_user('admin', 'active')),
  ('tM', tests.create_user('teacher', 'active')), ('tP', tests.create_user('teacher', 'active')),
  ('tN', tests.create_user('teacher', 'active')), ('tS', tests.create_user('teacher', 'suspended')),
  ('tutor', tests.create_user('tutor', 'active')), ('tutor2', tests.create_user('tutor', 'active')),
  ('corrector', tests.create_user('corrector', 'active')),
  ('stuA', tests.create_user('student', 'active')), ('stuB', tests.create_user('student', 'active')),
  ('stuC', tests.create_user('student', 'active')),
  ('parA', tests.create_user('parent', 'active')), ('parA2', tests.create_user('parent', 'suspended')),
  ('parB', tests.create_user('parent', 'active'));
update public.profiles set first_name = 'Mia', last_name = 'Maths' where id = pg_temp.uid('tM');
update public.profiles set first_name = 'Pia', last_name = 'Physics' where id = pg_temp.uid('tP');
update public.profiles set first_name = 'Tara', last_name = 'Tutor' where id = pg_temp.uid('tutor');
update public.profiles set first_name = 'Ava', last_name = 'Alpha' where id = pg_temp.uid('stuA');
update public.profiles set first_name = 'Bea', last_name = 'Bravo' where id = pg_temp.uid('stuB');
update public.profiles set first_name = 'Cleo', last_name = 'Abbott' where id = pg_temp.uid('stuC');
insert into public.parent_children (parent_id, student_id) values (pg_temp.uid('parA'), pg_temp.uid('stuA')),
  (pg_temp.uid('parA2'), pg_temp.uid('stuA')), (pg_temp.uid('parB'), pg_temp.uid('stuB'));
insert into public.teacher_subjects (teacher_id, subject_id) values (pg_temp.uid('tM'), 1), (pg_temp.uid('tP'), 2), (pg_temp.uid('tS'), 1);
insert into public.tutor_students (tutor_id, student_id) values (pg_temp.uid('tutor'), pg_temp.uid('stuA')),
  (pg_temp.uid('tutor'), pg_temp.uid('stuC')), (pg_temp.uid('tutor2'), pg_temp.uid('stuB'));

insert into kv select 'h:' || o, b from unnest(tests.progress_history(pg_temp.uid('stuA'), 2, 1, 'gcse', array[12, 18]::numeric[])) with ordinality t(b, o);
insert into kv select 'p:' || o, b from unnest(tests.progress_history(pg_temp.uid('stuA'), 1, 2, 'a_level', array[20]::numeric[])) with ordinality t(b, o);
insert into kv select 'b:' || o, b from unnest(tests.progress_history(pg_temp.uid('stuB'), 1, 1, 'gcse', array[16]::numeric[])) with ordinality t(b, o);

select is(array[(select count(*)::text from public.notes),
    (select count(*)::text from public.results r where r.version > 0 and r.student_id = pg_temp.uid('stuA')),
    (select count(*)::text from public.results r where r.version > 0 and r.student_id = pg_temp.uid('stuB')),
    (select count(*)::text from public.results r where r.version > 0 and r.student_id = pg_temp.uid('stuC'))],
  array['0', '3', '1', '0'], 'fixtures: A has three published results, B one, C none, and there are no notes yet');

-- ---------------------------------------------------------------------------------------------
-- teacher_writes_on_own_subject_with_a_published_result
-- ---------------------------------------------------------------------------------------------
insert into res values ('w_tM', pg_temp.nw('tM', 'stuA', 1, 'gcse', null, E'  Good work on algebra.\n '));
insert into res values ('w_tM_bk', pg_temp.nw('tM', 'stuA', 1, 'gcse', pg_temp.k('h:2'), 'Well done on this paper'));
insert into res values ('w_tM_phys', pg_temp.nw('tM', 'stuA', 2, 'a_level', null, 'Not my subject'));
insert into res values ('w_tM_lvl', pg_temp.nw('tM', 'stuA', 1, 'a_level', null, 'No Maths a_level result'));
insert into res values ('w_tM_C', pg_temp.nw('tM', 'stuC', 1, 'gcse', null, 'C has no results'));
insert into res values ('w_tP_Bm', pg_temp.nw('tP', 'stuB', 1, 'gcse', null, 'Not a Physics teacher of Maths'));
insert into res values ('w_tP_Bp', pg_temp.nw('tP', 'stuB', 2, 'a_level', null, 'B has no published Physics result'));
insert into res values ('w_tN', pg_temp.nw('tN', 'stuA', 1, 'gcse', null, 'No subjects'));
insert into res values ('w_tS', pg_temp.nw('tS', 'stuA', 1, 'gcse', null, 'Suspended'));
insert into res values ('w_tP_A', pg_temp.nw('tP', 'stuA', 2, 'a_level', null, 'Mechanics is clear'));
insert into res values ('w_tM_B', pg_temp.nw('tM', 'stuB', 1, 'gcse', pg_temp.k('b:1'), 'Solid'));
select is(array(select pg_temp.code(pg_temp.r(n)) from unnest(array['w_tM', 'w_tM_bk', 'w_tM_phys', 'w_tM_lvl', 'w_tM_C', 'w_tP_Bm',
    'w_tP_Bp', 'w_tN', 'w_tS', 'w_tP_A', 'w_tM_B']) with ordinality t(n, o) order by o),
  array['ok', 'ok', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'ok', 'ok'],
  'teacher_writes_on_own_subject_with_a_published_result: a teacher of the subject, with a published result at that subject and level, and no one else');
select is(array[(select row(n.student_id, n.subject_id, n.level::text, n.booking_id, n.author_id, n.author_role::text, n.author_name, n.version,
        n.withdrawn_at, n.hidden_at)::text
      from public.notes n where n.id = pg_temp.nid('w_tM')),
    (select string_agg(v.body, '|' order by v.version) from public.note_versions v where v.note_id = pg_temp.nid('w_tM')),
    (select count(*)::text from public.audit_log a where a.action = 'note_written' and a.target_type = 'note' and a.target_id = pg_temp.nid('w_tM')
       and a.actor_id = pg_temp.uid('tM') and a.reason is null),
    (select a.id is not null from public.notes n left join public.audit_log a on a.target_id = n.id and a.action = 'note_written' where n.id = pg_temp.nid('w_tM_bk'))::text,
    (select booking_id::text from public.notes where id = pg_temp.nid('w_tM_bk'))],
  array[row(pg_temp.uid('stuA'), 1, 'gcse', null::uuid, pg_temp.uid('tM'), 'teacher', 'Mia Maths', 1, null::timestamptz, null::timestamptz)::text,
    'Good work on algebra.', '1', 'true', pg_temp.k('h:2')::text],
  'teacher_writes_on_own_subject_with_a_published_result: the note keeps its writer''s name and role, the trimmed text as version 1, and one audit row');

-- The gap in Task 7's review: tP teaches Physics, but B has no published Physics result, so tP can neither write about B nor see a note about B.
insert into res values ('w_t2_B', pg_temp.nw('tutor2', 'stuB', 2, 'a_level', null, 'Physics note on B'));
insert into res values ('tP_B', pg_temp.sp('tP', 'stuB'));
insert into res values ('tP_Bx', pg_temp.se('tP', pg_temp.k('b:1')));
select is(array[pg_temp.code(pg_temp.r('w_t2_B')), pg_temp.code(pg_temp.r('tP_B')), pg_temp.keys(pg_temp.r('tP_B')), pg_temp.code(pg_temp.r('tP_Bx')),
    pg_temp.keys(pg_temp.r('tP_Bx')), pg_temp.code(pg_temp.nw('tP', 'stuB', 2, 'a_level', null, 'Again')),
    pg_temp.code(pg_temp.sp('admin', 'stuB')), (pg_temp.sp('admin', 'stuB') #>> '{viewer,can_write_notes}'),
    pg_temp.bodies(pg_temp.sp('admin', 'stuB')), pg_temp.bodies(pg_temp.sp('tutor2', 'stuB')), (pg_temp.sp('tutor2', 'stuB') #>> '{viewer,can_write_notes}'),
    (pg_temp.sp('tM', 'stuB') #>> '{viewer,can_write_notes}'), pg_temp.bodies(pg_temp.sp('tM', 'stuB'))],
  array['ok', 'not_found', 'code,ok', 'not_found', 'code,ok', 'forbidden', 'ok', 'false', 'Physics note on B|Solid', 'Physics note on B|Solid', 'true',
    'true', 'Solid'],
  'teacher_writes_on_own_subject_with_a_published_result: a Physics teacher whose child has no published Physics result can neither write nor see a note, and is told nothing (no notes, no can_write_notes)');

-- ---------------------------------------------------------------------------------------------
-- tutor_writes_to_own_students_on_any_subject
-- ---------------------------------------------------------------------------------------------
insert into res values ('u_A_phys', pg_temp.nw('tutor', 'stuA', 2, 'a_level', pg_temp.k('p:1'), 'Tutor note on physics paper'));
insert into res values ('u_A_maths', pg_temp.nw('tutor', 'stuA', 1, 'gcse', pg_temp.k('h:1'), 'Tutor maths'));
insert into res values ('u_C', pg_temp.nw('tutor', 'stuC', 2, 'year_9', null, 'Fresh start'));
insert into res values ('u_B', pg_temp.nw('tutor', 'stuB', 1, 'gcse', null, 'Not their student'));
insert into res values ('u_bad_level', pg_temp.nw('tutor', 'stuA', 1, 'year_10', null, 'x'));
insert into res values ('u_bad_subject', pg_temp.nw('tutor', 'stuA', 9999, 'gcse', null, 'x'));
insert into res values ('u_null_student', pg_temp.as('tutor', format('select public.note_write(null, 1, %L, null, %L)', 'gcse', 'x')));
insert into res values ('u_not_a_student', pg_temp.as('tutor', format('select public.note_write(%L, 1, %L, null, %L)', pg_temp.uid('tM'), 'gcse', 'x')));
select is(array[pg_temp.code(pg_temp.r('u_A_phys')), pg_temp.code(pg_temp.r('u_A_maths')), pg_temp.code(pg_temp.r('u_C')), pg_temp.code(pg_temp.r('u_B')),
    pg_temp.code(pg_temp.r('u_bad_level')), pg_temp.code(pg_temp.r('u_bad_subject')), pg_temp.code(pg_temp.r('u_null_student')),
    pg_temp.code(pg_temp.r('u_not_a_student')),
    (select n.author_role::text || ',' || n.author_name from public.notes n where n.id = pg_temp.nid('u_C')),
    (select count(*)::text from public.notes where student_id = pg_temp.uid('stuB') and author_id = pg_temp.uid('tutor'))],
  array['ok', 'ok', 'ok', 'forbidden', 'invalid_input', 'invalid_input', 'invalid_input', 'forbidden', 'tutor,Tara Tutor', '0'],
  'tutor_writes_to_own_students_on_any_subject: a tutor writes to their own students on any subject and level, even with no result; not to others');

-- ---------------------------------------------------------------------------------------------
-- admins_correctors_students_parents_cannot_write
-- ---------------------------------------------------------------------------------------------
select is(array(select pg_temp.code(pg_temp.nw(w, 'stuA', 1, 'gcse', null, 'Hello')) from unnest(array['owner', 'admin', 'corrector', 'stuA', 'parA', 'parA2', 'tS'])
    with ordinality t(w, o) order by o),
  array['forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden'],
  'admins_correctors_students_parents_cannot_write: owner, admin, corrector, student, parents and a suspended teacher are all forbidden');
select is(array[(select count(*)::text from public.notes), (select count(*)::text from public.notes where student_id = pg_temp.uid('stuA'))],
  array['8', '5'], 'admins_correctors_students_parents_cannot_write: and none of those refusals left a note behind (eight notes in all, five of them on A)');
select is(array[has_function_privilege('anon', 'public.note_write(uuid, bigint, text, uuid, text)', 'execute')::text,
    has_function_privilege('anon', 'public.note_hide(uuid, text)', 'execute')::text,
    has_function_privilege('authenticated', 'public.note_write(uuid, bigint, text, uuid, text)', 'execute')::text,
    has_function_privilege('authenticated', 'public.note_edit(uuid, text)', 'execute')::text,
    has_function_privilege('authenticated', 'public.note_withdraw(uuid)', 'execute')::text,
    has_function_privilege('authenticated', 'public.note_hide(uuid, text)', 'execute')::text,
    has_function_privilege('authenticated', 'public.notes_json(uuid, uuid, text, boolean)', 'execute')::text,
    has_function_privilege('authenticated', 'public.note_may_write(uuid, bigint, public.exam_level)', 'execute')::text,
    has_function_privilege('service_role', 'public.notes_json(uuid, uuid, text, boolean)', 'execute')::text,
    has_function_privilege('service_role', 'public.note_body(text)', 'execute')::text,
    has_table_privilege('authenticated', 'public.notes', 'insert')::text, has_table_privilege('authenticated', 'public.note_versions', 'update')::text,
    has_table_privilege('service_role', 'public.notes', 'insert')::text, has_table_privilege('anon', 'public.notes', 'select')::text,
    (select relrowsecurity::text from pg_class where oid = 'public.notes'::regclass), (select relrowsecurity::text from pg_class where oid = 'public.note_versions'::regclass),
    (select count(*)::text from pg_policies where tablename in ('notes', 'note_versions') and cmd = 'SELECT')],
  array['false', 'false', 'true', 'true', 'true', 'true', 'false', 'false', 'false', 'false', 'false', 'false', 'false', 'false', 'true', 'true', '2'],
  'admins_correctors_students_parents_cannot_write: the write functions are for signed-in users only, the helpers for no one, the tables take no client writes and have row-level security');

-- ---------------------------------------------------------------------------------------------
-- note_on_a_result_must_match_its_subject_and_level
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.code(pg_temp.nw('tM', 'stuA', 1, 'gcse', pg_temp.k('p:1'), 'Wrong result')),
    pg_temp.code(pg_temp.nw('tM', 'stuA', 1, 'gcse', pg_temp.k('b:1'), 'Another child''s result')),
    pg_temp.code(pg_temp.nw('tutor', 'stuA', 1, 'a_level', pg_temp.k('h:1'), 'Wrong level')),
    pg_temp.code(pg_temp.nw('tutor', 'stuA', 2, 'a_level', pg_temp.k('h:1'), 'Wrong subject')),
    pg_temp.code(pg_temp.nw('tutor', 'stuA', 1, 'gcse', gen_random_uuid(), 'No such result')),
    pg_temp.code(pg_temp.nw('tM', 'stuA', 1, 'gcse', pg_temp.k('h:1'), 'Right result'))],
  array['invalid_input', 'invalid_input', 'invalid_input', 'invalid_input', 'invalid_input', 'ok'],
  'note_on_a_result_must_match_its_subject_and_level: a result of another subject, level or child, or none at all, is invalid_input');

-- ---------------------------------------------------------------------------------------------
-- body_is_1_to_1000_characters (written by the tutor to C, whose notes are read nowhere else)
-- ---------------------------------------------------------------------------------------------
create function pg_temp.tw(p_body text) returns jsonb language sql as $$ select pg_temp.nw('tutor', 'stuC', 1, 'gcse', null, p_body) $$;
insert into res values ('b_blank', pg_temp.tw('')), ('b_ws', pg_temp.tw(E' \t\r\n ')), ('b_null', pg_temp.tw(null)),
  ('b_1001', pg_temp.tw(repeat('a', 1001))), ('b_1001ws', pg_temp.tw(E' \r\n' || repeat('a', 1001) || E'\t ')),
  ('b_1000', pg_temp.tw(repeat('a', 1000))), ('b_1000ws', pg_temp.tw(E'\r\n \t' || repeat('b', 1000) || E' \t\r\n')),
  ('b_emoji', pg_temp.tw(repeat(chr(128512), 1000))), ('b_emoji1001', pg_temp.tw(repeat(chr(128512), 1001))),
  ('b_one', pg_temp.tw('a')), ('b_html', pg_temp.tw('<b>hi</b> & "q" <script>alert(1)</script>')),
  ('b_inner', pg_temp.tw(E'a  b\nc')), ('b_name', pg_temp.tw(E' Ł é '));
select is(array(select pg_temp.code(pg_temp.r(n)) from unnest(array['b_blank', 'b_ws', 'b_null', 'b_1001', 'b_1001ws', 'b_1000', 'b_1000ws', 'b_emoji',
    'b_emoji1001', 'b_one', 'b_html', 'b_inner', 'b_name']) with ordinality t(n, o) order by o),
  array['invalid_input', 'invalid_input', 'invalid_input', 'invalid_input', 'invalid_input', 'ok', 'ok', 'ok', 'invalid_input', 'ok', 'ok', 'ok', 'ok'],
  'body_is_1_to_1000_characters: blank after trimming, empty, null and 1,001 refused (also with spaces around); 1,000 and one character accepted; an emoji counts once');
select is(array[(select char_length(body)::text || ',' || (body ~ '^b+$')::text from public.note_versions where note_id = pg_temp.nid('b_1000ws')),
    (select char_length(body)::text || ',' || octet_length(body)::text from public.note_versions where note_id = pg_temp.nid('b_emoji')),
    (select body from public.note_versions where note_id = pg_temp.nid('b_html')),
    (select body from public.note_versions where note_id = pg_temp.nid('b_inner')),
    (select body from public.note_versions where note_id = pg_temp.nid('b_name')),
    (select count(*)::text from public.notes where student_id = pg_temp.uid('stuC'))],
  array['1000,true', '1000,4000', '<b>hi</b> & "q" <script>alert(1)</script>', E'a  b\nc', 'Ł é', '8'],
  'body_is_1_to_1000_characters: the text is stored trimmed at both ends and otherwise exactly as written (HTML, spaces, new lines, Ł); nothing refused was stored');

-- ---------------------------------------------------------------------------------------------
-- edit_keeps_every_version_and_family_sees_the_latest_marked_edited (the note is w_tM: A, Maths)
-- ---------------------------------------------------------------------------------------------
insert into res values ('fam_before', pg_temp.fp('parA', 'stuA'));
insert into res values ('e1', pg_temp.ne('tM', pg_temp.nid('w_tM'), E' Better: lovely algebra \n'));
insert into res values ('e2', pg_temp.ne('tM', pg_temp.nid('w_tM'), 'Final text'));
insert into res values ('e_blank', pg_temp.ne('tM', pg_temp.nid('w_tM'), '   '));
insert into res values ('e_long', pg_temp.ne('tM', pg_temp.nid('w_tM'), repeat('x', 1001)));
select is(array[pg_temp.code(pg_temp.r('e1')), pg_temp.code(pg_temp.r('e2')), pg_temp.code(pg_temp.r('e_blank')), pg_temp.code(pg_temp.r('e_long')),
    pg_temp.flag(pg_temp.r('fam_before'), 'Good work on algebra.', 'edited'), pg_temp.flag(pg_temp.fp('parA', 'stuA'), 'Final text', 'edited'),
    pg_temp.flag(pg_temp.fp('stuA', 'stuA'), 'Final text', 'edited'), (pg_temp.flag(pg_temp.fp('parA', 'stuA'), 'Good work on algebra.', 'edited') is null)::text,
    (select string_agg(v.version || ':' || v.body, '|' order by v.version) from public.note_versions v where v.note_id = pg_temp.nid('w_tM')),
    (select n.version::text from public.notes n where n.id = pg_temp.nid('w_tM')),
    (select count(*)::text from public.audit_log a where a.action = 'note_edited' and a.target_id = pg_temp.nid('w_tM') and a.actor_id = pg_temp.uid('tM') and a.reason is null)],
  array['ok', 'ok', 'invalid_input', 'invalid_input', 'false', 'true', 'true', 'true', '1:Good work on algebra.|2:Better: lovely algebra|3:Final text', '3', '2'],
  'edit_keeps_every_version_and_family_sees_the_latest_marked_edited: three versions kept, the latest shown to the student and the parent marked edited, refused edits change nothing, each edit audited');
select is(array[pg_temp.code(pg_temp.ne('tP', pg_temp.nid('w_tM'), 'Hijack')), pg_temp.code(pg_temp.ne('tutor', pg_temp.nid('w_tM'), 'Hijack')),
    pg_temp.code(pg_temp.ne('admin', pg_temp.nid('w_tM'), 'Hijack')), pg_temp.code(pg_temp.ne('owner', pg_temp.nid('w_tM'), 'Hijack')),
    pg_temp.code(pg_temp.ne('corrector', pg_temp.nid('w_tM'), 'Hijack')), pg_temp.code(pg_temp.ne('parA', pg_temp.nid('w_tM'), 'Hijack')),
    pg_temp.code(pg_temp.ne('tM', gen_random_uuid(), 'Missing')), pg_temp.code(pg_temp.nwd('tutor', pg_temp.nid('w_tM'))),
    pg_temp.code(pg_temp.nwd('admin', pg_temp.nid('w_tM'))), pg_temp.code(pg_temp.nwd('tM', gen_random_uuid())),
    (select n.version::text || ',' || (n.withdrawn_at is null)::text from public.notes n where n.id = pg_temp.nid('w_tM'))],
  array['not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', '3,true'],
  'edit_keeps_every_version_and_family_sees_the_latest_marked_edited: only the author edits or withdraws; anyone else, and a note that does not exist, is not_found');

-- Versions are append-only: nobody updates, deletes or truncates one.
select throws_ok($$update public.note_versions set body = 'changed' where note_id = pg_temp.nid('w_tM')$$, 'P0001', 'Note versions never change.',
  'edit_keeps_every_version_and_family_sees_the_latest_marked_edited: a version cannot be updated, even by the database owner');
select throws_ok($$delete from public.note_versions where note_id = pg_temp.nid('w_tM') and version = 1$$, 'P0001', 'Note versions never change.',
  'edit_keeps_every_version_and_family_sees_the_latest_marked_edited: nor deleted on its own');
select throws_ok($$truncate public.note_versions$$, 'P0001', 'Note versions never change.',
  'edit_keeps_every_version_and_family_sees_the_latest_marked_edited: nor truncated');
select is(array[pg_temp.sqlstate_of('admin', format('insert into public.notes (student_id, subject_id, level, author_role, author_name) values (%L, 1, %L, %L, %L)',
      pg_temp.uid('stuA'), 'gcse', 'teacher', 'x')),
    pg_temp.sqlstate_of('admin', 'update public.note_versions set body = ''x'''), pg_temp.sqlstate_of('tM', 'delete from public.notes'),
    pg_temp.sqlstate_of('tM', 'select count(*) from public.notes'), pg_temp.sqlstate_of('admin', 'select count(*) from public.notes')],
  array['42501', '42501', '42501', 'none', 'none'],
  'edit_keeps_every_version_and_family_sees_the_latest_marked_edited: no signed-in user writes a note or a version straight into the tables');
-- Removing a whole note takes its versions and its notice with it (the foreign keys stay honest).
select is(array[(select count(*)::text from public.note_versions where note_id = pg_temp.nid('b_one')),
    (select count(*)::text from public.script_notices where note_id = pg_temp.nid('b_one'))],
  array['1', '1'], 'edit_keeps_every_version_and_family_sees_the_latest_marked_edited: a note has its version and its notice (before it is removed)');
delete from public.notes where id = pg_temp.nid('b_one');
select is(array[(select count(*)::text from public.note_versions where note_id = pg_temp.nid('b_one')),
    (select count(*)::text from public.script_notices where note_id = pg_temp.nid('b_one'))],
  array['0', '0'], 'edit_keeps_every_version_and_family_sees_the_latest_marked_edited: removing a whole note removes its versions and notice');

-- ---------------------------------------------------------------------------------------------
-- withdrawn_and_hidden_notes_leave_family_views
-- ---------------------------------------------------------------------------------------------
insert into res values ('x_W', pg_temp.nw('tM', 'stuA', 1, 'gcse', null, 'To be withdrawn'));
insert into res values ('x_H', pg_temp.nw('tM', 'stuA', 1, 'gcse', null, 'To be hidden'));
insert into res values ('x_H2', pg_temp.nw('tutor', 'stuA', 1, 'gcse', null, 'Tutor note to be hidden by the owner'));
insert into res values ('seen_before', jsonb_build_object('par', pg_temp.fp('parA', 'stuA'), 'tM', pg_temp.sp('tM', 'stuA')));
insert into res values ('wd1', pg_temp.nwd('tM', pg_temp.nid('x_W')));
insert into res values ('wd2', pg_temp.nwd('tM', pg_temp.nid('x_W')));
insert into res values ('wd_edit', pg_temp.ne('tM', pg_temp.nid('x_W'), 'Too late'));
select is(array[(pg_temp.r('seen_before') -> 'par' -> 'notes' @> '[{"body": "To be withdrawn"}]')::text,
    pg_temp.code(pg_temp.r('wd1')), pg_temp.code(pg_temp.r('wd2')), pg_temp.code(pg_temp.r('wd_edit')),
    (pg_temp.bodies(pg_temp.fp('parA', 'stuA')) like '%To be withdrawn%')::text, (pg_temp.bodies(pg_temp.fp('stuA', 'stuA')) like '%To be withdrawn%')::text,
    (pg_temp.bodies(pg_temp.sp('tM', 'stuA')) like '%To be withdrawn%')::text, (pg_temp.bodies(pg_temp.sp('tutor', 'stuA')) like '%To be withdrawn%')::text,
    pg_temp.flag(pg_temp.sp('admin', 'stuA'), 'To be withdrawn', 'withdrawn'), pg_temp.flag(pg_temp.sp('admin', 'stuA'), 'To be hidden', 'withdrawn'),
    (select count(*)::text from public.audit_log a where a.action = 'note_withdrawn' and a.target_id = pg_temp.nid('x_W') and a.actor_id = pg_temp.uid('tM') and a.reason is null),
    (select (n.withdrawn_at is not null)::text from public.notes n where n.id = pg_temp.nid('x_W'))],
  array['true', 'ok', 'not_found', 'not_found', 'false', 'false', 'false', 'false', 'true', 'false', '1', 'true'],
  'withdrawn_and_hidden_notes_leave_family_views: a withdrawn note leaves the family, teacher and tutor views at once and is audited; an admin still sees it, marked withdrawn; it cannot be withdrawn or edited again');

insert into res values ('h_tM', pg_temp.nh('tM', pg_temp.nid('x_H'), 'Contains a mark'));
insert into res values ('h_tM_bad', pg_temp.nh('tM', pg_temp.nid('x_H'), 'x'));
insert into res values ('h_tutor', pg_temp.nh('tutor', pg_temp.nid('x_H'), 'Contains a mark'));
insert into res values ('h_parent', pg_temp.nh('parA', pg_temp.nid('x_H'), 'Contains a mark'));
insert into res values ('h_missing_t', pg_temp.nh('tM', gen_random_uuid(), 'Contains a mark'));
insert into res values ('h_short', pg_temp.nh('admin', pg_temp.nid('x_H'), 'ab'));
insert into res values ('h_null', pg_temp.nh('admin', pg_temp.nid('x_H'), null));
insert into res values ('h_blank', pg_temp.nh('admin', pg_temp.nid('x_H'), E'   \n '));
insert into res values ('h_long', pg_temp.nh('admin', pg_temp.nid('x_H'), repeat('r', 301)));
insert into res values ('h_missing', pg_temp.nh('admin', gen_random_uuid(), 'Contains a mark'));
select is(array(select pg_temp.code(pg_temp.r(n)) from unnest(array['h_tM', 'h_tM_bad', 'h_tutor', 'h_parent', 'h_missing_t', 'h_short', 'h_null', 'h_blank',
    'h_long', 'h_missing']) with ordinality t(n, o) order by o),
  array['forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'reason_required', 'reason_required', 'reason_required', 'reason_required', 'not_found'],
  'withdrawn_and_hidden_notes_leave_family_views: hiding is for owners and admins (the role is checked first), needs a reason of 3 to 300 characters, and a note that does not exist is not_found');
insert into res values ('h_admin', pg_temp.nh('admin', pg_temp.nid('x_H'), '  Contains a mark  '));
insert into res values ('h_again', pg_temp.nh('owner', pg_temp.nid('x_H'), 'Contains a mark'));
insert into res values ('h_owner', pg_temp.nh('owner', pg_temp.nid('x_H2'), 'Not for the family'));
insert into res values ('h_edit', pg_temp.ne('tM', pg_temp.nid('x_H'), 'Too late'));
insert into res values ('h_withdraw', pg_temp.nwd('tM', pg_temp.nid('x_H')));
select is(array[pg_temp.code(pg_temp.r('h_admin')), pg_temp.code(pg_temp.r('h_again')), pg_temp.code(pg_temp.r('h_owner')), pg_temp.code(pg_temp.r('h_edit')),
    pg_temp.code(pg_temp.r('h_withdraw')),
    ((pg_temp.bodies(pg_temp.fp('parA', 'stuA')) || '|' || pg_temp.bodies(pg_temp.fp('stuA', 'stuA')) || '|' || pg_temp.bodies(pg_temp.sp('tM', 'stuA'))
       || '|' || pg_temp.bodies(pg_temp.sp('tutor', 'stuA'))) ~ 'hidden')::text,
    pg_temp.flag(pg_temp.sp('admin', 'stuA'), 'To be hidden', 'hidden'), pg_temp.flag(pg_temp.sp('admin', 'stuA'), 'To be hidden', 'hidden_reason'),
    pg_temp.flag(pg_temp.sp('owner', 'stuA'), 'Tutor note to be hidden by the owner', 'hidden_reason'),
    (select string_agg(a.actor_id::text || ':' || coalesce(a.reason, '-'), '|' order by a.actor_id::text) from public.audit_log a
       where a.action = 'note_hidden' and a.target_type = 'note' and a.target_id = pg_temp.nid('x_H')),
    (select count(*)::text from public.audit_log a where a.action = 'note_hidden' and a.target_id = pg_temp.nid('x_H2') and a.reason = 'Not for the family'),
    (select (n.hidden_by = pg_temp.uid('admin'))::text || ',' || (n.hidden_at is not null)::text from public.notes n where n.id = pg_temp.nid('x_H'))],
  array['ok', 'conflict', 'ok', 'not_found', 'not_found', 'false', 'true', 'Contains a mark', 'Not for the family',
    pg_temp.uid('admin')::text || ':Contains a mark', '1', 'true,true'],
  'withdrawn_and_hidden_notes_leave_family_views: a hidden note leaves the family, teacher and tutor views, cannot be edited or withdrawn, is audited with its reason, and the admin still sees it with the reason');

-- ---------------------------------------------------------------------------------------------
-- one_notice_per_note_to_student_and_parents
-- ---------------------------------------------------------------------------------------------
select is(array[(select count(*)::text from public.script_notices where kind = 'note_written'), (select count(*)::text from public.notes),
    (select count(*)::text from public.script_notices where kind = 'note_written' and note_id = pg_temp.nid('w_tM')),
    (select count(*)::text from public.audit_log where action = 'note_edited')],
  array[(select count(*)::text from public.notes), (select count(*)::text from public.notes), '1', '2'],
  'one_notice_per_note_to_student_and_parents: one notice for each note, and the two edits of a note added none');
select is(array[(select string_agg(x ->> 'profile_id', ',' order by x ->> 'profile_id') from jsonb_array_elements(public.script_notice_recipients(
      (select n from public.script_notices n where n.note_id = pg_temp.nid('w_tM')))) x),
    (select string_agg(id::text, ',' order by id::text) from (select pg_temp.uid('stuA') id union all select pg_temp.uid('parA')) y),
    (select string_agg(x ->> 'profile_id', ',') from jsonb_array_elements(public.script_notice_recipients(
      (select n from public.script_notices n where n.note_id = pg_temp.nid('u_C')))) x),
    jsonb_array_length(public.script_notice_recipients((select n from public.script_notices n where n.note_id = pg_temp.nid('x_W'))))::text,
    jsonb_array_length(public.script_notice_recipients((select n from public.script_notices n where n.note_id = pg_temp.nid('x_H'))))::text],
  array[(select string_agg(id::text, ',' order by id::text) from (select pg_temp.uid('stuA') id union all select pg_temp.uid('parA')) y),
    (select string_agg(id::text, ',' order by id::text) from (select pg_temp.uid('stuA') id union all select pg_temp.uid('parA')) y),
    pg_temp.uid('stuC')::text, '0', '0'],
  'one_notice_per_note_to_student_and_parents: the notice goes to the student and the active linked parents (not a suspended one, not another family), and to no one for a note withdrawn or hidden since');
select is(array[(select jsonb_build_object('a', c -> 'author_name', 'r', c -> 'author_role', 's', c -> 'subject')::text
      from (select public.script_notice_content((select n from public.script_notices n where n.note_id = pg_temp.nid('w_tM'))) c) y),
    (select jsonb_build_object('a', c -> 'author_name', 'r', c -> 'author_role', 's', c -> 'subject')::text
      from (select public.script_notice_content((select n from public.script_notices n where n.note_id = pg_temp.nid('u_C'))) c) y),
    (select count(*)::text from public.script_notices n, lateral public.script_notice_content(n) c
      where n.kind = 'note_written' and (c::text ~* '(Good work|Better: lovely|Final text|Tutor maths|Mechanics|Fresh start|Solid|Well done)')),
    (select (c -> 'exam' = 'null'::jsonb)::text from (select public.script_notice_content((select n from public.script_notices n where n.note_id = pg_temp.nid('w_tM'))) c) y)],
  array['{"a": "Mia Maths", "r": "teacher", "s": "Maths"}'::text, jsonb_build_object('a', 'Tara Tutor', 'r', 'tutor', 's', (select name from public.subjects where id = 2))::text, '0', 'true'],
  'one_notice_per_note_to_student_and_parents: the notice names the writer, their role and the subject, and never the note''s text');
select throws_ok($$insert into public.script_notices (kind, note_id) values ('note_written', pg_temp.nid('w_tM'))$$, '23505', null,
  'one_notice_per_note_to_student_and_parents: a second notice for a note is refused');
select throws_ok($$insert into public.script_notices (kind) values ('note_written')$$, '23514', null,
  'one_notice_per_note_to_student_and_parents: a note notice with no note is refused');
-- The queue hands a note's notice out as a family notice, with its recipients and content, once.
insert into res values ('queue', public.script_notice_next(500));
select is(array[(select count(*)::text from jsonb_array_elements(pg_temp.r('queue')) x where x ->> 'kind' = 'note_written'),
    (select count(*)::text from public.script_notices where kind = 'note_written' and sent_at is not null),
    (select count(*)::text from public.script_notices where kind = 'note_written' and attempts = 1),
    (select count(*)::text from public.notes where withdrawn_at is not null or hidden_at is not null)],
  array[(select (count(*) - 3)::text from public.notes), '3', (select count(*)::text from public.notes), '3'],
  'one_notice_per_note_to_student_and_parents: the queue hands out a notice for each note still showing, and marks as sent without an email the three whose note is withdrawn or hidden');

-- ---------------------------------------------------------------------------------------------
-- teacher_sees_notes_on_own_subjects_only
-- A's live notes now: Maths: w_tM 'Final text' (tM), w_tM_bk 'Well done on this paper' (tM, on h:2), 'Tutor maths' (tutor, on h:1),
-- 'Right result' (tM, on h:1); Physics: 'Mechanics is clear' (tP), 'Tutor note on physics paper' (tutor, on p:1).
-- Withdrawn or hidden: 'To be withdrawn', 'To be hidden', 'Tutor note to be hidden by the owner'.
-- ---------------------------------------------------------------------------------------------
update public.notes set created_at = now() - interval '3 days' where id = pg_temp.nid('w_tM');
update public.notes set created_at = now() - interval '1 day' where id = pg_temp.nid('w_tM_bk');
update public.notes set created_at = now() - interval '2 days' where id = pg_temp.nid('u_A_maths');
insert into res values ('f_par', pg_temp.fp('parA', 'stuA')), ('f_stu', pg_temp.fp('stuA', 'stuA')), ('s_tM', pg_temp.sp('tM', 'stuA')),
  ('s_tP', pg_temp.sp('tP', 'stuA')), ('s_tutor', pg_temp.sp('tutor', 'stuA')), ('s_admin', pg_temp.sp('admin', 'stuA')), ('s_owner', pg_temp.sp('owner', 'stuA'));
select is(array[pg_temp.bodies(pg_temp.r('f_par')), (pg_temp.bodies(pg_temp.r('f_stu')) = pg_temp.bodies(pg_temp.r('f_par')))::text,
    pg_temp.bodies(pg_temp.r('s_tM')), pg_temp.bodies(pg_temp.r('s_tP')), pg_temp.bodies(pg_temp.r('s_tutor')),
    (jsonb_array_length(pg_temp.r('s_admin') -> 'notes'))::text, (jsonb_array_length(pg_temp.r('s_owner') -> 'notes'))::text,
    pg_temp.in_order(pg_temp.r('s_tM'))],
  array['Final text|Mechanics is clear|Right result|Tutor maths|Tutor note on physics paper|Well done on this paper', 'true',
    'Final text|Right result|Tutor maths|Well done on this paper', 'Mechanics is clear|Tutor note on physics paper',
    'Final text|Mechanics is clear|Right result|Tutor maths|Tutor note on physics paper|Well done on this paper', '9', '9',
    'Right result|Well done on this paper|Tutor maths|Final text'],
  'teacher_sees_notes_on_own_subjects_only: a family sees every live note, a teacher the live notes of their subjects, the tutor every live note, admins all (newest first)');
select is(array[pg_temp.flag(pg_temp.r('s_tM'), 'Final text', 'mine'), pg_temp.flag(pg_temp.r('s_tM'), 'Tutor maths', 'mine'),
    pg_temp.flag(pg_temp.r('s_tP'), 'Mechanics is clear', 'mine'), pg_temp.flag(pg_temp.r('s_tP'), 'Tutor note on physics paper', 'mine'),
    pg_temp.flag(pg_temp.r('s_tutor'), 'Tutor maths', 'mine'), pg_temp.flag(pg_temp.r('s_tutor'), 'Final text', 'mine'),
    pg_temp.flag(pg_temp.r('s_admin'), 'Final text', 'mine'),
    pg_temp.keys(pg_temp.r('f_par') -> 'notes' -> 0), pg_temp.keys(pg_temp.r('s_tM') -> 'notes' -> 0), pg_temp.keys(pg_temp.r('s_admin') -> 'notes' -> 0),
    pg_temp.keys(pg_temp.r('f_par')), pg_temp.keys(pg_temp.r('s_tM'))],
  array['true', 'false', 'true', 'false', 'true', 'false', 'false',
    'author_name,author_role,body,booking_id,created_at,edited,level,note_id,subject_id,updated_at',
    'author_name,author_role,body,booking_id,created_at,edited,level,mine,note_id,subject_id,updated_at',
    'author_name,author_role,body,booking_id,created_at,edited,hidden,hidden_reason,level,mine,note_id,subject_id,updated_at,withdrawn',
    'more,notes,ok,option_groups,points,series,student,topics', 'more,notes,ok,option_groups,points,series,student,topics,viewer'],
  'teacher_sees_notes_on_own_subjects_only: each staff note says whether it is theirs; a family note carries no flag and no hidden or withdrawn state; only an admin sees those');
select is(array[pg_temp.code(pg_temp.sp('tN', 'stuA')), pg_temp.code(pg_temp.sp('tutor2', 'stuA')), pg_temp.code(pg_temp.sp('corrector', 'stuA')),
    pg_temp.code(pg_temp.fp('parB', 'stuA')), pg_temp.code(pg_temp.fp('stuB', 'stuA')), pg_temp.code(pg_temp.fp('parA2', 'stuA')),
    (select count(*)::text from jsonb_array_elements(pg_temp.fp('parB', 'stuB') -> 'notes') e where e ->> 'author_name' = 'Tara Tutor'),
    pg_temp.bodies(pg_temp.fp('stuB', 'stuB'))],
  array['not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', '0', 'Physics note on B|Solid'],
  'teacher_sees_notes_on_own_subjects_only: no one outside the family and staff of a child reads their notes, and one child''s notes never appear on another''s');
select is(array[pg_temp.r('s_tM') -> 'viewer' ->> 'role' || ',' || (pg_temp.r('s_tM') -> 'viewer' ->> 'can_write_notes'),
    pg_temp.r('s_tP') -> 'viewer' ->> 'role' || ',' || (pg_temp.r('s_tP') -> 'viewer' ->> 'can_write_notes'),
    pg_temp.r('s_tutor') -> 'viewer' ->> 'role' || ',' || (pg_temp.r('s_tutor') -> 'viewer' ->> 'can_write_notes'),
    pg_temp.r('s_admin') -> 'viewer' ->> 'role' || ',' || (pg_temp.r('s_admin') -> 'viewer' ->> 'can_write_notes'),
    pg_temp.r('s_owner') -> 'viewer' ->> 'role' || ',' || (pg_temp.r('s_owner') -> 'viewer' ->> 'can_write_notes'),
    (pg_temp.sp('tutor', 'stuC') #>> '{viewer,can_write_notes}'), (pg_temp.bodies(pg_temp.sp('tutor', 'stuC')) like '%Fresh start%')::text,
    (select count(*)::text from jsonb_array_elements(pg_temp.r('s_tP') -> 'points') e where e ->> 'subject_id' <> '2')],
  array['teacher,true', 'teacher,true', 'tutor,true', 'admin,false', 'owner,false', 'true', 'true', '0'],
  'teacher_sees_notes_on_own_subjects_only: viewer.can_write_notes is true for a tutor of the child and for a teacher who sees a line, false for admins and owners');
insert into res values ('x_h2_M', pg_temp.se('tM', pg_temp.k('h:2'))), ('x_h2_par', pg_temp.fe('parA', pg_temp.k('h:2'))),
  ('x_p1_P', pg_temp.se('tP', pg_temp.k('p:1'))), ('x_p1_M', pg_temp.se('tM', pg_temp.k('p:1'))), ('x_p1_tutor', pg_temp.se('tutor', pg_temp.k('p:1'))),
  ('x_h2_admin', pg_temp.se('admin', pg_temp.k('h:2'))), ('x_p1_par', pg_temp.fe('parA', pg_temp.k('p:1'))), ('x_h1_par', pg_temp.fe('parA', pg_temp.k('h:1')));
select is(array[pg_temp.bodies(pg_temp.r('x_h2_M')), pg_temp.bodies(pg_temp.r('x_h2_par')), pg_temp.bodies(pg_temp.r('x_p1_P')),
    pg_temp.code(pg_temp.r('x_p1_M')), pg_temp.bodies(pg_temp.r('x_p1_tutor')), pg_temp.bodies(pg_temp.r('x_h1_par')),
    pg_temp.r('x_h2_M') -> 'viewer' ->> 'can_write_notes', pg_temp.r('x_p1_P') -> 'viewer' ->> 'can_write_notes',
    pg_temp.r('x_p1_tutor') -> 'viewer' ->> 'can_write_notes', pg_temp.r('x_h2_admin') -> 'viewer' ->> 'can_write_notes',
    pg_temp.keys(pg_temp.r('x_h2_par')), pg_temp.keys(pg_temp.r('x_h2_M')), pg_temp.code(pg_temp.r('x_p1_par')),
    pg_temp.flag(pg_temp.r('x_h2_M'), 'Well done on this paper', 'mine'), pg_temp.flag(pg_temp.r('x_h2_admin'), 'Well done on this paper', 'withdrawn')],
  array['Well done on this paper', 'Well done on this paper', 'Tutor note on physics paper', 'not_found', 'Tutor note on physics paper',
    'Right result|Tutor maths', 'true', 'true', 'true', 'false', 'notes,ok,option_groups,questions,topics', 'notes,ok,option_groups,questions,topics,viewer',
    'ok', 'true', 'false'],
  'teacher_sees_notes_on_own_subjects_only: a result page shows that result''s notes only, to the family and to staff who may see it, with the viewer block for staff');

-- ---------------------------------------------------------------------------------------------
-- withdrawn_and_hidden_notes_leave_family_views, continued: a note on a result goes when the result is withdrawn, and
-- comes back when it is published again. B's note 'Solid' is on b:1.
-- ---------------------------------------------------------------------------------------------
insert into res values ('wb_before', jsonb_build_object('par', pg_temp.fp('parB', 'stuB'), 'ex', pg_temp.fe('parB', pg_temp.k('b:1'))));
insert into res values ('wb_wdr', pg_temp.wdr(pg_temp.exam_of(pg_temp.k('b:1'))));
insert into res values ('wb_during', jsonb_build_object('par', pg_temp.fp('parB', 'stuB'), 'ex', pg_temp.fe('parB', pg_temp.k('b:1')),
  'tM', pg_temp.sp('tM', 'stuB'), 'tutor2', pg_temp.sp('tutor2', 'stuB'), 'admin', pg_temp.sp('admin', 'stuB'),
  'w_tM', pg_temp.nw('tM', 'stuB', 1, 'gcse', pg_temp.k('b:1'), 'After withdrawal'), 'w_t2', pg_temp.nw('tutor2', 'stuB', 1, 'gcse', pg_temp.k('b:1'), 'After withdrawal')));
insert into res values ('wb_prep', pg_temp.prep(pg_temp.exam_of(pg_temp.k('b:1'))));
insert into res values ('wb_pub', pg_temp.pub(pg_temp.exam_of(pg_temp.k('b:1'))));
select is(array[pg_temp.bodies(pg_temp.r('wb_before') -> 'par'), pg_temp.bodies(pg_temp.r('wb_before') -> 'ex'),
    pg_temp.code(pg_temp.r('wb_wdr')), pg_temp.bodies(pg_temp.r('wb_during') -> 'par'), pg_temp.bodies(pg_temp.r('wb_during') -> 'ex'),
    pg_temp.code(pg_temp.r('wb_during') -> 'tM'), pg_temp.bodies(pg_temp.r('wb_during') -> 'tutor2'), pg_temp.bodies(pg_temp.r('wb_during') -> 'admin'),
    pg_temp.code(pg_temp.r('wb_during') -> 'w_tM'), pg_temp.code(pg_temp.r('wb_during') -> 'w_t2'),
    pg_temp.code(pg_temp.r('wb_prep')), pg_temp.code(pg_temp.r('wb_pub')), pg_temp.bodies(pg_temp.fp('parB', 'stuB')), pg_temp.bodies(pg_temp.fe('parB', pg_temp.k('b:1')))],
  array['Physics note on B|Solid', 'Solid', 'ok', 'Physics note on B', '', 'not_found', 'Physics note on B', 'Physics note on B|Solid',
    'forbidden', 'invalid_input', 'ok', 'ok', 'Physics note on B|Solid', 'Solid'],
  'withdrawn_and_hidden_notes_leave_family_views: a note on a result leaves every view but the admin''s while the result is withdrawn and returns with it, and no note can be written on a withdrawn result');

-- ---------------------------------------------------------------------------------------------
-- edit_needs_the_right_to_write_still: an author who may no longer write on the note's child, subject and level cannot edit.
-- ---------------------------------------------------------------------------------------------
insert into res values ('r_before', jsonb_build_object('t', pg_temp.ne('tutor2', pg_temp.nid('w_t2_B'), 'Edited while linked'), 'm', pg_temp.ne('tM', pg_temp.nid('w_tM'), 'Edited while teaching')));
delete from public.tutor_students where tutor_id = pg_temp.uid('tutor2') and student_id = pg_temp.uid('stuB');
insert into res values ('r_tutor', jsonb_build_object('edit', pg_temp.ne('tutor2', pg_temp.nid('w_t2_B'), 'Edited after unlinking'),
  'withdraw', pg_temp.nwd('tutor2', pg_temp.nid('w_t2_B'))));
select is(array[pg_temp.code(pg_temp.r('r_before') -> 't'), pg_temp.code(pg_temp.r('r_tutor') -> 'edit'), pg_temp.code(pg_temp.r('r_tutor') -> 'withdraw'),
    (select string_agg(v.body, '|' order by v.version) from public.note_versions v where v.note_id = pg_temp.nid('w_t2_B')),
    (select (n.withdrawn_at is not null)::text from public.notes n where n.id = pg_temp.nid('w_t2_B'))],
  array['ok', 'not_found', 'ok', 'Physics note on B|Edited while linked', 'true'],
  'edit_needs_the_right_to_write_still: a tutor whose link to the child was removed cannot edit (no new version), but can still withdraw');
delete from public.teacher_subjects where teacher_id = pg_temp.uid('tM') and subject_id = 1;
insert into res values ('r_teacher', jsonb_build_object('edit', pg_temp.ne('tM', pg_temp.nid('w_tM'), 'Edited after leaving the subject')));
select is(array[pg_temp.code(pg_temp.r('r_before') -> 'm'), pg_temp.code(pg_temp.r('r_teacher') -> 'edit'),
    (select count(*)::text from public.note_versions v where v.note_id = pg_temp.nid('w_tM')),
    (select v.body from public.note_versions v where v.note_id = pg_temp.nid('w_tM') order by v.version desc limit 1)],
  array['ok', 'not_found', '4', 'Edited while teaching'],
  'edit_needs_the_right_to_write_still: a teacher who no longer teaches the subject cannot edit (no new version)');

select * from finish();
rollback;
