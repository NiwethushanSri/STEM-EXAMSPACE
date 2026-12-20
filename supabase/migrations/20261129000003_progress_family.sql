-- ---------------------------------------------------------------------------------------------
-- Phase 4B, Task 5: what families read: their children, and each child's published progress.
--
-- What a family may see is what was published, never the live row: the points are the results whose exam's results are
-- published now (exam_results.state = 'published'), each from the row's current published version (result_versions,
-- the one my_result reads). A result that is prepared, scheduled or withdrawn is no point at all (a withdrawn result drops
-- out until it is published again). Nothing from marking, review or notes is read: no marker, lead_note, sent_back_note,
-- review reason, audit reason or other candidate. Anything that is not the caller's family answers not_found, exactly as an
-- id that does not exist (staff roles, a suspended parent and an unlinked parent included), with nothing else in the answer.
--
-- A point is the snapshot's own figures (sitting, status, total, max_total, percentage, grade, remarked), with rank,
-- rank_cohort and cohort hidden exactly as my_result (20261126000007) hides them: no rank unless the snapshot has one and
-- its rank_cohort is at least result_cohort_min() (5); no cohort figure under 5 present candidates in the exam. The
-- snapshot spells a present candidate's status 'present'. For a status other than present a point has no marks and no
-- questions. On a present point, questions is every question of the paper (top-level and parts, in paper order) with the
-- published leaf marks of the snapshot's question_marks (never the live marking tables), and topic_ids, the question's
-- topics as they are now (retired ones too), not as they were at publication. topic_ids holds only topics of the exam's
-- subject and level as they are now: a tag left from before a change of level or subject is not read, so the progress
-- view scores the same topics as the result page (final review I1).
--
-- Added:
--   my_children()               {ok, children: [{student_id, first_name, index_number}]}: a student gets themself, a parent
--                               their linked children by first name, then index number. forbidden for anyone else (staff,
--                               correctors, suspended accounts).
--   my_progress(p_student)      {ok, student: {student_id, first_name, index_number}, points, option_groups, topics, series,
--                               more}: one child of the caller's family, as progress_points gives it. not_found otherwise.
--   my_result_extras(p_booking) {ok, questions, option_groups, topics}: the questions (as a point has them), option groups
--                               and topics of one published result of the caller's family; empty lists when its status is not
--                               present or it is not published. not_found exactly when my_result says not_found.
-- Internal (no client role, the service role included):
--   progress_points(p_student, p_booking default null)
--                               {points, option_groups, topics, series, more}: the published points of a student (or of
--                               one booking), oldest first, the newest 500 at most (more: there were others); no access check.
--                               A point: {booking_id, exam_id, exam_title, paper, subject_id, subject, level, series_id,
--                               starts_at, sitting, status, total, max_total, percentage, grade, grades (the exam's boundary
--                               labels best first, or null), rank, rank_cohort, cohort, published_at, version, remarked,
--                               questions: [{question_id, parent_id, position, max_mark, option_group_id, mark, not_attempted,
--                               topic_ids}]}. option_groups: [{id, choose}] of those exams; topics: [{id, name, subject_id,
--                               level, position, retired}] of the subjects and levels among the points; series: [{id, name,
--                               finished_at}] those the points refer to.
-- No earlier function is changed. Everything here reads; nothing is written.
-- ---------------------------------------------------------------------------------------------

