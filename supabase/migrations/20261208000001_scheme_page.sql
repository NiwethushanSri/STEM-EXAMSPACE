-- The page of the mark scheme PDF where a question's scheme is, so the marker's Scheme panel can open at it when the
-- question cannot be found in the PDF's text (a scanned scheme, or one numbered differently). Optional: the panel
-- searches the text first. A part without a page of its own uses its question's (worked out on the screen).
--
-- exam_structure_get, exam_structure_save, marking_unit_open and marking_review_open are as their latest versions
-- (20261122000003, 20261123000009, 20261126000006, 20261123000007), each with scheme_page added: read and sent with
-- each question; saved (none, or 1 to 500) by exam_structure_save, also once marking has opened, like guidance.

alter table public.exam_questions
  add column scheme_page int check (scheme_page between 1 and 500);

-- ---------------------------------------------------------------------------------------------
-- exam_structure_get: as 20261122000003, with each question's scheme_page.
-- ---------------------------------------------------------------------------------------------
create or replace function public.exam_structure_get(p_exam uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_e public.exams%rowtype;
  v_m public.exam_marking%rowtype;
  v_paper public.exam_papers%rowtype;
begin
  if p_exam is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  select * into v_e from public.exams e where e.id = p_exam;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not public.structure_can_edit(v_actor, p_exam) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  select * into v_m from public.exam_marking m where m.exam_id = p_exam;
  select * into v_paper from public.exam_papers p where p.exam_id = p_exam and p.kind = 'paper' and p.superseded_at is null;

  return jsonb_build_object(
    'ok', true,
    'version', coalesce(v_m.structure_version, 0),
    'locked', v_m.opened_at is not null,
    'max_total', public.exam_structure_max_total(p_exam),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'label', g.label) order by g.position, g.label)
                        from public.question_groups g where g.exam_id = p_exam), '[]'::jsonb),
    'option_groups', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'choose', o.choose) order by o.label, o.id)
                               from public.exam_option_groups o where o.exam_id = p_exam), '[]'::jsonb),
    'questions', coalesce((
      with recursive t as (
        select q.id, array[q.position] as path from public.exam_questions q where q.exam_id = p_exam and q.parent_id is null
        union all
        select c.id, t.path || c.position from public.exam_questions c join t on c.parent_id = t.id
      )
      select jsonb_agg(jsonb_build_object(
          'id', q.id, 'parent_id', q.parent_id, 'label', q.label, 'position', q.position, 'max_mark', q.max_mark,
          'mark_step', q.mark_step, 'levels', q.levels, 'pages', to_jsonb(q.pages), 'areas', q.areas, 'group_id', q.group_id,
          'option_group_id', q.option_group_id, 'guidance', q.guidance, 'scheme_page', q.scheme_page, 'alternatives', q.alternatives,
          'points', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'marks', p.marks,
                                                                  'marks_to', p.marks_to, 'text', p.text) order by p.position)
                              from public.mark_scheme_points p where p.question_id = q.id), '[]'::jsonb))
        order by t.path)
      from t join public.exam_questions q on q.id = t.id), '[]'::jsonb),
    'mark_scheme_file', (select jsonb_build_object('id', f.id, 'storage_path', f.storage_path)
                         from public.exam_mark_scheme_files f where f.exam_id = p_exam and f.state = 'stored'
                         order by f.uploaded_at desc limit 1),
    'paper', case when v_paper.id is null then null else jsonb_build_object(
      'page_count', v_paper.page_count, 'spare_pages', v_e.spare_pages,
      'answer_pages', coalesce((select jsonb_agg(r.page order by r.page) from public.paper_page_roles r
                                where r.paper_id = v_paper.id and r.role = 'answer'), '[]'::jsonb)) end);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- exam_structure_save: as 20261123000009, and each question's scheme_page (none, or a whole number from 1 to 500;
