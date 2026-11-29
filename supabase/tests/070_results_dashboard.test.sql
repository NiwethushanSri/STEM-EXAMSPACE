begin;
create extension if not exists pgtap with schema extensions;
select plan(17);
select tests.assert_no_owner();

-- ---------------------------------------------------------------------------------------------
-- Phase 4A, Task 11: results_dashboard, the results figures of the admin home. The database may already hold results
-- from other work, so every count is compared with the one taken before this file's fixtures ("d0"), and lists are
-- looked up by exam.
-- Fixtures (tests.results_exam; every exam is approved, with a results row only once prepared):
--   a: results_exam(1, 0): prepared; a failed publication recorded, then scheduled again and cancelled; recorded again,
--      then prepared again; recorded again, then published (the final review: the admin acting clears the failure).
--   b: results_exam(1, 0): prepared and scheduled for 3 days ahead.
--   c: results_exam(1, 0): published, then its publication moved back 20 days.
--   e: results_exam(1, 0): prepared and left.
--   r: results_exam(4, 0): published; four re-mark requests (requested, paid, marking, refused and owing a refund).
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
create function pg_temp.keys(j jsonb) returns text language sql immutable as $$
  select array_to_string(array(select k from jsonb_object_keys(j) k order by 1), ',') $$;
create function pg_temp.cands(p_exam text) returns void language sql as $$
  insert into kv select p_exam || ':' || row_number() over (order by s.number), s.booking_id
  from public.scripts s where s.exam_id = pg_temp.k(p_exam) $$;
create function pg_temp.ver(p_exam text) returns int language sql stable as $$
  select coalesce((select x.version from public.exam_results x where x.exam_id = pg_temp.k(p_exam)), 0) $$;
create function pg_temp.as(p_who text, p_sql text) returns jsonb language plpgsql as $$
declare
  v_r jsonb;
begin
  perform tests.as_user(pg_temp.uid(p_who));
  execute p_sql into v_r;
  perform tests.as_postgres();
  return v_r;
end $$;
-- The dashboard as the admin, kept as p_name.
create function pg_temp.dash(p_name text) returns void language sql as $$
  insert into res values (p_name, pg_temp.as('admin', 'select public.results_dashboard()')) $$;
-- A count of a dashboard, and the difference between two dashboards.
create function pg_temp.n(p_name text, p_key text) returns int language sql stable as $$
  select (pg_temp.r(p_name) ->> p_key)::int $$;
create function pg_temp.diff(p_new text, p_old text, p_key text) returns int language sql stable as $$
  select pg_temp.n(p_new, p_key) - pg_temp.n(p_old, p_key) $$;
-- The entry of a list of a dashboard for an exam, as jsonb (null when it is not listed).
create function pg_temp.entry(p_name text, p_key text, p_exam text) returns jsonb language sql stable as $$
  select e from jsonb_array_elements(pg_temp.r(p_name) -> p_key) e where e ->> 'exam_id' = pg_temp.k(p_exam)::text $$;
create function pg_temp.prep(p_exam text) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_prepare(%L)', pg_temp.k(p_exam))) $$;
create function pg_temp.bset(p_exam text) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.grade_boundaries_set(%L, %L::jsonb, %L)', pg_temp.k(p_exam),
    '[{"grade": "A", "min_mark": 20}]', 'Boundaries.')) $$;
create function pg_temp.pub(p_exam text, p_at timestamptz default null) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_publish(%L, %L, %L)', pg_temp.k(p_exam), pg_temp.ver(p_exam), p_at)) $$;
create function pg_temp.cancel(p_exam text) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_publish_cancel(%L)', pg_temp.k(p_exam))) $$;
-- A failed publication recorded on the exam's results, as the minute job records one (as postgres).
create function pg_temp.fail(p_exam text) returns void language sql as $$
  update public.exam_results set publish_failed_at = now() - interval '1 hour', publish_failed_reason = 'results_changed'
  where exam_id = pg_temp.k(p_exam) $$;
-- The exam's failure fields, as postgres ('null null' once cleared).
create function pg_temp.failure(p_exam text) returns text language sql stable as $$
  select concat_ws(' ', coalesce(x.publish_failed_at::text, 'null'), coalesce(x.publish_failed_reason, 'null'))
  from public.exam_results x where x.exam_id = pg_temp.k(p_exam) $$;
