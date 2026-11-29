begin;
create extension if not exists pgtap with schema extensions;
select plan(47);
select tests.assert_no_owner();

-- ---------------------------------------------------------------------------------------------
-- Phase 4A, Task 6: what families read (my_results, my_result, result_script_get, result_picture_paths).
-- Fixtures (tests.results_exam; the paper's maximum is 24; a candidate is kept as '<exam>:<n>' in the order the fixture
-- made them, home candidates first; every candidate gets a name of their own, 'Given<EXAM><nn>' 'Family<EXAM><nn>'):
--   a:  results_exam(5, 5): home 24, 22, 20, 18, 16 and centre 14, 12, 10, 8, 6; published. A = a:1 (home, 24, 1st of 5
--       at home), B = a:2. After publication A's piece gets a first and a second marking (each with a lead note and a
--       send-back note), a closed review with a reason (the second marking stands), annotations on both markings (one
--       deleted) and the second marking as its final marking. A's page 2 was turned (rotation 90) after the second
--       marker first drew on it: what they drew before the turn (rotation 0, a tick and a note) is still there,
--       undeleted (the final review's Important 1).
--   n:  results_exam(1, 0), never prepared.   pr: results_exam(1, 0), prepared.
--   sc: results_exam(1, 0), scheduled a day ahead, then published by the minute job.
--   w:  results_exam(5, 0), a day earlier than the others: published, withdrawn, prepared again, published again.
--   cx: results_exam(2, 0), cx:2's booking cancelled before preparing (status withdrawn), published.
--   sm: results_exam(4, 0): 4 present (no rank, no cohort figures).
--   mx: results_exam(4, 5): 4 at home (no rank there), 5 at a centre, 9 present (cohort figures).
-- People: students A and B; A's parent (also the parent of n:1, pr:1, sc:1, w:1 and cx:2), B's parent, a parent linked
-- to nobody, a suspended parent linked to A, a teacher, a corrector, an admin, two markers and the lead marker.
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
-- The candidates tests.results_exam made, as '<exam>:1', '<exam>:2', ... (their scripts' numbers give the order).
create function pg_temp.cands(p_exam text) returns void language sql as $$
  insert into kv select p_exam || ':' || row_number() over (order by s.number), s.booking_id
  from public.scripts s where s.exam_id = pg_temp.k(p_exam) $$;
create function pg_temp.stu(p text) returns uuid language sql stable as $$
  select b.student_id from public.bookings b where b.id = pg_temp.k(p) $$;
-- A candidate's script pages (current version, copy page order), their marking pictures, and their piece.
create function pg_temp.pages(p text) returns uuid[] language sql stable as $$
  select coalesce(array_agg(l.page_id order by l.copy_page), '{}') from public.scripts s
  join public.script_page_links l on l.script_id = s.id and l.version = s.version where s.booking_id = pg_temp.k(p) $$;
create function pg_temp.marking_paths(p text) returns text[] language sql stable as $$
  select coalesce(array_agg(sp.marking_path order by l.copy_page), '{}') from public.scripts s
  join public.script_page_links l on l.script_id = s.id and l.version = s.version
  join public.script_pages sp on sp.id = l.page_id where s.booking_id = pg_temp.k(p) $$;
create function pg_temp.unit(p text) returns uuid language sql stable as $$
  select u.id from public.marking_units u join public.scripts s on s.id = u.script_id
  where s.booking_id = pg_temp.k(p) and u.group_id is null $$;
create function pg_temp.st(p_exam text) returns text language sql stable as $$
  select coalesce((select x.state::text from public.exam_results x where x.exam_id = pg_temp.k(p_exam)), 'none') $$;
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
-- The admin's steps.
create function pg_temp.prep(p_exam text) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_prepare(%L)', pg_temp.k(p_exam))) $$;
create function pg_temp.pub(p_exam text, p_at timestamptz default null) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_publish(%L, %L, %L)', pg_temp.k(p_exam), pg_temp.ver(p_exam), p_at)) $$;
create function pg_temp.wdr(p_exam text, p_reason text) returns jsonb language sql as $$
  select pg_temp.as('admin', format('select public.results_withdraw(%L, %L)', pg_temp.k(p_exam), p_reason)) $$;
-- What a family is told.
create function pg_temp.mine(p_who text) returns jsonb language sql as $$ select pg_temp.as(p_who, 'select public.my_results()') $$;
create function pg_temp.one_id(p_who text, p_id uuid) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.my_result(%L::uuid)', p_id)) $$;
create function pg_temp.one(p_who text, p text) returns jsonb language sql as $$ select pg_temp.one_id(p_who, pg_temp.k(p)) $$;
create function pg_temp.scr_id(p_who text, p_id uuid) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.result_script_get(%L::uuid)', p_id)) $$;
create function pg_temp.scr(p_who text, p text) returns jsonb language sql as $$ select pg_temp.scr_id(p_who, pg_temp.k(p)) $$;
-- result_picture_paths as someone, as [{page_id, path}] in its order.
create function pg_temp.paths(p_who text, p text, p_pages uuid[]) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select coalesce(jsonb_agg(jsonb_build_object(''page_id'', x.page_id, ''path'', x.path) order by x.o), '
    || '''[]''::jsonb) from public.result_picture_paths(%L::uuid, %L::uuid[]) with ordinality x(page_id, path, o)', pg_temp.k(p), p_pages)) $$;
create function pg_temp.ids(j jsonb) returns uuid[] language sql immutable as $$
  select coalesce(array_agg((e ->> 'page_id')::uuid order by o), '{}') from jsonb_array_elements(j) with ordinality t(e, o) $$;
-- The bookings a my_results answer lists, in its order; its row for one booking.
create function pg_temp.listed(j jsonb) returns uuid[] language sql immutable as $$
  select coalesce(array_agg((e ->> 'booking_id')::uuid order by o), '{}') from jsonb_array_elements(j -> 'results') with ordinality t(e, o) $$;
create function pg_temp.row_of(j jsonb, p_booking uuid) returns jsonb language sql immutable as $$
  select e from jsonb_array_elements(j -> 'results') e where e ->> 'booking_id' = p_booking::text $$;
-- An answer's top-level keys; every key anywhere in it.
create function pg_temp.keys(j jsonb) returns text language sql immutable as $$
  select array_to_string(array(select k from jsonb_object_keys(j) k order by 1), ',') $$;
create function pg_temp.all_keys(j jsonb) returns text[] language sql immutable as $$
  with recursive t(v) as (
    select j
    union all
    select e.v from t cross join lateral (
      select x.value from jsonb_each(case when jsonb_typeof(t.v) = 'object' then t.v end) x
      union all
      select y.value from jsonb_array_elements(case when jsonb_typeof(t.v) = 'array' then t.v end) y) e(v)
  )
  select coalesce(array_agg(distinct k order by k), '{}')
  from t cross join lateral jsonb_object_keys(case when jsonb_typeof(t.v) = 'object' then t.v end) k $$;
-- Which of these strings a text holds.
create function pg_temp.found_in(p_text text, p_needles text[]) returns text[] language sql immutable as $$
  select coalesce(array_agg(n order by n), '{}') from unnest(p_needles) n where n is not null and position(n in p_text) > 0 $$;
-- Everything that names a candidate other than p: their booking ids, student ids, index numbers, first and last names.
create function pg_temp.others(p text) returns text[] language sql stable as $$
  select array_agg(s.v) from (
    select x.id::text as v from kv x where x.name like '%:%' and x.name <> p
    union all
    select b.student_id::text from kv x join public.bookings b on b.id = x.id where x.name like '%:%' and x.name <> p
    union all
    select d.index_number from kv x join public.bookings b on b.id = x.id
    join public.student_details d on d.profile_id = b.student_id where x.name like '%:%' and x.name <> p
    union all
    select pr.first_name from kv x join public.bookings b on b.id = x.id
    join public.profiles pr on pr.id = b.student_id where x.name like '%:%' and x.name <> p
    union all
    select pr.last_name from kv x join public.bookings b on b.id = x.id
    join public.profiles pr on pr.id = b.student_id where x.name like '%:%' and x.name <> p) s
  where s.v is not null $$;
create function pg_temp.index_of(p text) returns text language sql stable as $$
  select d.index_number from public.student_details d where d.profile_id = pg_temp.stu(p) $$;
create function pg_temp.first_of(p text) returns text language sql stable as $$
  select pr.first_name from public.profiles pr where pr.id = pg_temp.stu(p) $$;
-- A marking on a piece, as postgres (as a marker would have left it, submitted).
create function pg_temp.marking(p_name text, p_unit uuid, p_kind public.marking_kind, p_marker text, p_lead_note text, p_sent_back text)
returns void language plpgsql as $$
declare
  v uuid;
begin
  insert into public.markings (unit_id, kind, marker_id, status, rev, total, lead_note, sent_back_note, submitted_at)
  values (p_unit, p_kind, pg_temp.uid(p_marker), 'submitted', 4, 20, p_lead_note, p_sent_back, now()) returning id into v;
  insert into kv values (p_name, v);
end $$;
create function pg_temp.ann(p_marking text, p_page uuid, p_rotation int, p_kind text, p_x numeric, p_y numeric, p_points jsonb,
  p_text text, p_question uuid, p_deleted boolean default false) returns void language sql as $$
  insert into public.page_annotations (marking_id, page_id, page_rotation, kind, x, y, points, text, question_id, deleted_at)
  values (pg_temp.k(p_marking), p_page, p_rotation, p_kind, p_x, p_y, p_points, p_text, p_question, case when p_deleted then now() end) $$;
-- The x of each annotation of a result_script_get answer, in its order; the texts of its notes.
create function pg_temp.xs(j jsonb) returns numeric[] language sql immutable as $$
  select coalesce(array_agg((e ->> 'x')::numeric order by o), '{}') from jsonb_array_elements(j -> 'annotations') with ordinality t(e, o) $$;
create function pg_temp.texts(j jsonb) returns text[] language sql immutable as $$
  select coalesce(array_agg(e ->> 'text' order by o), '{}') from jsonb_array_elements(j -> 'annotations') with ordinality t(e, o)
  where e ->> 'kind' = 'text' $$;

-- ---------------------------------------------------------------------------------------------
-- The fixtures.
-- ---------------------------------------------------------------------------------------------
insert into c values ('admin', tests.create_user('admin', 'active')), ('teacher', tests.create_user('teacher', 'active')),
  ('corrector', tests.create_user('corrector', 'active')), ('parA', tests.create_user('parent', 'active')),
  ('parB', tests.create_user('parent', 'active')), ('parX', tests.create_user('parent', 'active')),
  ('parS', tests.create_user('parent', 'suspended')), ('m1', tests.create_user('corrector', 'active')),
  ('m2', tests.create_user('corrector', 'active')), ('lead', tests.marker(1, true));

insert into kv values ('a', tests.results_exam(5, 5));
select pg_temp.cands('a');
insert into kv values ('n', tests.results_exam(1, 0));
select pg_temp.cands('n');
insert into kv values ('pr', tests.results_exam(1, 0));
select pg_temp.cands('pr');
insert into kv values ('sc', tests.results_exam(1, 0));
select pg_temp.cands('sc');
insert into kv values ('w', tests.results_exam(5, 0));
select pg_temp.cands('w');
insert into kv values ('cx', tests.results_exam(2, 0));
select pg_temp.cands('cx');
insert into kv values ('sm', tests.results_exam(4, 0));
select pg_temp.cands('sm');
insert into kv values ('mx', tests.results_exam(4, 5));
select pg_temp.cands('mx');
update public.profiles p
set first_name = 'Given' || upper(split_part(x.name, ':', 1)) || lpad(split_part(x.name, ':', 2), 2, '0'),
    last_name = 'Family' || upper(split_part(x.name, ':', 1)) || lpad(split_part(x.name, ':', 2), 2, '0')
from kv x join public.bookings b on b.id = x.id
where x.name like '%:%' and p.id = b.student_id;

insert into c values ('stuA', pg_temp.stu('a:1')), ('stuB', pg_temp.stu('a:2')), ('stuN', pg_temp.stu('n:1')),
  ('stuPR', pg_temp.stu('pr:1')), ('stuSC', pg_temp.stu('sc:1')), ('stuW', pg_temp.stu('w:1')), ('stuCX', pg_temp.stu('cx:2')),
  ('stuSM', pg_temp.stu('sm:1')), ('stuMX1', pg_temp.stu('mx:1')), ('stuMX2', pg_temp.stu('mx:2')), ('stuMX5', pg_temp.stu('mx:5'));
insert into public.parent_children (parent_id, student_id) values
  (pg_temp.uid('parA'), pg_temp.uid('stuA')), (pg_temp.uid('parA'), pg_temp.uid('stuN')), (pg_temp.uid('parA'), pg_temp.uid('stuPR')),
  (pg_temp.uid('parA'), pg_temp.uid('stuSC')), (pg_temp.uid('parA'), pg_temp.uid('stuW')), (pg_temp.uid('parA'), pg_temp.uid('stuCX')),
  (pg_temp.uid('parB'), pg_temp.uid('stuB')), (pg_temp.uid('parS'), pg_temp.uid('stuA'));
-- w sat a day before the others (newest first puts it last); cx's booking is cancelled (its script is withdrawn).
update public.exams set starts_at = starts_at - interval '1 day', booking_deadline = booking_deadline - interval '1 day'
where id = pg_temp.k('w');
update public.bookings set status = 'cancelled' where id = pg_temp.k('cx:2');

-- a: prepared (what A's family is told then is checked below), then published.
insert into res values ('prep_a', pg_temp.prep('a'));
insert into res values ('pre_one_stu', pg_temp.one('stuA', 'a:1'));
insert into res values ('pre_one_par', pg_temp.one('parA', 'a:1'));
insert into res values ('pre_scr', pg_temp.scr('stuA', 'a:1'));
insert into res values ('pre_paths', pg_temp.paths('stuA', 'a:1', pg_temp.pages('a:1')));
insert into res values ('pre_mine', pg_temp.mine('parA'));
insert into res values ('pub_a', pg_temp.pub('a'));
insert into res values ('prep_pr', pg_temp.prep('pr'));
insert into res values ('prep_sc', pg_temp.prep('sc'));
insert into res values ('pub_sc', pg_temp.pub('sc', now() + interval '1 day'));
insert into res values ('prep_w', pg_temp.prep('w'));
insert into res values ('pub_w', pg_temp.pub('w'));
insert into res values ('prep_cx', pg_temp.prep('cx'));
insert into res values ('pub_cx', pg_temp.pub('cx'));
insert into res values ('prep_sm', pg_temp.prep('sm'));
insert into res values ('pub_sm', pg_temp.pub('sm'));
insert into res values ('prep_mx', pg_temp.prep('mx'));
insert into res values ('pub_mx', pg_temp.pub('mx'));

-- A's piece, after publication: two markings with their notes, a closed review, annotations; the second stands.
insert into kv values ('uA', pg_temp.unit('a:1'));
insert into kv select 'q1', q.id from public.exam_questions q where q.exam_id = pg_temp.k('a') and q.label = '1' and q.parent_id is null;
select pg_temp.marking('mA1', pg_temp.k('uA'), 'live', 'm1', 'LEAD-NOTE-FIRST-zq', 'SENT-BACK-FIRST-zq');
select pg_temp.marking('mA2', pg_temp.k('uA'), 'second', 'm2', 'LEAD-NOTE-SECOND-zq', 'SENT-BACK-SECOND-zq');
select pg_temp.ann('mA1', (pg_temp.pages('a:1'))[1], 0, 'cross', 0.11, 0.12, null, null, pg_temp.k('q1'));
select pg_temp.ann('mA1', (pg_temp.pages('a:1'))[2], 90, 'text', 0.13, 0.14, null, 'FIRST-LAYER-NOTE-zq', null);
select pg_temp.ann('mA2', (pg_temp.pages('a:1'))[1], 0, 'tick', 0.21, 0.22, null, null, pg_temp.k('q1'));
select pg_temp.ann('mA2', (pg_temp.pages('a:1'))[2], 90, 'text', 0.31, 0.32, null, 'Well set out', null);
select pg_temp.ann('mA2', (pg_temp.pages('a:1'))[3], 0, 'pen', 0.41, 0.42, '[[0.41, 0.42], [0.45, 0.46]]', null, null);
select pg_temp.ann('mA2', (pg_temp.pages('a:1'))[1], 0, 'text', 0.51, 0.52, null, 'DELETED-NOTE-zq', null, true);
-- Page 2 turned after the second marker first drew on it; their marks from before the turn are kept, not deleted.
update public.script_pages set rotation = 90 where id = (pg_temp.pages('a:1'))[2];
select pg_temp.ann('mA2', (pg_temp.pages('a:1'))[2], 0, 'tick', 0.33, 0.34, null, null, pg_temp.k('q1'));
select pg_temp.ann('mA2', (pg_temp.pages('a:1'))[2], 0, 'text', 0.35, 0.36, null, 'STALE-NOTE-zq', null);
update public.marking_units set final_marking_id = pg_temp.k('mA2') where id = pg_temp.k('uA');
insert into public.marking_reviews (exam_id, unit_id, kind, marking_id, second_marking_id, state, outcome, reason, opened_at, closed_by, closed_at)
values (pg_temp.k('a'), pg_temp.k('uA'), 'difference', pg_temp.k('mA1'), pg_temp.k('mA2'), 'closed', 'second_stands',
  'REVIEW-REASON-zq', now(), pg_temp.uid('lead'), now());
-- w:1's piece has its final marking too, so its script shows while published.
select pg_temp.marking('mW', pg_temp.unit('w:1'), 'live', 'm1', null, null);
select pg_temp.ann('mW', (pg_temp.pages('w:1'))[1], 0, 'tick', 0.71, 0.72, null, null, null);
update public.marking_units set final_marking_id = pg_temp.k('mW') where id = pg_temp.unit('w:1');

select is(array[pg_temp.code(pg_temp.r('prep_a')), pg_temp.code(pg_temp.r('pub_a')), pg_temp.code(pg_temp.r('prep_pr')),
    pg_temp.code(pg_temp.r('prep_sc')), pg_temp.code(pg_temp.r('pub_sc')), pg_temp.code(pg_temp.r('prep_w')),
    pg_temp.code(pg_temp.r('pub_w')), pg_temp.code(pg_temp.r('prep_cx')), pg_temp.code(pg_temp.r('pub_cx')),
    pg_temp.code(pg_temp.r('prep_sm')), pg_temp.code(pg_temp.r('pub_sm')), pg_temp.code(pg_temp.r('prep_mx')),
    pg_temp.code(pg_temp.r('pub_mx')), pg_temp.st('a'), pg_temp.st('n'), pg_temp.st('pr'), pg_temp.st('sc'), pg_temp.st('w'),
    pg_temp.st('cx'), (select s.state::text from public.scripts s where s.booking_id = pg_temp.k('cx:2'))],
  array['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'published', 'none', 'prepared', 'scheduled',
        'published', 'published', 'withdrawn'],
  'fixtures: the exams are prepared and published (or not) as the header says; cx:2''s script is withdrawn');

-- ---------------------------------------------------------------------------------------------
-- my_result_is_the_published_result: A's result, as A and as A's parent, is exactly what was published.
-- ---------------------------------------------------------------------------------------------
insert into res values ('one_a_stu', pg_temp.one('stuA', 'a:1'));
insert into res values ('one_a_par', pg_temp.one('parA', 'a:1'));
select is(array[pg_temp.r('one_a_stu') = pg_temp.r('one_a_par'), pg_temp.code(pg_temp.r('one_a_stu')) = 'ok'],
  array[true, true], 'my_result_is_the_published_result: A and A''s parent are given the same answer');
select is(array[pg_temp.r('one_a_stu') ->> 'booking_id', pg_temp.r('one_a_stu') ->> 'first_name', pg_temp.r('one_a_stu') ->> 'index_number',
    pg_temp.r('one_a_stu') ->> 'exam_title', pg_temp.r('one_a_stu') ->> 'exam_code', pg_temp.r('one_a_stu') ->> 'subject',
    ((pg_temp.r('one_a_stu') ->> 'starts_at')::timestamptz = (select e.starts_at from public.exams e where e.id = pg_temp.k('a')))::text,
    pg_temp.r('one_a_stu') ->> 'sitting', pg_temp.r('one_a_stu') ->> 'state', pg_temp.r('one_a_stu') ->> 'status',
    pg_temp.r('one_a_stu') ->> 'total', pg_temp.r('one_a_stu') ->> 'max_total', pg_temp.r('one_a_stu') ->> 'percentage',
    coalesce(pg_temp.r('one_a_stu') ->> 'grade', 'null'), pg_temp.r('one_a_stu') ->> 'rank', pg_temp.r('one_a_stu') ->> 'rank_cohort',
    pg_temp.r('one_a_stu') #>> '{cohort,present}', pg_temp.r('one_a_stu') #>> '{cohort,average}',
    pg_temp.r('one_a_stu') ->> 'version', pg_temp.r('one_a_stu') ->> 'remarked',
    ((pg_temp.r('one_a_stu') ->> 'published_at')::timestamptz = (select v.published_at from public.result_versions v
      join public.results x on x.id = v.result_id where x.booking_id = pg_temp.k('a:1') and v.version = 1))::text],
  array[pg_temp.k('a:1')::text, 'GivenA01', pg_temp.index_of('a:1'), 'ZZ Marking exam Paper 1',
    (select e.exam_code from public.exams e where e.id = pg_temp.k('a')), (select s.name from public.subjects s where s.id = 1),
    'true', 'home', 'published', 'present', '24.0', '24.0', '100.0', 'null', '1', '5', '10', '15.0', '1', 'false', 'true'],
  'my_result_is_the_published_result: the candidate, the exam, the published marks, the rank among the 5 at home, the cohort');
select is((select array_agg(concat_ws(' ', q ->> 'label', q ->> 'max_mark', q ->> 'mark', q ->> 'not_attempted', q ->> 'changed_on_review',
             q ->> 'cohort_average') order by o)
           from jsonb_array_elements(pg_temp.r('one_a_stu') -> 'questions') with ordinality t(q, o)),
  array['1 10.0 10.0 false false 9.4', '2(a) 3.0 3.0 false false 2.0', '2(b) 5.0 5.0 false false 2.4', '3 6.0 6.0 false false 1.2',
        '4 5.0 0.0 false false 0.0'],
  'my_result_is_the_published_result: each question in paper order with its label, maximum, mark and the cohort average');

-- ---------------------------------------------------------------------------------------------
-- family_reads_only_own_children: of A, B's student, the four parents, a teacher, a corrector and an admin, only A
-- and A's parent get A's result, script and pictures; everyone else is told not_found exactly as for a booking that
-- does not exist; nobody reads the results tables directly; a parent unlinked is told not_found.
-- ---------------------------------------------------------------------------------------------
create temp table askers (n int primary key, who text not null);
grant select on askers to public;
insert into askers values (1, 'stuA'), (2, 'parA'), (3, 'parB'), (4, 'parX'), (5, 'parS'), (6, 'teacher'), (7, 'corrector'),
  (8, 'stuB'), (9, 'admin');
select is(array(select pg_temp.code(pg_temp.one(a.who, 'a:1')) from askers a order by a.n),
  array['ok', 'ok', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found'],
  'family_reads_only_own_children: my_result answers A and A''s parent only');
select is(array(select pg_temp.code(pg_temp.scr(a.who, 'a:1')) from askers a order by a.n),
  array['ok', 'ok', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found', 'not_found'],
  'family_reads_only_own_children: result_script_get answers A and A''s parent only');
select is(array(select jsonb_array_length(pg_temp.paths(a.who, 'a:1', pg_temp.pages('a:1'))) from askers a order by a.n),
  array[3, 3, 0, 0, 0, 0, 0, 0, 0],
  'family_reads_only_own_children: result_picture_paths gives A''s three pages to A and A''s parent, and nothing to anyone else');
-- Every refusal is the answer a booking that does not exist gets (and a null one): same shape, same code, nothing extra.
select is((select array_agg(distinct x.t order by x.t) from (
             select pg_temp.one(a.who, 'a:1')::text as t from askers a where a.n > 2
             union all select pg_temp.scr(a.who, 'a:1')::text from askers a where a.n > 2
             union all select pg_temp.one_id('stuA', gen_random_uuid())::text
             union all select pg_temp.scr_id('stuA', gen_random_uuid())::text
             union all select pg_temp.one_id('parA', null)::text
             union all select pg_temp.scr_id('parA', null)::text) x),
  array['{"ok": false, "code": "not_found"}'],
  'family_reads_only_own_children: every refusal is {ok: false, code: not_found}, exactly as for a booking that does not exist');
select is(array(select array_to_string(pg_temp.listed(pg_temp.mine(a.who)), ',') from askers a where a.who <> 'parA' order by a.n),
  array[pg_temp.k('a:1')::text, pg_temp.k('a:2')::text, '', '', '', '', pg_temp.k('a:2')::text, ''],
  'family_reads_only_own_children: my_results lists A''s result for A, B''s for B and B''s parent, and nothing for the others');
select is(array(select pg_temp.as(a.who, 'select to_jsonb(array[(select count(*) from public.results), (select count(*) from public.result_versions), '
                  || '(select count(*) from public.exam_results), (select count(*) from public.grade_boundaries)])')::text
                from askers a where a.who in ('stuA', 'parA', 'stuB', 'parB') order by a.n),
  array['[0, 0, 0, 0]', '[0, 0, 0, 0]', '[0, 0, 0, 0]', '[0, 0, 0, 0]'],
  'family_reads_only_own_children: students and parents read nothing from the results tables directly');
delete from public.parent_children where parent_id = pg_temp.uid('parA') and student_id = pg_temp.uid('stuA');
insert into res values ('unlinked', jsonb_build_array(pg_temp.code(pg_temp.one('parA', 'a:1')), pg_temp.code(pg_temp.scr('parA', 'a:1')),
  jsonb_array_length(pg_temp.paths('parA', 'a:1', pg_temp.pages('a:1'))),
  pg_temp.k('a:1') = any (pg_temp.listed(pg_temp.mine('parA')))));
insert into public.parent_children (parent_id, student_id) values (pg_temp.uid('parA'), pg_temp.uid('stuA'));
select is(pg_temp.r('unlinked')::text || ' ' || pg_temp.code(pg_temp.one('parA', 'a:1')),
  '["not_found", "not_found", 0, false] ok',
  'family_reads_only_own_children: unlinked, A''s parent is told not_found and A is not listed; linked again, they read it');

-- ---------------------------------------------------------------------------------------------
-- nothing_visible_before_publication: prepared, scheduled or never prepared, a result is not_found for the student and
-- the parent, its script and pictures too, and my_results lists none of them; published (by the minute job), it is.
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.code(pg_temp.r('pre_one_stu')), pg_temp.code(pg_temp.r('pre_one_par')), pg_temp.code(pg_temp.r('pre_scr')),
    jsonb_array_length(pg_temp.r('pre_paths'))::text, (pg_temp.k('a:1') = any (pg_temp.listed(pg_temp.r('pre_mine'))))::text],
  array['not_found', 'not_found', 'not_found', '0', 'false'],
  'nothing_visible_before_publication: A''s prepared result, script and pictures are not_found and not listed');
select is(array(select pg_temp.code(pg_temp.one(x.who, x.p)) || ' ' || pg_temp.code(pg_temp.scr(x.who, x.p)) || ' '
                || jsonb_array_length(pg_temp.paths(x.who, x.p, pg_temp.pages(x.p)))
                from (values (1, 'stuN', 'n:1'), (2, 'parA', 'n:1'), (3, 'stuPR', 'pr:1'), (4, 'parA', 'pr:1'), (5, 'stuSC', 'sc:1'),
                             (6, 'parA', 'sc:1')) x(o, who, p) order by x.o),
  array['not_found not_found 0', 'not_found not_found 0', 'not_found not_found 0', 'not_found not_found 0', 'not_found not_found 0',
        'not_found not_found 0'],
  'nothing_visible_before_publication: never prepared, prepared and scheduled results are not_found for the student and the parent');
select is(array[jsonb_array_length(pg_temp.mine('stuN') -> 'results'), jsonb_array_length(pg_temp.mine('stuPR') -> 'results'),
    jsonb_array_length(pg_temp.mine('stuSC') -> 'results'),
    (select count(*)::int from unnest(pg_temp.listed(pg_temp.mine('parA'))) x
     where x = any (array[pg_temp.k('n:1'), pg_temp.k('pr:1'), pg_temp.k('sc:1')]))],
  array[0, 0, 0, 0],
  'nothing_visible_before_publication: my_results lists nothing for them, and none of them for the parent');
select public.results_tick(now() + interval '1 day' + interval '1 minute');
select is(array[pg_temp.st('sc'), pg_temp.code(pg_temp.one('stuSC', 'sc:1')), pg_temp.one('parA', 'sc:1') ->> 'total',
    (pg_temp.k('sc:1') = any (pg_temp.listed(pg_temp.mine('parA'))))::text],
  array['published', 'ok', '24.0', 'true'],
  'nothing_visible_before_publication: once the minute job publishes it, the family reads it');

-- ---------------------------------------------------------------------------------------------
-- withdrawn_results_say_being_checked_and_carry_no_marks: published results withdrawn (and prepared again) are listed
-- and answered as being checked, with no status and every mark field empty, and no script; published again, they show.
-- A candidate whose booking was cancelled (status withdrawn) is shown with that status and no marks.
-- ---------------------------------------------------------------------------------------------
insert into res values ('w_pub_scr', pg_temp.scr('parA', 'w:1'));
insert into res values ('w_pub_one', pg_temp.one('stuW', 'w:1'));
insert into res values ('w_wdr', pg_temp.wdr('w', 'A mark is checked again zq.'));
insert into res values ('w_one_par', pg_temp.one('parA', 'w:1'));
insert into res values ('w_one_stu', pg_temp.one('stuW', 'w:1'));
insert into res values ('w_mine', pg_temp.row_of(pg_temp.mine('parA'), pg_temp.k('w:1')));
select is(array[pg_temp.code(pg_temp.r('w_pub_scr')), pg_temp.r('w_pub_one') ->> 'state', pg_temp.r('w_pub_one') ->> 'total',
    pg_temp.code(pg_temp.r('w_wdr')), pg_temp.st('w')],
  array['ok', 'published', '24.0', 'ok', 'withdrawn'],
  'withdrawn_results_say_being_checked_and_carry_no_marks: w:1''s result and script show while published, then are withdrawn');
select is(array[pg_temp.r('w_mine') ->> 'state', pg_temp.r('w_mine') ->> 'sitting', pg_temp.r('w_mine') ->> 'version',
    concat_ws(',', pg_temp.r('w_mine') ->> 'status', pg_temp.r('w_mine') ->> 'total', pg_temp.r('w_mine') ->> 'max_total',
              pg_temp.r('w_mine') ->> 'percentage', pg_temp.r('w_mine') ->> 'grade', pg_temp.r('w_mine') ->> 'remarked')],
  array['being_checked', 'home', '1', ''],
  'withdrawn_results_say_being_checked_and_carry_no_marks: my_results lists it as being checked, with no status and no marks');
select is(array[pg_temp.code(pg_temp.r('w_one_par')), (pg_temp.r('w_one_par') = pg_temp.r('w_one_stu'))::text,
    pg_temp.r('w_one_par') ->> 'state', pg_temp.r('w_one_par') ->> 'first_name', pg_temp.r('w_one_par') ->> 'index_number',
    concat_ws(',', pg_temp.r('w_one_par') ->> 'status', pg_temp.r('w_one_par') ->> 'total', pg_temp.r('w_one_par') ->> 'max_total',
              pg_temp.r('w_one_par') ->> 'percentage', pg_temp.r('w_one_par') ->> 'grade', pg_temp.r('w_one_par') ->> 'rank',
              pg_temp.r('w_one_par') ->> 'rank_cohort', pg_temp.r('w_one_par') ->> 'cohort', pg_temp.r('w_one_par') ->> 'remarked'),
    pg_temp.r('w_one_par') ->> 'questions', (position('checked again zq' in pg_temp.r('w_one_par')::text) > 0)::text],
  array['ok', 'true', 'being_checked', 'GivenW01', pg_temp.index_of('w:1'), '', '[]', 'false'],
  'withdrawn_results_say_being_checked_and_carry_no_marks: my_result says being checked, every mark field empty, no reason given');
select is(array[pg_temp.code(pg_temp.scr('parA', 'w:1')), pg_temp.code(pg_temp.scr('stuW', 'w:1')),
    jsonb_array_length(pg_temp.paths('parA', 'w:1', pg_temp.pages('w:1')))::text],
  array['not_available', 'not_available', '0'],
  'withdrawn_results_say_being_checked_and_carry_no_marks: the script and its pictures are not available while being checked');
insert into res values ('w_prep2', pg_temp.prep('w'));
insert into res values ('w_prep2_one', pg_temp.one('parA', 'w:1'));
insert into res values ('w_pub2', pg_temp.pub('w'));
select is(array[pg_temp.code(pg_temp.r('w_prep2')), pg_temp.r('w_prep2_one') ->> 'state', coalesce(pg_temp.r('w_prep2_one') ->> 'total', 'null'),
    pg_temp.code(pg_temp.r('w_pub2')), pg_temp.one('parA', 'w:1') ->> 'state', pg_temp.one('parA', 'w:1') ->> 'total',
    pg_temp.code(pg_temp.scr('parA', 'w:1'))],
  array['ok', 'being_checked', 'null', 'ok', 'published', '24.0', 'ok'],
  'withdrawn_results_say_being_checked_and_carry_no_marks: prepared again it is still being checked; published again it shows');
insert into res values ('cx_one', pg_temp.one('parA', 'cx:2'));
select is(array[pg_temp.r('cx_one') ->> 'state', pg_temp.r('cx_one') ->> 'status',
    concat_ws(',', pg_temp.r('cx_one') ->> 'total', pg_temp.r('cx_one') ->> 'percentage', pg_temp.r('cx_one') ->> 'grade',
              pg_temp.r('cx_one') ->> 'rank', pg_temp.r('cx_one') ->> 'rank_cohort', pg_temp.r('cx_one') ->> 'cohort'),
    pg_temp.r('cx_one') ->> 'questions', pg_temp.row_of(pg_temp.mine('stuCX'), pg_temp.k('cx:2')) ->> 'status',
    coalesce(pg_temp.row_of(pg_temp.mine('stuCX'), pg_temp.k('cx:2')) ->> 'total', 'null'), pg_temp.code(pg_temp.scr('parA', 'cx:2'))],
  array['published', 'withdrawn', '', '[]', 'withdrawn', 'null', 'not_available'],
  'withdrawn_results_say_being_checked_and_carry_no_marks: a cancelled booking''s result shows its status, no marks and no script');

-- ---------------------------------------------------------------------------------------------
-- small_cohort_family_sees_too_few_to_compare: under 5 present in the exam there is no rank, no cohort figure and no
-- question average; under 5 in the candidate's mode there is no rank, though the exam's figures show. Even a published
-- version that carried a rank or figures under 5 shows none.
-- ---------------------------------------------------------------------------------------------
insert into res values ('sm_one', pg_temp.one('stuSM', 'sm:1'));
insert into res values ('mx1_one', pg_temp.one('stuMX1', 'mx:1'));
insert into res values ('mx5_one', pg_temp.one('stuMX5', 'mx:5'));
select is(array[pg_temp.r('sm_one') ->> 'total', concat_ws(',', pg_temp.r('sm_one') ->> 'rank', pg_temp.r('sm_one') ->> 'rank_cohort',
      pg_temp.r('sm_one') ->> 'cohort'),
    (select string_agg(coalesce(q ->> 'cohort_average', 'null'), ',') from jsonb_array_elements(pg_temp.r('sm_one') -> 'questions') q),
    jsonb_array_length(pg_temp.r('sm_one') -> 'questions')::text],
  array['24.0', '', 'null,null,null,null,null', '5'],
  'small_cohort_family_sees_too_few_to_compare: 4 present in the exam: marks, but no rank, no cohort figures, no question averages');
select is(array[concat_ws(',', pg_temp.r('mx1_one') ->> 'rank', pg_temp.r('mx1_one') ->> 'rank_cohort'),
    pg_temp.r('mx1_one') #>> '{cohort,present}', pg_temp.keys(pg_temp.r('mx1_one') -> 'cohort'),
    (select bool_and(q ->> 'cohort_average' is not null) from jsonb_array_elements(pg_temp.r('mx1_one') -> 'questions') q)::text,
    pg_temp.r('mx5_one') ->> 'rank', pg_temp.r('mx5_one') ->> 'rank_cohort'],
  array['', '9', 'average,lower_quartile,present,upper_quartile', 'true', '1', '5'],
  'small_cohort_family_sees_too_few_to_compare: 4 at home: no rank there, but the 9 present give figures; 5 at a centre are ranked');
-- A version and figures recorded with a rank and an average under 5 (made as postgres: no function records them).
update public.results x set version = 2 where x.booking_id = pg_temp.k('sm:1');
insert into public.result_versions (result_id, version, published_at, snapshot)
select v.result_id, 2, now(), v.snapshot || '{"rank": 2, "rank_cohort": 4}'::jsonb
from public.result_versions v join public.results x on x.id = v.result_id where x.booking_id = pg_temp.k('sm:1') and v.version = 1;
update public.exam_results set cohort = '{"present": 4, "average": 18.0, "lower_quartile": 15.0, "upper_quartile": 21.0, "questions": []}'
where exam_id = pg_temp.k('sm');
select is(array[pg_temp.one('stuSM', 'sm:1') ->> 'version', concat_ws(',', pg_temp.one('stuSM', 'sm:1') ->> 'rank',
    pg_temp.one('stuSM', 'sm:1') ->> 'rank_cohort', pg_temp.one('stuSM', 'sm:1') ->> 'cohort')],
  array['2', ''],
  'small_cohort_family_sees_too_few_to_compare: a rank among 4, or figures of 4, are never shown, whatever was recorded');

-- ---------------------------------------------------------------------------------------------
-- result_script_has_no_note_or_marker: A's script carries the final marking's annotations that are not deleted (the
-- text one included), and no key or value naming a marker, a marking, a note or a review.
-- ---------------------------------------------------------------------------------------------
insert into res values ('scr_a', pg_temp.scr('stuA', 'a:1'));
select is(array[pg_temp.code(pg_temp.r('scr_a')), (pg_temp.r('scr_a') = pg_temp.scr('parA', 'a:1'))::text,
    (select string_agg(concat_ws(' ', e ->> 'kind', e ->> 'page_rotation', e ->> 'y', coalesce(e ->> 'text', '-'),
       coalesce(e #>> '{points,1,0}', '-'), coalesce((e ->> 'question_id' = pg_temp.k('q1')::text)::text, '-'),
       ((e ->> 'page_id')::uuid = (pg_temp.pages('a:1'))[o])::text), ' | ' order by o)
     from jsonb_array_elements(pg_temp.r('scr_a') -> 'annotations') with ordinality t(e, o))],
  array['ok', 'true', 'tick 0 0.22 - - true true | text 90 0.32 Well set out - - true | pen 0 0.42 - 0.45 - true'],
  'result_script_has_no_note_or_marker: the final marking''s three annotations, the note written on the page among them, page by page');
select is(pg_temp.all_keys(pg_temp.r('scr_a')),
  array['annotations', 'has_picture', 'kind', 'number', 'ok', 'page_id', 'page_rotation', 'pages', 'points', 'question_id', 'text', 'x', 'y'],
  'result_script_has_no_note_or_marker: the answer has no key but the page''s, the place''s and the mark''s (none for a marker, a note or a review)');
select is(pg_temp.found_in(pg_temp.r('scr_a')::text, array[pg_temp.uid('m1')::text, pg_temp.uid('m2')::text, pg_temp.uid('lead')::text,
    pg_temp.k('mA1')::text, pg_temp.k('mA2')::text, pg_temp.k('uA')::text, 'LEAD-NOTE', 'SENT-BACK', 'REVIEW-REASON', 'DELETED-NOTE',
    'FIRST-LAYER-NOTE', 'zq']),
  '{}'::text[],
  'result_script_has_no_note_or_marker: no marker, marking, piece, lead note, send-back note, review reason or deleted note in it');
select is(pg_temp.r('scr_a') -> 'pages',
  jsonb_build_array(jsonb_build_object('page_id', (pg_temp.pages('a:1'))[1], 'number', 1, 'has_picture', true),
    jsonb_build_object('page_id', (pg_temp.pages('a:1'))[2], 'number', 2, 'has_picture', true),
    jsonb_build_object('page_id', (pg_temp.pages('a:1'))[3], 'number', 3, 'has_picture', true)),
  'result_script_has_no_note_or_marker: the pages of the script''s current version in order, each with its picture');

-- ---------------------------------------------------------------------------------------------
-- annotations_drawn_before_the_page_was_turned_are_not_shown (the final review's Important 1): as the marking screen and
-- the lead's review, the family sees only what was drawn on a page as it is turned now. The second marker's tick and
-- note on page 2 from before it was turned are still there, undeleted, but are not on the page and not among the notes.
-- ---------------------------------------------------------------------------------------------
select is(array[
    (select count(*)::text from public.page_annotations a
     where a.marking_id = pg_temp.k('mA2') and a.page_id = (pg_temp.pages('a:1'))[2] and a.page_rotation = 0 and a.deleted_at is null),
    (select sp.rotation::text from public.script_pages sp where sp.id = (pg_temp.pages('a:1'))[2]),
    array_to_string(pg_temp.xs(pg_temp.r('scr_a')), ','), array_to_string(pg_temp.texts(pg_temp.r('scr_a')), ','),
    array_to_string(pg_temp.found_in(pg_temp.r('scr_a')::text, array['STALE-NOTE', '0.33', '0.35']), ',')],
  array['2', '90', '0.21,0.31,0.41', 'Well set out', ''],
  'annotations_drawn_before_the_page_was_turned_are_not_shown: the tick and the note drawn on page 2 before it was turned '
  || 'are neither on the page nor among the notes; what was drawn after the turn is');

-- ---------------------------------------------------------------------------------------------
-- script_is_the_final_markings_layer: the layer shown is the marking the final marks came from (the second marker's
-- when the second stands; the first's when it is the final marking), and the script is not available until every piece
-- has its final marking.
-- ---------------------------------------------------------------------------------------------
select is(pg_temp.xs(pg_temp.r('scr_a')), array[0.21, 0.31, 0.41]::numeric[],
  'script_is_the_final_markings_layer: the second marking stands, so its layer is shown and not the first''s');
update public.marking_units set final_marking_id = pg_temp.k('mA1') where id = pg_temp.k('uA');
select is(array[array_to_string(pg_temp.xs(pg_temp.scr('stuA', 'a:1')), ','), array_to_string(pg_temp.texts(pg_temp.scr('stuA', 'a:1')), ',')],
  array['0.11,0.13', 'FIRST-LAYER-NOTE-zq'],
  'script_is_the_final_markings_layer: with the first marking as the final marking, the first marker''s layer is shown');
update public.marking_units set final_marking_id = pg_temp.k('mA2') where id = pg_temp.k('uA');
-- A second piece of A's script (a question group), with no final marking yet.
with g as (insert into public.question_groups (exam_id, label, position) values (pg_temp.k('a'), 'B', 2) returning id)
insert into kv select 'gA', g.id from g;
with u as (insert into public.marking_units (script_id, exam_id, group_id, state, check_state, checked_at)
  select s.id, s.exam_id, pg_temp.k('gA'), 'submitted', 'checked', now() from public.scripts s where s.booking_id = pg_temp.k('a:1')
  returning id)
insert into kv select 'uA2', u.id from u;
insert into res values ('two_pieces', jsonb_build_array(pg_temp.code(pg_temp.scr('stuA', 'a:1')),
  jsonb_array_length(pg_temp.paths('stuA', 'a:1', pg_temp.pages('a:1'))), pg_temp.code(pg_temp.one('stuA', 'a:1'))));
select pg_temp.marking('mA3', pg_temp.k('uA2'), 'live', 'm1', 'LEAD-NOTE-THIRD-zq', null);
select pg_temp.ann('mA3', (pg_temp.pages('a:1'))[3], 0, 'caret', 0.61, 0.62, null, null, null);
update public.marking_units set final_marking_id = pg_temp.k('mA3') where id = pg_temp.k('uA2');
select is(pg_temp.r('two_pieces')::text || ' ' || array_to_string(array(select x from unnest(pg_temp.xs(pg_temp.scr('stuA', 'a:1'))) x order by x), ','),
  '["not_available", 0, "ok"] 0.21,0.31,0.41,0.61',
  'script_is_the_final_markings_layer: a piece with no final marking makes the script not available (the result still shows); '
  || 'given one, every piece''s final layer is shown');

-- ---------------------------------------------------------------------------------------------
-- paths_only_for_the_scripts_own_pages: the current marking picture of each asked page of the script's current version
-- that has one, in page order; nothing for another script's page, an old page, a page with no marking picture, or a
-- request of no pages or more than 40. Families cannot read the pictures from storage themselves.
-- ---------------------------------------------------------------------------------------------
with x as (
  insert into public.script_pages (upload_id, source_index, exam_id, copy_id, copy_page, booking_id, state, quality, rotation,
    full_path, marking_path, created_at)
  select p.upload_id, 50, p.exam_id, p.copy_id, p.copy_page, p.booking_id, p.state, p.quality, 0, p.full_path || '.old',
    p.marking_path || '.old', p.created_at
  from public.script_pages p where p.id = (pg_temp.pages('a:1'))[1]
  returning id)
insert into kv select 'oldA', x.id from x;
insert into res values ('paths_mixed', pg_temp.paths('stuA', 'a:1', array[(pg_temp.pages('a:2'))[1], (pg_temp.pages('a:1'))[3], gen_random_uuid(),
  (pg_temp.pages('a:1'))[1], pg_temp.k('oldA'), (pg_temp.pages('a:1'))[2], (pg_temp.pages('a:1'))[2]]));
select is(array[array_to_string(pg_temp.ids(pg_temp.r('paths_mixed')), ','),
    (select string_agg(e ->> 'path', ',' order by o) from jsonb_array_elements(pg_temp.r('paths_mixed')) with ordinality t(e, o))],
  array[array_to_string(pg_temp.pages('a:1'), ','), array_to_string(pg_temp.marking_paths('a:1'), ',')],
  'paths_only_for_the_scripts_own_pages: asked with another script''s page, an old page, an unknown id and a repeat, only A''s three '
  || 'pages come back, once each, in page order, with their marking pictures');
update public.script_pages set marking_path = full_path where id = (pg_temp.pages('a:1'))[3];
select is(array[array_to_string(pg_temp.ids(pg_temp.paths('stuA', 'a:1', array[(pg_temp.pages('a:1'))[1], (pg_temp.pages('a:1'))[3]])), ','),
    (pg_temp.scr('stuA', 'a:1') #>> '{pages,2,has_picture}')],
  array[(pg_temp.pages('a:1'))[1]::text, 'false'],
  'paths_only_for_the_scripts_own_pages: a page whose marking picture is its full picture has no picture and no path');
select is(array[jsonb_array_length(pg_temp.paths('stuA', 'a:1', array(select (pg_temp.pages('a:1'))[1] from generate_series(1, 41)))),
    jsonb_array_length(pg_temp.paths('stuA', 'a:1', '{}'::uuid[])), jsonb_array_length(pg_temp.paths('stuA', 'a:1', null)),
    jsonb_array_length(pg_temp.paths('stuA', 'a:2', pg_temp.pages('a:2'))), jsonb_array_length(pg_temp.paths('parB', 'a:2', pg_temp.pages('a:2'))),
    jsonb_array_length(pg_temp.paths('parB', 'a:1', pg_temp.pages('a:1')))],
  array[0, 0, 0, 0, 0, 0],
  'paths_only_for_the_scripts_own_pages: nothing for 41 pages, none, or null; nothing for B''s pages asked by A, or by B''s parent '
  || '(B''s script has no final marking), or for A''s asked by B''s parent');
insert into storage.objects (bucket_id, name) select 'script-pages', n from unnest(pg_temp.marking_paths('a:1')) n on conflict do nothing;
select is(array[pg_temp.as('stuA', format('select to_jsonb((select count(*) from storage.objects where bucket_id = %L and name = any (%L::text[])))',
      'script-pages', pg_temp.marking_paths('a:1')))::text,
    pg_temp.as('parA', format('select to_jsonb((select count(*) from storage.objects where bucket_id = %L and name = any (%L::text[])))',
      'script-pages', pg_temp.marking_paths('a:1')))::text],
  array['0', '0'],
  'paths_only_for_the_scripts_own_pages: A and A''s parent cannot read A''s pictures from storage (only signed links show them)');

-- ---------------------------------------------------------------------------------------------
-- answers_carry_no_other_candidate: A's result, script and list name A only: no other candidate's booking, student,
-- index number or name, anywhere; and each answer has exactly the keys it is meant to have.
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.found_in(pg_temp.one('parA', 'a:1')::text, pg_temp.others('a:1'))::text,
    pg_temp.found_in(pg_temp.scr('parA', 'a:1')::text, pg_temp.others('a:1'))::text,
    pg_temp.found_in(pg_temp.mine('stuA')::text, pg_temp.others('a:1'))::text,
    pg_temp.found_in(pg_temp.one('parA', 'a:1')::text, array[pg_temp.k('a:1')::text, pg_temp.index_of('a:1'), 'GivenA01'])::text],
  array['{}', '{}', '{}', array(select x from unnest(array[pg_temp.k('a:1')::text, pg_temp.index_of('a:1'), 'GivenA01']) x order by x)::text],
  'answers_carry_no_other_candidate: no other candidate''s booking, student, index number or name in A''s result, script or list');
select is(array[pg_temp.found_in(pg_temp.mine('parB')::text, array[pg_temp.k('a:1')::text, pg_temp.index_of('a:1'), 'GivenA01', 'FamilyA01'])::text,
    pg_temp.found_in(pg_temp.one('parB', 'a:2')::text, array[pg_temp.k('a:1')::text, pg_temp.index_of('a:1'), 'GivenA01', 'FamilyA01'])::text],
  array['{}', '{}'],
  'answers_carry_no_other_candidate: B''s parent is told nothing of A, though A sat the same exam');
-- my_result's remark key was added by Task 8 (20261126000005); 068 tests what it holds.
select is(array[pg_temp.keys(pg_temp.one('parA', 'a:1')), pg_temp.keys(pg_temp.one('parA', 'a:1') -> 'cohort'),
    pg_temp.keys(pg_temp.one('parA', 'a:1') #> '{questions,0}'), pg_temp.keys(pg_temp.mine('parA')),
    pg_temp.keys(pg_temp.mine('parA') #> '{results,0}'), pg_temp.keys(pg_temp.scr('parA', 'a:1')),
    pg_temp.keys(pg_temp.scr('parA', 'a:1') #> '{pages,0}'), pg_temp.keys(pg_temp.scr('parA', 'a:1') #> '{annotations,0}')],
  array['booking_id,cohort,exam_code,exam_title,first_name,grade,index_number,max_total,ok,percentage,published_at,questions,rank,'
        || 'rank_cohort,remark,remarked,sitting,starts_at,state,status,subject,total,version',
        'average,lower_quartile,present,upper_quartile',
        'changed_on_review,cohort_average,label,mark,max_mark,not_attempted,question_id',
        'more,ok,results',
        'booking_id,exam_id,exam_title,first_name,grade,max_total,percentage,published_at,remarked,sitting,starts_at,state,status,subject,'
        || 'total,version',
        'annotations,ok,pages', 'has_picture,number,page_id', 'kind,page_id,page_rotation,points,question_id,text,x,y'],
  'answers_carry_no_other_candidate: my_result, my_results and result_script_get have exactly the keys they are meant to have');

-- ---------------------------------------------------------------------------------------------
-- families_read_the_published_version_not_the_live_row (Ruling R13): a row changed after publication without being
-- recorded as a version is still read as published, one recorded (a correction) at once; a row with no published version
-- is never shown. my_results lists the newest first, the candidate's own first name on each row.
-- ---------------------------------------------------------------------------------------------
update public.results x set total = 3, percentage = 12.5, grade = 'Z', rank = 9, rank_cohort = 9, remarked = true, status = 'absent',
  question_marks = '[]'
where x.booking_id = pg_temp.k('a:1');
select is(array[pg_temp.one('stuA', 'a:1') ->> 'status', pg_temp.one('stuA', 'a:1') ->> 'total', pg_temp.one('stuA', 'a:1') ->> 'percentage',
    coalesce(pg_temp.one('stuA', 'a:1') ->> 'grade', 'null'), pg_temp.one('stuA', 'a:1') ->> 'rank', pg_temp.one('stuA', 'a:1') ->> 'remarked',
    jsonb_array_length(pg_temp.one('stuA', 'a:1') -> 'questions')::text,
    pg_temp.row_of(pg_temp.mine('parA'), pg_temp.k('a:1')) ->> 'total', pg_temp.code(pg_temp.scr('stuA', 'a:1'))],
  array['present', '24.0', '100.0', 'null', '1', 'false', '5', '24.0', 'ok'],
  'families_read_the_published_version_not_the_live_row: a row changed after publication, not recorded, is read as published');
insert into c values ('stuZ', tests.create_user('student', 'active'));
insert into public.parent_children (parent_id, student_id) values (pg_temp.uid('parA'), pg_temp.uid('stuZ'));
with b as (insert into public.bookings (exam_id, student_id, booked_by, status, amount_pence, sitting)
  values (pg_temp.k('a'), pg_temp.uid('stuZ'), pg_temp.uid('stuZ'), 'cancelled', 0, 'home') returning id)
insert into kv select 'z', b.id from b;
insert into public.results (exam_id, booking_id, student_id, sitting, status, max_total, version)
values (pg_temp.k('a'), pg_temp.k('z'), pg_temp.uid('stuZ'), 'home', 'absent', 24, 0);
select is(array[pg_temp.code(pg_temp.one('parA', 'z')), pg_temp.code(pg_temp.one('stuZ', 'z')), pg_temp.code(pg_temp.scr('stuZ', 'z')),
    (pg_temp.k('z') = any (pg_temp.listed(pg_temp.mine('parA'))))::text, jsonb_array_length(pg_temp.mine('stuZ') -> 'results')::text],
  array['not_found', 'not_found', 'not_found', 'false', '0'],
  'families_read_the_published_version_not_the_live_row: a row never published is not found and not listed');
-- A correction after publication is recorded as a new version (Task 4): the family reads it at once, never its reason.
insert into res values ('mx2_before', pg_temp.one('stuMX2', 'mx:2'));
insert into res values ('mx2_set', pg_temp.as('admin', format('select public.result_status_set(%L, %L, %L)', pg_temp.k('mx:2'), 'disqualified',
  'Seen copying from GivenMX03 zq.')));
insert into res values ('mx2_after', pg_temp.one('stuMX2', 'mx:2'));
select is(array[pg_temp.r('mx2_before') ->> 'status', pg_temp.r('mx2_before') ->> 'total', pg_temp.code(pg_temp.r('mx2_set')),
    pg_temp.r('mx2_after') ->> 'status', pg_temp.r('mx2_after') ->> 'version',
    concat_ws(',', pg_temp.r('mx2_after') ->> 'total', pg_temp.r('mx2_after') ->> 'grade', pg_temp.r('mx2_after') ->> 'rank'),
    pg_temp.found_in(pg_temp.r('mx2_after')::text, array['zq', 'copying', 'GivenMX03'])::text],
  array['present', '22.0', 'ok', 'disqualified', '2', '', '{}'],
  'families_read_the_published_version_not_the_live_row: a correction recorded as a version is read at once, without its reason');
insert into res values ('mine_parA', pg_temp.mine('parA'));
-- Newest first: a, cx and sc sat at the same time (sc, published by the minute job a day on, first among them; then by
-- booking), w a day before.
select is(array[array_to_string(pg_temp.listed(pg_temp.r('mine_parA')), ','),
    (select bool_and(e ->> 'first_name' = (select pr.first_name from public.bookings b join public.profiles pr on pr.id = b.student_id
                                           where b.id = (e ->> 'booking_id')::uuid))
     from jsonb_array_elements(pg_temp.r('mine_parA') -> 'results') e)::text,
    (select string_agg(e ->> 'state', ',' order by o) from jsonb_array_elements(pg_temp.r('mine_parA') -> 'results') with ordinality t(e, o)),
    pg_temp.r('mine_parA') ->> 'more'],
  array[array_to_string(array[pg_temp.k('sc:1')] || array(select x from unnest(array[pg_temp.k('a:1'), pg_temp.k('cx:2')]) x order by x)
                        || array[pg_temp.k('w:1')], ','),
    'true', 'published,published,published,published', 'false'],
  'families_read_the_published_version_not_the_live_row: the parent''s list, newest first, each row with that child''s first name');

-- ---------------------------------------------------------------------------------------------
-- family_list_is_capped_at_500: 500 results are all listed (more false); with 501, 500 are listed and more says so.
-- ---------------------------------------------------------------------------------------------
insert into c values ('many', tests.create_user('student', 'active'));
create function pg_temp.many(p_n int) returns void language sql as $$
  with b as (
    insert into public.bookings (exam_id, student_id, booked_by, status, amount_pence, sitting)
    select pg_temp.k('a'), pg_temp.uid('many'), pg_temp.uid('many'), 'cancelled', 0, 'home' from generate_series(1, p_n)
    returning id),
  r as (
    insert into public.results (exam_id, booking_id, student_id, sitting, status, max_total, version)
    select pg_temp.k('a'), b.id, pg_temp.uid('many'), 'home', 'withdrawn', 24, 1 from b
    returning id)
  insert into public.result_versions (result_id, version, published_at, snapshot)
  select r.id, 1, now(), ('{"sitting": "home", "status": "withdrawn", "total": null, "max_total": 24.0, "percentage": null, "grade": null, '
    || '"rank": null, "rank_cohort": null, "question_marks": [], "remarked": false}')::jsonb from r $$;
select pg_temp.many(500);
insert into res values ('many500', pg_temp.mine('many'));
select pg_temp.many(1);
insert into res values ('many501', pg_temp.mine('many'));
select is(array[jsonb_array_length(pg_temp.r('many500') -> 'results'), (pg_temp.r('many500') ->> 'more')::boolean::int,
    jsonb_array_length(pg_temp.r('many501') -> 'results'), (pg_temp.r('many501') ->> 'more')::boolean::int],
  array[500, 0, 500, 1],
  'family_list_is_capped_at_500: 500 listed with more false; 501 gives 500 and more true');

-- ---------------------------------------------------------------------------------------------
-- Privileges: the four family functions for signed-in users (each answers only the family), not anon; the internal
-- helpers for no client role.
-- ---------------------------------------------------------------------------------------------
select is(array[
    has_function_privilege('anon', 'public.my_results()', 'execute'),
    has_function_privilege('anon', 'public.my_result(uuid)', 'execute'),
    has_function_privilege('anon', 'public.result_script_get(uuid)', 'execute'),
    has_function_privilege('anon', 'public.result_picture_paths(uuid, uuid[])', 'execute'),
    has_function_privilege('authenticated', 'public.my_results()', 'execute'),
    has_function_privilege('authenticated', 'public.my_result(uuid)', 'execute'),
    has_function_privilege('authenticated', 'public.result_script_get(uuid)', 'execute'),
    has_function_privilege('authenticated', 'public.result_picture_paths(uuid, uuid[])', 'execute')],
  array[false, false, false, false, true, true, true, true],
  'privileges: anon cannot call the family functions; signed-in users can (each answers only the family)');
select is((select array_agg(p.proname::text || ' ' || r.rolname order by p.proname, r.rolname)
           from pg_proc p cross join (values ('anon'), ('authenticated'), ('service_role')) r(rolname)
           where p.pronamespace = 'public'::regnamespace and p.proname in ('results_family_rows', 'result_script_shown')
             and has_function_privilege(r.rolname, p.oid, 'execute')),
  null::text[],
  'privileges: the internal helpers (the family''s rows, the script shown) are callable by no client role, the service role included');
select is((select array_agg(p.proname::text || ' ' || p.prosecdef || ' ' || array_to_string(p.proconfig, ';') order by p.proname)
           from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('my_results', 'my_result', 'result_script_get', 'result_picture_paths', 'results_family_rows', 'result_script_shown')),
  array['my_result true search_path=""', 'my_results true search_path=""', 'result_picture_paths true search_path=""',
        'result_script_get true search_path=""', 'result_script_shown true search_path=""', 'results_family_rows true search_path=""'],
  'privileges: every one is security definer with an empty search path');

select * from finish();
rollback;
