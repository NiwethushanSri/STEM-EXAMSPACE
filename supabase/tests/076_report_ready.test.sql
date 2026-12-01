begin;
create extension if not exists pgtap with schema extensions;
select plan(21);
select tests.assert_no_owner();

-- ---------------------------------------------------------------------------------------------
-- Phase 4B, Task 11: "Tell parents" (series_tell_parents_preview, series_tell_parents) and the report_ready notice.
-- Series S is finished; T is not. Every child is the first of five home candidates of their exam (the other four are new
-- students with no parents):
--   A  two exams in S, two active parents (parA, parA3) and a suspended one (parA2).     counts, once
--   B  one exam in S, one active parent.                                                  counts
--   I  one exam in S, a suspended student account, one active parent.                     counts (my_children does not look)
--   C  one exam in S, no linked parent.                                                   does not count
--   D  one exam in S, withdrawn again, an active parent.                                  does not count
--   F  one exam in S, prepared but not published, an active parent.                       does not count
--   H  one exam in S, only a suspended parent.                                            does not count
--   G  one exam in T (not finished), an active parent.                                    counts in T only
--   J  has nothing yet: an exam in S is published for them later, with an active parent.
-- ---------------------------------------------------------------------------------------------
create temp table c (name text primary key, id uuid not null);
grant select on c to public;
create temp table kv (name text primary key, id uuid);
grant all on kv to public;
create function pg_temp.uid(p text) returns uuid language sql stable as $$ select id from c where name = p $$;
create function pg_temp.k(p text) returns uuid language sql stable as $$ select id from kv where name = p $$;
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
-- A child's history: p_count published exams, all put in the series. The bookings are kept as b:<child>:<n>.
create function pg_temp.hist(p_child text, p_series text, p_count int default 1) returns void language plpgsql as $$
declare
  v_b uuid;
begin
  foreach v_b in array tests.progress_history(pg_temp.uid(p_child), p_count) loop
    update public.exams set series_id = pg_temp.k(p_series) where id = pg_temp.exam_of(v_b);
    insert into kv values ('b:' || p_child || ':' || (select count(*) + 1 from kv where name like 'b:' || p_child || ':%'), v_b);
  end loop;
end $$;
create function pg_temp.pv(p_who text, p_series uuid) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.series_tell_parents_preview(%L)', p_series)) $$;
create function pg_temp.tp(p_who text, p_series uuid, p_children int) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.series_tell_parents(%L, %L)', p_series, p_children)) $$;
create function pg_temp.pv_row(j jsonb) returns text language sql immutable as $$
  select (j ->> 'children') || ',' || (j ->> 'parents') || ',' || (j ->> 'already_told') $$;
create function pg_temp.sqlstate_of(p_sql text) returns text language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return sqlstate;
  end;
  return 'none';
end $$;
-- The children a series would tell now, by first name.
create function pg_temp.untold(p_series text) returns text language sql as $$
  select coalesce(string_agg(p.first_name, ',' order by p.first_name), 'none')
  from public.series_untold_children(pg_temp.k(p_series)) u join public.profiles p on p.id = u.student_id $$;
create function pg_temp.notice_of(p_child text, p_series text) returns public.script_notices language sql as $$
  select n from public.script_notices n where n.kind = 'report_ready' and n.student_id = pg_temp.uid(p_child) and n.series_id = pg_temp.k(p_series) $$;
create function pg_temp.recipients(p_child text, p_series text) returns text language sql as $$
  select coalesce(string_agg(r ->> 'first_name', ',' order by r ->> 'first_name'), 'none')
  from jsonb_array_elements(public.script_notice_recipients(pg_temp.notice_of(p_child, p_series))) r $$;
create function pg_temp.notices(p_series text) returns bigint language sql as $$
  select count(*) from public.script_notices n where n.kind = 'report_ready' and n.series_id = pg_temp.k(p_series) $$;
