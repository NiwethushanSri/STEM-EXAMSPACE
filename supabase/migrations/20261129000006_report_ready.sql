-- ---------------------------------------------------------------------------------------------
-- Phase 4B, Task 11: "Tell parents" when an exam series is finished, and the email that tells them.
--
-- An admin or owner finishes a series (exam_series_finish, 20261129000001), then tells parents: one email per child per
-- series, saying the progress report now includes that series. Two functions, both admins and owners only (forbidden for
-- anyone else, checked first):
--   series_tell_parents_preview(p_series)    {ok, children, parents, already_told}. children: the children the next press
--                                            would tell; parents: the distinct active parents linked to them; already_told:
--                                            the children who already have a report_ready notice for the series.
--   series_tell_parents(p_series, p_children) {ok, queued}. p_children is the preview's children as the admin saw it.
--                                            Answers, in this order: forbidden; invalid_input (a null series, or a null or
--                                            negative count); not_found (no such series); not_finished (the series has no
--                                            finished_at); count_changed (p_children is not what the preview would say now).
--                                            Then one notice per child, queued = the notices actually inserted (the unique
--                                            index and on conflict do nothing make a double press, or two admins at once, safe).
--                                            Pressing again with nothing new answers {ok, queued: 0} (p_children 0).
--                                            One audit_log row when at least one notice is queued: action series_parents_told,
--                                            target_type exam_series (as every series row), target_id the series, reason
--                                            "12 children" (or "1 child").
-- A child counts, in the preview and for a notice, only when all of these hold: they have a published result on an exam of the
-- series (published as staff_can_see and results_family_rows spell it: exam_results.state = 'published' and the result's
-- version above 0 with its result_versions row; a withdrawn result does not count); they have no report_ready notice for the
-- series yet; they have at least one active linked parent (parent_children joined to an active parent profile); and their own
-- account passes the rule my_children (20261129000003) applies to a child: a profile with the role student (my_children does
-- not look at a child's status, so neither does this). The counting is one internal helper, series_untold_children, which both
-- functions call, so they cannot drift. series_tell_parents takes a per-series advisory lock, recounts with the helper under it
-- and answers count_changed unless the count is p_children, then inserts.
--
-- Notice: script_notices.student_id and script_notices.series_id (both reference their table, on delete cascade); the kind
-- report_ready, owned by both (script_notices_owner), once per child and series (script_notices_once_per_child_series). It is a
-- family notice, handed out, retried and skipped as results_published is. It goes to the child's linked parents who are active
-- when it is sent, never to the student, and to nobody when none is active by then. Its content gains {series_name,
-- child_first_name}: never a mark, a grade or a result.
--
-- Changed, each copied from its latest definition (named below), with the same name, grants and answers; every earlier kind
-- and branch is kept exactly:
--   script_notices_kind_check, script_notices_owner (20261129000005): the kind report_ready (student_id, series_id).
--   script_notice_recipients (20261129000005): a notice with a student_id and a series_id goes to the child's linked parents,
--     active as they are when it is sent.
--   script_notice_content (20261129000005): a notice with a series_id is about no exam; its content gains series_name and
--     child_first_name.
-- Internal (no client role, the service role included): series_untold_children(p_series), the children the next press would
-- tell, as a table of student_id. Added (signed-in users): series_tell_parents_preview, series_tell_parents.
--
-- Lock order: series_tell_parents takes the series' advisory lock, then inserts the notices and the audit row.
-- ---------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------
-- Notices: the kind report_ready, one per child and series.
-- ---------------------------------------------------------------------------------------------
alter table public.script_notices add column student_id uuid references public.profiles (id) on delete cascade;
alter table public.script_notices add column series_id uuid references public.exam_series (id) on delete cascade;
alter table public.script_notices drop constraint script_notices_kind_check;
alter table public.script_notices add constraint script_notices_kind_check
  check (kind in ('receipt', 'needs_attention', 'rejected', 'staff_alert', 'marking_alert', 'marker_paused', 'results_published',
                  'remark_done', 'note_written', 'report_ready'));
alter table public.script_notices drop constraint script_notices_owner;
alter table public.script_notices add constraint script_notices_owner check (
  (kind = 'staff_alert' and exam_id is not null and exception_kind is not null)
  or (kind = 'marking_alert' and exam_id is not null and alert_id is not null)
  or (kind = 'marker_paused' and exam_id is not null)
  or (kind in ('results_published', 'remark_done') and booking_id is not null and exam_id is not null)
  or (kind = 'note_written' and note_id is not null)
  or (kind = 'report_ready' and student_id is not null and series_id is not null)
  or (kind not in ('staff_alert', 'marking_alert', 'marker_paused', 'results_published', 'remark_done', 'note_written', 'report_ready')
      and submission_id is not null));
create unique index script_notices_once_per_child_series on public.script_notices (student_id, series_id) where kind = 'report_ready';

-- ---------------------------------------------------------------------------------------------
-- script_notice_recipients: as 20261129000005, and a report_ready notice goes to the parents linked to its student, active as
-- they are when it is sent. Never the student.
-- ---------------------------------------------------------------------------------------------
create or replace function public.script_notice_recipients(p_notice public.script_notices)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('profile_id', x.id, 'email', x.email, 'first_name', x.first_name)
    order by lower(x.email)), '[]'::jsonb)
  from (
    select distinct on (lower(r.email)) r.id, r.email, r.first_name
    from (
      select p.id, p.email::text as email, p.first_name, 0 as rnk
      from public.home_submissions h
      join public.bookings b on b.id = h.booking_id
      join public.profiles p on p.id = b.student_id and p.status = 'active'
      where p_notice.kind not in ('staff_alert', 'marking_alert', 'marker_paused') and h.id = p_notice.submission_id
      union all
      select p.id, p.email::text, p.first_name, 1
      from public.home_submissions h
      join public.bookings b on b.id = h.booking_id
      join public.parent_children pc on pc.student_id = b.student_id
      join public.profiles p on p.id = pc.parent_id and p.status = 'active'
      where p_notice.kind not in ('staff_alert', 'marking_alert', 'marker_paused') and h.id = p_notice.submission_id
      union all
      select p.id, p.email::text, p.first_name, 0
      from public.bookings b
      join public.profiles p on p.id = b.student_id and p.status = 'active'
      where p_notice.booking_id is not null and b.id = p_notice.booking_id
      union all
      select p.id, p.email::text, p.first_name, 1
      from public.bookings b
      join public.parent_children pc on pc.student_id = b.student_id
      join public.profiles p on p.id = pc.parent_id and p.status = 'active'
      where p_notice.booking_id is not null and b.id = p_notice.booking_id
      union all
      select p.id, p.email::text, p.first_name, 0
      from public.notes n
      join public.profiles p on p.id = n.student_id and p.status = 'active'
      where p_notice.note_id is not null and n.id = p_notice.note_id and n.withdrawn_at is null and n.hidden_at is null
      union all
      select p.id, p.email::text, p.first_name, 1
      from public.notes n
      join public.parent_children pc on pc.student_id = n.student_id
      join public.profiles p on p.id = pc.parent_id and p.status = 'active'
      where p_notice.note_id is not null and n.id = p_notice.note_id and n.withdrawn_at is null and n.hidden_at is null
      union all
      select p.id, p.email::text, p.first_name, 1
      from public.parent_children pc
      join public.profiles p on p.id = pc.parent_id and p.status = 'active'
      where p_notice.kind = 'report_ready' and pc.student_id = p_notice.student_id
      union all
      select p.id, p.email::text, p.first_name, 0
      from public.profiles p
      where p_notice.kind in ('staff_alert', 'marking_alert', 'marker_paused') and p.status = 'active' and p.role in ('owner', 'admin')
      union all
      select p.id, p.email::text, p.first_name, 0
      from public.profiles p
      where p_notice.kind in ('marking_alert', 'marker_paused')
        and public.is_lead_for(p.id, (select e.subject_id from public.exams e where e.id = p_notice.exam_id))
    ) r
    where r.email is not null and r.email <> ''
      and not exists (select 1 from public.script_notices_sent s where s.notice_id = p_notice.id and s.profile_id = r.id)
    order by lower(r.email), r.rnk
  ) x
