begin;
create extension if not exists pgtap with schema extensions;
select plan(51);
select tests.assert_no_owner();

-- ---------------------------------------------------------------------------------------------
-- Phase 4A, Task 8: re-mark requests and fees (remark_fee_set, remark_request, remark_cancel, remark_mark_paid,
-- remark_refuse, remark_refund_recorded, remarks_list, and the remark part of my_result).
-- Fixtures (tests.results_exam; the paper's maximum is 24; a candidate is kept as '<exam>:<n>' in the order the
-- fixture made them, each with a name of their own, 'Given<EXAM><nn>' 'Family<EXAM><nn>'):
--   a:    results_exam(6, 0): six at home, 24, 22, 20, 18, 16, 14; a:3 set absent before publication; published now,
--         with no re-mark fee at first. A = a:1 (student stuA; parent parA; a suspended parent parS is linked to A
--         too), B = a:2 (stuB; parent parB).
--   w:    results_exam(4, 0), the 14-day window, fee £10: prepared, then first published at 00:30 on 20 October 2026,
--         UK time (23:30 UTC on the 19th, summer time), so its window ends after the clocks go back; its first
--         publication is then moved, as postgres, to noon on 20 March 2027 (winter time), so the window of w:3 and w:4
--         ends after the clocks go forward.
--   bare: tests.marking_exam(), with no candidates and no results row (setting the fee makes one; the list's cap
--         fills it with requests made as postgres).
-- People: each candidate's student; parA, parB, a parent linked to nobody (parX), parS; a teacher, a corrector, an
-- admin, and a marker m1 ("Marker Onezq"), to whom a:1's request is given (as postgres, as Task 9 will give it).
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
create function pg_temp.codes(j jsonb) returns text[] language sql immutable as $$
  select array_agg(pg_temp.code(e) order by o) from jsonb_array_elements(j) with ordinality t(e, o) $$;
-- The candidates tests.results_exam made, as '<exam>:1', '<exam>:2', ... (their scripts' numbers give the order).
create function pg_temp.cands(p_exam text) returns void language sql as $$
  insert into kv select p_exam || ':' || row_number() over (order by s.number), s.booking_id
  from public.scripts s where s.exam_id = pg_temp.k(p_exam) $$;
create function pg_temp.stu(p text) returns uuid language sql stable as $$
  select b.student_id from public.bookings b where b.id = pg_temp.k(p) $$;
create function pg_temp.ver(p_exam text) returns int language sql stable as $$
  select coalesce((select x.version from public.exam_results x where x.exam_id = pg_temp.k(p_exam)), 0) $$;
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
create function pg_temp.pub(p_exam text, p_now timestamptz default null) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_publish(%L, %L, null, %L::timestamptz)', pg_temp.k(p_exam),
    pg_temp.ver(p_exam), p_now)) $$;
-- The fee (as the admin unless p_who says otherwise).
create function pg_temp.fee_id(p_exam uuid, p_fee int, p_reason text default null, p_who text default 'admin') returns jsonb
language sql as $$
  select pg_temp.as(p_who, format('select public.remark_fee_set(%L::uuid, %L::int, %L)', p_exam, p_fee, p_reason)) $$;
create function pg_temp.fee(p_exam text, p_fee int, p_reason text default null, p_who text default 'admin') returns jsonb
language sql as $$ select pg_temp.fee_id(pg_temp.k(p_exam), p_fee, p_reason, p_who) $$;
-- A family member asks for a re-mark of a candidate's script, at p_now.
create function pg_temp.ask_id(p_who text, p_booking uuid, p_reason text default null, p_now timestamptz default null) returns jsonb
language sql as $$
  select pg_temp.as(p_who, format('select public.remark_request(%L::uuid, %L, %L::timestamptz)', p_booking, p_reason, p_now)) $$;
create function pg_temp.ask(p_who text, p text, p_reason text default null, p_now timestamptz default null) returns jsonb
language sql as $$ select pg_temp.ask_id(p_who, pg_temp.k(p), p_reason, p_now) $$;
-- The candidate's request (read as postgres).
create function pg_temp.rq(p text) returns uuid language sql stable as $$
  select q.id from public.remark_requests q where q.booking_id = pg_temp.k(p) $$;
create function pg_temp.rrow(p text) returns public.remark_requests language sql stable as $$
  select q from public.remark_requests q where q.booking_id = pg_temp.k(p) $$;
create function pg_temp.cancel_id(p_who text, p_request uuid) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.remark_cancel(%L::uuid)', p_request)) $$;
create function pg_temp.cancel(p_who text, p text) returns jsonb language sql as $$ select pg_temp.cancel_id(p_who, pg_temp.rq(p)) $$;
-- An admin's step on a request (remark_mark_paid, remark_refuse or remark_refund_recorded) with its note.
create function pg_temp.step_id(p_fn text, p_request uuid, p_note text, p_who text default 'admin') returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.%I(%L::uuid, %L)', p_fn, p_request, p_note)) $$;
create function pg_temp.step(p_fn text, p text, p_note text, p_who text default 'admin') returns jsonb language sql as $$
  select pg_temp.step_id(p_fn, pg_temp.rq(p), p_note, p_who) $$;
create function pg_temp.one(p_who text, p text) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.my_result(%L::uuid)', pg_temp.k(p))) $$;
create function pg_temp.list(p_who text, p_exam uuid default null) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.remarks_list(%L::uuid)', p_exam)) $$;
-- Ruling R20: the London date of the exam's first publication is day 0; re-marks close at 00:00 UK time on day 15.
create function pg_temp.closes(p_exam text) returns timestamptz language sql stable as $$
  select ((((x.first_published_at at time zone 'Europe/London')::date) + 15)::timestamp at time zone 'Europe/London')
  from public.exam_results x where x.exam_id = pg_temp.k(p_exam) $$;