create function pg_temp.audits() returns text language sql as $$
  select coalesce(string_agg(a.reason, '|' order by a.id), 'none') from public.audit_log a
  where a.action = 'series_parents_told' and a.target_type = 'exam_series' and a.target_id = pg_temp.k('S') $$;

-- ---------------------------------------------------------------------------------------------
-- The fixtures.
-- ---------------------------------------------------------------------------------------------
insert into c values ('owner', tests.create_user('owner', 'active')), ('admin', tests.create_user('admin', 'active')),
  ('teacher', tests.create_user('teacher', 'active')), ('tutor', tests.create_user('tutor', 'active')),
  ('corrector', tests.create_user('corrector', 'active')),
  ('A', tests.create_user('student', 'active')), ('B', tests.create_user('student', 'active')),
  ('C', tests.create_user('student', 'active')), ('D', tests.create_user('student', 'active')),
  ('F', tests.create_user('student', 'active')), ('G', tests.create_user('student', 'active')),
  ('H', tests.create_user('student', 'active')), ('I', tests.create_user('student', 'suspended')),
  ('J', tests.create_user('student', 'active')),
  ('parA', tests.create_user('parent', 'active')), ('parA3', tests.create_user('parent', 'active')),
  ('parA2', tests.create_user('parent', 'suspended')), ('parB', tests.create_user('parent', 'active')),
  ('parD', tests.create_user('parent', 'active')), ('parF', tests.create_user('parent', 'active')),
  ('parG', tests.create_user('parent', 'active')), ('parH', tests.create_user('parent', 'suspended')),
  ('parI', tests.create_user('parent', 'active')), ('parJ', tests.create_user('parent', 'active'));
update public.profiles set first_name = x.n from (values ('A', 'Ava'), ('B', 'Bea'), ('C', 'Cleo'), ('D', 'Dina'), ('F', 'Fay'),
  ('G', 'Gus'), ('H', 'Hana'), ('I', 'Ida'), ('J', 'Jo'), ('parA', 'Pam'), ('parA3', 'Pat'), ('parA2', 'Pip'), ('parB', 'Pia'),
  ('parI', 'Pru'), ('parJ', 'Pax')) x(who, n) where id = pg_temp.uid(x.who);
insert into public.parent_children (parent_id, student_id) values
  (pg_temp.uid('parA'), pg_temp.uid('A')), (pg_temp.uid('parA3'), pg_temp.uid('A')), (pg_temp.uid('parA2'), pg_temp.uid('A')),
  (pg_temp.uid('parB'), pg_temp.uid('B')), (pg_temp.uid('parD'), pg_temp.uid('D')), (pg_temp.uid('parF'), pg_temp.uid('F')),
  (pg_temp.uid('parG'), pg_temp.uid('G')), (pg_temp.uid('parH'), pg_temp.uid('H')), (pg_temp.uid('parI'), pg_temp.uid('I')),
  (pg_temp.uid('parJ'), pg_temp.uid('J'));

with s as (insert into public.exam_series (name, finished_at) values ('Series S', now()) returning id)
  insert into kv select 'S', id from s;
with s as (insert into public.exam_series (name) values ('Series T') returning id)
  insert into kv select 'T', id from s;

select pg_temp.hist('A', 'S', 2);
select pg_temp.hist('B', 'S');
select pg_temp.hist('C', 'S');
select pg_temp.hist('D', 'S');
select pg_temp.hist('H', 'S');
select pg_temp.hist('I', 'S');
select pg_temp.hist('G', 'T');
-- D's result is withdrawn again.
select pg_temp.as('admin', format('select public.results_withdraw(%L, %L)', pg_temp.exam_of(pg_temp.k('b:D:1')), 'Checking a mark.'));
-- F's exam is prepared and never published.
do $$
declare
  v_exam uuid := tests.results_exam(5, 0, array[24, 22, 20, 18, 16]::numeric[], 1);
begin
  update public.exams set series_id = pg_temp.k('S') where id = v_exam;
  update public.bookings set student_id = pg_temp.uid('F')
  where id = (select s.booking_id from public.scripts s where s.exam_id = v_exam order by s.number limit 1);
  perform tests.as_user(pg_temp.uid('admin'));
  perform public.results_prepare(v_exam);
  perform tests.as_postgres();