-- A re-mark request on a candidate's result, as postgres.
create function pg_temp.remark(p_cand text, p_state public.remark_state, p_marker uuid, p_refund boolean) returns void language sql as $$
  insert into public.remark_requests (booking_id, exam_id, result_id, requested_by, requested_at, fee_pence, state, marker_id, refund_due)
  select r.booking_id, r.exam_id, r.id, pg_temp.uid('admin'), now(), 500, p_state, p_marker, p_refund
  from public.results r where r.booking_id = pg_temp.k(p_cand) $$;

insert into c values ('admin', tests.create_user('admin', 'active')), ('teacher', tests.create_user('teacher', 'active')),
  ('parent', tests.create_user('parent', 'active')), ('marker', tests.create_user('teacher', 'active'));
select pg_temp.dash('d0');

insert into kv values ('a', tests.results_exam(1, 0));
insert into kv values ('b', tests.results_exam(1, 0));
insert into kv values ('c', tests.results_exam(1, 0));
insert into kv values ('e', tests.results_exam(1, 0));
insert into kv values ('r', tests.results_exam(4, 0));
select pg_temp.cands('r');
select pg_temp.dash('d1');

-- ---------------------------------------------------------------------------------------------
-- dashboard_counts_each_state
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.code(pg_temp.r('d1')), pg_temp.keys(pg_temp.r('d1')),
    jsonb_typeof(pg_temp.r('d1') -> 'scheduled'), jsonb_typeof(pg_temp.r('d1') -> 'failed')],
  array['ok', 'failed,ok,prepared,published_recent,refunds_due,remarks_marking,remarks_waiting,scheduled,to_prepare', 'array', 'array'],
  'dashboard_counts_each_state: the admin gets the nine keys, and the two lists are arrays');
select is(array[pg_temp.diff('d1', 'd0', 'to_prepare')::text, pg_temp.diff('d1', 'd0', 'prepared')::text,
    pg_temp.diff('d1', 'd0', 'published_recent')::text],
  array['5', '0', '0'],
  'dashboard_counts_each_state: five approved exams with no results row are exams to prepare');

insert into res values ('prep_a', pg_temp.prep('a')), ('prep_b', pg_temp.prep('b')), ('prep_c', pg_temp.prep('c')),
  ('prep_e', pg_temp.prep('e')), ('prep_r', pg_temp.prep('r'));
select pg_temp.dash('d2');
select is(array[(select string_agg(pg_temp.code(j), ',' order by name) from res where name like 'prep\_%'),
    pg_temp.diff('d2', 'd0', 'to_prepare')::text, pg_temp.diff('d2', 'd0', 'prepared')::text],
  array['ok,ok,ok,ok,ok', '0', '5'],
  'dashboard_counts_each_state: prepared results leave "to prepare" and count as prepared');

select pg_temp.bset(x) from unnest(array['b', 'c', 'r']) x;
insert into res values ('sched_b', pg_temp.pub('b', now() + interval '3 days')), ('pub_c', pg_temp.pub('c')), ('pub_r', pg_temp.pub('r'));
select pg_temp.dash('d3');
select is(array[pg_temp.code(pg_temp.r('sched_b')), pg_temp.r('sched_b') ->> 'state', pg_temp.code(pg_temp.r('pub_c')), pg_temp.code(pg_temp.r('pub_r')),
    pg_temp.diff('d3', 'd0', 'prepared')::text, pg_temp.diff('d3', 'd0', 'published_recent')::text,
    (jsonb_array_length(pg_temp.r('d3') -> 'scheduled') - jsonb_array_length(pg_temp.r('d0') -> 'scheduled'))::text],
  array['ok', 'scheduled', 'ok', 'ok', '2', '2', '1'],
  'dashboard_counts_each_state: scheduled and published exams leave "prepared"; two are published, one is scheduled');