$$;

-- ---------------------------------------------------------------------------------------------
-- script_notice_content: as 20261129000005, and a notice with a series_id is about no exam; its content gains series_name and
-- child_first_name. Never a mark, a grade or a result.
-- ---------------------------------------------------------------------------------------------
create or replace function public.script_notice_content(p_notice public.script_notices)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sub public.home_submissions%rowtype;
  v_script public.scripts%rowtype;
  v_exam uuid;
  v_label text;
  v_pages int[];
  v_note jsonb := '{}'::jsonb;
begin
  if p_notice.note_id is not null then
    select jsonb_build_object('author_name', n.author_name, 'author_role', n.author_role::text, 'subject', s.name)
    into v_note
    from public.notes n left join public.subjects s on s.id = n.subject_id
    where n.id = p_notice.note_id;
    v_note := coalesce(v_note, '{}'::jsonb);
  elsif p_notice.series_id is not null then
    select jsonb_build_object('series_name', s.name,
                              'child_first_name', (select p.first_name from public.profiles p where p.id = p_notice.student_id))
    into v_note
    from public.exam_series s
    where s.id = p_notice.series_id;
    v_note := coalesce(v_note, '{}'::jsonb);
  elsif p_notice.kind in ('staff_alert', 'marking_alert', 'marker_paused') or p_notice.booking_id is not null then
    v_exam := p_notice.exam_id;
  else
    select * into v_sub from public.home_submissions h where h.id = p_notice.submission_id;
    select b.exam_id into v_exam from public.bookings b where b.id = v_sub.booking_id;
  end if;
  select * into v_script from public.scripts s where s.id = p_notice.script_id;
  select case when coalesce(btrim(e.paper), '') <> '' and position(lower(btrim(e.paper)) in lower(e.title)) = 0
              then e.title || ' ' || btrim(e.paper) else e.title end
  into v_label from public.exams e where e.id = v_exam;
  select coalesce(array_agg(l.copy_page order by l.copy_page), '{}') into v_pages
  from public.script_page_links l where l.script_id = v_script.id and l.version = v_script.version;

  return jsonb_build_object(
    'exam', v_label,
    'script_number', v_script.number,
    'submission_seq', v_sub.seq,
    'at', coalesce(v_sub.checked_at, v_sub.submitted_at, p_notice.created_at),
    'page_count', cardinality(v_pages),
    'pages', to_jsonb(v_pages),
    'exception_kind', p_notice.exception_kind,
    'count', public.script_notice_count(p_notice),
    'alert_kind', (select a.kind from public.marking_alerts a where a.id = p_notice.alert_id)) || v_note;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- series_untold_children: the one place the children are counted (see the header).
