begin;
create extension if not exists pgtap with schema extensions;
select plan(6);
select tests.assert_no_owner();

-- ---------------------------------------------------------------------------------------------
-- A question's scheme page (20261208000001): saved and read by the structure editor, sent to the marker.
-- Fixtures: an admin, a marker of subject 'ZZ Scheme page', and exam e of that subject (tests.marking_exam) with the
-- test structure and one verified script.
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
-- What exam_structure_get gives, as a draft to save again (the keys are the ids), with each question's scheme page.
create function pg_temp.draft(g jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object('groups', '[]'::jsonb, 'option_groups', '[]'::jsonb,
    'questions', (select jsonb_agg(jsonb_build_object('id', x -> 'id', 'key', x ->> 'id', 'parent_key', x -> 'parent_id',
        'label', x -> 'label', 'max_mark', x -> 'max_mark', 'mark_step', x -> 'mark_step', 'levels', x -> 'levels', 'pages', x -> 'pages',
        'areas', x -> 'areas', 'group_key', null, 'option_group_key', null, 'guidance', x -> 'guidance',
        'alternatives', x -> 'alternatives', 'scheme_page', x -> 'scheme_page', 'points', '[]'::jsonb) order by o)
      from jsonb_array_elements(g -> 'questions') with ordinality t(x, o))) $$;
-- The draft with question p_label's scheme page set to p_page (any JSON).
create function pg_temp.page(d jsonb, p_label text, p_page jsonb) returns jsonb language sql immutable as $$
  select jsonb_set(d, '{questions}', (select jsonb_agg(case when x ->> 'label' = p_label and x ->> 'parent_key' is null
                                                            then x || jsonb_build_object('scheme_page', p_page) else x end order by o)
                                      from jsonb_array_elements(d -> 'questions') with ordinality t(x, o))) $$;
-- Each question's scheme page, by label, from a structure's questions.
create function pg_temp.pages(p_questions jsonb) returns text language sql immutable as $$
  select string_agg((x ->> 'label') || '=' || coalesce(x ->> 'scheme_page', '-'), ' ' order by o)
  from jsonb_array_elements(p_questions) with ordinality t(x, o) $$;
grant execute on function pg_temp.uid(text), pg_temp.k(text), pg_temp.r(text), pg_temp.code(jsonb), pg_temp.draft(jsonb),
  pg_temp.page(jsonb, text, jsonb), pg_temp.pages(jsonb) to public;

insert into public.subjects (name, kind) values ('ZZ Scheme page', 'school');
insert into c values ('admin', tests.create_user('admin', 'active')),
                     ('m1', tests.marker((select id from public.subjects where name = 'ZZ Scheme page')));
insert into kv values ('e', tests.marking_exam((select id from public.subjects where name = 'ZZ Scheme page')));
select tests.structure(pg_temp.k('e'));
select tests.verified_script(pg_temp.k('e'));

-- ---------------------------------------------------------------------------------------------
-- saved_and_read_before_marking_opens
-- ---------------------------------------------------------------------------------------------
select tests.as_user(pg_temp.uid('admin'));
insert into res values ('g0', public.exam_structure_get(pg_temp.k('e')));
insert into res values ('s1', public.exam_structure_save(pg_temp.k('e'), pg_temp.page(pg_temp.draft(pg_temp.r('g0')), '1', '3')));
insert into res values ('g1', public.exam_structure_get(pg_temp.k('e')));
select tests.as_postgres();
select is(pg_temp.pages(pg_temp.r('g0') -> 'questions'), '1=- 2=- a=- b=-', 'no question has a scheme page at first');
select is(array[pg_temp.code(pg_temp.r('s1')), pg_temp.pages(pg_temp.r('g1') -> 'questions')], array['ok', '1=3 2=- a=- b=-'],
  'the admin saves question 1 at scheme page 3, and exam_structure_get gives it back');

-- ---------------------------------------------------------------------------------------------
-- refuses_a_page_that_is_not_1_to_500
-- ---------------------------------------------------------------------------------------------
select tests.as_user(pg_temp.uid('admin'));
select is((select array_agg(pg_temp.code(public.exam_structure_save(pg_temp.k('e'), pg_temp.page(pg_temp.draft(pg_temp.r('g1')), '1', v))) order by n)
           from unnest(array['0', '501', '2.5', '"3"', '-1']::jsonb[]) with ordinality u(v, n)),
  array['invalid_input', 'invalid_input', 'invalid_input', 'invalid_input', 'invalid_input'],
  'a scheme page of 0, 501, 2.5, "3" or -1 is invalid_input');
select tests.as_postgres();
select is((select scheme_page from public.exam_questions where exam_id = pg_temp.k('e') and label = '1' and parent_id is null), 3,
  'a refused save leaves the scheme page as it was');

-- ---------------------------------------------------------------------------------------------
-- changes_after_marking_opens_and_reaches_the_marker
-- ---------------------------------------------------------------------------------------------
select tests.open_marking(pg_temp.k('e'));
select tests.as_user(pg_temp.uid('admin'));
insert into res values ('s2', public.exam_structure_save(pg_temp.k('e'), pg_temp.page(pg_temp.draft(public.exam_structure_get(pg_temp.k('e'))), '2', '4'),
  'Scheme page for question 2'));
select tests.as_postgres();
select is(pg_temp.code(pg_temp.r('s2')), 'ok', 'once marking has opened, an admin can still set a scheme page (with a reason)');

select tests.as_user(pg_temp.uid('m1'));
insert into res values ('next', public.marking_next(pg_temp.k('e')));
insert into res values ('open', public.marking_unit_open((pg_temp.r('next') ->> 'unit_id')::uuid));
select tests.as_postgres();
select is(array[pg_temp.code(pg_temp.r('open')), pg_temp.pages(pg_temp.r('open') #> '{structure,questions}')], array['ok', '1=3 2=4 a=- b=-'],
  'marking_unit_open sends each question''s scheme page to the marker');

select * from finish();
rollback;
