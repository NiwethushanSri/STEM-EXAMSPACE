-- ---------------------------------------------------------------------------------------------
-- Phase 4B, Task 2: topics per subject and level, and tagging questions with them.
--
-- Tables (row-level security on; admins read them directly; writes only through the functions below):
--   topics            a named topic of one subject and one level. Names are 1 to 60 characters after trimming and unique
--                     ignoring case within a subject and level (retired topics keep their name). position orders them.
--                     retired_at marks a topic that can stay on questions but can no longer be added to one.
--   question_topics   which topics a question carries. Removing a question removes its tags (on delete cascade); a topic
--                     in use cannot be deleted (on delete restrict).
--
-- Functions (definer, search_path empty; permission is attendance_can_manage for a subject, structure_can_edit for an exam):
--   topics_list(p_subject, p_level)             {ok, topics: [{id, name, position, retired, questions}]} in position order;
--                                               questions = how many questions carry the topic.
--   topic_save(p_id, p_subject, p_level, p_name) {ok, id}; p_id null adds at the end, else renames (subject and level
--                                               must match the stored topic). invalid_input, not_found, conflict,
--                                               too_many (200 per subject and level, retired included). Audited topic_saved.
--   topics_reorder(p_subject, p_level, p_ids)   p_ids is every topic of that subject and level, once each, in the new order
--                                               (else invalid_input). Audited topics_reordered (no target id).
--   topic_retire(p_id, p_retired)               sets or clears retired_at. Audited topic_retired or topic_restored.
--   exam_topics_get(p_exam)                     {ok, subject_id, level, topics: [{id, name, retired}], questions:
--                                               [{question_id, label, max_mark, topic_ids}]}: the subject and level's topics
--                                               in position order and the questions that carry marks (leaves with a
--                                               max_mark) in paper order; level_required when the exam has no level.
--                                               topic_ids holds only topics of the exam's subject and level as they are now:
--                                               a tag left from before a change of level or subject is kept in
--                                               question_topics but not read, so it is not shown and does not count towards
--                                               the five; the question's next save drops it (final review I1).
--   exam_topics_save(p_exam, p_tags)            p_tags = [{question_id, topic_ids}]; only listed questions change, each
--                                               gets exactly its topic_ids (an empty list clears it). {ok, tagged}: how many
--                                               mark-carrying questions carry a topic. invalid_input, level_required,
--                                               retired_topic. Allowed at any time. Audited exam_topics_saved.
-- ---------------------------------------------------------------------------------------------
create table public.topics (
  id uuid primary key default gen_random_uuid(),
  subject_id bigint not null references public.subjects (id) on delete cascade,
  level public.exam_level not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  position int not null,
  retired_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index topics_name_key on public.topics (subject_id, level, lower(btrim(name)));

create trigger topics_touch_updated_at before update on public.topics
  for each row execute function public.touch_updated_at();

create table public.question_topics (
  question_id uuid not null references public.exam_questions (id) on delete cascade,
  topic_id uuid not null references public.topics (id) on delete restrict,
  set_by uuid references public.profiles (id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (question_id, topic_id)
);
create index question_topics_topic_idx on public.question_topics (topic_id);

alter table public.topics enable row level security;
alter table public.question_topics enable row level security;
revoke all on public.topics from anon, authenticated;
revoke all on public.question_topics from anon, authenticated;
grant select on public.topics to authenticated;
grant select on public.question_topics to authenticated;
revoke insert, update, delete, truncate, trigger on public.topics from service_role, anon, authenticated;
revoke insert, update, delete, truncate, trigger on public.question_topics from service_role, anon, authenticated;
create policy topics_select on public.topics for select to authenticated using ((select public.is_staff_admin()));
create policy question_topics_select on public.question_topics for select to authenticated using ((select public.is_staff_admin()));

-- ---------------------------------------------------------------------------------------------
create function public.topics_list(p_subject bigint, p_level text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_subject is null or not public.attendance_can_manage(auth.uid(), p_subject) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_level is null or p_level <> all (enum_range(null::public.exam_level)::text[]) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if not exists (select 1 from public.subjects s where s.id = p_subject) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'topics', coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'position', t.position,
      'retired', t.retired_at is not null,
      'questions', (select count(*)::int from public.question_topics qt where qt.topic_id = t.id)) order by t.position, t.id)
    from public.topics t where t.subject_id = p_subject and t.level = p_level::public.exam_level), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
