-- ---------------------------------------------------------------------------------------------
-- Phase 4A, Task 6: what families read: their results, the annotated script and its pictures.
--
-- These are the only doors through which a student or a parent reads a result. Each is a definer function for
-- signed-in users that answers the family of the booking only: the caller is the booking's student, or a parent linked
-- to that student in parent_children, and their account is not suspended (is_family_of). A booking that is not the
-- caller's answers {ok: false, code: not_found}, exactly as one that does not exist (and a null one). Families read
-- nothing from the results tables directly (Task 2: admins only).
--
-- What was published, never the live row (Ruling R13): a candidate's values are those of the result_versions snapshot
-- of the row's current published version (results.version, above 0): a row changed after publication is seen only
-- once it is recorded as a version, and a row never published is not shown at all. Results are seen while the exam's
-- results are published. Once published, results that are not published now (withdrawn, or prepared or scheduled again
-- after a withdrawal) are "being checked": the row is still listed and answered, with no status and no marks, and the
-- script is not available. Before the first publication nothing is visible. A candidate whose booking was cancelled
-- (status withdrawn) is shown with that status and no marks, as the snapshot has it.
--
-- What the snapshot does not hold, and where it comes from:
--   the candidate (first name, index number) and the exam (title with its paper, as the results email names it; code;
--     subject; start) are the booking's own, as they are now;
--   the cohort figures are the exam's (exam_results.cohort): nothing changes them while the results are published (a
--     correction or a re-mark leaves them as published, Call 18);
--   each question's label and maximum come from the paper's structure (results_questions);
--   the annotated script is the marking each piece's final marks came from (marking_units.final_marking_id), read as it
--     is now: a re-mark records the candidate's new version when its marks become the final marks.
-- Call 8, read again here whatever was recorded: no rank (nor rank_cohort) unless at least result_cohort_min() (5)
-- present candidates in the candidate's mode were counted; no cohort figure and no question average unless at least 5
-- present candidates in the exam.
--
-- Added (signed-in users; each answers the family only):
--   my_results(): {ok, results: [{booking_id, first_name, exam_id, exam_title, subject, starts_at, sitting, state
--     ('published' or 'being_checked'), status, total, max_total, percentage, grade, published_at, version, remarked}],
--     more}: the caller's own and their linked children's results, newest first (the exam's start, then the time
--     published, then the booking), at most 500 (more says there are others). first_name is the candidate's own.
--   my_result(p_booking): {ok, booking_id, first_name, index_number, exam_title, exam_code, subject, starts_at, sitting,
--     state, status, total, max_total, percentage, grade, rank, rank_cohort, cohort: {present, average, lower_quartile,
--     upper_quartile} or null, questions: [{question_id, label, max_mark, mark, not_attempted, changed_on_review,
--     cohort_average}] in paper order, published_at, version, remarked}. Being checked: status, every mark field, the
--     rank, the cohort and remarked are null and questions is [].
--   result_script_get(p_booking): {ok, pages: [{page_id, number, has_picture}], annotations: [{page_id, page_rotation,
--     kind, x, y, points, text, question_id}]}: the pages markers mark (marking_script_pages) of the script's current
--     version, numbered from 1 (has_picture: a current marking picture that is not its full picture, as
--     marking_picture_paths asks), and the annotations not deleted of each piece's final marking on those pages, page by
--     page. not_found as my_result; not_available when the results are being checked, the candidate was not present,
--     the script is not checked, or a piece has no final marking. Never a marker, a marking's id or notes (lead_note,
--     sent_back_note), or anything from review: only the page, the place and the mark.
--   result_picture_paths(p_booking, p_pages): (page_id, path) for each asked page (1 to 40 ids) of the script that
--     result_script_get shows with a picture: the current marking picture's path, in page order, once each. Nothing for
--     any other page, nothing when the script is not shown, nothing for no pages or more than 40. The Edge Function
--     result-pictures asks it as the caller and signs those paths.
-- Internal (no client role, the service role included):
--   results_family_rows(): the caller's family rows that may be seen (above), with what the family may see of each
--     snapshot (shown: the snapshot while published; the sitting alone while being checked).
--   result_script_shown(p_booking): the script result_script_get shows for that booking, or null.
-- No earlier function is changed. Everything here reads; nothing is locked or written.
-- ---------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------
-- Internal: the caller's family rows (see the header). One per booking of the caller or of a child linked to them, for
-- the family only (is_family_of), whose row has a published version and whose exam's results are published or were.
-- ---------------------------------------------------------------------------------------------
create function public.results_family_rows()
returns table (booking_id uuid, exam_id uuid, student_id uuid, script_id uuid, version int, published_at timestamptz,
  published boolean, shown jsonb, first_name text, index_number text, exam_title text, exam_code text, subject text,
  starts_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with family as materialized (
    select x.id from (
      select (select auth.uid()) as id
      union
      select pc.student_id from public.parent_children pc where pc.parent_id = (select auth.uid())
    ) x
    where public.is_family_of(x.id)
  )
  select b.id, r.exam_id, b.student_id, r.script_id, v.version, v.published_at, er.state = 'published',
    case when er.state = 'published' then v.snapshot else jsonb_build_object('sitting', v.snapshot -> 'sitting') end,
    p.first_name, d.index_number,
    case when coalesce(btrim(e.paper), '') <> '' and position(lower(btrim(e.paper)) in lower(e.title)) = 0
         then e.title || ' ' || btrim(e.paper) else e.title end,
    e.exam_code, s.name, e.starts_at
  from family f
  join public.bookings b on b.student_id = f.id
  join public.results r on r.booking_id = b.id and r.version > 0
  join public.result_versions v on v.result_id = r.id and v.version = r.version
  join public.exam_results er on er.exam_id = r.exam_id
  join public.exams e on e.id = r.exam_id
  left join public.subjects s on s.id = e.subject_id
  left join public.profiles p on p.id = b.student_id
  left join public.student_details d on d.profile_id = b.student_id
  where er.state = 'published' or er.first_published_at is not null
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal: the script result_script_get shows for the booking (see the header), or null: a family row that is
-- published, whose published status is present, with the booking's own script, checked, every piece of it with its
-- final marking (a marking of that piece), and at least one piece.
-- ---------------------------------------------------------------------------------------------
create function public.result_script_shown(p_booking uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
  from public.results_family_rows() f
  join public.scripts s on s.id = f.script_id and s.booking_id = f.booking_id
  where f.booking_id = p_booking and f.published and f.shown ->> 'status' = 'present' and s.state = 'checked'
    and exists (select 1 from public.marking_units u where u.script_id = s.id)
    and not exists (select 1 from public.marking_units u
                    where u.script_id = s.id
                      and not exists (select 1 from public.markings m where m.id = u.final_marking_id and m.unit_id = u.id))
$$;

-- ---------------------------------------------------------------------------------------------
-- my_results: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.my_results()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with f as materialized (
    select x.*, row_number() over (order by x.starts_at desc, x.published_at desc, x.booking_id) as n
    from public.results_family_rows() x
  )
  select jsonb_build_object(
    'ok', true,
    'results', coalesce((
      select jsonb_agg(jsonb_build_object(
          'booking_id', f.booking_id, 'first_name', f.first_name, 'exam_id', f.exam_id, 'exam_title', f.exam_title,
          'subject', f.subject, 'starts_at', f.starts_at, 'sitting', f.shown -> 'sitting',
          'state', case when f.published then 'published' else 'being_checked' end,
          'status', f.shown -> 'status', 'total', f.shown -> 'total', 'max_total', f.shown -> 'max_total',
          'percentage', f.shown -> 'percentage', 'grade', f.shown -> 'grade', 'published_at', f.published_at,
          'version', f.version, 'remarked', f.shown -> 'remarked')
        order by f.n)
      from f where f.n <= 500), '[]'::jsonb),
    'more', exists (select 1 from f where f.n > 500))
$$;

-- ---------------------------------------------------------------------------------------------
-- my_result: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.my_result(p_booking uuid)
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
  select * into v_f from public.results_family_rows() f where f.booking_id = p_booking;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_f.published then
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
    'state', case when v_f.published then 'published' else 'being_checked' end,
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
-- result_script_get: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.result_script_get(p_booking uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_script uuid;
  v_pages jsonb;
  v_annotations jsonb;
begin
  if not exists (select 1 from public.results_family_rows() f where f.booking_id = p_booking) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  v_script := public.result_script_shown(p_booking);
  if v_script is null then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;

  with pages as materialized (
    select mp.n, mp.page_id, coalesce(mp.marking_path is not null and mp.marking_path <> sp.full_path, false) as has_picture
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
     join pages g on g.page_id = a.page_id
     where u.script_id = v_script)
  into v_pages, v_annotations;
  return jsonb_build_object('ok', true, 'pages', v_pages, 'annotations', v_annotations);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- result_picture_paths: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.result_picture_paths(p_booking uuid, p_pages uuid[])
returns table (page_id uuid, path text)
language sql
stable
security definer
set search_path = ''
as $$
  select mp.page_id, mp.marking_path
  from (
    select y.script_id from (select public.result_script_shown(p_booking) as script_id) y
    where y.script_id is not null and coalesce(cardinality(p_pages), 0) between 1 and 40
  ) x
  cross join lateral public.marking_script_pages(x.script_id) mp
  join public.script_pages sp on sp.id = mp.page_id
  where mp.page_id = any (p_pages) and mp.marking_path is not null and mp.marking_path <> sp.full_path
  order by mp.n
$$;

-- ---------------------------------------------------------------------------------------------
-- Privileges. The internal functions are for these definer functions only; the family functions for signed-in users
-- (each answers the family only).
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.results_family_rows() from public, anon, authenticated, service_role;
revoke execute on function public.result_script_shown(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.my_results() from public, anon;
revoke execute on function public.my_result(uuid) from public, anon;
revoke execute on function public.result_script_get(uuid) from public, anon;
revoke execute on function public.result_picture_paths(uuid, uuid[]) from public, anon;
grant execute on function public.my_results() to authenticated;
grant execute on function public.my_result(uuid) to authenticated;
grant execute on function public.result_script_get(uuid) to authenticated;
grant execute on function public.result_picture_paths(uuid, uuid[]) to authenticated;