end $$;

select is(array[(select count(*)::text from public.script_notices where kind = 'report_ready'),
    (select x.state::text from public.exam_results x where x.exam_id = pg_temp.exam_of(pg_temp.k('b:D:1'))),
    (select x.state::text from public.exam_results x join public.exams e on e.id = x.exam_id join public.bookings b on b.exam_id = e.id
       where b.student_id = pg_temp.uid('F'))],
  array['0', 'withdrawn', 'prepared'], 'fixtures: nothing told yet, D is withdrawn and F is prepared only');

-- ---------------------------------------------------------------------------------------------
-- admins_only
-- ---------------------------------------------------------------------------------------------
select is(array(select pg_temp.code(pg_temp.pv(w, pg_temp.k('S'))) || '/' || pg_temp.code(pg_temp.tp(w, pg_temp.k('S'), 3))
    from unnest(array['teacher', 'tutor', 'corrector', 'A', 'parA', 'parB']) with ordinality t(w, o) order by o),
  array['forbidden/forbidden', 'forbidden/forbidden', 'forbidden/forbidden', 'forbidden/forbidden', 'forbidden/forbidden',
    'forbidden/forbidden'],
  'admins_only: teachers, tutors, correctors, students and parents are forbidden, even with a good count');
select is(array[pg_temp.code(pg_temp.pv('admin', pg_temp.k('S'))), pg_temp.code(pg_temp.pv('owner', pg_temp.k('S'))),
    pg_temp.code(pg_temp.as('teacher', 'select public.series_tell_parents(null, null)')),
    pg_temp.code(pg_temp.as('A', format('select public.series_tell_parents(%L, -1)', gen_random_uuid()))),
    (select count(*)::text from public.script_notices where kind = 'report_ready')],
  array['ok', 'ok', 'forbidden', 'forbidden', '0'],
  'admins_only: an owner and an admin may look; forbidden comes before bad input and before not_found, and queues nothing');
select is(array[has_function_privilege('anon', 'public.series_tell_parents(uuid, int)', 'execute')::text,
    has_function_privilege('anon', 'public.series_tell_parents_preview(uuid)', 'execute')::text,
    has_function_privilege('authenticated', 'public.series_tell_parents(uuid, int)', 'execute')::text,
    has_function_privilege('authenticated', 'public.series_tell_parents_preview(uuid)', 'execute')::text,
    has_function_privilege('authenticated', 'public.series_untold_children(uuid)', 'execute')::text,
    has_function_privilege('service_role', 'public.series_untold_children(uuid)', 'execute')::text],
  array['false', 'false', 'true', 'true', 'false', 'false'],
  'admins_only: only signed-in users reach the two functions; the shared counting helper is for no client role');

-- ---------------------------------------------------------------------------------------------
-- preview_counts_children_with_published_results_and_a_parent
-- ---------------------------------------------------------------------------------------------
select is(pg_temp.untold('S'), 'Ava,Bea,Ida',
  'preview_counts_children_with_published_results_and_a_parent: Ava, Bea and Ida count; no parent (Cleo), a withdrawn result (Dina), an unpublished exam (Fay), only a suspended parent (Hana) and another series (Gus) do not');
select is(array[pg_temp.pv_row(pg_temp.pv('admin', pg_temp.k('S'))), pg_temp.pv_row(pg_temp.pv('admin', pg_temp.k('T'))),
    (pg_temp.pv('admin', pg_temp.k('S')) ->> 'ok')],
  array['3,4,0', '1,1,0', 'true'],
  'preview_counts_children_with_published_results_and_a_parent: Ava counts once for two exams; parents are the distinct active ones (parA, parA3, parB, parI)');
select is(array(select pg_temp.code(pg_temp.pv('admin', s)) from (values (null::uuid), (gen_random_uuid())) t(s)),
  array['invalid_input', 'not_found'], 'preview_counts_children_with_published_results_and_a_parent: no series is invalid_input and an unknown one is not_found');
