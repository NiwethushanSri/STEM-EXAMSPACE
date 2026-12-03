begin;
create extension if not exists pgtap with schema extensions;
select plan(121);
select tests.assert_no_owner();

-- ---------------------------------------------------------------------------------------------
-- Phase 4B, Task 2: topics per subject and level, tagged on questions (topics, question_topics, topics_list, topic_save,
-- topics_reorder, topic_retire, exam_topics_get, exam_topics_save).
-- People: an admin, a teacher of subject 1, a teacher of subject 2, a tutor, a corrector, a student, a parent.
-- Exams (all subject 1 unless named): e (tests.results_exam, level gcse), e2 (subject 2, gcse), e0 (no level), s (marking
-- not opened, with tests.structure, gcse), pub (prepared and published, gcse), kept (marking not opened, with tests.structure, gcse),
-- lv (as kept; its level is changed to A level and back at the end).
-- Paper of tests.results_exam: 1 (10), 2(a) (3), 2(b) (5), 3 (6), 4 (5); question 2 has parts.
-- ---------------------------------------------------------------------------------------------
create temp table c (name text primary key, id uuid not null);
grant select on c to public;
create temp table kv (name text primary key, id uuid);
grant all on kv to public;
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
-- topic_save as someone; a topic id is a name in kv ('' for a new topic).
create function pg_temp.tsave(p_who text, p_topic text, p_subject bigint, p_level text, p_name text) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.topic_save(%L::uuid, %L::bigint, %L, %L)', pg_temp.k(p_topic), p_subject, p_level, p_name)) $$;
-- Adds a topic and remembers its id under p_key.
create function pg_temp.addt(p_key text, p_who text, p_subject bigint, p_level text, p_name text) returns text language plpgsql as $$
declare
  v jsonb := pg_temp.tsave(p_who, '', p_subject, p_level, p_name);
begin
  if (v ->> 'ok')::boolean then insert into kv values (p_key, (v ->> 'id')::uuid); end if;
  return pg_temp.code(v);
end $$;
create function pg_temp.tlist(p_who text, p_subject bigint, p_level text) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.topics_list(%L::bigint, %L)', p_subject, p_level)) $$;
-- The names of a list, in order, with positions ("Algebra 1:1,Geometry:2").
create function pg_temp.names(j jsonb) returns text language sql immutable as $$
  select coalesce(string_agg((x ->> 'name') || ':' || (x ->> 'position'), ',' order by o), '')
  from jsonb_array_elements(j -> 'topics') with ordinality t(x, o) $$;
create function pg_temp.reorder(p_who text, p_subject bigint, p_level text, p_names text[]) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.topics_reorder(%L::bigint, %L, %L::uuid[])', p_subject, p_level,
    (select '{' || coalesce(string_agg(coalesce(pg_temp.k(n), gen_random_uuid())::text, ',' order by o), '') || '}' from unnest(p_names) with ordinality t(n, o)))) $$;
create function pg_temp.retire(p_who text, p_topic text, p_retired boolean) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.topic_retire(%L::uuid, %L::boolean)', pg_temp.k(p_topic), p_retired)) $$;
-- An exam's question id by label ("1", "2(a)").
create function pg_temp.q(p_exam text, p_label text) returns uuid language sql stable as $$
  select q.question_id from public.results_questions(pg_temp.k(p_exam)) q where q.label = p_label $$;
-- One entry of a tag list: the question and the topics (kv names) it should carry.
create function pg_temp.tg(p_exam text, p_label text, p_topics text[]) returns jsonb language sql stable as $$
  select jsonb_build_object('question_id', pg_temp.q(p_exam, p_label),
    'topic_ids', coalesce((select jsonb_agg(pg_temp.k(n) order by o) from unnest(p_topics) with ordinality t(n, o)), '[]'::jsonb)) $$;
create function pg_temp.tags(p_who text, p_exam text, p_tags jsonb) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.exam_topics_save(%L::uuid, %L::jsonb)', pg_temp.k(p_exam), p_tags)) $$;
create function pg_temp.get(p_who text, p_exam text) returns jsonb language sql as $$
  select pg_temp.as(p_who, format('select public.exam_topics_get(%L::uuid)', pg_temp.k(p_exam))) $$;
-- What a question carries, as sorted topic names ("Algebra 1,Geometry"); '' for none.
create function pg_temp.has(p_exam text, p_label text) returns text language sql stable as $$
  select coalesce(string_agg(t.name, ',' order by t.name), '') from public.question_topics qt
  join public.topics t on t.id = qt.topic_id where qt.question_id = pg_temp.q(p_exam, p_label) $$;