select is(array[pg_temp.entry('d3', 'scheduled', 'b') ->> 'title', (pg_temp.entry('d3', 'scheduled', 'b') ->> 'publish_at')::timestamptz::text,
    (select x.publish_at::text from public.exam_results x where x.exam_id = pg_temp.k('b')),
    pg_temp.keys(pg_temp.entry('d3', 'scheduled', 'b')), coalesce(pg_temp.entry('d3', 'scheduled', 'a')::text, 'not listed')],
  array[(select title from public.exams where id = pg_temp.k('b')), (select x.publish_at::text from public.exam_results x where x.exam_id = pg_temp.k('b')),
    (select x.publish_at::text from public.exam_results x where x.exam_id = pg_temp.k('b')), 'exam_id,publish_at,title', 'not listed'],
  'dashboard_counts_each_state: a scheduled exam is listed with its title and the time it will publish');

update public.exam_results set published_at = now() - interval '20 days' where exam_id = pg_temp.k('c');
select pg_temp.dash('d4');
select is(array[pg_temp.diff('d4', 'd0', 'published_recent')::text],
  array['1'],
  'dashboard_counts_each_state: results published 20 days ago are no longer "published in the last 14 days"');
select is((pg_temp.as('admin', format('select public.results_dashboard(%L)', now() + interval '15 days')) ->> 'published_recent')::int,
  (select count(*)::int from public.exam_results x where x.state = 'published' and x.published_at > now() + interval '1 day'),
  'dashboard_counts_each_state: the 14 days are counted from the clock given (p_now)');

-- ---------------------------------------------------------------------------------------------
-- failed_publication_is_listed_until_the_admin_acts (the final review): an exam whose publication failed is listed until
-- its results are published, scheduled again or prepared again; each of those clears the failure.
-- ---------------------------------------------------------------------------------------------
select pg_temp.fail('a');
select pg_temp.dash('d5');
select is(array[(pg_temp.entry('d5', 'failed', 'a') ->> 'reason'), pg_temp.keys(pg_temp.entry('d5', 'failed', 'a')),
    (pg_temp.entry('d5', 'failed', 'a') ->> 'failed_at')::timestamptz::text,
    (select x.publish_failed_at::text from public.exam_results x where x.exam_id = pg_temp.k('a')),
    coalesce(pg_temp.entry('d5', 'failed', 'e')::text, 'not listed'), coalesce(pg_temp.entry('d5', 'failed', 'b')::text, 'not listed'),
    (jsonb_array_length(pg_temp.r('d5') -> 'failed') - jsonb_array_length(pg_temp.r('d0') -> 'failed'))::text],
  array['results_changed', 'exam_id,failed_at,reason,title', (select x.publish_failed_at::text from public.exam_results x where x.exam_id = pg_temp.k('a')),
    (select x.publish_failed_at::text from public.exam_results x where x.exam_id = pg_temp.k('a')), 'not listed', 'not listed', '1'],
  'failed_publication_is_listed_until_the_admin_acts: an exam whose publication failed is listed with when and why, and the others are not');
select is(pg_temp.diff('d5', 'd0', 'prepared'), 2,
  'failed_publication_is_listed_until_the_admin_acts: a failed exam is still a prepared exam');

insert into res values ('sched_a', pg_temp.pub('a', now() + interval '1 day'));
select pg_temp.dash('d5s');
insert into res values ('cancel_a', pg_temp.cancel('a'));
select pg_temp.dash('d5c');
select is(array[pg_temp.code(pg_temp.r('sched_a')), pg_temp.r('sched_a') ->> 'state', pg_temp.failure('a'),
    coalesce(pg_temp.entry('d5s', 'failed', 'a')::text, 'not listed'), (pg_temp.entry('d5s', 'scheduled', 'a') is not null)::text,
    pg_temp.code(pg_temp.r('cancel_a')), coalesce(pg_temp.entry('d5c', 'failed', 'a')::text, 'not listed'),
    (jsonb_array_length(pg_temp.r('d5c') -> 'failed') - jsonb_array_length(pg_temp.r('d0') -> 'failed'))::text],
  array['ok', 'scheduled', 'null null', 'not listed', 'true', 'ok', 'not listed', '0'],
  'failed_publication_is_listed_until_the_admin_acts: scheduled again, the failure is cleared and the exam leaves the list '
  || '(and stays off it once the new time is cancelled)');