select is(array[(pg_temp.as('parI', 'select public.my_children()') -> 'children' -> 0 ->> 'first_name'),
    (pg_temp.as('parA', 'select public.my_children()') -> 'children' -> 0 ->> 'first_name')],
  array['Ida', 'Ava'],
  'preview_counts_children_with_published_results_and_a_parent: a suspended student is listed by my_children for their parent, so is counted here; the status rule is the same');

-- ---------------------------------------------------------------------------------------------
-- refused_until_the_series_is_finished, and the order of answers
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.code(pg_temp.tp('admin', pg_temp.k('T'), 1)), pg_temp.code(pg_temp.tp('admin', pg_temp.k('T'), 99)),
    pg_temp.pv_row(pg_temp.pv('admin', pg_temp.k('T'))), pg_temp.notices('T')::text],
  array['not_finished', 'not_finished', '1,1,0', '0'],
  'refused_until_the_series_is_finished: an unfinished series answers not_finished, whatever the count, and queues nothing');
select is(array[pg_temp.code(pg_temp.tp('admin', null, 3)), pg_temp.code(pg_temp.tp('admin', pg_temp.k('S'), null)),
    pg_temp.code(pg_temp.tp('admin', pg_temp.k('S'), -1)), pg_temp.code(pg_temp.tp('admin', gen_random_uuid(), 3)),
    pg_temp.code(pg_temp.tp('admin', null, null)), pg_temp.code(pg_temp.tp('admin', pg_temp.k('T'), 99)),
    pg_temp.code(pg_temp.tp('admin', pg_temp.k('S'), 4))],
  array['invalid_input', 'invalid_input', 'invalid_input', 'not_found', 'invalid_input', 'not_finished', 'count_changed'],
  'refused_until_the_series_is_finished: invalid_input, then not_found, then not_finished, then count_changed');
-- ---------------------------------------------------------------------------------------------
-- count_must_match_the_preview
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.code(pg_temp.tp('admin', pg_temp.k('S'), 2)), pg_temp.code(pg_temp.tp('admin', pg_temp.k('S'), 4)),
    pg_temp.code(pg_temp.tp('admin', pg_temp.k('S'), 0)), pg_temp.notices('S')::text, pg_temp.audits()],
  array['count_changed', 'count_changed', 'count_changed', '0', 'none'],
  'count_must_match_the_preview: a count that is not the preview''s answers count_changed and queues nothing, with no audit row');

-- ---------------------------------------------------------------------------------------------
-- one_email_per_child_per_series
-- ---------------------------------------------------------------------------------------------
select is(array[(pg_temp.tp('admin', pg_temp.k('S'), 3) ->> 'queued'), pg_temp.notices('S')::text, pg_temp.pv_row(pg_temp.pv('admin', pg_temp.k('S'))),
    pg_temp.audits()],
  array['3', '3', '0,0,3', '3 children'],
  'one_email_per_child_per_series: three notices, one each for Ava, Bea and Ida; the preview then has no one new and three told; one audit row with the count');
select is(array[pg_temp.code(pg_temp.tp('admin', pg_temp.k('S'), 0)), (pg_temp.tp('owner', pg_temp.k('S'), 0) ->> 'queued'),
    pg_temp.notices('S')::text, pg_temp.audits()],
  array['ok', '0', '3', '3 children'],
  'one_email_per_child_per_series: pressing again with nothing new answers ok and queued 0, adds no notice and no audit row');
select is(array[pg_temp.sqlstate_of(format('insert into public.script_notices (kind, student_id, series_id) values (%L, %L, %L)',
      'report_ready', pg_temp.uid('A'), pg_temp.k('S'))),
    pg_temp.sqlstate_of(format('insert into public.script_notices (kind, student_id, series_id) values (%L, %L, null)',
      'report_ready', pg_temp.uid('A'))),
    pg_temp.sqlstate_of(format('insert into public.script_notices (kind, student_id, series_id) values (%L, null, %L)',
      'report_ready', pg_temp.k('S')))],
  array['23505', '23514', '23514'],
  'one_email_per_child_per_series: the database refuses a second notice for a child and series, and one with no child or no series');