create function pg_temp.audits(p_action text) returns int language sql stable as $$
  select count(*)::int from public.audit_log a where a.action = p_action $$;
-- How many rows of topics / question_topics someone can read directly.
create function pg_temp.seen(p_who text, p_table text) returns bigint language plpgsql as $$
declare
  v bigint;
begin
  perform tests.as_user(pg_temp.uid(p_who));
  execute format('select count(*) from public.%I', p_table) into v;
  perform tests.as_postgres();
  return v;
end $$;
-- What exam_structure_get gives, as a draft to save again (as 040 and the editor make it), and with a question left out.
create function pg_temp.draft(g jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'groups', coalesce((select jsonb_agg(jsonb_build_object('key', x ->> 'id', 'label', x -> 'label')) from jsonb_array_elements(g -> 'groups') x), '[]'),
    'option_groups', coalesce((select jsonb_agg(jsonb_build_object('key', x ->> 'id', 'label', x -> 'label', 'choose', x -> 'choose'))
                               from jsonb_array_elements(g -> 'option_groups') x), '[]'),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', x -> 'id', 'key', x ->> 'id', 'parent_key', x -> 'parent_id',
        'label', x -> 'label', 'max_mark', x -> 'max_mark', 'mark_step', x -> 'mark_step', 'levels', x -> 'levels', 'pages', x -> 'pages',
        'areas', x -> 'areas', 'group_key', x -> 'group_id', 'option_group_key', x -> 'option_group_id', 'guidance', x -> 'guidance',
        'alternatives', x -> 'alternatives',
        'points', coalesce((select jsonb_agg(p - 'id') from jsonb_array_elements(x -> 'points') p), '[]')) order by o)
      from jsonb_array_elements(g -> 'questions') with ordinality t(x, o)), '[]')) $$;
create function pg_temp.without(d jsonb, p_id uuid) returns jsonb language sql immutable as $$
  select jsonb_set(d, '{questions}', (select jsonb_agg(x order by o) from jsonb_array_elements(d -> 'questions') with ordinality t(x, o)
                                      where x ->> 'id' is distinct from p_id::text)) $$;
create function pg_temp.sset(p_exam text, p_without text, p_reason text) returns jsonb language plpgsql as $$
declare
  v_exam uuid := pg_temp.k(p_exam);
  v_gone uuid := case when p_without is null then null else pg_temp.q(p_exam, p_without) end;
  v_d jsonb;
  v_r jsonb;
begin
  perform tests.as_user(pg_temp.uid('admin'));
  v_d := pg_temp.draft(public.exam_structure_get(v_exam));
  if v_gone is not null then v_d := pg_temp.without(v_d, v_gone); end if;
  v_r := public.exam_structure_save(v_exam, v_d, p_reason);
  perform tests.as_postgres();
  return v_r;
end $$;

grant execute on function pg_temp.uid(text), pg_temp.k(text), pg_temp.draft(jsonb), pg_temp.without(jsonb, uuid) to public;

insert into c values
  ('admin', tests.create_user('admin', 'active')),
  ('teacher', tests.create_user('teacher', 'active')),
  ('teacher2', tests.create_user('teacher', 'active')),
  ('tutor', tests.create_user('tutor', 'active')),
  ('corrector', tests.create_user('corrector', 'active')),
  ('student', tests.create_user('student', 'active')),
  ('parent', tests.create_user('parent', 'active'));
insert into public.teacher_subjects (teacher_id, subject_id) values (pg_temp.uid('teacher'), 1), (pg_temp.uid('teacher2'), 2);

insert into kv values ('e', tests.results_exam(1, 0)), ('e2', tests.results_exam(1, 0, null, 2)), ('e0', tests.marking_exam(1)),
  ('s', tests.marking_exam(1)), ('pub', tests.results_exam(2, 1)), ('kept', tests.marking_exam(1));
select tests.structure(pg_temp.k('s')), tests.structure(pg_temp.k('kept'));
update public.exams set level = 'gcse' where id in (pg_temp.k('e'), pg_temp.k('e2'), pg_temp.k('s'), pg_temp.k('pub'), pg_temp.k('kept'));