-- The audit rows of a target: '<action> <who> <reason>' in order (only p_action's when given).
create function pg_temp.audit(p_target uuid, p_action text default null) returns text[] language sql stable as $$
  select coalesce(array_agg(concat_ws(' ', a.action, coalesce((select c.name from c where c.id = a.actor_id), '-'),
           coalesce(a.reason, '-')) order by a.id), '{}')
  from public.audit_log a where a.target_id = p_target and (p_action is null or a.action = p_action) $$;
-- An answer's top-level keys; the same for a list of names.
create function pg_temp.keys(j jsonb) returns text language sql immutable as $$
  select array_to_string(array(select k from jsonb_object_keys(j) k order by 1), ',') $$;
create function pg_temp.keyset(p text[]) returns text language sql immutable as $$
  select array_to_string(array(select k from unnest(p) k order by 1), ',') $$;
-- Which of these strings a text holds.
create function pg_temp.found_in(p_text text, p_needles text[]) returns text[] language sql immutable as $$
  select coalesce(array_agg(n order by n), '{}') from unnest(p_needles) n where n is not null and position(n in p_text) > 0 $$;
-- The bookings a remarks_list answer lists, in its order.
create function pg_temp.listed(j jsonb) returns uuid[] language sql immutable as $$
  select coalesce(array_agg((e ->> 'booking_id')::uuid order by o), '{}') from jsonb_array_elements(j -> 'requests') with ordinality t(e, o) $$;
create function pg_temp.row_of(j jsonb, p_booking uuid) returns jsonb language sql immutable as $$
  select e from jsonb_array_elements(j -> 'requests') e where e ->> 'booking_id' = p_booking::text $$;

-- ---------------------------------------------------------------------------------------------
-- The fixtures.
-- ---------------------------------------------------------------------------------------------
insert into c values ('admin', tests.create_user('admin', 'active')), ('teacher', tests.create_user('teacher', 'active')),
  ('corrector', tests.create_user('corrector', 'active')), ('parA', tests.create_user('parent', 'active')),
  ('parB', tests.create_user('parent', 'active')), ('parX', tests.create_user('parent', 'active')),
  ('parS', tests.create_user('parent', 'suspended')), ('m1', tests.create_user('corrector', 'active'));
update public.profiles set first_name = 'Marker', last_name = 'Onezq' where id = pg_temp.uid('m1');

insert into kv values ('a', tests.results_exam(6, 0));
select pg_temp.cands('a');
insert into kv values ('w', tests.results_exam(4, 0));
select pg_temp.cands('w');
insert into kv values ('bare', tests.marking_exam());
update public.profiles p
set first_name = 'Given' || upper(split_part(x.name, ':', 1)) || lpad(split_part(x.name, ':', 2), 2, '0'),
    last_name = 'Family' || upper(split_part(x.name, ':', 1)) || lpad(split_part(x.name, ':', 2), 2, '0')
from kv x join public.bookings b on b.id = x.id
where x.name like '%:%' and p.id = b.student_id;
insert into c values ('stuA', pg_temp.stu('a:1')), ('stuB', pg_temp.stu('a:2')), ('stuA3', pg_temp.stu('a:3')),
  ('stuA4', pg_temp.stu('a:4')), ('stuA5', pg_temp.stu('a:5')), ('stuA6', pg_temp.stu('a:6')), ('stuW1', pg_temp.stu('w:1')),
  ('stuW2', pg_temp.stu('w:2')), ('stuW3', pg_temp.stu('w:3')), ('stuW4', pg_temp.stu('w:4'));
insert into public.parent_children (parent_id, student_id) values
  (pg_temp.uid('parA'), pg_temp.uid('stuA')), (pg_temp.uid('parB'), pg_temp.uid('stuB')), (pg_temp.uid('parS'), pg_temp.uid('stuA'));

-- a: prepared, a:3 absent, published now.
insert into res values ('prep_a', pg_temp.prep('a'));
insert into res values ('absent_a3', pg_temp.as('admin',
  format('select public.result_status_set(%L, ''absent'', ''Not at the exam'')', pg_temp.k('a:3'))));
insert into res values ('pub_a', pg_temp.pub('a'));
-- w: prepared; asked for before publication; published at 00:30 on 20 October 2026, UK time.
insert into res values ('prep_w', pg_temp.prep('w'));
insert into res values ('fee_w', pg_temp.fee('w', 1000));
insert into res values ('w1_unpublished', pg_temp.ask('stuW1', 'w:1'));
insert into res values ('pub_w', pg_temp.pub('w', '2026-10-19 23:30:00+00'));

select is(array[pg_temp.code(pg_temp.r('prep_a')), pg_temp.code(pg_temp.r('absent_a3')), pg_temp.code(pg_temp.r('pub_a')),
    pg_temp.code(pg_temp.r('prep_w')), pg_temp.code(pg_temp.r('fee_w')), pg_temp.code(pg_temp.r('pub_w')),
    (select x.state::text || ' ' || (x.first_published_at = '2026-10-19 23:30:00+00') from public.exam_results x where x.exam_id = pg_temp.k('w'))],
  array['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'published true'],
  'fixtures: a and w are published as the header says (w first at 23:30 UTC on 19 October 2026)');

-- ---------------------------------------------------------------------------------------------
-- request_within_14_days_uk_time: published at 00:30 on 20 October (UK summer time), the 14th day is 3 November (UK
-- winter time): 23:59 that day is accepted, 00:00 on 4 November is refused. Moved to noon on 20 March 2027 (winter
-- time), the 14th day is 3 April (summer time): 23:59 that day is accepted, 00:00 on 4 April is refused.
-- ---------------------------------------------------------------------------------------------
insert into res values ('w1', pg_temp.ask('stuW1', 'w:1', null, '2026-11-03 23:59:00 Europe/London'));
insert into res values ('w2', pg_temp.ask('stuW2', 'w:2', null, '2026-11-04 00:00:00 Europe/London'));
insert into res values ('one_w2', pg_temp.one('stuW2', 'w:2'));
update public.exam_results set first_published_at = '2027-03-20 12:00:00+00' where exam_id = pg_temp.k('w');
insert into res values ('w3', pg_temp.ask('stuW3', 'w:3', repeat('r', 500), '2027-04-03 23:59:00 Europe/London'));
insert into res values ('w4', pg_temp.ask('stuW4', 'w:4', null, '2027-04-04 00:00:00 Europe/London'));

select is(array[pg_temp.code(pg_temp.r('w1')), pg_temp.r('w1') ->> 'state', pg_temp.r('w1') ->> 'fee_pence',
    ((pg_temp.r('w1') ->> 'request_id')::uuid = pg_temp.rq('w:1'))::text,
    ((pg_temp.rrow('w:1')).requested_at = '2026-11-03 23:59:00 Europe/London'::timestamptz)::text],
  array['ok', 'requested', '1000', 'true', 'true'],
  'request_within_14_days_uk_time: published at 00:30 UK time on 20 October, a request at 23:59 on 3 November (after the clocks went back) is accepted');
select is(array[pg_temp.r('w2')::text, (pg_temp.rq('w:2') is null)::text],
  array[jsonb_build_object('ok', false, 'code', 'too_late', 'closes_at', '2026-11-04 00:00:00+00'::timestamptz)::text, 'true'],
  'request_within_14_days_uk_time: at 00:00 UK time on 4 November it is refused too_late, closing at the start of that day, and nothing is kept');
select is(array[pg_temp.code(pg_temp.r('w3')), pg_temp.r('w3') ->> 'state', char_length((pg_temp.rrow('w:3')).reason)::text],
  array['ok', 'requested', '500'],
  'request_within_14_days_uk_time: first published at noon on 20 March 2027, a request at 23:59 UK time on 3 April (after the clocks went forward) is accepted');
select is(array[pg_temp.r('w4')::text, (pg_temp.rq('w:4') is null)::text],
  array[jsonb_build_object('ok', false, 'code', 'too_late', 'closes_at', '2027-04-03 23:00:00+00'::timestamptz)::text, 'true'],
  'request_within_14_days_uk_time: at 00:00 UK time on 4 April (23:00 UTC on the 3rd) it is refused too_late');
select is(array[pg_temp.r('one_w2') #>> '{remark,closes_at}', coalesce(pg_temp.r('one_w2') #>> '{remark,state}', 'null'),
    pg_temp.r('one_w2') #>> '{remark,fee_pence}'],
  array[pg_temp.r('w2') ->> 'closes_at', 'null', '1000'],
  'request_within_14_days_uk_time: my_result gives the family the same closing time');

-- ---------------------------------------------------------------------------------------------
-- closed_until_a_fee_is_set_and_free_requests_are_paid_at_once: with no fee a request is refused remarks_closed and
-- my_result offers none; a fee of 0 makes the request paid at once; a null fee closes re-marks again; the fee is an
-- admin's, from £0 to £1,000, with an optional reason of 3 to 300 characters, audited; an exam with no results row gets
-- one.
-- ---------------------------------------------------------------------------------------------
insert into res values ('a1_closed', pg_temp.ask('stuA', 'a:1'));
insert into res values ('one_a1_closed', pg_temp.one('stuA', 'a:1'));
insert into res values ('fee_bad', jsonb_build_array(pg_temp.fee('a', -1), pg_temp.fee('a', 100001), pg_temp.fee('a', 500, 'ab'),
  pg_temp.fee('a', 500, null, 'teacher'), pg_temp.fee('a', 500, null, 'stuA'), pg_temp.fee_id(null, 500),
  pg_temp.fee_id(gen_random_uuid(), 500)));
insert into res values ('fee_a_after_bad', to_jsonb((select x.remark_fee_pence from public.exam_results x where x.exam_id = pg_temp.k('a'))));
insert into res values ('fee0', pg_temp.fee('a', 0));
insert into res values ('a5_free', pg_temp.ask('stuA5', 'a:5', 'Please look at question 3 again'));
insert into res values ('fee_null', pg_temp.fee('a', null, 'Closed for a moment'));
insert into res values ('a6_closed', pg_temp.ask('stuA6', 'a:6'));
insert into res values ('one_a6_closed', pg_temp.one('stuA6', 'a:6'));
insert into res values ('fee500', pg_temp.fee('a', 500, '  Fee agreed with the owner  '));
insert into res values ('fee_bare', pg_temp.fee('bare', 100000));

select is(array[pg_temp.r('a1_closed')::text, jsonb_typeof(pg_temp.r('one_a1_closed') -> 'remark'), (pg_temp.rq('a:1') is null)::text],
  array['{"ok": false, "code": "remarks_closed"}', 'null', 'true'],
  'closed_until_a_fee_is_set_and_free_requests_are_paid_at_once: with no fee set, a request is refused remarks_closed and my_result offers none');
select is(pg_temp.codes(pg_temp.r('fee_bad')) || array[coalesce(pg_temp.r('fee_a_after_bad')::text, 'null')],
  array['invalid_input', 'invalid_input', 'invalid_input', 'forbidden', 'forbidden', 'invalid_input', 'not_found', 'null'],
  'closed_until_a_fee_is_set_and_free_requests_are_paid_at_once: a fee below 0 or above 100,000 pence, a reason of 2 characters, a teacher, a student, no exam and an unknown exam are refused, and nothing is set');
select is(array[pg_temp.r('fee0')::text, pg_temp.code(pg_temp.r('a5_free')), pg_temp.r('a5_free') ->> 'state', pg_temp.r('a5_free') ->> 'fee_pence',
    ((pg_temp.rrow('a:5')).paid_at = (pg_temp.rrow('a:5')).requested_at)::text, coalesce((pg_temp.rrow('a:5')).paid_by::text, 'null'),
    (pg_temp.rrow('a:5')).state::text],
  array['{"ok": true, "fee_pence": 0}', 'ok', 'paid', '0', 'true', 'null', 'paid'],
  'closed_until_a_fee_is_set_and_free_requests_are_paid_at_once: with a fee of 0 a request is paid at once, when it was made');
select is(array[pg_temp.r('fee_null')::text, pg_temp.r('a6_closed')::text, jsonb_typeof(pg_temp.r('one_a6_closed') -> 'remark'),
    pg_temp.r('fee500')::text, (select x.remark_fee_pence from public.exam_results x where x.exam_id = pg_temp.k('a'))::text,
    (pg_temp.rrow('a:5')).fee_pence::text],
  array['{"ok": true, "fee_pence": null}', '{"ok": false, "code": "remarks_closed"}', 'null', '{"ok": true, "fee_pence": 500}', '500', '0'],
  'closed_until_a_fee_is_set_and_free_requests_are_paid_at_once: a null fee closes re-marks again; a fee of £5 opens them, and a request keeps the fee it was made with');
select is((select x.state::text || ' ' || x.remark_fee_pence from public.exam_results x where x.exam_id = pg_temp.k('bare')),
  'none 100000',
  'closed_until_a_fee_is_set_and_free_requests_are_paid_at_once: an exam with no results yet gets its row, with the fee and nothing prepared');
select is(pg_temp.audit(pg_temp.k('a'), 'remark_fee_set') || pg_temp.audit(pg_temp.k('w'), 'remark_fee_set')
    || pg_temp.audit(pg_temp.k('bare'), 'remark_fee_set'),
  array['remark_fee_set admin Re-mark fee £0.00 (was closed)', 'remark_fee_set admin Re-marks closed (was £0.00); Closed for a moment',
        'remark_fee_set admin Re-mark fee £5.00 (was closed); Fee agreed with the owner', 'remark_fee_set admin Re-mark fee £10.00 (was closed)',
        'remark_fee_set admin Re-mark fee £1,000.00 (was closed)'],
  'closed_until_a_fee_is_set_and_free_requests_are_paid_at_once: each fee set is audited remark_fee_set with the fee, the one before and the reason');

-- ---------------------------------------------------------------------------------------------
-- one_request_per_candidate: once B asked, B and B's parent are told already_requested; one row per booking.
-- ---------------------------------------------------------------------------------------------
insert into res values ('b1', pg_temp.ask('stuB', 'a:2', 'I think question 1 was marked harshly'));
insert into res values ('b2', pg_temp.ask('parB', 'a:2', 'Me too'));
insert into res values ('b3', pg_temp.ask('stuB', 'a:2'));
select is(array[pg_temp.code(pg_temp.r('b1')), pg_temp.r('b1') ->> 'state', pg_temp.r('b1') ->> 'fee_pence', pg_temp.r('b2')::text,
    pg_temp.r('b3')::text, (select count(*) from public.remark_requests q where q.booking_id = pg_temp.k('a:2'))::text,
    ((pg_temp.rrow('a:2')).requested_by = pg_temp.uid('stuB'))::text, (pg_temp.rrow('a:2')).reason],
  array['ok', 'requested', '500', '{"ok": false, "code": "already_requested"}', '{"ok": false, "code": "already_requested"}', '1', 'true',
        'I think question 1 was marked harshly'],
  'one_request_per_candidate: once B asked, B''s parent and B are told already_requested, and the one request keeps B''s reason');
select throws_ok(format('insert into public.remark_requests (booking_id, exam_id, result_id, requested_by, requested_at, fee_pence, state) '
    || 'values (%L, %L, %L, %L, now(), 500, ''requested'')', pg_temp.k('a:2'), pg_temp.k('a'),
    (select x.id from public.results x where x.booking_id = pg_temp.k('a:2')), pg_temp.uid('parB')),
  '23505', null, 'one_request_per_candidate: the table holds one request per booking');

-- ---------------------------------------------------------------------------------------------
-- only_present_candidates_and_only_their_family: an absent candidate is told not_present; nobody but the candidate and
-- their linked parents (active) gets anything, and every refusal is the one a booking that does not exist gets, before
-- publication too; a reason is 0 to 500 characters.
-- ---------------------------------------------------------------------------------------------
create temp table askers (n int primary key, who text not null);
grant select on askers to public;
insert into askers values (1, 'stuB'), (2, 'parB'), (3, 'parX'), (4, 'parS'), (5, 'teacher'), (6, 'corrector'), (7, 'admin'), (8, 'm1');
insert into res values ('a3', pg_temp.ask('stuA3', 'a:3'));
select is(array[pg_temp.r('a3')::text, (pg_temp.rq('a:3') is null)::text],
  array['{"ok": false, "code": "not_present"}', 'true'],
  'only_present_candidates_and_only_their_family: an absent candidate is told not_present');
select is((select array_agg(distinct x.t order by x.t) from (
             select pg_temp.ask(a.who, 'a:6')::text as t from askers a
             union all select pg_temp.ask('stuA', 'a:6')::text
             union all select pg_temp.ask('parA', 'a:2')::text
             union all select pg_temp.ask_id('stuA', gen_random_uuid())::text
             union all select pg_temp.ask_id('parA', null)::text
             union all select pg_temp.r('w1_unpublished')::text) x),
  array['{"ok": false, "code": "not_found"}'],
  'only_present_candidates_and_only_their_family: another family, a suspended parent, staff, an unknown or null booking and results not yet published are all told not_found, alike');
insert into res values ('a6_long', pg_temp.ask('stuA6', 'a:6', repeat('r', 501)));
select is(array[pg_temp.r('a6_long')::text, (pg_temp.rq('a:6') is null)::text],
  array['{"ok": false, "code": "invalid_input"}', 'true'],
  'only_present_candidates_and_only_their_family: a reason of 501 characters is refused (500 is taken, as w:3''s was)');

-- ---------------------------------------------------------------------------------------------
-- family_cancels_only_while_requested: A asks; anyone outside A's family is told not_found; A's parent cancels it;
-- asked again, the same request waits again; once paid, it cannot be cancelled, nor a free one, paid at once.
-- ---------------------------------------------------------------------------------------------
insert into res values ('a1_ask', pg_temp.ask('stuA', 'a:1', 'FAMILY-REASON-zq'));
insert into res values ('one_a1_requested', pg_temp.one('parA', 'a:1'));
select is((select array_agg(distinct x.t order by x.t) from (
             select pg_temp.cancel(a.who, 'a:1')::text as t from askers a
             union all select pg_temp.cancel_id('stuA', gen_random_uuid())::text
             union all select pg_temp.cancel_id('parA', null)::text) x)
    || array[(pg_temp.rrow('a:1')).state::text],
  array['{"ok": false, "code": "not_found"}', 'requested'],
  'family_cancels_only_while_requested: outside A''s family (a suspended parent and staff included) a cancel is not_found, as for an unknown request');
insert into res values ('a1_cancel', pg_temp.cancel('parA', 'a:1'));
insert into res values ('a1_cancel2', pg_temp.cancel('stuA', 'a:1'));
insert into res values ('one_a1_cancelled', pg_temp.one('stuA', 'a:1'));
select is(array[pg_temp.r('a1_cancel')::text, pg_temp.r('a1_cancel2')::text, (pg_temp.rrow('a:1')).state::text],
  array[jsonb_build_object('ok', true, 'request_id', pg_temp.rq('a:1'), 'state', 'cancelled', 'already', false)::text,
        jsonb_build_object('ok', true, 'request_id', pg_temp.rq('a:1'), 'state', 'cancelled', 'already', true)::text, 'cancelled'],
  'family_cancels_only_while_requested: A''s parent cancels the request A made; cancelling again says already');
select is(array[coalesce(pg_temp.r('one_a1_cancelled') #>> '{remark,state}', 'null'), pg_temp.r('one_a1_cancelled') #>> '{remark,can_request}',
    pg_temp.r('one_a1_cancelled') #>> '{remark,fee_pence}'],
  array['null', 'true', '500'],
  'family_cancels_only_while_requested: once cancelled, my_result offers a re-mark again, at the fee');
insert into res values ('a1_again', pg_temp.ask('parA', 'a:1', 'Asked again'));
select is(array[pg_temp.code(pg_temp.r('a1_again')), pg_temp.r('a1_again') ->> 'request_id', pg_temp.r('a1_again') ->> 'state',
    ((pg_temp.rrow('a:1')).requested_by = pg_temp.uid('parA'))::text, (pg_temp.rrow('a:1')).reason],
  array['ok', pg_temp.r('a1_ask') ->> 'request_id', 'requested', 'true', 'Asked again'],
  'family_cancels_only_while_requested: asked again by A''s parent, the same request waits again, with their reason');
insert into res values ('a1_paid', pg_temp.step('remark_mark_paid', 'a:1', 'PAID-NOTE-zq cash at the desk'));
insert into res values ('a1_cancel_paid', pg_temp.cancel('stuA', 'a:1'));
insert into res values ('a5_cancel', pg_temp.cancel('stuA5', 'a:5'));
select is(array[pg_temp.r('a1_cancel_paid')::text, pg_temp.r('a5_cancel')::text, (pg_temp.rrow('a:1')).state::text, (pg_temp.rrow('a:5')).state::text],
  array['{"ok": false, "code": "invalid_state"}', '{"ok": false, "code": "invalid_state"}', 'paid', 'paid'],
  'family_cancels_only_while_requested: a paid request, and a free one paid at once, cannot be cancelled');

-- ---------------------------------------------------------------------------------------------
-- admin_records_payment_refusal_and_refund_with_audit: an admin records the payment and refuses, each with a note of
-- 3 to 300 characters and an audit row; a refund is recorded only when one is due; nobody else may.
-- ---------------------------------------------------------------------------------------------
insert into res values ('f_bad', jsonb_build_array(
  pg_temp.step('remark_mark_paid', 'a:2', 'Paid by card', 'teacher'), pg_temp.step('remark_mark_paid', 'a:2', 'Paid by card', 'stuB'),
  pg_temp.step('remark_refuse', 'a:2', 'Refused', 'parB'), pg_temp.step('remark_refund_recorded', 'a:2', 'Refunded', 'corrector'),
  pg_temp.step_id('remark_mark_paid', null, 'Paid by card'), pg_temp.step('remark_mark_paid', 'a:2', 'ok'),
  pg_temp.step('remark_refuse', 'a:2', '   '), pg_temp.step('remark_refund_recorded', 'a:2', null),
  pg_temp.step_id('remark_mark_paid', gen_random_uuid(), 'Paid by card'), pg_temp.step('remark_refund_recorded', 'a:2', 'Nothing was paid')));
insert into res values ('a2_after_bad', to_jsonb((pg_temp.rrow('a:2')).state));
insert into res values ('a1_paid2', pg_temp.step('remark_mark_paid', 'a:1', 'Paid twice?'));
insert into res values ('a2_refuse', pg_temp.step('remark_refuse', 'a:2', 'REFUSE-REASON-zq not a whole script'));
insert into res values ('a2_refuse2', pg_temp.step('remark_refuse', 'a:2', 'Refused again'));
insert into res values ('a2_paid_after', pg_temp.step('remark_mark_paid', 'a:2', 'Paid late'));
insert into res values ('a2_ask_again', pg_temp.ask('parB', 'a:2'));
select is(pg_temp.codes(pg_temp.r('f_bad')) || array[pg_temp.r('a2_after_bad') #>> '{}'],
  array['forbidden', 'forbidden', 'forbidden', 'forbidden', 'invalid_input', 'reason_required', 'reason_required', 'reason_required',
        'not_found', 'invalid_state', 'requested'],
  'admin_records_payment_refusal_and_refund_with_audit: a teacher, a student, a parent and a corrector are refused; no request, a short or blank note, an unknown request and a refund nobody owes too');
select is(array[pg_temp.r('a1_paid')::text, pg_temp.r('a1_paid2')::text, (pg_temp.rrow('a:1')).state::text,
    ((pg_temp.rrow('a:1')).paid_by = pg_temp.uid('admin'))::text, (pg_temp.rrow('a:1')).paid_note, ((pg_temp.rrow('a:1')).paid_at is not null)::text],
  array['{"ok": true, "state": "paid", "already": false}', '{"ok": true, "state": "paid", "already": true}', 'paid', 'true',
        'PAID-NOTE-zq cash at the desk', 'true'],
  'admin_records_payment_refusal_and_refund_with_audit: the payment is recorded with who, when and the note; recording it again says already');
select is(array[pg_temp.r('a2_refuse')::text, pg_temp.r('a2_refuse2')::text, pg_temp.r('a2_paid_after')::text, (pg_temp.rrow('a:2')).state::text,
    ((pg_temp.rrow('a:2')).refused_by = pg_temp.uid('admin'))::text, (pg_temp.rrow('a:2')).refused_reason,
    ((pg_temp.rrow('a:2')).refused_at is not null)::text, (pg_temp.rrow('a:2')).refund_due::text],
  array['{"ok": true, "state": "refused", "already": false, "refund_due": false}', '{"ok": true, "state": "refused", "already": true, "refund_due": false}',
        '{"ok": false, "code": "invalid_state"}', 'refused', 'true', 'REFUSE-REASON-zq not a whole script', 'true', 'false'],
  'admin_records_payment_refusal_and_refund_with_audit: an unpaid request is refused with who, when and why, owing nothing; it cannot be paid after');
select is(pg_temp.r('a2_ask_again')::text, '{"ok": false, "code": "already_requested"}',
  'one_request_per_candidate: a refused request is not asked for again');
select is(pg_temp.audit(pg_temp.rq('a:1')) || pg_temp.audit(pg_temp.rq('a:2')),
  array['remark_requested stuA Fee £5.00', 'remark_cancelled parA -', 'remark_requested parA Fee £5.00',
        'remark_paid admin £5.00 paid: PAID-NOTE-zq cash at the desk',
        'remark_requested stuB Fee £5.00', 'remark_refused admin REFUSE-REASON-zq not a whole script'],
  'admin_records_payment_refusal_and_refund_with_audit: each request, cancel, payment and refusal has its audit row; nothing refused or done twice does');

-- ---------------------------------------------------------------------------------------------
-- refusing_a_paid_request_owes_the_fee_back: a paid request refused owes its fee back, and the refund is recorded once;
-- a free one refused owes nothing; a request given to a re-marker can no longer be refused, paid or cancelled.
-- ---------------------------------------------------------------------------------------------
insert into res values ('a4_ask', pg_temp.ask('stuA4', 'a:4', '   '));
insert into res values ('a4_paid', pg_temp.step('remark_mark_paid', 'a:4', 'Paid by bank transfer'));
insert into res values ('a4_refuse', pg_temp.step('remark_refuse', 'a:4', 'The script was re-checked another way'));
insert into res values ('a4_due', jsonb_build_array((pg_temp.rrow('a:4')).refund_due, (pg_temp.rrow('a:4')).refunded_at));
insert into res values ('a4_refund', pg_temp.step('remark_refund_recorded', 'a:4', 'REFUND-NOTE-zq sent back by transfer'));
insert into res values ('a4_refund2', pg_temp.step('remark_refund_recorded', 'a:4', 'Sent twice?'));
insert into res values ('a5_refuse', pg_temp.step('remark_refuse', 'a:5', 'No longer needed'));
select is(array[pg_temp.code(pg_temp.r('a4_ask')), coalesce((pg_temp.rrow('a:4')).reason, 'null'), pg_temp.r('a4_paid') ->> 'state',
    pg_temp.r('a4_refuse')::text, pg_temp.r('a4_due')::text],
  array['ok', 'null', 'paid', '{"ok": true, "state": "refused", "already": false, "refund_due": true}', '[true, null]'],
  'refusing_a_paid_request_owes_the_fee_back: refused once paid, the fee is due back (a blank reason was kept as none)');
select is(array[pg_temp.code(pg_temp.r('a4_refund')),
    ((pg_temp.r('a4_refund') ->> 'refunded_at')::timestamptz = (pg_temp.rrow('a:4')).refunded_at)::text, (pg_temp.r('a4_refund') ->> 'already'),
    ((pg_temp.rrow('a:4')).refunded_by = pg_temp.uid('admin'))::text, (pg_temp.rrow('a:4')).refund_note, (pg_temp.rrow('a:4')).refund_due::text,
    pg_temp.r('a4_refund2') ->> 'already', ((pg_temp.r('a4_refund2') ->> 'refunded_at')::timestamptz = (pg_temp.rrow('a:4')).refunded_at)::text],
  array['ok', 'true', 'false', 'true', 'REFUND-NOTE-zq sent back by transfer', 'true', 'true', 'true'],
  'refusing_a_paid_request_owes_the_fee_back: the refund is recorded with who, when and the note; recording it again says already');
select is(pg_temp.audit(pg_temp.rq('a:4')) || pg_temp.audit(pg_temp.rq('a:5')),
  array['remark_requested stuA4 Fee £5.00', 'remark_paid admin £5.00 paid: Paid by bank transfer',
        'remark_refused admin The script was re-checked another way; £5.00 to refund',
        'remark_refund_recorded admin £5.00 refunded: REFUND-NOTE-zq sent back by transfer',
        'remark_requested stuA5 Fee £0.00: paid at once', 'remark_refused admin No longer needed'],
  'refusing_a_paid_request_owes_the_fee_back: the refusal says the fee is due back, and the refund is audited');
select is(array[pg_temp.r('a5_refuse')::text, (pg_temp.rrow('a:5')).refund_due::text],
  array['{"ok": true, "state": "refused", "already": false, "refund_due": false}', 'false'],
  'refusing_a_paid_request_owes_the_fee_back: a free request, paid at once, owes nothing back when refused');
-- a:1 given to a re-marker, as Task 9 will.
update public.remark_requests set state = 'marking', marker_id = pg_temp.uid('m1'), assigned_at = now() where booking_id = pg_temp.k('a:1');
select is(pg_temp.codes(jsonb_build_array(pg_temp.step('remark_refuse', 'a:1', 'Too late to refuse'),
    pg_temp.step('remark_mark_paid', 'a:1', 'Paid again'), pg_temp.step('remark_refund_recorded', 'a:1', 'Refunded'), pg_temp.cancel('stuA', 'a:1')))
    || array[(pg_temp.rrow('a:1')).state::text],
  array['invalid_state', 'invalid_state', 'invalid_state', 'invalid_state', 'marking'],
  'refusing_a_paid_request_owes_the_fee_back: a request being re-marked cannot be refused, paid, refunded or cancelled');

-- ---------------------------------------------------------------------------------------------
-- my_result_shows_the_request_and_no_admin_note: my_result's remark is {state, fee_pence, can_request, closes_at,
-- requested_at, done_at, changed}, or null (no fee, not present); never the marker, a note, a reason or a total.
-- ---------------------------------------------------------------------------------------------
-- a:1 done, the mark lower, as Task 9 will leave it (the fee due back).
update public.remark_requests set state = 'done', done_at = now() + interval '1 day', total_before = 24, total_after = 22, changed = true,
  refund_due = true where booking_id = pg_temp.k('a:1');
insert into res values ('one_a1_done', pg_temp.one('stuA', 'a:1'));
insert into res values ('one_a1_done_par', pg_temp.one('parA', 'a:1'));
insert into res values ('one_a2', pg_temp.one('parB', 'a:2'));
insert into res values ('one_a4', pg_temp.one('stuA4', 'a:4'));
insert into res values ('one_a6', pg_temp.one('stuA6', 'a:6'));
insert into res values ('one_a3', pg_temp.one('stuA3', 'a:3'));
-- 20 days after its first publication: moved back as postgres, and put back after.
update public.exam_results set first_published_at = first_published_at - interval '20 days' where exam_id = pg_temp.k('a');
insert into res values ('closes_a_late', to_jsonb(pg_temp.closes('a')));
insert into res values ('one_a6_late', pg_temp.one('stuA6', 'a:6'));
insert into res values ('a6_late', pg_temp.ask('stuA6', 'a:6'));
update public.exam_results set first_published_at = first_published_at + interval '20 days' where exam_id = pg_temp.k('a');

select is(pg_temp.r('one_a1_requested') -> 'remark',
  jsonb_build_object('request_id', pg_temp.rq('a:1'), 'state', 'requested', 'fee_pence', 500, 'can_request', false, 'closes_at', pg_temp.closes('a'), 'requested_at', now(),
    'done_at', null, 'changed', null),
  'my_result_shows_the_request_and_no_admin_note: while it waits for payment: its state, its fee, when it was asked for and when re-marks close');
select is(array[(pg_temp.r('one_a1_done') -> 'remark')::text, (pg_temp.r('one_a1_done') = pg_temp.r('one_a1_done_par'))::text],
  array[jsonb_build_object('request_id', pg_temp.rq('a:1'), 'state', 'done', 'fee_pence', 500, 'can_request', false, 'closes_at', pg_temp.closes('a'), 'requested_at', now(),
    'done_at', now() + interval '1 day', 'changed', true)::text, 'true'],
  'my_result_shows_the_request_and_no_admin_note: once done, when and whether the mark changed, the same for A and A''s parent');
select is(array[pg_temp.r('one_a2') #>> '{remark,state}', pg_temp.r('one_a2') #>> '{remark,can_request}', pg_temp.r('one_a4') #>> '{remark,state}',
    pg_temp.r('one_a4') #>> '{remark,can_request}'],
  array['refused', 'false', 'refused', 'false'],
  'my_result_shows_the_request_and_no_admin_note: a refused request shows as refused, with no new one offered');
select is(array[(pg_temp.r('one_a6') -> 'remark')::text, jsonb_typeof(pg_temp.r('one_a3') -> 'remark')],
  array[jsonb_build_object('request_id', null, 'state', null, 'fee_pence', 500, 'can_request', true, 'closes_at', pg_temp.closes('a'), 'requested_at', null,
    'done_at', null, 'changed', null)::text, 'null'],
  'my_result_shows_the_request_and_no_admin_note: with no request, a present candidate is offered one at the fee; an absent one is offered none');
select is(array[pg_temp.r('one_a6_late') #>> '{remark,can_request}', (pg_temp.r('one_a6_late') #>> '{remark,closes_at}')::timestamptz::text,
    pg_temp.r('a6_late')::text],
  array['false', (pg_temp.r('closes_a_late') #>> '{}')::timestamptz::text,
        jsonb_build_object('ok', false, 'code', 'too_late', 'closes_at', pg_temp.r('closes_a_late') #>> '{}')::text],
  'my_result_shows_the_request_and_no_admin_note: 20 days after publication none is offered, with the time re-marks closed, as remark_request says');
select is(array[pg_temp.keys(pg_temp.r('one_a1_done')), pg_temp.keys(pg_temp.r('one_a1_done') -> 'remark'),
    pg_temp.keys(pg_temp.r('one_a6') -> 'remark'), pg_temp.keys(pg_temp.r('one_a2') -> 'remark')],
  array['booking_id,cohort,exam_code,exam_title,first_name,grade,index_number,max_total,ok,percentage,published_at,questions,rank,'
        || 'rank_cohort,remark,remarked,sitting,starts_at,state,status,subject,total,version',
        pg_temp.keyset(array['request_id', 'state', 'fee_pence', 'can_request', 'closes_at', 'requested_at', 'done_at', 'changed']),
        pg_temp.keyset(array['request_id', 'state', 'fee_pence', 'can_request', 'closes_at', 'requested_at', 'done_at', 'changed']),
        pg_temp.keyset(array['request_id', 'state', 'fee_pence', 'can_request', 'closes_at', 'requested_at', 'done_at', 'changed'])],
  'my_result_shows_the_request_and_no_admin_note: my_result has Task 6''s keys and remark, and remark exactly its eight');
select is(array[pg_temp.r('one_a1_requested') #>> '{remark,request_id}', pg_temp.r('one_a1_done_par') #>> '{remark,request_id}',
    jsonb_typeof(pg_temp.r('one_a6') #> '{remark,request_id}'), pg_temp.code(pg_temp.one('parB', 'a:1'))],
  array[pg_temp.rq('a:1')::text, pg_temp.rq('a:1')::text, 'null', 'not_found'],
  'my_result_gives_the_family_its_request_id: A and A''s parent see the request''s id, it is null with no request, and an outsider is told not_found');
select is(pg_temp.found_in(concat_ws(' ', pg_temp.r('one_a1_requested'), pg_temp.r('one_a1_cancelled'), pg_temp.r('one_a1_done'),
      pg_temp.r('one_a2'), pg_temp.r('one_a4'), pg_temp.r('a1_ask'), pg_temp.r('a1_again'), pg_temp.r('a1_cancel'), pg_temp.r('b1'),
      pg_temp.r('a4_ask'), pg_temp.r('a5_free'))::text,
    array['PAID-NOTE-zq', 'REFUSE-REASON-zq', 'REFUND-NOTE-zq', 'FAMILY-REASON-zq', 'Asked again', 'marked harshly', 'Onezq',
          pg_temp.uid('m1')::text, pg_temp.uid('admin')::text, pg_temp.uid('stuA')::text, pg_temp.uid('parA')::text, 'total_before',
          'total_after', 'refund']),
  '{}'::text[],
  'my_result_shows_the_request_and_no_admin_note: no note, reason, refund, marker, admin or asker reaches the family''s answers');

-- ---------------------------------------------------------------------------------------------
-- admins_only_for_the_list: remarks_list is the admins' (newest first, by exam if asked, capped at 2,000 with more);
-- nobody else may call it or read the table.
-- ---------------------------------------------------------------------------------------------
insert into res values ('list_bad', jsonb_build_array(pg_temp.list('teacher'), pg_temp.list('corrector'), pg_temp.list('stuA'),
  pg_temp.list('parA'), pg_temp.list('m1'), pg_temp.list('admin', gen_random_uuid())));
insert into res values ('list_all', pg_temp.list('admin'));
insert into res values ('list_w', pg_temp.list('admin', pg_temp.k('w')));
select is(pg_temp.codes(pg_temp.r('list_bad')),
  array['forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'not_found'],
  'admins_only_for_the_list: a teacher, a corrector, a student, a parent and a marker are refused; an unknown exam is not_found');
select is(array[pg_temp.listed(pg_temp.r('list_all'))::text, pg_temp.r('list_all') ->> 'more', pg_temp.listed(pg_temp.r('list_w'))::text],
  array[array(select q.booking_id from public.remark_requests q order by q.requested_at desc, q.id)::text, 'false',
        array[pg_temp.k('w:3'), pg_temp.k('w:1')]::text],
  'admins_only_for_the_list: every request, newest first (w:3''s, made for 3 April 2027, then a''s, then w:1''s); for w, its two');
select is(array[pg_temp.keys(pg_temp.row_of(pg_temp.r('list_all'), pg_temp.k('a:1'))), pg_temp.row_of(pg_temp.r('list_all'), pg_temp.k('a:1'))::text],
  array[pg_temp.keyset(array['id', 'exam_id', 'exam_title', 'booking_id', 'name', 'index_number', 'state', 'fee_pence', 'requested_at',
          'reason', 'paid_at', 'marker_name', 'done_at', 'total_before', 'total_after', 'changed', 'refund_due', 'refunded_at']),
        jsonb_build_object('id', pg_temp.rq('a:1'), 'exam_id', pg_temp.k('a'), 'exam_title', 'ZZ Marking exam Paper 1', 'booking_id', pg_temp.k('a:1'),
          'name', 'GivenA01 FamilyA01', 'index_number', (select d.index_number from public.student_details d where d.profile_id = pg_temp.uid('stuA')),
          'state', 'done', 'fee_pence', 500, 'requested_at', now(), 'reason', 'Asked again', 'paid_at', (pg_temp.rrow('a:1')).paid_at,
          'marker_name', 'Marker Onezq', 'done_at', now() + interval '1 day', 'total_before', 24.0, 'total_after', 22.0, 'changed', true,
          'refund_due', true, 'refunded_at', null)::text],
  'admins_only_for_the_list: a request as admins see it: the candidate, the family''s reason, the payment, the re-marker, the totals and the refund');
select is(array(select pg_temp.as(x.who, 'select to_jsonb((select count(*) from public.remark_requests))')::text
                from (values (1, 'stuA'), (2, 'parA'), (3, 'teacher'), (4, 'm1'), (5, 'admin')) x(o, who) order by x.o),
  array['0', '0', '0', '0', (select count(*) from public.remark_requests)::text],
  'admins_only_for_the_list: students, parents, teachers and markers read nothing from remark_requests; admins read it all');
-- 2,000 requests on bare (made as postgres), then one more.
insert into c values ('many', tests.create_user('student', 'active'));
create function pg_temp.many(p_n int) returns void language sql as $$
  with b as (
    insert into public.bookings (exam_id, student_id, booked_by, status, amount_pence, sitting)
    select pg_temp.k('bare'), pg_temp.uid('many'), pg_temp.uid('many'), 'cancelled', 0, 'home' from generate_series(1, p_n)
    returning id),
  r as (
    insert into public.results (exam_id, booking_id, student_id, sitting, status, max_total, version)
    select pg_temp.k('bare'), b.id, pg_temp.uid('many'), 'home', 'present', 24, 1 from b
    returning id, booking_id)
  insert into public.remark_requests (booking_id, exam_id, result_id, requested_by, requested_at, fee_pence, state)
  select r.booking_id, pg_temp.k('bare'), r.id, pg_temp.uid('many'), now() - interval '1 day', 500, 'requested' from r $$;
select pg_temp.many(2000);
insert into res values ('many2000', pg_temp.list('admin', pg_temp.k('bare')));
select pg_temp.many(1);
insert into res values ('many2001', pg_temp.list('admin', pg_temp.k('bare')));
insert into res values ('many_all', pg_temp.list('admin'));
select is(array[jsonb_array_length(pg_temp.r('many2000') -> 'requests'), (pg_temp.r('many2000') ->> 'more')::boolean::int,
    jsonb_array_length(pg_temp.r('many2001') -> 'requests'), (pg_temp.r('many2001') ->> 'more')::boolean::int,
    jsonb_array_length(pg_temp.r('many_all') -> 'requests'), (pg_temp.r('many_all') ->> 'more')::boolean::int],
  array[2000, 0, 2000, 1, 2000, 1],
  'admins_only_for_the_list: 2,000 are listed with more false; 2,001 give 2,000 and more true, for an exam and for all');

-- ---------------------------------------------------------------------------------------------
-- refused_when_results_withdrawn: withdrawn (and prepared again), the results are being checked: a request is refused
-- being_checked, none is offered, and A's request shows its state but not whether the mark changed.
-- ---------------------------------------------------------------------------------------------
insert into res values ('wd_a', pg_temp.as('admin', format('select public.results_withdraw(%L, %L)', pg_temp.k('a'), 'Checking question 2 again')));
insert into res values ('a6_wd', pg_temp.ask('stuA6', 'a:6'));
insert into res values ('one_a1_wd', pg_temp.one('stuA', 'a:1'));
insert into res values ('one_a6_wd', pg_temp.one('stuA6', 'a:6'));
insert into res values ('prep_a2', pg_temp.prep('a'));
insert into res values ('a1_prep', pg_temp.ask('parA', 'a:1'));
insert into res values ('a6_prep6', pg_temp.ask('stuA6', 'a:6'));
select is(array[pg_temp.code(pg_temp.r('wd_a')), pg_temp.r('a6_wd')::text, (pg_temp.rq('a:6') is null)::text, jsonb_typeof(pg_temp.r('one_a6_wd') -> 'remark'),
    pg_temp.code(pg_temp.r('prep_a2')), pg_temp.r('a6_prep6')::text, pg_temp.r('a1_prep')::text],
  array['ok', '{"ok": false, "code": "being_checked"}', 'true', 'null', 'ok', '{"ok": false, "code": "being_checked"}',
        '{"ok": false, "code": "being_checked"}'],
  'refused_when_results_withdrawn: withdrawn, then prepared again, a request is refused being_checked and none is offered');
select is(array[pg_temp.r('one_a1_wd') ->> 'state', coalesce(pg_temp.r('one_a1_wd') ->> 'total', 'null'), (pg_temp.r('one_a1_wd') -> 'remark')::text],
  array['being_checked', 'null', jsonb_build_object('request_id', pg_temp.rq('a:1'), 'state', 'done', 'fee_pence', 500, 'can_request', false, 'closes_at', pg_temp.closes('a'),
    'requested_at', now(), 'done_at', now() + interval '1 day', 'changed', null)::text],
  'refused_when_results_withdrawn: while being checked, A''s request shows its state but not whether the mark changed, and no total');

-- ---------------------------------------------------------------------------------------------
-- Privileges: the family and admin functions for signed-in users (each checks who asks), not anon; the internal
-- helpers for no client role; the table is the admins' to read and nobody's to write.
-- ---------------------------------------------------------------------------------------------
create temp table fns (n int primary key, sig text not null);
grant select on fns to public;
insert into fns values (1, 'public.remark_fee_set(uuid, integer, text)'), (2, 'public.remark_request(uuid, text, timestamptz)'),
  (3, 'public.remark_cancel(uuid)'), (4, 'public.remark_mark_paid(uuid, text)'), (5, 'public.remark_refuse(uuid, text)'),
  (6, 'public.remark_refund_recorded(uuid, text)'), (7, 'public.remarks_list(uuid)'), (8, 'public.my_result(uuid)');
select is(array(select has_function_privilege(r.rolname, f.sig, 'execute')::text from fns f cross join (values (1, 'anon'), (2, 'authenticated')) r(o, rolname)
                order by r.o, f.n),
  array['false', 'false', 'false', 'false', 'false', 'false', 'false', 'false', 'true', 'true', 'true', 'true', 'true', 'true', 'true', 'true'],
  'privileges: anon cannot call the re-mark functions or my_result; signed-in users can (each checks who asks)');
select is((select array_agg(p.proname::text || ' ' || r.rolname order by p.proname, r.rolname)
           from pg_proc p cross join (values ('anon'), ('authenticated'), ('service_role')) r(rolname)
           where p.pronamespace = 'public'::regnamespace and p.proname in ('remark_refusal', 'remark_closes_at', 'remark_pounds')
             and has_function_privilege(r.rolname, p.oid, 'execute')),
  null::text[],
  'privileges: the internal helpers (why a request is refused, when re-marks close, a fee in pounds) are callable by no client role');
select is((select array_agg(p.proname::text || ' ' || p.prosecdef || ' ' || array_to_string(p.proconfig, ';') order by p.proname)
           from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('remark_fee_set', 'remark_request', 'remark_cancel', 'remark_mark_paid', 'remark_refuse', 'remark_refund_recorded',
                               'remarks_list', 'my_result', 'remark_refusal', 'remark_closes_at', 'remark_pounds')),
  array['my_result true search_path=""', 'remark_cancel true search_path=""', 'remark_closes_at false search_path=""',
        'remark_fee_set true search_path=""', 'remark_mark_paid true search_path=""', 'remark_pounds false search_path=""',
        'remark_refund_recorded true search_path=""', 'remark_refusal true search_path=""', 'remark_refuse true search_path=""',
        'remark_request true search_path=""', 'remarks_list true search_path=""'],
  'privileges: the functions that read tables are security definer, and every one has an empty search path');
select is(array[(select c.relrowsecurity from pg_class c where c.oid = 'public.remark_requests'::regclass)::text,
    has_table_privilege('authenticated', 'public.remark_requests', 'select')::text, has_table_privilege('anon', 'public.remark_requests', 'select')::text,
    has_table_privilege('authenticated', 'public.remark_requests', 'insert, update, delete, truncate')::text,
    has_table_privilege('service_role', 'public.remark_requests', 'insert, update, delete, truncate')::text,
    (select array_agg(p.polname || ' ' || p.polcmd::text || ' ' || (pg_get_expr(p.polqual, p.polrelid) like '%is_staff_admin()%') order by p.polname)
     from pg_policy p where p.polrelid = 'public.remark_requests'::regclass)::text],
  array['true', 'true', 'false', 'false', 'false', array['remark_requests_select r true']::text],
  'privileges: remark_requests has row-level security, one select policy for admins, and no client role may write it');

select * from finish();
rollback;
