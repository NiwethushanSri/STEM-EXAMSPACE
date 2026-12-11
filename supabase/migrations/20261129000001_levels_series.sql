-- ---------------------------------------------------------------------------------------------
-- Phase 4B, Task 1: a level and a series on exams.
--
-- exam_level: year_8, year_9, gcse, a_level, entrance. exams.level and exams.series_id are null until set.
-- exam_series: a named run of exams ("Autumn 2026 mocks"). Names are 3 to 80 characters after trimming and unique
-- ignoring case. finished_at marks a series that is over; a finished series can still be chosen. Row-level security:
-- admins read it directly; everyone else goes through the functions below. exams.series_id restricts deletion of a
-- series that exams still use (there is no delete function in this task).
--
-- "Teacher" here means an active teacher, as save_exam has it: a pending or profile_incomplete teacher is forbidden, as
-- anyone else is, even with subjects in teacher_subjects (final review M2).
--
--   exam_series_list()                     owner, admin, teacher: {ok, series: [{id, name, finished_at, exams}], more}
--                                          newest first, at most 500; exams is the number of exams in the series.
--   exam_series_save(p_id, p_name)         admins: {ok, id}; p_id null creates. invalid_input, not_found, conflict.
--                                          Audited exam_series_saved.
--   exam_series_finish(p_id, p_finished)   admins: sets or clears finished_at. Audited exam_series_finished or
--                                          exam_series_reopened.
--   exam_level_series_set(p_exam, p_level, p_series)
--                                          admins on any exam at any time; a teacher only on a draft exam of a subject
--                                          in their teacher_subjects (else forbidden). A null level or series clears it.
--                                          invalid_input (unknown level), not_found (unknown exam or series). Audited
--                                          exam_level_series_set (target exam). No reason is asked for.
-- ---------------------------------------------------------------------------------------------
create type public.exam_level as enum ('year_8', 'year_9', 'gcse', 'a_level', 'entrance');

create table public.exam_series (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 80),
  finished_at timestamptz,
  finished_by uuid references public.profiles (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index exam_series_name_key on public.exam_series (lower(btrim(name)));

create trigger exam_series_touch_updated_at before update on public.exam_series
  for each row execute function public.touch_updated_at();

alter table public.exam_series enable row level security;
revoke all on public.exam_series from anon, authenticated;
grant select on public.exam_series to authenticated;
revoke insert, update, delete, truncate, trigger on public.exam_series from service_role, anon, authenticated;
create policy exam_series_select on public.exam_series for select to authenticated using ((select public.is_staff_admin()));

alter table public.exams add column level public.exam_level;
alter table public.exams add column series_id uuid references public.exam_series (id) on delete restrict;
create index exams_series_id_idx on public.exams (series_id) where series_id is not null;

-- ---------------------------------------------------------------------------------------------
create function public.exam_series_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
  v_n int;
begin
  if not (public.is_staff_admin() or exists (select 1 from public.profiles p
                                             where p.id = auth.uid() and p.status = 'active' and p.role = 'teacher')) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'finished_at', x.finished_at, 'exams', x.exams)
    order by x.created_at desc, x.id), '[]'::jsonb), count(*)::int
  into v_rows, v_n
  from (
    select s.id, s.name, s.finished_at, s.created_at,
      (select count(*)::int from public.exams e where e.series_id = s.id) as exams
    from public.exam_series s
    order by s.created_at desc, s.id
    limit 501
  ) x;
  if v_n > 500 then
    -- Drop the 501st row and say there is more.
    return jsonb_build_object('ok', true, 'series', v_rows - 500, 'more', true);
  end if;
  return jsonb_build_object('ok', true, 'series', v_rows, 'more', false);
end;
$$;

-- ---------------------------------------------------------------------------------------------
create function public.exam_series_save(p_id uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := btrim(p_name);
  v_id uuid;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if v_name is null or char_length(v_name) not between 3 and 80 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  begin
    if p_id is null then
      insert into public.exam_series (name, created_by) values (v_name, v_actor) returning id into v_id;
    else
      update public.exam_series s set name = v_name where s.id = p_id returning s.id into v_id;
      if v_id is null then
        return jsonb_build_object('ok', false, 'code', 'not_found');
      end if;
    end if;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'conflict');
  end;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'exam_series_saved', 'exam_series', v_id, null);
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
create function public.exam_series_finish(p_id uuid, p_finished boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_id is null or p_finished is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  update public.exam_series s
  set finished_at = case when p_finished then coalesce(s.finished_at, now()) end,
      finished_by = case when p_finished then coalesce(s.finished_by, v_actor) end
  where s.id = p_id
  returning s.id into v_id;
  if v_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, case when p_finished then 'exam_series_finished' else 'exam_series_reopened' end, 'exam_series', v_id, null);
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------
create function public.exam_level_series_set(p_exam uuid, p_level text, p_series uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_admin boolean := public.is_staff_admin();
  v_exam public.exams%rowtype;
begin
  if not (v_admin or exists (select 1 from public.profiles p
                             where p.id = v_actor and p.status = 'active' and p.role = 'teacher')) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_exam is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  select * into v_exam from public.exams e where e.id = p_exam for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not v_admin and not (v_exam.status = 'draft' and exists (
      select 1 from public.teacher_subjects ts where ts.teacher_id = v_actor and ts.subject_id = v_exam.subject_id)) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_level is not null and p_level <> all (enum_range(null::public.exam_level)::text[]) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if p_series is not null and not exists (select 1 from public.exam_series s where s.id = p_series) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  update public.exams e set level = p_level::public.exam_level, series_id = p_series where e.id = p_exam;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'exam_level_series_set', 'exam', p_exam, null);
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.exam_series_list() from public, anon;
revoke execute on function public.exam_series_save(uuid, text) from public, anon;
revoke execute on function public.exam_series_finish(uuid, boolean) from public, anon;
revoke execute on function public.exam_level_series_set(uuid, text, uuid) from public, anon;
grant execute on function public.exam_series_list() to authenticated;
grant execute on function public.exam_series_save(uuid, text) to authenticated;
grant execute on function public.exam_series_finish(uuid, boolean) to authenticated;
grant execute on function public.exam_level_series_set(uuid, text, uuid) to authenticated;