-- anything else is invalid_input) is saved; it may change after marking has opened.
-- ---------------------------------------------------------------------------------------------
create or replace function public.exam_structure_save(p_exam uuid, p_structure jsonb, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_e public.exams%rowtype;
  v_m public.exam_marking%rowtype;
  v_locked boolean;
  v_reason text := public.script_resolution_reason(p_reason);
  v_groups jsonb;
  v_options jsonb;
  v_qs jsonb;
  v_ids jsonb := '{}';
  v_gids jsonb;
  v_oids jsonb;
  v_added uuid[] := '{}';
  v_units uuid[];
  v_held uuid[];
  v_scripts uuid[];
  v_version int;
  v_opened timestamptz;
  v_id uuid;
  v_marker uuid;
  v_keys uuid[] := '{}';
  v_maxima text;
  v_maxima_n int := 0;
  v_reopened int := 0;
  v_summary text;
  r record;
begin
  if p_exam is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  select * into v_e from public.exams e where e.id = p_exam;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not public.structure_can_edit(v_actor, p_exam) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  -- One save of an exam's structure at a time. The exam's marking row (when there is one) is held from here, before
  -- the lock rules and the maximum check: a mark saved at the same moment (marking saves hold it for share), a submit
  -- and marking opening wait until this save ends.
  perform pg_advisory_xact_lock(hashtextextended('exam_structure:' || p_exam::text, 0));
  -- A question added once marking has opened may give a submitted piece back to its marker, which is a hand-out
  -- (Ruling R10): the keys of the markers who have a submitted live or second marking in this exam are taken here
  -- (shared, in uuid order), before the exam's marking row and every script row. Only a save that may add a question
  -- takes them. A piece submitted between this read and the marking row's lock is caught below, where the pieces are
  -- read.
  if exists (select 1 from public.exam_marking m where m.exam_id = p_exam and m.opened_at is not null)
     and jsonb_typeof(p_structure -> 'questions') = 'array' then
    if exists (select 1 from jsonb_array_elements(p_structure -> 'questions') e where e ->> 'id' is null) then
      for v_marker in
        select distinct m.marker_id from public.markings m join public.marking_units u on u.id = m.unit_id
        where u.exam_id = p_exam and m.kind in ('live', 'second') and m.status = 'submitted'
        order by 1
      loop
        perform pg_advisory_xact_lock_shared(hashtextextended('marker:' || v_marker::text, 0));
        v_keys := v_keys || v_marker;
      end loop;
    end if;
  end if;
  select * into v_m from public.exam_marking m where m.exam_id = p_exam for update;
  v_locked := v_m.opened_at is not null;
  if v_locked then
    if not exists (select 1 from public.profiles a where a.id = v_actor and a.status = 'active' and a.role in ('owner', 'admin')) then
      return jsonb_build_object('ok', false, 'code', 'forbidden');
    end if;
    -- 3B Task 10: nothing about an approved exam's marking changes until an admin withdraws the approval.
    if public.marking_exam_frozen(p_exam) then
      return jsonb_build_object('ok', false, 'code', 'marking_approved');
    end if;
    if v_reason is null then
      return jsonb_build_object('ok', false, 'code', 'reason_required');
    end if;
  end if;

  if not public.exam_structure_valid(p_structure, public.exam_structure_pages(p_exam)) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  -- A question's scheme page: none, or a whole number from 1 to 500.
  if exists (select 1 from jsonb_array_elements(p_structure -> 'questions') e
             where coalesce(jsonb_typeof(e -> 'scheme_page'), 'null') <> 'null'
               and case when jsonb_typeof(e -> 'scheme_page') <> 'number' or (e ->> 'scheme_page') !~ '^[0-9]{1,3}$' then true
                        else (e ->> 'scheme_page')::int not between 1 and 500 end) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  v_groups := coalesce(p_structure -> 'groups', '[]');
  v_options := coalesce(p_structure -> 'option_groups', '[]');
  v_qs := p_structure -> 'questions';
  -- A question sent with an id must be one of this exam's.
  if exists (select 1 from jsonb_array_elements(v_qs) e
             where e ->> 'id' is not null
               and not exists (select 1 from public.exam_questions x where x.id = (e ->> 'id')::uuid and x.exam_id = p_exam)) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  if v_locked then
    -- Only the changes of Builder's call 11.
    if exists (
         with q as (
           select (e ->> 'id')::uuid as id, e ->> 'key' as key, e ->> 'parent_key' as parent_key,
             (e ->> 'mark_step')::numeric as mark_step, (e ->> 'levels')::boolean as levels,
             e ->> 'group_key' as group_key, e ->> 'option_group_key' as option_group_key
           from jsonb_array_elements(v_qs) e
         )
         -- a question removed
         select 1 from public.exam_questions x where x.exam_id = p_exam and not exists (select 1 from q where q.id = x.id)
         union all
         -- a question moved, given parts or a different step or levels; a question changing group or optional rule
         select 1 from q join public.exam_questions x on x.id = q.id
         where x.parent_id is distinct from (select p.id from q p where p.key = q.parent_key)
            or (x.max_mark is null) <> exists (select 1 from q c where c.parent_key = q.key)
            or x.mark_step <> q.mark_step or x.levels <> q.levels
            or (select g.label from public.question_groups g where g.id = x.group_id)
               is distinct from (select btrim(g ->> 'label') from jsonb_array_elements(v_groups) g where g ->> 'key' = q.group_key)
            or (select o.label from public.exam_option_groups o where o.id = x.option_group_id)
               is distinct from (select btrim(o ->> 'label') from jsonb_array_elements(v_options) o where o ->> 'key' = q.option_group_key)
         union all
         -- a new question made optional, or (marked by question) a new question without a group
         select 1 from q where q.id is null
           and (q.option_group_key is not null or (v_m.mode = 'by_question' and q.parent_key is null and q.group_key is null))
         union all
         -- the groups or the optional questions changed
         select 1 where (select array_agg(g.label order by g.label) from public.question_groups g where g.exam_id = p_exam)
                        is distinct from (select array_agg(btrim(g ->> 'label') order by btrim(g ->> 'label')) from jsonb_array_elements(v_groups) g)
         union all
         select 1 where (select array_agg(o.label || '|' || o.choose order by o.label || '|' || o.choose) from public.exam_option_groups o where o.exam_id = p_exam)
                        is distinct from (select array_agg(btrim(o ->> 'label') || '|' || (o ->> 'choose') order by btrim(o ->> 'label') || '|' || (o ->> 'choose'))
                                          from jsonb_array_elements(v_options) o)) then
      return jsonb_build_object('ok', false, 'code', 'structure_locked');
    end if;
    -- A maximum cannot go below a mark already given: a marker's, and (3B Task 10) a final mark or a practice or seeded
    -- script's mark.
    if exists (
         select 1 from jsonb_array_elements(v_qs) e
         join public.question_marks m on m.question_id = (e ->> 'id')::uuid
         where e ->> 'id' is not null and m.mark > (e ->> 'max_mark')::numeric)
       or exists (
         select 1 from jsonb_array_elements(v_qs) e
         join public.final_marks f on f.question_id = (e ->> 'id')::uuid
         where e ->> 'id' is not null and f.mark > (e ->> 'max_mark')::numeric)
       or exists (
         select 1 from jsonb_array_elements(v_qs) e
         join public.marking_standard_marks sm on sm.question_id = (e ->> 'id')::uuid
         where e ->> 'id' is not null and sm.mark > (e ->> 'max_mark')::numeric) then
      return jsonb_build_object('ok', false, 'code', 'conflict');
    end if;
    -- What this save changes, for the audit row: the maxima that change, by the question's label as printed (the
    -- first five, in paper order, then how many more).
    with recursive t as (
      select q.id, q.label::text as label, array[q.position] as path
      from public.exam_questions q where q.exam_id = p_exam and q.parent_id is null
      union all
      select c.id, t.label || '(' || c.label || ')', t.path || c.position
      from t join public.exam_questions c on c.parent_id = t.id
    ),
    changed as (
      select t.label, x.max_mark as was, (e ->> 'max_mark')::numeric as now, row_number() over (order by t.path) as n
      from jsonb_array_elements(v_qs) e
      join public.exam_questions x on x.id = (e ->> 'id')::uuid
      join t on t.id = x.id
      where e ->> 'id' is not null and x.max_mark is distinct from (e ->> 'max_mark')::numeric
    )
    select count(*)::int,
      string_agg('maximum ' || c.label || ' ' || coalesce(trim_scale(c.was)::text, 'none') || ' -> ' || coalesce(trim_scale(c.now)::text, 'none'),
                 '; ' order by c.n) filter (where c.n <= 5)
    into v_maxima_n, v_maxima
    from changed c;
  end if;

  -- The new version, which also holds the exam's marking row until this save ends. Should marking have opened since
  -- the structure was read as unlocked, nothing is saved.
  insert into public.exam_marking as m (exam_id, structure_version, updated_at)
  values (p_exam, 1, now())
  on conflict (exam_id) do update set structure_version = m.structure_version + 1, updated_at = now()
  returning m.structure_version, m.opened_at into v_version, v_opened;
  if v_opened is not null and not v_locked then
    raise exception 'marking opened while the structure was being saved' using errcode = '40001';
  end if;

  -- Groups and optional questions, matched by label: kept, added, or (before opening) deleted.
  update public.exam_questions set group_id = null, option_group_id = null, parent_id = null where exam_id = p_exam;
  delete from public.question_groups g
  where g.exam_id = p_exam and g.label not in (select btrim(x ->> 'label') from jsonb_array_elements(v_groups) x);
  update public.question_groups g set position = x.n
  from jsonb_array_elements(v_groups) with ordinality x(j, n)
  where g.exam_id = p_exam and g.label = btrim(x.j ->> 'label');
  insert into public.question_groups (exam_id, label, position)
  select p_exam, btrim(x.j ->> 'label'), x.n from jsonb_array_elements(v_groups) with ordinality x(j, n)
  where not exists (select 1 from public.question_groups g where g.exam_id = p_exam and g.label = btrim(x.j ->> 'label'));
  select coalesce(jsonb_object_agg(x ->> 'key', g.id), '{}') into v_gids
  from jsonb_array_elements(v_groups) x join public.question_groups g on g.exam_id = p_exam and g.label = btrim(x ->> 'label');

  delete from public.exam_option_groups o
  where o.exam_id = p_exam and o.label not in (select btrim(x ->> 'label') from jsonb_array_elements(v_options) x);
  update public.exam_option_groups o set choose = (x ->> 'choose')::int
  from jsonb_array_elements(v_options) x
  where o.exam_id = p_exam and o.label = btrim(x ->> 'label');
  insert into public.exam_option_groups (exam_id, label, choose)
  select p_exam, btrim(x ->> 'label'), (x ->> 'choose')::int from jsonb_array_elements(v_options) x
  where not exists (select 1 from public.exam_option_groups o where o.exam_id = p_exam and o.label = btrim(x ->> 'label'));
  select coalesce(jsonb_object_agg(x ->> 'key', o.id), '{}') into v_oids
  from jsonb_array_elements(v_options) x join public.exam_option_groups o on o.exam_id = p_exam and o.label = btrim(x ->> 'label');

  -- Questions: those not sent are deleted (never once marking has opened: refused above), the others kept or added,
  -- parents first; their marking points are replaced.
  delete from public.exam_questions x
  where x.exam_id = p_exam
    and x.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(v_qs) e where e ->> 'id' is not null);
  delete from public.mark_scheme_points p using public.exam_questions x where x.id = p.question_id and x.exam_id = p_exam;
  for r in
    with recursive q as (
      select e, o, e ->> 'key' as key, e ->> 'parent_key' as parent_key from jsonb_array_elements(v_qs) with ordinality t(e, o)
    ),
    tree as (
      select q.key, 1 as depth from q where q.parent_key is null
      union all
      select c.key, t.depth + 1 from q c join tree t on c.parent_key = t.key
    )
    select q.e, q.key, q.parent_key, tree.depth,
      row_number() over (partition by q.parent_key order by q.o) as position,
      exists (select 1 from q c where c.parent_key = q.key) as has_parts
    from q join tree on tree.key = q.key
    order by tree.depth, q.o
  loop
    if r.e ->> 'id' is null then
      insert into public.exam_questions (exam_id, label, position) values (p_exam, btrim(r.e ->> 'label'), r.position)
      returning id into v_id;
      if not r.has_parts then
        v_added := v_added || v_id;
      end if;
    else
      v_id := (r.e ->> 'id')::uuid;
    end if;
    update public.exam_questions set
      parent_id = (v_ids ->> r.parent_key)::uuid,
      label = btrim(r.e ->> 'label'),
      position = r.position,
      max_mark = (r.e ->> 'max_mark')::numeric,
      mark_step = (r.e ->> 'mark_step')::numeric,
      levels = (r.e ->> 'levels')::boolean,
      pages = coalesce((select array_agg((p #>> '{}')::int order by o) from jsonb_array_elements(r.e -> 'pages') with ordinality t(p, o)), '{}'),
      areas = coalesce((select jsonb_agg(jsonb_build_object('page', (a ->> 'page')::int, 'x', (a ->> 'x')::numeric, 'y', (a ->> 'y')::numeric,
                                                            'w', (a ->> 'w')::numeric, 'h', (a ->> 'h')::numeric) order by o)
                        from jsonb_array_elements(r.e -> 'areas') with ordinality t(a, o)), '[]'),
      group_id = (v_gids ->> (r.e ->> 'group_key'))::uuid,
      option_group_id = (v_oids ->> (r.e ->> 'option_group_key'))::uuid,
      guidance = nullif(btrim(r.e ->> 'guidance'), ''),
      alternatives = nullif(btrim(r.e ->> 'alternatives'), ''),
      scheme_page = (r.e ->> 'scheme_page')::int,
      updated_at = now()
    where id = v_id;
    insert into public.mark_scheme_points (question_id, position, label, marks, marks_to, text)
    select v_id, o, nullif(btrim(p ->> 'label'), ''), (p ->> 'marks')::numeric, (p ->> 'marks_to')::numeric, btrim(p ->> 'text')
    from jsonb_array_elements(coalesce(r.e -> 'points', '[]')) with ordinality t(p, o);
    v_ids := v_ids || jsonb_build_object(r.key, v_id);
  end loop;

  -- A question added once marking has opened: the submitted live and second markings of the pieces that include it (the
  -- whole script, or the group of its top-level question) of scripts still being marked (not withdrawn or void) are
  -- reopened; their pieces (by their live marking) are being marked again, and so are their scripts. A marking goes
  -- back to the same marker when they may still mark it (is_marker_for: an active, approved marker of the subject; and
  -- not blocked for the candidate), with an assigned hold of its kind. Otherwise that marking is set aside (unapproved,
  -- or conflict when blocked) and given to nobody; a live one's piece is open again for anyone, so no hold is left
  -- stranded. The recheck triggers work out each piece's check again.
  if v_locked and cardinality(v_added) > 0 then
    -- The rows of the scripts whose pieces include the new question are held first, in id order (Ruling R9), and
    -- only then are their states and pieces read: a booking cancelled or a script voided at the same moment has either
    -- finished (the script is withdrawn or void and left alone) or waits until this save ends.
    with recursive up as (
      select q.id, q.parent_id, q.group_id from public.exam_questions q where q.id = any (v_added)
      union all
      select p.id, p.parent_id, p.group_id from up join public.exam_questions p on p.id = up.parent_id
    )
    select coalesce(array_agg(distinct u.script_id order by u.script_id), '{}') into v_held
    from public.marking_units u
    where u.exam_id = p_exam
      and (u.group_id is null or u.group_id in (select up.group_id from up where up.parent_id is null));
    perform 1 from public.scripts s where s.id = any (v_held) order by s.id for no key update;

    with recursive up as (
      select q.id, q.parent_id, q.group_id from public.exam_questions q where q.id = any (v_added)
      union all
      select p.id, p.parent_id, p.group_id from up join public.exam_questions p on p.id = up.parent_id
    )
    select coalesce(array_agg(u.id), '{}') into v_units
    from public.marking_units u
    join public.scripts s on s.id = u.script_id
    where u.exam_id = p_exam
      and s.id = any (v_held)
      and s.state not in ('withdrawn', 'void')
      and (u.group_id is null or u.group_id in (select up.group_id from up where up.parent_id is null));

    -- Every marker whose marking may go back to them must have had their key taken above. One who submitted since
    -- (before this save held the exam's marking row) was not: nothing is saved, and the save is tried again.
    if exists (select 1 from public.markings m
               where m.unit_id = any (v_units) and m.kind in ('live', 'second') and m.status = 'submitted'
                 and not (m.marker_id = any (v_keys))) then
      raise exception 'a piece was submitted while the structure was being saved' using errcode = '40001';
    end if;

    with pieces as (
      select m.id as marking_id, m.unit_id, m.kind, m.marker_id, u.script_id,
        public.is_marker_for(m.marker_id, v_e.subject_id) as approved,
        -- A marker who saw a name on the piece (a name_seen exclusion, Name visible) is not given it again: as a block.
        public.marking_marker_blocked(m.marker_id, b.student_id)
          or exists (select 1 from public.marking_unit_exclusions x where x.unit_id = m.unit_id and x.marker_id = m.marker_id) as blocked,
        exists (select 1 from public.marking_unit_exclusions x where x.unit_id = m.unit_id and x.marker_id = m.marker_id) as name_seen
      from public.markings m
      join public.marking_units u on u.id = m.unit_id
      join public.scripts s on s.id = u.script_id
      join public.bookings b on b.id = s.booking_id
      where m.unit_id = any (v_units) and m.kind in ('live', 'second') and m.status = 'submitted'
        and s.state not in ('withdrawn', 'void')
    ),
    reopened as (
      update public.markings m set status = 'in_progress', submitted_at = null
      from pieces p where m.id = p.marking_id and p.approved and not p.blocked
      returning m.unit_id, m.kind, m.marker_id
    ),
    set_aside as (
      update public.markings m
      set status = 'set_aside', set_aside_at = now(),
        set_aside_reason = case when p.name_seen then 'name_seen' when p.blocked then 'conflict' else 'unapproved' end
      from pieces p where m.id = p.marking_id and not (p.approved and not p.blocked)
      returning m.id
    ),
    units as (
      update public.marking_units u set state = case when p.approved and not p.blocked then 'taken' else 'open' end
      from pieces p where u.id = p.unit_id and p.kind = 'live'
      returning u.script_id
    ),
    assigned as (
      insert into public.marking_assignments (unit_id, kind, marker_id, how, assigned_by)
      select ro.unit_id, ro.kind, ro.marker_id, 'assigned', v_actor from reopened ro
      where ro.kind = 'live'
         or not exists (select 1 from public.marking_assignments a where a.unit_id = ro.unit_id and a.kind = ro.kind and a.ended_at is null)
    )
    select coalesce(array_agg(distinct units.script_id order by units.script_id), '{}'), count(*)::int
    into v_scripts, v_reopened from units;
    -- Each reopened script's state follows its units (a marked or checked script is being marked again).
    foreach v_id in array v_scripts loop
      perform public.marking_script_state(v_id);
    end loop;
  end if;

  -- After the lock the audit row also says what changed, after the reason: "(maximum 2(b) 5 -> 6; 1 question added;
  -- 3 pieces reopened)". A question added is one that takes marks (a part counts, a heading for parts does not).
  if v_locked then
    v_summary := concat_ws('; ',
      v_maxima,
      case when v_maxima_n > 5 then (v_maxima_n - 5) || ' more ' || case when v_maxima_n = 6 then 'maximum' else 'maxima' end || ' changed' end,
      case when cardinality(v_added) > 0
           then cardinality(v_added) || case when cardinality(v_added) = 1 then ' question added' else ' questions added' end end,
      case when cardinality(v_added) > 0
           then v_reopened || case when v_reopened = 1 then ' piece reopened' else ' pieces reopened' end end);
    v_reason := left(v_reason || ' (' || coalesce(nullif(v_summary, ''), 'no maximum changed and no question added') || ')', 600);
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, case when v_locked then 'exam_structure_changed_after_lock' else 'exam_structure_saved' end, 'exam', p_exam, v_reason);
  return jsonb_build_object('ok', true, 'version', v_version, 'max_total', public.exam_structure_max_total(p_exam));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- marking_unit_open: as 20261126000006, with each question's scheme_page.
-- ---------------------------------------------------------------------------------------------
create or replace function public.marking_unit_open(p_unit uuid, p_now timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := public.paper_clock(p_now);
  v_u public.marking_units%rowtype;
  v_x public.scripts%rowtype;
  v_e public.exams%rowtype;
  v_m public.exam_marking%rowtype;
  v_p record;
  v_a public.marking_assignments%rowtype;
  v_mk public.markings%rowtype;
  v_why text;
  v_pages jsonb;
begin
  if p_unit is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('marker:' || v_actor::text, 0));
  select * into v_u from public.marking_units u where u.id = p_unit;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- Ruling R9: the exam's marking row, the script's row, the piece's, then its assignment and marking.
  select * into v_m from public.exam_marking m where m.exam_id = v_u.exam_id for share;
  select * into v_x from public.scripts s where s.id = v_u.script_id for no key update;
  select * into v_u from public.marking_units u where u.id = p_unit for update;
  select * into v_p from public.marking_pass(p_unit, v_actor);
  select * into v_mk from public.markings m where m.id = v_p.marking_id for update;
  v_why := public.marking_work_blocked(p_unit, v_actor, v_now);
  if v_why is not null and not (v_why = 'marking_closed' and v_mk.status = 'submitted') then
    return jsonb_build_object('ok', false, 'code', v_why);
  end if;

  select * into v_a from public.marking_assignments a where a.id = v_p.assignment_id for update;
  if v_mk.id is null then
    insert into public.markings (unit_id, kind, marker_id, pages_key)
    values (p_unit, v_p.kind, v_actor, public.marking_pages_key(v_u.script_id))
    returning * into v_mk;
    if v_p.kind = 'live' then
      perform public.marking_script_state(v_u.script_id);
    end if;
  end if;
  if v_a.how = 'next' then
    update public.marking_assignments set hold_until = v_now + interval '2 hours' where id = v_a.id returning * into v_a;
  end if;
  select * into v_e from public.exams e where e.id = v_u.exam_id;

  select coalesce(jsonb_agg(jsonb_build_object('n', x.n, 'page_id', x.page_id, 'copy_page', x.copy_page, 'extra', x.extra,
                                               'rotation', x.rotation, 'has_picture', x.marking_path is not null) order by x.n), '[]'::jsonb)
  into v_pages
  from public.marking_script_pages(v_u.script_id) x;

  return jsonb_build_object(
    'ok', true,
    'unit', jsonb_build_object(
      'id', v_u.id,
      'exam_title', v_e.title,
      'paper', v_e.paper,
      'subject', (select s.name from public.subjects s where s.id = v_e.subject_id),
      'script_number', v_x.number,
      'index_number', (select d.index_number from public.bookings b join public.student_details d on d.profile_id = b.student_id
                       where b.id = v_x.booking_id),
      'group_label', (select g.label from public.question_groups g where g.id = v_u.group_id),
      'deadline', v_m.deadline,
      'hold_until', v_a.hold_until,
      -- Phase 4A Task 9: a re-mark is read only once its work is closed, not because the approved exam's marking is.
      'closed', case when v_mk.kind = 'remark' then v_why is not null else v_m.closed_at is not null end),
    'marking', jsonb_build_object(
      'id', v_mk.id, 'rev', v_mk.rev, 'status', v_mk.status, 'lead_note', v_mk.lead_note, 'total', v_mk.total,
      'max_total', public.marking_unit_max_total(p_unit), 'pages_changed', v_mk.pages_changed_at is not null,
      'practice', v_mk.kind = 'practice', 'sent_back_note', v_mk.sent_back_note),
    'structure', jsonb_build_object(
      'version', coalesce(v_m.structure_version, 0),
      'questions', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', q.id, 'parent_id', q.parent_id, 'label', q.label, 'position', q.position, 'max_mark', q.max_mark,
            'mark_step', q.mark_step, 'levels', q.levels, 'pages', to_jsonb(q.pages), 'areas', q.areas, 'group_id', q.group_id,
            'option_group_id', q.option_group_id, 'guidance', q.guidance, 'scheme_page', q.scheme_page, 'alternatives', q.alternatives,
            'points', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'marks', p.marks,
                                                                    'marks_to', p.marks_to, 'text', p.text) order by p.position)
                                from public.mark_scheme_points p where p.question_id = q.id), '[]'::jsonb))
          order by t.path)
        from public.marking_unit_questions(p_unit) t join public.exam_questions q on q.id = t.question_id), '[]'::jsonb),
      'option_groups', coalesce((
        select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'choose', o.choose) order by o.label, o.id)
        from public.exam_option_groups o
        where o.id in (select q.option_group_id from public.marking_unit_questions(p_unit) t
                       join public.exam_questions q on q.id = t.question_id)), '[]'::jsonb),
      'mark_scheme_file', (select jsonb_build_object('id', f.id, 'storage_path', f.storage_path)
                           from public.exam_mark_scheme_files f where f.exam_id = v_u.exam_id and f.state = 'stored'
                           order by f.uploaded_at desc limit 1)),
    'pages', v_pages,
    'marks', coalesce((
      select jsonb_agg(jsonb_build_object('question_id', m.question_id, 'mark', m.mark, 'na', m.not_attempted) order by t.path)
      from public.question_marks m join public.marking_unit_questions(p_unit) t on t.question_id = m.question_id
      where m.marking_id = v_mk.id), '[]'::jsonb),
    'annotations', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'page_id', a.page_id, 'kind', a.kind, 'x', a.x, 'y', a.y, 'points', a.points,
                                          'text', a.text, 'question_id', a.question_id) order by a.created_at, a.id)
      from public.page_annotations a
      where a.marking_id = v_mk.id and a.deleted_at is null
        and exists (select 1 from jsonb_array_elements(v_pages) p
                    where (p ->> 'page_id')::uuid = a.page_id and (p ->> 'rotation')::int = a.page_rotation)), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- marking_review_open: as 20261123000007, with each question's scheme_page.