create function public.progress_points(p_student uuid, p_booking uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with base as materialized (
    select b.id as booking_id, r.exam_id, e.title, e.paper, e.subject_id, s.name as subject, e.level, e.series_id,
      e.starts_at, v.published_at, v.version, v.snapshot, x.cohort,
      count(*) over () as n,
      row_number() over (order by e.starts_at desc, v.published_at desc, b.id desc) as rn
    from public.bookings b
    join public.results r on r.booking_id = b.id and r.version > 0
    join public.result_versions v on v.result_id = r.id and v.version = r.version
    join public.exam_results x on x.exam_id = r.exam_id and x.state = 'published'
    join public.exams e on e.id = r.exam_id
    left join public.subjects s on s.id = e.subject_id
    where b.student_id = p_student and (p_booking is null or b.id = p_booking)
  ),
  kept as materialized (select * from base where rn <= 500),
  pts as materialized (
    select k.starts_at, k.published_at, k.booking_id, k.exam_id, k.subject_id, k.level, k.series_id,
      jsonb_build_object(
        'booking_id', k.booking_id, 'exam_id', k.exam_id, 'exam_title', k.title, 'paper', coalesce(k.paper, ''),
        'subject_id', k.subject_id, 'subject', k.subject, 'level', k.level::text, 'series_id', k.series_id,
        'starts_at', k.starts_at, 'sitting', k.snapshot -> 'sitting', 'status', k.snapshot -> 'status',
        'total', k.snapshot -> 'total', 'max_total', k.snapshot -> 'max_total', 'percentage', k.snapshot -> 'percentage',
        'grade', k.snapshot -> 'grade',
        'grades', (select jsonb_agg(g.grade order by g.position) from public.grade_boundaries g where g.exam_id = k.exam_id),
        'rank', case when k.snapshot ->> 'rank' is not null
                          and coalesce((k.snapshot ->> 'rank_cohort')::int, 0) >= public.result_cohort_min()
                     then k.snapshot -> 'rank' end,
        'rank_cohort', case when k.snapshot ->> 'rank' is not null
                                 and coalesce((k.snapshot ->> 'rank_cohort')::int, 0) >= public.result_cohort_min()
                            then k.snapshot -> 'rank_cohort' end,
        'cohort', case when coalesce((k.cohort ->> 'present')::int, 0) >= public.result_cohort_min()
                       then jsonb_build_object('present', k.cohort -> 'present', 'average', k.cohort -> 'average',
                         'lower_quartile', k.cohort -> 'lower_quartile', 'upper_quartile', k.cohort -> 'upper_quartile') end,
        'published_at', k.published_at, 'version', k.version, 'remarked', k.snapshot -> 'remarked',
        'questions', case when k.snapshot ->> 'status' = 'present' then coalesce((
            select jsonb_agg(jsonb_build_object(
                'question_id', q.id, 'parent_id', q.parent_id, 'position', q.position, 'max_mark', q.max_mark,
                'option_group_id', q.option_group_id, 'mark', m.e -> 'mark',
                'not_attempted', coalesce((m.e ->> 'not_attempted')::boolean, false),
                'topic_ids', coalesce((select jsonb_agg(qt.topic_id order by t.position, t.id)
                                       from public.question_topics qt join public.topics t on t.id = qt.topic_id
                                         and t.subject_id = k.subject_id and t.level = k.level
                                       where qt.question_id = q.id), '[]'::jsonb))
              order by rq.path)
            from public.exam_questions q
            join public.results_questions(k.exam_id) rq on rq.question_id = q.id
            left join lateral (select y as e from jsonb_array_elements(k.snapshot -> 'question_marks') y
                               where y ->> 'question_id' = q.id::text limit 1) m on true
            where q.exam_id = k.exam_id), '[]'::jsonb)
          else '[]'::jsonb end) as j
    from kept k
  )
  select jsonb_build_object(
    'points', coalesce((select jsonb_agg(p.j order by p.starts_at, p.published_at, p.booking_id) from pts p), '[]'::jsonb),
    'option_groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'choose', g.choose) order by g.id)
                               from public.exam_option_groups g where g.exam_id in (select p.exam_id from pts p)), '[]'::jsonb),
    'topics', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'subject_id', t.subject_id,
                                'level', t.level::text, 'position', t.position, 'retired', t.retired_at is not null)
                              order by t.subject_id, t.level, t.position, t.id)
                        from public.topics t
                        where exists (select 1 from pts p where p.subject_id = t.subject_id and p.level = t.level)), '[]'::jsonb),
    'series', coalesce((select jsonb_agg(jsonb_build_object('id', es.id, 'name', es.name, 'finished_at', es.finished_at)
                                order by es.name, es.id)
                        from public.exam_series es where es.id in (select p.series_id from pts p)), '[]'::jsonb),
    'more', coalesce((select max(b.n) > 500 from base b), false))
$$;

-- ---------------------------------------------------------------------------------------------
-- my_children: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.my_children()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.app_role := public.my_role();
begin
  if v_role is null or v_role not in ('student', 'parent') then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  return jsonb_build_object('ok', true, 'children', coalesce((
    select jsonb_agg(jsonb_build_object('student_id', c.id, 'first_name', c.first_name, 'index_number', c.index_number)
                     order by c.first_name, c.index_number, c.id)
    from (
      select p.id, p.first_name, d.index_number
      from public.profiles p
      left join public.student_details d on d.profile_id = p.id
      where p.role = 'student'
        and ((v_role = 'student' and p.id = (select auth.uid()))
             or (v_role = 'parent' and exists (select 1 from public.parent_children pc
                                               where pc.parent_id = (select auth.uid()) and pc.student_id = p.id)))
    ) c), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- my_progress: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.my_progress(p_student uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.app_role := public.my_role();
  v_child record;
begin
  if v_role is null or v_role not in ('student', 'parent') or p_student is null or not public.is_family_of(p_student) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select p.id, p.first_name, d.index_number into v_child
  from public.profiles p
  left join public.student_details d on d.profile_id = p.id
  where p.id = p_student and p.role = 'student';
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  return jsonb_build_object('ok', true,
    'student', jsonb_build_object('student_id', v_child.id, 'first_name', v_child.first_name, 'index_number', v_child.index_number))
    || public.progress_points(p_student);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- my_result_extras: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.my_result_extras(p_booking uuid)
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
  if not coalesce((public.my_result(p_booking) ->> 'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select f.student_id into v_student from public.results_family_rows() f where f.booking_id = p_booking;
  v_points := public.progress_points(v_student, p_booking);
  if jsonb_array_length(v_points -> 'points') = 0 or (v_points -> 'points' -> 0 ->> 'status') is distinct from 'present' then
    return jsonb_build_object('ok', true, 'questions', '[]'::jsonb, 'option_groups', '[]'::jsonb, 'topics', '[]'::jsonb);
  end if;
  return jsonb_build_object('ok', true, 'questions', v_points -> 'points' -> 0 -> 'questions',
    'option_groups', v_points -> 'option_groups', 'topics', v_points -> 'topics');
end;
$$;

revoke execute on function public.progress_points(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.my_children() from public, anon;
revoke execute on function public.my_progress(uuid) from public, anon;
revoke execute on function public.my_result_extras(uuid) from public, anon;
grant execute on function public.my_children() to authenticated;
grant execute on function public.my_progress(uuid) to authenticated;
grant execute on function public.my_result_extras(uuid) to authenticated;