select pg_temp.fail('a');
select pg_temp.dash('d5f');
insert into res values ('prep_a2', pg_temp.prep('a'));
select pg_temp.dash('d5p');
select is(array[pg_temp.entry('d5f', 'failed', 'a') ->> 'reason', pg_temp.code(pg_temp.r('prep_a2')), pg_temp.failure('a'),
    coalesce(pg_temp.entry('d5p', 'failed', 'a')::text, 'not listed'), pg_temp.diff('d5p', 'd0', 'prepared')::text],
  array['results_changed', 'ok', 'null null', 'not listed', '2'],
  'failed_publication_is_listed_until_the_admin_acts: prepared again, the failure is cleared and the exam leaves the list');

select pg_temp.fail('a');
insert into res values ('pub_a', pg_temp.pub('a'));
select pg_temp.dash('d6');
select is(array[pg_temp.code(pg_temp.r('pub_a')), coalesce(pg_temp.entry('d6', 'failed', 'a')::text, 'not listed'),
    (jsonb_array_length(pg_temp.r('d6') -> 'failed') - jsonb_array_length(pg_temp.r('d0') -> 'failed'))::text,
    pg_temp.diff('d6', 'd0', 'published_recent')::text],
  array['ok', 'not listed', '0', '2'],
  'failed_publication_is_listed_until_the_admin_acts: once the exam is published it is not listed any more');

-- ---------------------------------------------------------------------------------------------
-- remark_counts
-- ---------------------------------------------------------------------------------------------
select pg_temp.remark('r:1', 'requested', null, false);
select pg_temp.remark('r:2', 'paid', null, false);
select pg_temp.remark('r:3', 'marking', pg_temp.uid('marker'), false);
select pg_temp.remark('r:4', 'refused', null, true);
select pg_temp.dash('d7');
select is(array[pg_temp.diff('d7', 'd0', 'remarks_waiting')::text, pg_temp.diff('d7', 'd0', 'remarks_marking')::text,
    pg_temp.diff('d7', 'd0', 'refunds_due')::text],
  array['2', '1', '1'],
  'remark_counts: requested and paid requests wait, one with a marker is marking, a refused paid one owes its fee back');

update public.remark_requests set refunded_at = now() where booking_id = pg_temp.k('r:4');
update public.remark_requests set state = 'done', done_at = now(), total_before = 10, total_after = 12, changed = true
where booking_id = pg_temp.k('r:3');
update public.remark_requests set state = 'cancelled' where booking_id = pg_temp.k('r:1');
select pg_temp.dash('d8');
select is(array[pg_temp.diff('d8', 'd0', 'remarks_waiting')::text, pg_temp.diff('d8', 'd0', 'remarks_marking')::text,
    pg_temp.diff('d8', 'd0', 'refunds_due')::text],
  array['1', '0', '0'],
  'remark_counts: a done or cancelled request is not counted, and a refund that was made is not due');

-- ---------------------------------------------------------------------------------------------
-- admins_only
-- ---------------------------------------------------------------------------------------------
insert into res values ('teacher', pg_temp.as('teacher', 'select public.results_dashboard()')),
  ('parent', pg_temp.as('parent', 'select public.results_dashboard()'));
select is(array[pg_temp.code(pg_temp.r('teacher')), pg_temp.keys(pg_temp.r('teacher')), pg_temp.code(pg_temp.r('parent')),
    pg_temp.keys(pg_temp.r('parent'))],
  array['forbidden', 'code,ok', 'forbidden', 'code,ok'],
  'admins_only: a teacher and a parent are refused and given no figure');
select is(array[has_function_privilege('anon', 'public.results_dashboard(timestamptz)', 'execute')::text,
    has_function_privilege('authenticated', 'public.results_dashboard(timestamptz)', 'execute')::text],
  array['false', 'true'],
  'admins_only: the signed-out role cannot run it; signed-in roles can, and are refused unless admin');
set local role anon;
select throws_ok($$select public.results_dashboard()$$, '42501', null, 'admins_only: a signed-out caller gets a permission error');
reset role;

select * from finish();
rollback;