-- ---------------------------------------------------------------------------------------------
-- topics_belong_to_a_subject_and_level
-- ---------------------------------------------------------------------------------------------
select is(pg_temp.addt('alg', 'admin', 1, 'gcse', 'Algebra'), 'ok', 'an admin adds Algebra to Maths (subject 1) GCSE');
select is(pg_temp.addt('alg_a', 'admin', 1, 'a_level', 'Algebra'), 'ok', 'the same name in A level is fine');
select is(pg_temp.addt('alg_s2', 'admin', 2, 'gcse', 'Algebra'), 'ok', 'the same name in another subject is fine');
select is(pg_temp.addt('dup', 'admin', 1, 'gcse', ' algebra '), 'conflict', 'the same name twice in GCSE (ignoring case and spaces) is a conflict');
select is(pg_temp.addt('bad', 'admin', 1, 'year_10', 'Whatever'), 'invalid_input', 'an unknown level is invalid_input');
select is(pg_temp.addt('bad', 'admin', 1, null, 'Whatever'), 'invalid_input', 'no level is invalid_input');
select is(pg_temp.addt('bad', 'admin', 1, 'gcse', '   '), 'invalid_input', 'a blank name is invalid_input');
select is(pg_temp.addt('bad', 'admin', 1, 'gcse', repeat('x', 61)), 'invalid_input', 'a 61 character name is invalid_input');
select is(pg_temp.addt('bad', 'admin', 99999, 'gcse', 'Whatever'), 'not_found', 'an unknown subject is not_found');
select is(pg_temp.addt('long60', 'admin', 1, 'year_9', repeat('x', 60)), 'ok', 'a 60 character name is fine');
select is(pg_temp.addt('geo', 'admin', 1, 'gcse', 'Geometry'), 'ok', 'a second topic');
select is(pg_temp.addt('num', 'admin', 1, 'gcse', 'Number'), 'ok', 'a third topic');
select is(pg_temp.names(pg_temp.tlist('admin', 1, 'gcse')), 'Algebra:1,Geometry:2,Number:3', 'new topics go at the end, in position order');
select is(pg_temp.names(pg_temp.tlist('admin', 1, 'a_level')), 'Algebra:1', 'A level has its own list');
select is(pg_temp.code(pg_temp.tsave('admin', 'alg', 1, 'gcse', 'Algebra 1')), 'ok', 'a topic is renamed');
select is(pg_temp.names(pg_temp.tlist('admin', 1, 'gcse')), 'Algebra 1:1,Geometry:2,Number:3', 'a rename keeps the position');
select is(pg_temp.code(pg_temp.tsave('admin', 'alg', 1, 'gcse', 'geometry')), 'conflict', 'a rename to a name in use is a conflict');
select is(pg_temp.code(pg_temp.tsave('admin', 'alg', 1, 'a_level', 'Algebra 1')), 'invalid_input', 'a rename cannot move the topic to another level');
select is(pg_temp.code(pg_temp.tsave('admin', 'alg', 2, 'gcse', 'Algebra 1')), 'invalid_input', 'a rename cannot move the topic to another subject');
select is((pg_temp.tsave('admin', '', 1, 'gcse', 'x') ->> 'ok'), 'true', 'a null id adds');
select is(pg_temp.code(pg_temp.as('admin', format('select public.topic_save(%L::uuid, 1, ''gcse'', ''x'')', gen_random_uuid()))), 'not_found', 'an unknown id is not_found');
select is(pg_temp.audits('topic_saved') >= 8, true, 'each save is audited as topic_saved');
select is((select count(*)::int from public.audit_log a join public.topics t on t.id = a.target_id
           where a.action = 'topic_saved' and a.target_type = 'topic' and a.reason is null and t.name = 'Geometry'), 1, 'the audit row names the topic and carries no reason');
delete from public.topics where name = 'x' and subject_id = 1;
select is((select relrowsecurity and (select relrowsecurity from pg_class where oid = 'public.question_topics'::regclass)
           from pg_class where oid = 'public.topics'::regclass), true, 'row-level security on both tables');