-- ---------------------------------------------------------------------------------------------
create function public.series_untold_children(p_series uuid)
returns table (student_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.profiles p
  where p.role = 'student'
    and exists (select 1
                from public.bookings b
                join public.results r on r.booking_id = b.id and r.version > 0
                join public.result_versions v on v.result_id = r.id and v.version = r.version
                join public.exam_results x on x.exam_id = r.exam_id and x.state = 'published'
                join public.exams e on e.id = r.exam_id
                where b.student_id = p.id and e.series_id = p_series)
    and not exists (select 1 from public.script_notices n
                    where n.kind = 'report_ready' and n.student_id = p.id and n.series_id = p_series)
    and exists (select 1 from public.parent_children pc
                join public.profiles pp on pp.id = pc.parent_id and pp.status = 'active'
                where pc.student_id = p.id)
$$;

-- ---------------------------------------------------------------------------------------------
-- series_tell_parents_preview: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.series_tell_parents_preview(p_series uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_series is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if not exists (select 1 from public.exam_series s where s.id = p_series) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  return jsonb_build_object('ok', true,
    'children', (select count(*)::int from public.series_untold_children(p_series)),
    'parents', (select count(distinct pc.parent_id)::int
                from public.series_untold_children(p_series) u
                join public.parent_children pc on pc.student_id = u.student_id
                join public.profiles pp on pp.id = pc.parent_id and pp.status = 'active'),
    'already_told', (select count(distinct n.student_id)::int from public.script_notices n
                     where n.kind = 'report_ready' and n.series_id = p_series));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- series_tell_parents: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.series_tell_parents(p_series uuid, p_children int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_finished timestamptz;
  v_queued int;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_series is null or p_children is null or p_children < 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('series_tell_parents:' || p_series::text, 0));
  select s.finished_at into v_finished from public.exam_series s where s.id = p_series;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_finished is null then
    return jsonb_build_object('ok', false, 'code', 'not_finished');
  end if;
  if (select count(*) from public.series_untold_children(p_series)) <> p_children then
    return jsonb_build_object('ok', false, 'code', 'count_changed');
  end if;
  insert into public.script_notices (kind, student_id, series_id)
  select 'report_ready', u.student_id, p_series from public.series_untold_children(p_series) u
  on conflict (student_id, series_id) where kind = 'report_ready' do nothing;
  get diagnostics v_queued = row_count;
  if v_queued > 0 then
    insert into public.audit_log (actor_id, action, target_type, target_id, reason)
    values (v_actor, 'series_parents_told', 'exam_series', p_series,
            v_queued || case when v_queued = 1 then ' child' else ' children' end);
  end if;
  return jsonb_build_object('ok', true, 'queued', v_queued);
end;
$$;

revoke execute on function public.series_untold_children(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.series_tell_parents_preview(uuid) from public, anon;
revoke execute on function public.series_tell_parents(uuid, int) from public, anon;
grant execute on function public.series_tell_parents_preview(uuid) to authenticated;
grant execute on function public.series_tell_parents(uuid, int) to authenticated;