create function public.topic_save(p_id uuid, p_subject bigint, p_level text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := btrim(p_name);
  v_topic public.topics%rowtype;
  v_subject bigint := p_subject;
  v_level public.exam_level;
  v_id uuid;
begin
  if not (public.is_staff_admin() or public.my_role() = 'teacher') then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_id is not null then
    select * into v_topic from public.topics t where t.id = p_id;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'not_found');
    end if;
    v_subject := v_topic.subject_id;
  end if;
  if v_subject is null or not public.attendance_can_manage(v_actor, v_subject) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_level is null or p_level <> all (enum_range(null::public.exam_level)::text[])
     or v_name is null or char_length(v_name) not between 1 and 60 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  v_level := p_level::public.exam_level;
  if p_id is not null then
    if p_subject is distinct from v_topic.subject_id or v_level <> v_topic.level then
      return jsonb_build_object('ok', false, 'code', 'invalid_input');
    end if;
  elsif not exists (select 1 from public.subjects s where s.id = v_subject) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('topics:' || v_subject || ':' || v_level::text, 0));
  begin
    if p_id is null then
      if (select count(*) from public.topics t where t.subject_id = v_subject and t.level = v_level) >= 200 then
        return jsonb_build_object('ok', false, 'code', 'too_many');
      end if;
      insert into public.topics (subject_id, level, name, position, created_by)
      values (v_subject, v_level, v_name,
        coalesce((select max(t.position) from public.topics t where t.subject_id = v_subject and t.level = v_level), 0) + 1, v_actor)
      returning id into v_id;
    else
      update public.topics t set name = v_name where t.id = p_id returning t.id into v_id;
      if v_id is null then
        return jsonb_build_object('ok', false, 'code', 'not_found');
      end if;
    end if;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'conflict');
  end;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'topic_saved', 'topic', v_id, null);
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
create function public.topics_reorder(p_subject bigint, p_level text, p_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_level public.exam_level;
begin
  if p_subject is null or not public.attendance_can_manage(auth.uid(), p_subject) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_level is null or p_level <> all (enum_range(null::public.exam_level)::text[]) or p_ids is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if not exists (select 1 from public.subjects s where s.id = p_subject) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  v_level := p_level::public.exam_level;
  perform pg_advisory_xact_lock(hashtextextended('topics:' || p_subject || ':' || v_level::text, 0));
  if cardinality(p_ids) <> (select count(*) from public.topics t where t.subject_id = p_subject and t.level = v_level)
     or cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x)
     or exists (select 1 from unnest(p_ids) x
                where x is null or not exists (select 1 from public.topics t
                  where t.id = x and t.subject_id = p_subject and t.level = v_level)) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  update public.topics t set position = u.ord::int
  from unnest(p_ids) with ordinality u(id, ord)
  where t.id = u.id and t.position <> u.ord::int;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (auth.uid(), 'topics_reordered', 'topic', null, null);
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------
create function public.topic_retire(p_id uuid, p_retired boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_topic public.topics%rowtype;
begin
  if not (public.is_staff_admin() or public.my_role() = 'teacher') then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_id is null or p_retired is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  select * into v_topic from public.topics t where t.id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not public.attendance_can_manage(v_actor, v_topic.subject_id) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  update public.topics t set retired_at = case when p_retired then coalesce(t.retired_at, now()) end where t.id = p_id;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, case when p_retired then 'topic_retired' else 'topic_restored' end, 'topic', p_id, null);
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------
create function public.exam_topics_get(p_exam uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_exam public.exams%rowtype;
begin
  if p_exam is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  select * into v_exam from public.exams e where e.id = p_exam;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not public.structure_can_edit(auth.uid(), p_exam) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if v_exam.level is null then
    return jsonb_build_object('ok', false, 'code', 'level_required');
  end if;
  return jsonb_build_object('ok', true, 'subject_id', v_exam.subject_id, 'level', v_exam.level,
    'topics', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'retired', t.retired_at is not null)
                          order by t.position, t.id)
                        from public.topics t where t.subject_id = v_exam.subject_id and t.level = v_exam.level), '[]'::jsonb),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('question_id', q.question_id, 'label', q.label,
                              'max_mark', q.max_mark,
                              'topic_ids', coalesce((select jsonb_agg(qt.topic_id order by qt.topic_id)
                                                     from public.question_topics qt
                                                     join public.topics t on t.id = qt.topic_id
                                                       and t.subject_id = v_exam.subject_id and t.level = v_exam.level
                                                     where qt.question_id = q.question_id), '[]'::jsonb))
                            order by q.path)
                           from public.results_questions(p_exam) q where q.leaf and q.max_mark is not null), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