-- ---------------------------------------------------------------------------------------------
-- teacher_of_the_subject_edits_topics
-- ---------------------------------------------------------------------------------------------
select is(pg_temp.addt('trig', 'teacher', 1, 'gcse', 'Trigonometry'), 'ok', 'a teacher of the subject adds a topic');
select is(pg_temp.code(pg_temp.tsave('teacher', 'trig', 1, 'gcse', 'Trigonometry 2')), 'ok', 'and renames it');
select is(pg_temp.code(pg_temp.tlist('teacher', 1, 'gcse')), 'ok', 'and lists the subject''s topics');
select is(pg_temp.code(pg_temp.retire('teacher', 'trig', true)), 'ok', 'and retires one');
select is(pg_temp.code(pg_temp.retire('teacher', 'trig', false)), 'ok', 'and brings it back');
select is(array[pg_temp.addt('b', 'teacher', 2, 'gcse', 'Teacher in the wrong subject'),
                pg_temp.addt('b', 'teacher2', 1, 'gcse', 'Teacher of another subject'),
                pg_temp.addt('b', 'tutor', 1, 'gcse', 'Tutor'), pg_temp.addt('b', 'corrector', 1, 'gcse', 'Corrector'),
                pg_temp.addt('b', 'student', 1, 'gcse', 'Student'), pg_temp.addt('b', 'parent', 1, 'gcse', 'Parent')],
  array['forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden'],
  'a teacher of another subject, a tutor, a corrector, a student and a parent cannot add topics');
select is(array[pg_temp.code(pg_temp.tsave('teacher2', 'alg', 1, 'gcse', 'Nope')), pg_temp.code(pg_temp.tsave('tutor', 'alg', 1, 'gcse', 'Nope')),
                pg_temp.code(pg_temp.tsave('student', 'alg', 1, 'gcse', 'Nope'))],
  array['forbidden', 'forbidden', 'forbidden'], 'nor rename them');
select is(array[pg_temp.code(pg_temp.tlist('teacher2', 1, 'gcse')), pg_temp.code(pg_temp.tlist('tutor', 1, 'gcse')),
                pg_temp.code(pg_temp.tlist('corrector', 1, 'gcse')), pg_temp.code(pg_temp.tlist('student', 1, 'gcse')),
                pg_temp.code(pg_temp.tlist('parent', 1, 'gcse'))],
  array['forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden'], 'nor list them');
select is(array[pg_temp.code(pg_temp.retire('teacher2', 'alg', true)), pg_temp.code(pg_temp.retire('tutor', 'alg', true)),
                pg_temp.code(pg_temp.retire('parent', 'alg', true))],
  array['forbidden', 'forbidden', 'forbidden'], 'nor retire them');
select is(array[pg_temp.code(pg_temp.reorder('teacher2', 1, 'gcse', array['alg', 'geo', 'num', 'trig'])),
                pg_temp.code(pg_temp.reorder('student', 1, 'gcse', array['alg', 'geo', 'num', 'trig']))],
  array['forbidden', 'forbidden'], 'nor reorder them');
select is(array[pg_temp.seen('admin', 'topics') > 0, pg_temp.seen('teacher', 'topics') = 0, pg_temp.seen('student', 'topics') = 0,
                pg_temp.seen('admin', 'question_topics') = 0, pg_temp.seen('parent', 'question_topics') = 0],
  array[true, true, true, true, true], 'only an admin reads the topics table directly');

-- ---------------------------------------------------------------------------------------------
-- reorder_needs_the_whole_list
-- ---------------------------------------------------------------------------------------------
select is(pg_temp.names(pg_temp.tlist('admin', 1, 'gcse')), 'Algebra 1:1,Geometry:2,Number:3,Trigonometry 2:4', 'the list before reordering');
select is(pg_temp.code(pg_temp.reorder('admin', 1, 'gcse', array['alg', 'geo', 'num'])), 'invalid_input', 'a list missing a topic is invalid_input');
select is(pg_temp.code(pg_temp.reorder('admin', 1, 'gcse', array['alg', 'geo', 'num', 'trig', 'trig'])), 'invalid_input', 'a topic twice is invalid_input');
select is(pg_temp.code(pg_temp.reorder('admin', 1, 'gcse', array['alg', 'geo', 'num', 'alg_a'])), 'invalid_input', 'a topic of another level is invalid_input');
select is(pg_temp.code(pg_temp.reorder('admin', 1, 'gcse', array['alg', 'geo', 'num', 'nobody'])), 'invalid_input', 'an unknown topic is invalid_input');
select is(pg_temp.names(pg_temp.tlist('admin', 1, 'gcse')), 'Algebra 1:1,Geometry:2,Number:3,Trigonometry 2:4', 'a refused reorder changes nothing');
select is(pg_temp.code(pg_temp.reorder('admin', 1, 'gcse', array['trig', 'num', 'geo', 'alg'])), 'ok', 'the whole list in a new order is accepted');
select is(pg_temp.names(pg_temp.tlist('admin', 1, 'gcse')), 'Trigonometry 2:1,Number:2,Geometry:3,Algebra 1:4', 'positions follow the new order');
select is(pg_temp.code(pg_temp.reorder('teacher', 1, 'gcse', array['alg', 'geo', 'num', 'trig'])), 'ok', 'a teacher of the subject reorders too');
select is((select count(*)::int from public.audit_log a where a.action = 'topics_reordered' and a.target_type = 'topic'
           and a.target_id is null and a.reason is null), 2, 'each reorder is audited as topics_reordered');