-- ---------------------------------------------------------------------------------------------
create or replace function public.marking_review_open(p_review uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_r public.marking_reviews%rowtype;
  v_u public.marking_units%rowtype;
  v_x public.scripts%rowtype;
  v_e public.exams%rowtype;
  v_why text;
  v_second uuid;
begin
  if p_review is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  select * into v_r from public.marking_reviews r where r.id = p_review;
  if not found then
    return jsonb_build_object('ok', false, 'code', case when public.is_staff_admin() then 'not_found' else 'forbidden' end);
  end if;
  v_why := public.marking_review_refusal(v_r.unit_id);
  if v_why is not null then
    return jsonb_build_object('ok', false, 'code', v_why);
  end if;
  if public.marking_review_blind(v_r.unit_id) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  select * into v_u from public.marking_units u where u.id = v_r.unit_id;
  select * into v_x from public.scripts s where s.id = v_u.script_id;
  select * into v_e from public.exams e where e.id = v_u.exam_id;
  -- Ruling R15: an open review shows the piece's submitted second marking now; a closed one, the one it was closed on.
  v_second := case when v_r.state = 'open'
                   then (select k.id from public.markings k where k.unit_id = v_r.unit_id and k.kind = 'second' and k.status = 'submitted')
                   else v_r.second_marking_id end;

  return jsonb_build_object(
    'ok', true,
    'review', jsonb_build_object(
      'id', v_r.id, 'kind', v_r.kind, 'state', v_r.state, 'outcome', v_r.outcome,
      'party', exists (select 1 from public.markings m where m.id in (v_r.marking_id, v_second) and m.marker_id = v_actor)),
    'unit', jsonb_build_object(
      'id', v_u.id,
      'exam_title', v_e.title,
      'paper', v_e.paper,
      'script_number', v_x.number,
      'index_number', (select d.index_number from public.bookings b join public.student_details d on d.profile_id = b.student_id
                       where b.id = v_x.booking_id),
      'group_label', (select g.label from public.question_groups g where g.id = v_u.group_id)),
    'structure', jsonb_build_object(
      'questions', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', q.id, 'parent_id', q.parent_id, 'label', q.label, 'position', q.position, 'max_mark', q.max_mark,
            'mark_step', q.mark_step, 'levels', q.levels, 'pages', to_jsonb(q.pages), 'areas', q.areas, 'group_id', q.group_id,
            'option_group_id', q.option_group_id, 'guidance', q.guidance, 'scheme_page', q.scheme_page, 'alternatives', q.alternatives,
            'points', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label, 'marks', p.marks,
                                                                    'marks_to', p.marks_to, 'text', p.text) order by p.position)
                                from public.mark_scheme_points p where p.question_id = q.id), '[]'::jsonb))
          order by t.path)
        from public.marking_unit_questions(v_u.id) t join public.exam_questions q on q.id = t.question_id), '[]'::jsonb),
      'option_groups', coalesce((
        select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'choose', o.choose) order by o.label, o.id)
        from public.exam_option_groups o
        where o.id in (select q.option_group_id from public.marking_unit_questions(v_u.id) t
                       join public.exam_questions q on q.id = t.question_id)), '[]'::jsonb)),
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('n', x.n, 'page_id', x.page_id, 'copy_page', x.copy_page, 'extra', x.extra,
                                          'rotation', x.rotation) order by x.n)
      from public.marking_script_pages(v_u.script_id) x), '[]'::jsonb),
    'first', public.marking_review_marking(v_r.marking_id),
    'second', case when v_second is not null then public.marking_review_marking(v_second) end,
    'compare', case when v_second is not null then public.marking_compare(v_r.marking_id, v_second) end,
    'final', coalesce((
      select jsonb_agg(jsonb_build_object('question_id', f.question_id, 'mark', f.mark, 'na', f.not_attempted, 'source', f.source)
                       order by t.path)
      from public.final_marks f join public.marking_unit_questions(v_u.id) t on t.question_id = f.question_id
      where f.unit_id = v_u.id), '[]'::jsonb));
end;
$$;