create function public.exam_topics_save(p_exam uuid, p_tags jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_exam public.exams%rowtype;
  v_pass int;
  v_e jsonb;
  v_q uuid;
  v_ids uuid[];
  v_seen uuid[] := '{}';
  v_t uuid;
  v_topic public.topics%rowtype;
  v_tagged int;
begin
  if p_exam is null or p_tags is null or jsonb_typeof(p_tags) <> 'array' then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  select * into v_exam from public.exams e where e.id = p_exam for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not public.structure_can_edit(v_actor, p_exam) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if v_exam.level is null then
    return jsonb_build_object('ok', false, 'code', 'level_required');
  end if;
  -- Pass 1 checks every entry; pass 2 writes, so a refusal leaves nothing half done.
  for v_pass in 1 .. 2 loop
    for v_e in select x from jsonb_array_elements(p_tags) x loop
      begin
        if jsonb_typeof(v_e) <> 'object' or jsonb_typeof(v_e -> 'topic_ids') is distinct from 'array'
           or jsonb_typeof(v_e -> 'question_id') is distinct from 'string'
           or exists (select 1 from jsonb_array_elements(v_e -> 'topic_ids') y where jsonb_typeof(y) <> 'string') then
          return jsonb_build_object('ok', false, 'code', 'invalid_input');
        end if;
        v_q := (v_e ->> 'question_id')::uuid;
        v_ids := array(select (y #>> '{}')::uuid from jsonb_array_elements(v_e -> 'topic_ids') y);
      exception when invalid_text_representation then
        return jsonb_build_object('ok', false, 'code', 'invalid_input');
      end;
      if v_pass = 1 then
        if v_q = any (v_seen) or cardinality(v_ids) > 5 or cardinality(v_ids) <> (select count(distinct x) from unnest(v_ids) x)
           or not exists (select 1 from public.results_questions(p_exam) rq
                          where rq.question_id = v_q and rq.leaf and rq.max_mark is not null) then
          return jsonb_build_object('ok', false, 'code', 'invalid_input');
        end if;
        v_seen := v_seen || v_q;
        foreach v_t in array v_ids loop
          select * into v_topic from public.topics t where t.id = v_t;
          if not found or v_topic.subject_id <> v_exam.subject_id or v_topic.level <> v_exam.level then
            return jsonb_build_object('ok', false, 'code', 'invalid_input');
          end if;
          if v_topic.retired_at is not null
             and not exists (select 1 from public.question_topics qt where qt.question_id = v_q and qt.topic_id = v_t) then
            return jsonb_build_object('ok', false, 'code', 'retired_topic');
          end if;
        end loop;
      else
        delete from public.question_topics qt where qt.question_id = v_q and qt.topic_id <> all (v_ids);
        insert into public.question_topics (question_id, topic_id, set_by)
        select v_q, x, v_actor from unnest(v_ids) x
        on conflict (question_id, topic_id) do nothing;
      end if;
    end loop;
  end loop;
  select count(*)::int into v_tagged
  from public.results_questions(p_exam) rq
  where rq.leaf and rq.max_mark is not null
    and exists (select 1 from public.question_topics qt where qt.question_id = rq.question_id);
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'exam_topics_saved', 'exam', p_exam, null);
  return jsonb_build_object('ok', true, 'tagged', v_tagged);
end;
$$;

revoke execute on function public.topics_list(bigint, text) from public, anon;
revoke execute on function public.topic_save(uuid, bigint, text, text) from public, anon;
revoke execute on function public.topics_reorder(bigint, text, uuid[]) from public, anon;
revoke execute on function public.topic_retire(uuid, boolean) from public, anon;
revoke execute on function public.exam_topics_get(uuid) from public, anon;
revoke execute on function public.exam_topics_save(uuid, jsonb) from public, anon;
grant execute on function public.topics_list(bigint, text) to authenticated;
grant execute on function public.topic_save(uuid, bigint, text, text) to authenticated;
grant execute on function public.topics_reorder(bigint, text, uuid[]) to authenticated;
grant execute on function public.topic_retire(uuid, boolean) to authenticated;
grant execute on function public.exam_topics_get(uuid) to authenticated;
grant execute on function public.exam_topics_save(uuid, jsonb) to authenticated;