-- ---------------------------------------------------------------------------------------------
-- the 200 topic cap counts retired topics
-- ---------------------------------------------------------------------------------------------
insert into public.topics (subject_id, level, name, position, retired_at)
select 2, 'year_8', 'Filler ' || i, i, case when i % 2 = 0 then now() end from generate_series(1, 199) i;
select is(pg_temp.addt('last', 'admin', 2, 'year_8', 'The 200th'), 'ok', 'the 200th topic of a subject and level is accepted');
select is(pg_temp.addt('over', 'admin', 2, 'year_8', 'The 201st'), 'too_many', 'the 201st is too_many (retired ones count)');

-- ---------------------------------------------------------------------------------------------
-- level_required_before_tagging
-- ---------------------------------------------------------------------------------------------
select is(pg_temp.code(pg_temp.get('admin', 'e0')), 'level_required', 'exam_topics_get needs a level');
select is(pg_temp.code(pg_temp.tags('admin', 'e0', '[]')), 'level_required', 'exam_topics_save needs a level');

-- ---------------------------------------------------------------------------------------------
-- only_questions_with_marks_take_topics
-- ---------------------------------------------------------------------------------------------
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '2', array['alg'])))), 'invalid_input', 'a question with parts (Q2) takes no topic');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '2(a)', array['alg'])))), 'ok', 'a part (Q2(a)) takes a topic');
select is(pg_temp.has('e', '2(a)'), 'Algebra 1', 'and carries it');
select is((select string_agg(x ->> 'label', ',' order by o) from jsonb_array_elements(pg_temp.get('admin', 'e') -> 'questions') with ordinality t(x, o)),
  '1,2(a),2(b),3,4', 'exam_topics_get lists the questions that carry marks, in paper order, labelled as the marking screen shows them');
select is((select x -> 'topic_ids' from jsonb_array_elements(pg_temp.get('admin', 'e') -> 'questions') x where x ->> 'label' = '2(a)'),
  jsonb_build_array(pg_temp.k('alg')), 'and each question''s topic ids');
select is((select (x ->> 'max_mark')::numeric from jsonb_array_elements(pg_temp.get('admin', 'e') -> 'questions') x where x ->> 'label' = '2(b)'),
  5::numeric, 'and its mark');
select is((select string_agg(x ->> 'name' || ':' || (x ->> 'retired'), ',' order by o)
           from jsonb_array_elements(pg_temp.get('admin', 'e') -> 'topics') with ordinality t(x, o)),
  'Algebra 1:false,Geometry:false,Number:false,Trigonometry 2:false', 'and the subject and level''s topics in position order');
select is(pg_temp.get('admin', 'e') ->> 'level', 'gcse', 'and the exam''s level');
select is(array[pg_temp.code(pg_temp.get('teacher', 'e')), pg_temp.code(pg_temp.get('teacher2', 'e')), pg_temp.code(pg_temp.get('tutor', 'e')),
                pg_temp.code(pg_temp.get('student', 'e')), pg_temp.code(pg_temp.get('parent', 'e'))],
  array['ok', 'forbidden', 'forbidden', 'forbidden', 'forbidden'], 'a teacher of the subject reads it; others are forbidden');
select is(array[pg_temp.code(pg_temp.tags('teacher', 'e', '[]')), pg_temp.code(pg_temp.tags('teacher2', 'e', '[]')),
                pg_temp.code(pg_temp.tags('tutor', 'e', '[]')), pg_temp.code(pg_temp.tags('corrector', 'e', '[]')),
                pg_temp.code(pg_temp.tags('student', 'e', '[]')), pg_temp.code(pg_temp.tags('parent', 'e', '[]'))],
  array['ok', 'forbidden', 'forbidden', 'forbidden', 'forbidden', 'forbidden'], 'a teacher of the subject tags; others are forbidden');