select pg_temp.hist('J', 'S');
select is(array[pg_temp.pv_row(pg_temp.pv('admin', pg_temp.k('S'))), pg_temp.code(pg_temp.tp('admin', pg_temp.k('S'), 0)),
    (pg_temp.tp('admin', pg_temp.k('S'), 1) ->> 'queued'), pg_temp.notices('S')::text, pg_temp.audits(),
    pg_temp.pv_row(pg_temp.pv('admin', pg_temp.k('S')))],
  array['1,1,3', 'count_changed', '1', '4', '3 children|1 child', '0,0,4'],
  'one_email_per_child_per_series: a second press queues only the child published since (Jo), and the audit reason says "1 child"');
-- A child withdrawn and published again, or a result corrected, is told once: Dina's exam is published again.
select pg_temp.as('admin', format('select public.results_prepare(%L)', pg_temp.exam_of(pg_temp.k('b:D:1'))));
select pg_temp.as('admin', format('select public.results_publish(%L, (select x.version from public.exam_results x where x.exam_id = %L), null)',
  pg_temp.exam_of(pg_temp.k('b:D:1')), pg_temp.exam_of(pg_temp.k('b:D:1'))));
select is(array[pg_temp.pv_row(pg_temp.pv('admin', pg_temp.k('S'))), (pg_temp.tp('admin', pg_temp.k('S'), 1) ->> 'queued'),
    (pg_temp.tp('admin', pg_temp.k('S'), 0) ->> 'queued'), pg_temp.notices('S')::text],
  array['1,1,4', '1', '0', '5'],
  'one_email_per_child_per_series: Dina counts once her result is published again, and only then');

-- ---------------------------------------------------------------------------------------------
-- parents_only_not_the_student
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.recipients('A', 'S'), pg_temp.recipients('B', 'S'), pg_temp.recipients('I', 'S'), pg_temp.recipients('J', 'S')],
  array['Pam,Pat', 'Pia', 'Pru', 'Pax'],
  'parents_only_not_the_student: the active linked parents only; never the student, never the suspended parent');
update public.profiles set status = 'suspended' where id = pg_temp.uid('parI');
update public.profiles set status = 'suspended' where id = pg_temp.uid('parA');
select is(array[pg_temp.recipients('I', 'S'), pg_temp.recipients('A', 'S')], array['none', 'Pat'],
  'parents_only_not_the_student: a parent suspended since is not written to, and if none is active at send time nobody is');
update public.profiles set status = 'active' where id = pg_temp.uid('parA');
select is(array(select k from jsonb_object_keys(public.script_notice_content(pg_temp.notice_of('A', 'S'))) k order by k collate "C"),
  array['alert_kind', 'at', 'child_first_name', 'count', 'exam', 'exception_kind', 'page_count', 'pages', 'script_number', 'series_name',
    'submission_seq'],
  'parents_only_not_the_student: the content is the usual keys plus series_name and child_first_name: no mark, grade or result');
select is(array[public.script_notice_content(pg_temp.notice_of('A', 'S')) ->> 'series_name',
    public.script_notice_content(pg_temp.notice_of('A', 'S')) ->> 'child_first_name',
    public.script_notice_content(pg_temp.notice_of('A', 'S')) ->> 'exam'],
  array['Series S', 'Ava', null], 'parents_only_not_the_student: the content names the series and the child, and no exam');
select is(array[(select count(*)::text from public.script_notices n
      where n.kind = 'report_ready' and n.student_id is not null and n.series_id is not null and n.exam_id is null and n.booking_id is null
        and n.submission_id is null and n.note_id is null)],
  array['5'], 'parents_only_not_the_student: the notices are owned by a child and a series alone');

select * from finish();
rollback;
