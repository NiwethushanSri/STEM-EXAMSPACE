-- ---------------------------------------------------------------------------------------------
-- Phase 4B, Task 7: what teachers, tutors and admins read, and the staff pictures.
--
-- Staff read what families read: the published result (the latest result_versions row of a result on an exam whose results
-- are published now, never a prepared, scheduled or withdrawn one), by the same code. Nothing here returns money, a student
-- photo, a remark block, a marker's id or name, lead_note, sent_back_note, review notes or an audit reason. The staff
-- functions take an id and answer not_found, exactly as for an id that does not exist, to everyone who may not see the item,
-- whatever their role (a corrector, student or parent included); the two lists answer forbidden to a role they do not serve.
--
-- Who sees what (staff_can_see): an active owner or admin sees every student. An active tutor sees the students linked to
-- them in tutor_students, in every subject. An active teacher sees a student's results in the subjects the teacher is
-- linked to in teacher_subjects, and only when the student has a published result on an exam of that subject. Never a
-- corrector, student or parent.
--
-- Changed, each copied from its latest definition (my_result 20261126000007, result_script_get 20261126000009,
-- result_picture_paths 20261126000004), with the same name, grants, family check and answers:
--   my_result            the family check, the "being checked" answer and the remark block stay here; the published answer is
--                        made by result_view (below), with remark added. Nothing else changed.
--   result_script_get    the family check stays here; the script is made by result_script_view. Nothing else changed.
--   result_picture_paths the family check stays here; the paths are made by result_picture_paths_of. Nothing else changed.
-- Internal (no client role, the service role included):
--   result_view(p_booking)                  the published answer of my_result for the booking, from the latest published
--                                           version, with no access check and no remark; null unless the booking has a
--                                           published result.
--   result_script_of(p_booking)             the script id result_script_shown gives, with no access check: the booking's own
--                                           script, checked, present and published, every piece finally marked; or null.
--   result_script_view(p_booking)           result_script_get's answer with no access check ({ok, pages, annotations}, or
--                                           not_available).
--   result_picture_paths_of(p_booking, p_pages)
--                                           result_picture_paths with no access check.
--   staff_can_see(p_student, p_subject)     see above. A null subject asks about the student as a whole (an admin, or the
--                                           student's tutor).
--   staff_can_see_result(p_booking)         the booking has a published result and staff_can_see its student and subject.
-- Added (signed-in users; each answers not_found to anyone who may not see the item):
--   staff_progress(p_student)               my_progress's answer plus viewer {role, can_write_notes}; only the points
--                                           staff_can_see allows, and only the topics, series and option groups those points
--                                           refer to. not_found when no point may be seen and the caller is not an admin or
--                                           the student's tutor. The student block also holds last_name.
--   staff_result(p_booking)                 result_view plus student_id and last_name.
--   staff_result_extras(p_booking)          my_result_extras for a result staff may see.
--   staff_result_script_get(p_booking)      result_script_view, writing one audit_log row (result_script_viewed, booking, no
--                                           reason) each time it returns the script and none when it refuses.
--   staff_result_picture_paths(p_booking, p_pages)
--                                           (page_id, path) as result_picture_paths: no rows wherever it would refuse.
--   tutor_students_list()                   tutors only (forbidden otherwise): their students, with the number of their
--                                           published results, 500 at most.
--   teacher_results_exams()                 teachers (their subjects), owners and admins (all) only (forbidden otherwise): the
--                                           published exams, newest first, with the number of published results, 500 at most.
--   teacher_results(p_exam)                 the published results of one exam, 2,000 at most; not_found for an exam that is
--                                           not published or that the caller may not see (another subject's, or any exam to a
--                                           tutor, corrector, student or parent).
-- ---------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------
-- Internal: the published answer of my_result, with no access check and no remark (see the header).
-- ---------------------------------------------------------------------------------------------
create function public.result_view(p_booking uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_min int := public.result_cohort_min();
  v_f record;
  v_ranked boolean;
  v_cohort jsonb;
  v_questions jsonb := '[]'::jsonb;
begin
  select b.id as booking_id, r.exam_id, p.first_name, d.index_number,
    case when coalesce(btrim(e.paper), '') <> '' and position(lower(btrim(e.paper)) in lower(e.title)) = 0
         then e.title || ' ' || btrim(e.paper) else e.title end as exam_title,
    e.exam_code, s.name as subject, e.starts_at, v.snapshot as shown, v.published_at, v.version
  into v_f
  from public.bookings b
  join public.results r on r.booking_id = b.id and r.version > 0
  join public.result_versions v on v.result_id = r.id and v.version = r.version
  join public.exam_results er on er.exam_id = r.exam_id and er.state = 'published'
  join public.exams e on e.id = r.exam_id
  left join public.subjects s on s.id = e.subject_id
  left join public.profiles p on p.id = b.student_id
  left join public.student_details d on d.profile_id = b.student_id
  where b.id = p_booking;
  if not found then
    return null;
  end if;

  v_ranked := v_f.shown ->> 'rank' is not null and coalesce((v_f.shown ->> 'rank_cohort')::int, 0) >= v_min;
  select x.cohort into v_cohort from public.exam_results x
  where x.exam_id = v_f.exam_id and coalesce((x.cohort ->> 'present')::int, 0) >= v_min;
  select coalesce(jsonb_agg(jsonb_build_object(
           'question_id', m -> 'question_id', 'label', q.label, 'max_mark', q.max_mark, 'mark', m -> 'mark',
           'not_attempted', m -> 'not_attempted', 'changed_on_review', m -> 'changed_on_review',
           'cohort_average', (select c -> 'average' from jsonb_array_elements(v_cohort -> 'questions') c
                              where c ->> 'question_id' = m ->> 'question_id' limit 1))
         order by q.path nulls last, t.o), '[]'::jsonb)
  into v_questions
  from jsonb_array_elements(v_f.shown -> 'question_marks') with ordinality t(m, o)
  left join public.results_questions(v_f.exam_id) q on q.question_id = (t.m ->> 'question_id')::uuid;

  return jsonb_build_object(
    'ok', true,
    'booking_id', v_f.booking_id,
    'first_name', v_f.first_name,
    'index_number', v_f.index_number,
    'exam_title', v_f.exam_title,
    'exam_code', v_f.exam_code,
    'subject', v_f.subject,
    'starts_at', v_f.starts_at,
    'sitting', v_f.shown -> 'sitting',
    'state', 'published',
    'status', v_f.shown -> 'status',
    'total', v_f.shown -> 'total',
    'max_total', v_f.shown -> 'max_total',
    'percentage', v_f.shown -> 'percentage',
    'grade', v_f.shown -> 'grade',
    'rank', case when v_ranked then v_f.shown -> 'rank' end,
    'rank_cohort', case when v_ranked then v_f.shown -> 'rank_cohort' end,
    'cohort', case when v_cohort is not null then jsonb_build_object('present', v_cohort -> 'present',
      'average', v_cohort -> 'average', 'lower_quartile', v_cohort -> 'lower_quartile',
      'upper_quartile', v_cohort -> 'upper_quartile') end,
    'questions', v_questions,
    'published_at', v_f.published_at,
    'version', v_f.version,
    'remarked', v_f.shown -> 'remarked');
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- my_result: as 20261126000007, and (Phase 4B) the published answer comes from result_view, with remark added. The family
-- check, the "being checked" answer and the remark block are as they were. Nothing else changed.
-- ---------------------------------------------------------------------------------------------
create or replace function public.my_result(p_booking uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_f record;
  v_fee int;
  v_closes timestamptz;
  v_q public.remark_requests%rowtype;
  v_remark jsonb;
begin
  select * into v_f from public.results_family_rows() f where f.booking_id = p_booking;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- The re-mark (Task 8): the family's own request, or whether one may be asked for.
  select x.remark_fee_pence, public.remark_closes_at(x.first_published_at) into v_fee, v_closes
  from public.exam_results x where x.exam_id = v_f.exam_id;
  select * into v_q from public.remark_requests q where q.booking_id = p_booking and q.state <> 'cancelled';
  if v_q.id is not null then
    v_remark := jsonb_build_object('request_id', v_q.id, 'state', v_q.state, 'fee_pence', v_q.fee_pence, 'can_request', false, 'closes_at', v_closes,
      'requested_at', v_q.requested_at, 'done_at', v_q.done_at, 'changed', case when v_f.published then v_q.changed end);
  elsif v_f.published and v_f.shown ->> 'status' = 'present' and v_fee is not null then
    v_remark := jsonb_build_object('request_id', null, 'state', null, 'fee_pence', v_fee,
      'can_request', public.remark_refusal(p_booking, public.paper_clock(null)) is null, 'closes_at', v_closes,
      'requested_at', null, 'done_at', null, 'changed', null);
  end if;

  if v_f.published then
    return public.result_view(p_booking) || jsonb_build_object('remark', v_remark);
  end if;
  return jsonb_build_object(
    'ok', true,
    'booking_id', v_f.booking_id,
    'first_name', v_f.first_name,
    'index_number', v_f.index_number,
    'exam_title', v_f.exam_title,
    'exam_code', v_f.exam_code,
    'subject', v_f.subject,
    'starts_at', v_f.starts_at,
    'sitting', v_f.shown -> 'sitting',
    'state', 'being_checked',
    'status', v_f.shown -> 'status',
    'total', v_f.shown -> 'total',
    'max_total', v_f.shown -> 'max_total',
    'percentage', v_f.shown -> 'percentage',
    'grade', v_f.shown -> 'grade',
    'rank', null,
    'rank_cohort', null,
    'cohort', null,
    'questions', '[]'::jsonb,
    'published_at', v_f.published_at,
    'version', v_f.version,
    'remarked', v_f.shown -> 'remarked',
    'remark', v_remark);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal: the script id of a booking whose script may be shown (see the header): the booking's own script, checked, on
-- a published result whose published status is present, with at least one piece and every piece finally marked.
-- ---------------------------------------------------------------------------------------------
create function public.result_script_of(p_booking uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
  from public.bookings b
  join public.results r on r.booking_id = b.id and r.version > 0
  join public.result_versions v on v.result_id = r.id and v.version = r.version
  join public.exam_results er on er.exam_id = r.exam_id and er.state = 'published'
  join public.scripts s on s.id = r.script_id and s.booking_id = b.id
  where b.id = p_booking and v.snapshot ->> 'status' = 'present' and s.state = 'checked'
    and exists (select 1 from public.marking_units u where u.script_id = s.id)
    and not exists (select 1 from public.marking_units u
                    where u.script_id = s.id
                      and not exists (select 1 from public.markings m where m.id = u.final_marking_id and m.unit_id = u.id))
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal: result_script_get's answer with no access check (see the header). As 20261126000009: an annotation is shown
-- only on a page whose rotation is the annotation's page_rotation.
-- ---------------------------------------------------------------------------------------------
create function public.result_script_view(p_booking uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_script uuid := public.result_script_of(p_booking);
  v_pages jsonb;
  v_annotations jsonb;
begin
  if v_script is null then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;

  with pages as materialized (
    select mp.n, mp.page_id, mp.rotation,
      coalesce(mp.marking_path is not null and mp.marking_path <> sp.full_path, false) as has_picture
    from public.marking_script_pages(v_script) mp
    join public.script_pages sp on sp.id = mp.page_id
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object('page_id', g.page_id, 'number', g.n, 'has_picture', g.has_picture) order by g.n),
                     '[]'::jsonb)
     from pages g),
    (select coalesce(jsonb_agg(jsonb_build_object('page_id', a.page_id, 'page_rotation', a.page_rotation, 'kind', a.kind,
                       'x', a.x, 'y', a.y, 'points', a.points, 'text', a.text, 'question_id', a.question_id)
                     order by g.n, a.created_at, a.id), '[]'::jsonb)
     from public.marking_units u
     join public.page_annotations a on a.marking_id = u.final_marking_id and a.deleted_at is null
     join pages g on g.page_id = a.page_id and g.rotation = a.page_rotation
     where u.script_id = v_script)
  into v_pages, v_annotations;
  return jsonb_build_object('ok', true, 'pages', v_pages, 'annotations', v_annotations);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- result_script_get: as 20261126000009, and (Phase 4B) the script comes from result_script_view. The family check stays.
-- ---------------------------------------------------------------------------------------------
create or replace function public.result_script_get(p_booking uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.results_family_rows() f where f.booking_id = p_booking) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  return public.result_script_view(p_booking);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal: result_picture_paths with no access check (see the header).
-- ---------------------------------------------------------------------------------------------
create function public.result_picture_paths_of(p_booking uuid, p_pages uuid[])
returns table (page_id uuid, path text)
language sql
stable
security definer
set search_path = ''
as $$
  select mp.page_id, mp.marking_path
  from (
    select y.script_id from (select public.result_script_of(p_booking) as script_id) y
    where y.script_id is not null and coalesce(cardinality(p_pages), 0) between 1 and 40
  ) x
  cross join lateral public.marking_script_pages(x.script_id) mp
  join public.script_pages sp on sp.id = mp.page_id
  where mp.page_id = any (p_pages) and mp.marking_path is not null and mp.marking_path <> sp.full_path
  order by mp.n
$$;

-- ---------------------------------------------------------------------------------------------
-- result_picture_paths: as 20261126000004, and (Phase 4B) the paths come from result_picture_paths_of. The family check
-- stays (a booking that is not in the caller's family rows gives no rows).
-- ---------------------------------------------------------------------------------------------
create or replace function public.result_picture_paths(p_booking uuid, p_pages uuid[])
returns table (page_id uuid, path text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.page_id, x.path
  from public.result_picture_paths_of(p_booking, p_pages) x
  where exists (select 1 from public.results_family_rows() f where f.booking_id = p_booking)
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal: may the caller see this student's results in this subject (see the header)?
-- ---------------------------------------------------------------------------------------------
create function public.staff_can_see(p_student uuid, p_subject bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case me.role
      when 'owner' then true
      when 'admin' then true
      when 'tutor' then exists (select 1 from public.tutor_students ts where ts.tutor_id = me.id and ts.student_id = p_student)
      when 'teacher' then p_subject is not null
        and exists (select 1 from public.teacher_subjects t where t.teacher_id = me.id and t.subject_id = p_subject)
        and exists (select 1
                    from public.bookings b
                    join public.results r on r.booking_id = b.id and r.version > 0
                    join public.result_versions v on v.result_id = r.id and v.version = r.version
                    join public.exam_results x on x.exam_id = r.exam_id and x.state = 'published'
                    join public.exams e on e.id = r.exam_id
                    where b.student_id = p_student and e.subject_id = p_subject)
      else false end
    from public.profiles me
    where me.id = (select auth.uid()) and me.status = 'active'
      and p_student is not null
      and exists (select 1 from public.profiles st where st.id = p_student and st.role = 'student')
  ), false)
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal: the booking has a published result and the caller may see it.
-- ---------------------------------------------------------------------------------------------
create function public.staff_can_see_result(p_booking uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.staff_can_see(b.student_id, e.subject_id)
    from public.bookings b
    join public.results r on r.booking_id = b.id and r.version > 0
    join public.result_versions v on v.result_id = r.id and v.version = r.version
    join public.exam_results x on x.exam_id = r.exam_id and x.state = 'published'
    join public.exams e on e.id = r.exam_id
    where b.id = p_booking
  ), false)
$$;

-- ---------------------------------------------------------------------------------------------
-- staff_progress: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.staff_progress(p_student uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
  v_child record;
  v_all jsonb;
  v_pts jsonb;
  v_full boolean;
begin
  select p.role into v_role from public.profiles p where p.id = (select auth.uid()) and p.status = 'active';
  if v_role is null or v_role not in ('owner', 'admin', 'teacher', 'tutor') or p_student is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select p.id, p.first_name, p.last_name, d.index_number into v_child
  from public.profiles p
  left join public.student_details d on d.profile_id = p.id
  where p.id = p_student and p.role = 'student';
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- An admin, or the student's tutor, is let in even when there is nothing to show yet.
  v_full := public.staff_can_see(p_student, null);
  v_all := public.progress_points(p_student);
  select coalesce(jsonb_agg(e order by o), '[]'::jsonb) into v_pts
  from jsonb_array_elements(v_all -> 'points') with ordinality t(e, o)
  where v_full or public.staff_can_see(p_student, (e ->> 'subject_id')::bigint);
  if not v_full and jsonb_array_length(v_pts) = 0 then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  return jsonb_build_object('ok', true,
    'student', jsonb_build_object('student_id', v_child.id, 'first_name', v_child.first_name, 'last_name', v_child.last_name,
      'index_number', v_child.index_number),
    'viewer', jsonb_build_object('role', v_role::text, 'can_write_notes', false),
    'points', v_pts,
    'option_groups', coalesce((
      select jsonb_agg(g order by o)
      from jsonb_array_elements(v_all -> 'option_groups') with ordinality t(g, o)
      where (g ->> 'id')::uuid in (select og.id from public.exam_option_groups og
                                   where og.exam_id in (select (p ->> 'exam_id')::uuid from jsonb_array_elements(v_pts) p))), '[]'::jsonb),
    'topics', coalesce((
      select jsonb_agg(g order by o)
      from jsonb_array_elements(v_all -> 'topics') with ordinality t(g, o)
      where (g ->> 'subject_id')::bigint in (select (p ->> 'subject_id')::bigint from jsonb_array_elements(v_pts) p)), '[]'::jsonb),
    'series', coalesce((
      select jsonb_agg(g order by o)
      from jsonb_array_elements(v_all -> 'series') with ordinality t(g, o)
      where (g ->> 'id')::uuid in (select (p ->> 'series_id')::uuid from jsonb_array_elements(v_pts) p
                                   where p ->> 'series_id' is not null)), '[]'::jsonb),
    'more', v_all -> 'more');
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- staff_result, staff_result_extras: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.staff_result(p_booking uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_view jsonb;
begin
  if p_booking is null or not public.staff_can_see_result(p_booking) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  v_view := public.result_view(p_booking);
  if v_view is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  return v_view || (select jsonb_build_object('student_id', b.student_id, 'last_name', p.last_name)
                    from public.bookings b left join public.profiles p on p.id = b.student_id where b.id = p_booking);
end;
$$;

create function public.staff_result_extras(p_booking uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_student uuid;
  v_points jsonb;
begin
  if p_booking is null or not public.staff_can_see_result(p_booking) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select b.student_id into v_student from public.bookings b where b.id = p_booking;
  v_points := public.progress_points(v_student, p_booking);
  if jsonb_array_length(v_points -> 'points') = 0 or (v_points -> 'points' -> 0 ->> 'status') is distinct from 'present' then
    return jsonb_build_object('ok', true, 'questions', '[]'::jsonb, 'option_groups', '[]'::jsonb, 'topics', '[]'::jsonb);
  end if;
  return jsonb_build_object('ok', true, 'questions', v_points -> 'points' -> 0 -> 'questions',
    'option_groups', v_points -> 'option_groups', 'topics', v_points -> 'topics');
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- staff_result_script_get: see the header. Writes, so it is not stable: one audit row each time the script is returned.
-- ---------------------------------------------------------------------------------------------
create function public.staff_result_script_get(p_booking uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_r jsonb;
begin
  if p_booking is null or not public.staff_can_see_result(p_booking) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  v_r := public.result_script_view(p_booking);
  if coalesce((v_r ->> 'ok')::boolean, false) then
    insert into public.audit_log (actor_id, action, target_type, target_id)
    values ((select auth.uid()), 'result_script_viewed', 'booking', p_booking);
  end if;
  return v_r;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- staff_result_picture_paths: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.staff_result_picture_paths(p_booking uuid, p_pages uuid[])
returns table (page_id uuid, path text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.page_id, x.path
  from public.result_picture_paths_of(p_booking, p_pages) x
  where p_booking is not null and public.staff_can_see_result(p_booking)
$$;

-- ---------------------------------------------------------------------------------------------
-- tutor_students_list: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.tutor_students_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles me
                 where me.id = (select auth.uid()) and me.status = 'active' and me.role = 'tutor') then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  return (
    with s as materialized (
      select p.id, p.first_name, p.last_name, d.index_number,
        (select count(*) from public.bookings b
         join public.results r on r.booking_id = b.id and r.version > 0
         join public.result_versions v on v.result_id = r.id and v.version = r.version
         join public.exam_results x on x.exam_id = r.exam_id and x.state = 'published'
         where b.student_id = p.id) as results,
        row_number() over (order by p.last_name, p.first_name, d.index_number, p.id) as n
      from public.tutor_students ts
      join public.profiles p on p.id = ts.student_id and p.role = 'student'
      left join public.student_details d on d.profile_id = p.id
      where ts.tutor_id = (select auth.uid())
    )
    select jsonb_build_object('ok', true,
      'students', coalesce((select jsonb_agg(jsonb_build_object('student_id', s.id, 'first_name', s.first_name,
          'last_name', s.last_name, 'index_number', s.index_number, 'results', s.results) order by s.n)
        from s where s.n <= 500), '[]'::jsonb),
      'more', exists (select 1 from s where s.n > 500)));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- teacher_results_exams, teacher_results: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.teacher_results_exams()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
begin
  select me.role into v_role from public.profiles me where me.id = (select auth.uid()) and me.status = 'active';
  if v_role is null or v_role not in ('owner', 'admin', 'teacher') then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  return (
    with x as materialized (
      select e.id, case when coalesce(btrim(e.paper), '') <> '' and position(lower(btrim(e.paper)) in lower(e.title)) = 0
                        then e.title || ' ' || btrim(e.paper) else e.title end as title,
        s.name as subject, e.level, e.starts_at, er.published_at,
        (select count(*) from public.results r
         join public.result_versions v on v.result_id = r.id and v.version = r.version
         where r.exam_id = e.id and r.version > 0) as candidates,
        row_number() over (order by e.starts_at desc, er.published_at desc, e.id desc) as n
      from public.exam_results er
      join public.exams e on e.id = er.exam_id
      left join public.subjects s on s.id = e.subject_id
      where er.state = 'published'
        and (v_role in ('owner', 'admin')
             or exists (select 1 from public.teacher_subjects t where t.teacher_id = (select auth.uid()) and t.subject_id = e.subject_id))
    )
    select jsonb_build_object('ok', true,
      'exams', coalesce((select jsonb_agg(jsonb_build_object('exam_id', x.id, 'title', x.title, 'subject', x.subject,
          'level', x.level::text, 'starts_at', x.starts_at, 'published_at', x.published_at, 'candidates', x.candidates)
          order by x.n)
        from x where x.n <= 500), '[]'::jsonb),
      'more', exists (select 1 from x where x.n > 500)));
end;
$$;

create function public.teacher_results(p_exam uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
  v_exam record;
begin
  select me.role into v_role from public.profiles me where me.id = (select auth.uid()) and me.status = 'active';
  if v_role is null or v_role not in ('owner', 'admin', 'teacher') or p_exam is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select e.id,
    case when coalesce(btrim(e.paper), '') <> '' and position(lower(btrim(e.paper)) in lower(e.title)) = 0
         then e.title || ' ' || btrim(e.paper) else e.title end as title,
    s.name as subject, e.level, e.starts_at, e.subject_id
  into v_exam
  from public.exam_results er
  join public.exams e on e.id = er.exam_id
  left join public.subjects s on s.id = e.subject_id
  where er.exam_id = p_exam and er.state = 'published';
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_role = 'teacher' and not exists (select 1 from public.teacher_subjects t
                                        where t.teacher_id = (select auth.uid()) and t.subject_id = v_exam.subject_id) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  return (
    with r as materialized (
      select b.id as booking_id, b.student_id, p.first_name, p.last_name, d.index_number, v.snapshot,
        row_number() over (order by p.last_name, p.first_name, d.index_number, b.id) as n
      from public.results x
      join public.result_versions v on v.result_id = x.id and v.version = x.version
      join public.bookings b on b.id = x.booking_id
      left join public.profiles p on p.id = b.student_id
      left join public.student_details d on d.profile_id = b.student_id
      where x.exam_id = p_exam and x.version > 0
    )
    select jsonb_build_object('ok', true,
      'exam', jsonb_build_object('exam_id', v_exam.id, 'title', v_exam.title, 'subject', v_exam.subject,
        'level', v_exam.level::text, 'starts_at', v_exam.starts_at),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('booking_id', r.booking_id, 'student_id', r.student_id,
          'first_name', r.first_name, 'last_name', r.last_name, 'index_number', r.index_number,
          'sitting', r.snapshot -> 'sitting', 'status', r.snapshot -> 'status', 'total', r.snapshot -> 'total',
          'max_total', r.snapshot -> 'max_total', 'percentage', r.snapshot -> 'percentage', 'grade', r.snapshot -> 'grade')
          order by r.n)
        from r where r.n <= 2000), '[]'::jsonb),
      'more', exists (select 1 from r where r.n > 2000)));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Privileges. The internal functions are for these definer functions only; the staff functions for signed-in users (each
-- answers the people it serves only). The functions made again keep their grants (restated).
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.result_view(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.result_script_of(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.result_script_view(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.result_picture_paths_of(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke execute on function public.staff_can_see(uuid, bigint) from public, anon, authenticated, service_role;
revoke execute on function public.staff_can_see_result(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.my_result(uuid) from public, anon;
revoke execute on function public.result_script_get(uuid) from public, anon;
revoke execute on function public.result_picture_paths(uuid, uuid[]) from public, anon;
revoke execute on function public.staff_progress(uuid) from public, anon;
revoke execute on function public.staff_result(uuid) from public, anon;
revoke execute on function public.staff_result_extras(uuid) from public, anon;
revoke execute on function public.staff_result_script_get(uuid) from public, anon;
revoke execute on function public.staff_result_picture_paths(uuid, uuid[]) from public, anon;
revoke execute on function public.tutor_students_list() from public, anon;
revoke execute on function public.teacher_results_exams() from public, anon;
revoke execute on function public.teacher_results(uuid) from public, anon;
grant execute on function public.my_result(uuid) to authenticated;
grant execute on function public.result_script_get(uuid) to authenticated;
grant execute on function public.result_picture_paths(uuid, uuid[]) to authenticated;
grant execute on function public.staff_progress(uuid) to authenticated;
grant execute on function public.staff_result(uuid) to authenticated;
grant execute on function public.staff_result_extras(uuid) to authenticated;
grant execute on function public.staff_result_script_get(uuid) to authenticated;
grant execute on function public.staff_result_picture_paths(uuid, uuid[]) to authenticated;
grant execute on function public.tutor_students_list() to authenticated;
grant execute on function public.teacher_results_exams() to authenticated;
grant execute on function public.teacher_results(uuid) to authenticated;