select is(array[pg_temp.code(pg_temp.as('admin', format('select public.exam_topics_get(%L::uuid)', gen_random_uuid()))),
                pg_temp.code(pg_temp.as('admin', format('select public.exam_topics_save(%L::uuid, ''[]'')', gen_random_uuid())))],
  array['not_found', 'not_found'], 'an unknown exam is not_found');

-- ---------------------------------------------------------------------------------------------
-- topics_must_match_the_exams_subject_and_level
-- ---------------------------------------------------------------------------------------------
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '1', array['alg_a'])))), 'invalid_input', 'a topic of another level is refused');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '1', array['alg_s2'])))), 'invalid_input', 'a topic of another subject is refused');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(jsonb_build_object('question_id', pg_temp.q('e', '1'),
  'topic_ids', jsonb_build_array(gen_random_uuid()))))), 'invalid_input', 'an unknown topic is refused');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(jsonb_build_object('question_id', pg_temp.q('e2', '1'),
  'topic_ids', jsonb_build_array(pg_temp.k('alg')))))), 'invalid_input', 'a question of another exam is refused');
select is(array[pg_temp.code(pg_temp.tags('admin', 'e', '{}')), pg_temp.code(pg_temp.tags('admin', 'e', '[1]')),
                pg_temp.code(pg_temp.tags('admin', 'e', '[{"question_id": "nope", "topic_ids": []}]')),
                pg_temp.code(pg_temp.tags('admin', 'e', '[{"question_id": null, "topic_ids": []}]')),
                pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(jsonb_build_object('question_id', pg_temp.q('e', '1'), 'topic_ids', '["nope"]'::jsonb)))),
                pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(jsonb_build_object('question_id', pg_temp.q('e', '1'), 'topic_ids', 'null'::jsonb))))],
  array['invalid_input', 'invalid_input', 'invalid_input', 'invalid_input', 'invalid_input', 'invalid_input'], 'a badly shaped list is invalid_input');
select is(pg_temp.has('e', '1'), '', 'a refused save changes nothing');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '1', array['geo']),
  pg_temp.tg('e', '3', array['alg_a'])))), 'invalid_input', 'one bad entry refuses the whole save');
select is(pg_temp.has('e', '1'), '', 'and the good entry was not saved either');
select is(pg_temp.code(pg_temp.tags('admin', 'e2', jsonb_build_array(pg_temp.tg('e2', '1', array['alg_s2'])))), 'ok', 'the exam''s own subject and level is fine');

-- ---------------------------------------------------------------------------------------------
-- five_topics_at_most
-- ---------------------------------------------------------------------------------------------
select is(array[pg_temp.addt('t5', 'admin', 1, 'gcse', 'Five'), pg_temp.addt('t6', 'admin', 1, 'gcse', 'Six')], array['ok', 'ok'], 'two more topics for the limit');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '1', array['alg', 'geo', 'num', 'trig', 't5', 't6'])))),
  'invalid_input', 'six topics on a question are refused');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '1', array['alg', 'geo', 'num', 'trig', 't5'])))),
  'ok', 'five are accepted');
select is(pg_temp.has('e', '1'), 'Algebra 1,Five,Geometry,Number,Trigonometry 2', 'and saved');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '3', array['alg', 'alg'])))), 'invalid_input', 'a topic twice on a question is refused');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '3', array['alg']), pg_temp.tg('e', '3', array['geo'])))),
  'invalid_input', 'a question listed twice is refused');
select is((pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '1', array['alg', 'geo']), pg_temp.tg('e', '2(b)', array['num']))) ->> 'tagged')::int,
  3, 'only the listed questions change: tagged counts Q1, Q2(a) and Q2(b)');
select is(array[pg_temp.has('e', '1'), pg_temp.has('e', '2(a)'), pg_temp.has('e', '2(b)')], array['Algebra 1,Geometry', 'Algebra 1', 'Number'],
  'the listed question''s set is replaced and the unlisted one is left alone');
select is((pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '1', array[]::text[]))) ->> 'tagged')::int, 2, 'an empty list clears a question');
select is(pg_temp.has('e', '1'), '', 'and it carries nothing');
select is(pg_temp.audits('exam_topics_saved') >= 1 and (select count(*) from public.audit_log a where a.action = 'exam_topics_saved'
  and a.target_type = 'exam' and a.target_id = pg_temp.k('e') and a.reason is null) >= 1, true, 'saving is audited as exam_topics_saved on the exam');

-- ---------------------------------------------------------------------------------------------
-- retired_topic_stays_but_cannot_be_added
-- ---------------------------------------------------------------------------------------------
select is(pg_temp.addt('old', 'admin', 1, 'gcse', 'Old topic'), 'ok', 'a topic to retire');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '3', array['old'])))), 'ok', 'it is tagged on Q3 while live');
select is(pg_temp.code(pg_temp.retire('admin', 'old', true)), 'ok', 'it is retired');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '3', array['old', 'alg'])))), 'ok', 'Q3 keeps its retired topic and gains another');
select is(pg_temp.has('e', '3'), 'Algebra 1,Old topic', 'both are on Q3');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '4', array['old'])))), 'retired_topic', 'a retired topic cannot be added to another question');
select is(pg_temp.has('e', '4'), '', 'and Q4 carries nothing');
select is((select x ->> 'retired' from jsonb_array_elements(pg_temp.get('admin', 'e') -> 'topics') x where x ->> 'name' = 'Old topic'), 'true', 'exam_topics_get flags the retired topic');
select is((select (x ->> 'questions')::int || ':' || (x ->> 'retired') from jsonb_array_elements(pg_temp.tlist('admin', 1, 'gcse') -> 'topics') x where x ->> 'name' = 'Old topic'),
  '1:true', 'topics_list says it is retired and on one question');
select is(pg_temp.code(pg_temp.tsave('admin', 'old', 1, 'gcse', 'Old topic renamed')), 'ok', 'a retired topic can be renamed');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '3', array['alg'])))), 'ok', 'a question can drop a retired topic');
select is(pg_temp.code(pg_temp.retire('admin', 'old', false)), 'ok', 'a retired topic is brought back');
select is(pg_temp.code(pg_temp.tags('admin', 'e', jsonb_build_array(pg_temp.tg('e', '4', array['old'])))), 'ok', 'and can be added again');
select is(array[pg_temp.audits('topic_retired'), pg_temp.audits('topic_restored')], array[2, 2], 'retiring and restoring are audited');
select is(array[pg_temp.code(pg_temp.retire('admin', 'old', null)), pg_temp.code(pg_temp.as('admin', format('select public.topic_retire(%L::uuid, true)', gen_random_uuid())))],
  array['invalid_input', 'not_found'], 'topic_retire checks its input and the id');
select throws_ok($$delete from public.topics where id = (select id from public.topics where name = 'Old topic renamed')$$,
  null, null, 'a topic that is in use cannot be deleted');

-- ---------------------------------------------------------------------------------------------
-- tagging_allowed_after_publication
-- ---------------------------------------------------------------------------------------------
select is(pg_temp.code(pg_temp.as('admin', format('select public.results_prepare(%L)', pg_temp.k('pub')))), 'ok', 'results are prepared');
select is(pg_temp.code(pg_temp.as('admin', format('select public.results_publish(%L, (select version from public.exam_results where exam_id = %L), null, null)',
  pg_temp.k('pub'), pg_temp.k('pub')))), 'ok', 'and published');
select is((select state::text from public.exam_results where exam_id = pg_temp.k('pub')), 'published', 'the exam''s results are published');
select is(pg_temp.code(pg_temp.tags('admin', 'pub', jsonb_build_array(pg_temp.tg('pub', '1', array['alg', 'geo'])))), 'ok', 'a published exam can be tagged');
select is(pg_temp.code(pg_temp.tags('teacher', 'pub', jsonb_build_array(pg_temp.tg('pub', '3', array['num'])))), 'ok', 'by a teacher of the subject');
select is(pg_temp.has('pub', '1'), 'Algebra 1,Geometry', 'and the tags are there');

-- ---------------------------------------------------------------------------------------------
-- tags_survive_a_structure_save
-- ---------------------------------------------------------------------------------------------
select is(pg_temp.code(pg_temp.tags('admin', 'kept', jsonb_build_array(pg_temp.tg('kept', '1', array['alg']), pg_temp.tg('kept', '2(a)', array['geo', 'num'])))),
  'ok', 'an exam is tagged on Q1 and Q2(a)');
create temp table before_ids as select question_id, label from public.results_questions(pg_temp.k('kept'));
select is(pg_temp.code(pg_temp.sset('kept', null, null)), 'ok', 'the same structure is saved again');
select is((select count(*)::int from public.results_questions(pg_temp.k('kept')) q join before_ids b using (question_id, label)), 4, 'the questions keep their ids');
select is(array[pg_temp.has('kept', '1'), pg_temp.has('kept', '2(a)')], array['Algebra 1', 'Geometry,Number'], 'and their tags');

select is(pg_temp.code(pg_temp.tags('admin', 's', jsonb_build_array(pg_temp.tg('s', '1', array['alg']), pg_temp.tg('s', '2(b)', array['geo'])))), 'ok',
  'an exam whose marking has not opened is tagged on Q1 and Q2(b)');
create temp table s_q1 as select pg_temp.q('s', '1') as id;
select is(pg_temp.code(pg_temp.sset('s', '1', null)), 'ok', 'a structure save removes Q1');
select is((select count(*)::int from public.question_topics qt where qt.question_id = (select id from s_q1)), 0, 'the removed question loses its tags');
select is(pg_temp.has('s', '2(b)'), 'Geometry', 'a question that stays keeps its tags');
select is((select count(*)::int from public.topics where id = pg_temp.k('alg')), 1, 'and the topic itself is not touched');

-- ---------------------------------------------------------------------------------------------
-- level_change_leaves_old_tags_unread (final review I1): after the exam's level changes, its GCSE tags stay in the table
-- but exam_topics_get does not return them, so they do not count towards the five; a save with the new level's topics
-- succeeds and drops them; set back to GCSE, a tag that was never saved over is read again.
-- ---------------------------------------------------------------------------------------------
insert into kv values ('lv', tests.marking_exam(1));
select tests.structure(pg_temp.k('lv'));
update public.exams set level = 'gcse' where id = pg_temp.k('lv');
select is(pg_temp.code(pg_temp.tags('admin', 'lv', jsonb_build_array(pg_temp.tg('lv', '1', array['alg', 'geo', 'num', 'trig', 't5']),
  pg_temp.tg('lv', '2(a)', array['geo'])))), 'ok', 'an exam is tagged at GCSE: five topics on Q1, one on Q2(a)');
select is(pg_temp.code(pg_temp.as('admin', format('select public.exam_level_series_set(%L::uuid, %L, null::uuid)', pg_temp.k('lv'), 'a_level'))),
  'ok', 'the exam''s level is changed to A level');
select is(array[pg_temp.has('lv', '1'), pg_temp.has('lv', '2(a)')], array['Algebra 1,Five,Geometry,Number,Trigonometry 2', 'Geometry'],
  'the GCSE tags are not deleted');
select is((select count(*)::int from jsonb_array_elements(pg_temp.get('admin', 'lv') -> 'questions') x, jsonb_array_elements(x -> 'topic_ids') y),
  0, 'exam_topics_get returns no GCSE tag on any question');
select is((select string_agg(x ->> 'name', ',' order by o) from jsonb_array_elements(pg_temp.get('admin', 'lv') -> 'topics') with ordinality t(x, o)),
  'Algebra', 'and offers the A level topics');
select is(pg_temp.code(pg_temp.tags('admin', 'lv', jsonb_build_array(pg_temp.tg('lv', '1', array['alg_a'])))), 'ok',
  'a save with the A level topic succeeds on the question that carried five GCSE ones');
select is(array[pg_temp.has('lv', '1'), pg_temp.has('lv', '2(a)')], array['Algebra', 'Geometry'],
  'the save drops Q1''s GCSE tags; Q2(a), not sent, keeps its own');
select is((select x -> 'topic_ids' from jsonb_array_elements(pg_temp.get('admin', 'lv') -> 'questions') x where x ->> 'label' = '1'),
  jsonb_build_array(pg_temp.k('alg_a')), 'exam_topics_get returns the new tag');
select is(pg_temp.code(pg_temp.as('admin', format('select public.exam_level_series_set(%L::uuid, %L, null::uuid)', pg_temp.k('lv'), 'gcse'))),
  'ok', 'the level is set back to GCSE');
select is(array[(select x -> 'topic_ids' from jsonb_array_elements(pg_temp.get('admin', 'lv') -> 'questions') x where x ->> 'label' = '2(a)'),
                (select x -> 'topic_ids' from jsonb_array_elements(pg_temp.get('admin', 'lv') -> 'questions') x where x ->> 'label' = '1')],
  array[jsonb_build_array(pg_temp.k('geo')), '[]'::jsonb], 'Q2(a)''s GCSE tag is read again; Q1''s A level tag is not');

select * from finish();
rollback;
