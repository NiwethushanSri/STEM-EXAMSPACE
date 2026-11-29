-- ---------------------------------------------------------------------------------------------
-- Phase 4A, the final review's fixes (Ruling R29).
--
-- Changed, each copied from its latest definition, with what was added said here and above the function:
--   result_script_get (20261126000004): an annotation is shown only while its page is turned as it was when the
--     annotation was drawn (page_annotations.page_rotation = the page's rotation now), as the marking screen
--     (marking_unit_open) and the lead's review (20261123000007) show it. Staff who turn a page after it was marked
--     leave the old ticks, crosses and notes in place, undeleted; nobody on the marking side sees them any more, and now
--     families do not either: not on the page, and not in the notes listed under the script. Nothing else changed.
--     result_picture_paths reads no annotation (pictures only), and no other family function reads annotations, so
--     nothing else needs the rule.
--   results_publish (20261126000003): scheduling clears an earlier failed publication (publish_failed_at and
--     publish_failed_reason), so the admin home's red "not published at their time" and the exam page's notice go once
--     the admin has set a new time. Nothing else changed (publishing now already cleared it, in results_publish_now).
--   results_publish_cancel (20261126000003): cancelling a scheduled publication clears a failure recorded while it was
--     scheduled (the minute job's own error, below): nothing is tried again once it is cancelled. Nothing else changed.
--   results_prepare (20261126000002): preparing the results again clears an earlier failed publication too. Nothing else
--     changed. (results_dashboard lists a failure while the results are prepared or scheduled, so it now leaves the list
--     when the results are published, scheduled again, prepared again or, for the minute job's own error, cancelled;
--     results_dashboard itself is unchanged.)
--   results_tick (20261126000003): when an exam's publication raises an error (its own block, rolled back), the failure
--     is recorded for the admin: publish_failed_at (the first failure's time, kept while it keeps failing) and
--     publish_failed_reason 'internal', with one results_publish_failed audit row (actor null, "version <n>: internal")
--     the first time. The results stay scheduled, so the next minute tries again; a publication that then goes out
--     clears the failure (results_publish_now). Recording it has its own block too: if that fails, it is a warning, and
--     the other exams still run. The log line still names the exam and the SQLSTATE only. Nothing else changed.
--   remark_assign (20261126000006, as Ruling R25 left it): refused not_present ("Only a marked script can be
--     re-marked.", as remark_request) unless the candidate's result is present, in the row and in its published version,
--     read once the locks are held (after invalid_state and being_checked, before not_ready). A correction since the
--     request (absent, incomplete or disqualified) so stops the re-mark from being given to a marker; the request stays
--     paid, for the admin to refuse. Nothing else changed. remark_mark_paid is left as it is: refusing it would stop an
--     admin recording a fee the family has already paid, and a refused paid request is what owes it back.
-- Lock order: unchanged. remark_assign reads the candidate's result row without a lock: it already holds the exam's
-- results row for share (a correction holds it for update) and the booking's lock (a re-mark's finish takes it), so the
-- row cannot change meanwhile. results_tick's failure record takes the exam's results row alone, after its block was
-- rolled back and released everything it held.
-- No table or signature changes; database.types.ts is unchanged.
-- ---------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------
-- result_script_get: as 20261126000004, and (final review) an annotation is shown only on a page whose rotation is the
-- annotation's page_rotation (the page has not been turned since it was drawn). Nothing else changed.
-- ---------------------------------------------------------------------------------------------
create or replace function public.result_script_get(p_booking uuid)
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
     -- Final review: drawn on the page as it is turned now (as marking_unit_open and the lead's review show them).
     join pages g on g.page_id = a.page_id and g.rotation = a.page_rotation
     where u.script_id = v_script)
  into v_pages, v_annotations;
  return jsonb_build_object('ok', true, 'pages', v_pages, 'annotations', v_annotations);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- results_publish: as 20261126000003, and (final review) scheduling clears an earlier failed publication
-- (publish_failed_at, publish_failed_reason). Nothing else changed.
-- ---------------------------------------------------------------------------------------------
create or replace function public.results_publish(p_exam uuid, p_version int, p_at timestamptz default null, p_now timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := public.paper_clock(p_now);
  v_approved timestamptz;
  v_er public.exam_results%rowtype;
  v_n int;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_exam is null or p_version is null
     or (p_at is not null and (p_at < v_now - interval '1 minute' or p_at > v_now + interval '30 days')) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if not exists (select 1 from public.exams e where e.id = p_exam) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- The exam's marking row for share: the approval cannot be withdrawn until this ends.
  select m.approved_at into v_approved from public.exam_marking m where m.exam_id = p_exam for share;
  if v_approved is null then
    return jsonb_build_object('ok', false, 'code', 'marking_not_approved');
  end if;
  select * into v_er from public.exam_results r where r.exam_id = p_exam for update;
  if v_er.state = 'published' then
    return jsonb_build_object('ok', false, 'code', 'results_published');
  end if;
  if v_er.state = 'scheduled' then
    return jsonb_build_object('ok', false, 'code', 'already_scheduled');
  end if;
  if v_er.state is distinct from 'prepared' then
    return jsonb_build_object('ok', false, 'code', 'not_prepared');
  end if;
  if v_er.version <> p_version then
    return jsonb_build_object('ok', false, 'code', 'results_changed');
  end if;
  -- The scripts for share before asking what blocks the approval: none changes state until this ends.
  perform 1 from public.scripts s where s.exam_id = p_exam order by s.id for share;
  if jsonb_array_length(public.marking_approval_blocks(p_exam)) > 0 then
    return jsonb_build_object('ok', false, 'code', 'approval_stale');
  end if;
  perform 1 from public.results r where r.exam_id = p_exam order by r.booking_id for update;
  if not public.results_unchanged(p_exam) then
    return jsonb_build_object('ok', false, 'code', 'results_changed');
  end if;

  if p_at is null then
    v_n := public.results_publish_now(p_exam, v_actor, v_now);
    insert into public.audit_log (actor_id, action, target_type, target_id, reason)
    values (v_actor, 'results_published', 'exam', p_exam,
      format('version %s: %s %s%s', v_er.version, v_n, case when v_n = 1 then 'candidate' else 'candidates' end,
        case when v_er.first_published_at is not null then ', published again (no email)' else '' end));
    return jsonb_build_object('ok', true, 'state', 'published', 'publish_at', null);
  end if;
  -- Final review: a new time set is the admin acting on an earlier failure, so the failure goes.
  update public.exam_results r set state = 'scheduled', publish_at = p_at, publish_failed_at = null, publish_failed_reason = null
  where r.exam_id = p_exam;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'results_scheduled', 'exam', p_exam,
    format('version %s: to publish at %s UTC', v_er.version, to_char(p_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI')));
  return jsonb_build_object('ok', true, 'state', 'scheduled', 'publish_at', p_at);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- results_publish_cancel: as 20261126000003, and (final review) cancelling clears a failure recorded while scheduled
-- (the minute job's own error, which keeps the results scheduled and tries again): once cancelled nothing is tried
-- again, so "It is tried again every minute" would no longer be true. Nothing else changed.
-- ---------------------------------------------------------------------------------------------
create or replace function public.results_publish_cancel(p_exam uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_er public.exam_results%rowtype;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_exam is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if not exists (select 1 from public.exams e where e.id = p_exam) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into v_er from public.exam_results r where r.exam_id = p_exam for update;
  if v_er.state = 'published' then
    return jsonb_build_object('ok', false, 'code', 'results_published');
  end if;
  if v_er.state is distinct from 'scheduled' then
    return jsonb_build_object('ok', true, 'state', coalesce(v_er.state, 'none'), 'already', true);
  end if;
  -- Final review: the failure goes with the time it was for.
  update public.exam_results r set state = 'prepared', publish_at = null, publish_failed_at = null, publish_failed_reason = null
  where r.exam_id = p_exam;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'results_schedule_cancelled', 'exam', p_exam,
    format('version %s: was to publish at %s UTC', v_er.version, to_char(v_er.publish_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI')));
  return jsonb_build_object('ok', true, 'state', 'prepared', 'already', false);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- results_prepare: as 20261126000002, and (final review) preparing again clears an earlier failed publication
-- (publish_failed_at, publish_failed_reason). Nothing else changed.
-- ---------------------------------------------------------------------------------------------
create or replace function public.results_prepare(p_exam uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_approved timestamptz;
  v_state public.results_state;
  v_missing int;
  v_version int;
  v_counts jsonb;
  v_cohort jsonb;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_exam is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if not exists (select 1 from public.exams e where e.id = p_exam) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- The exam's marking row for share: the approval cannot be withdrawn until this ends.
  select m.approved_at into v_approved from public.exam_marking m where m.exam_id = p_exam for share;
  if v_approved is null then
    return jsonb_build_object('ok', false, 'code', 'marking_not_approved');
  end if;
  insert into public.exam_results (exam_id) values (p_exam) on conflict (exam_id) do nothing;
  select r.state into v_state from public.exam_results r where r.exam_id = p_exam for update;
  if v_state in ('scheduled', 'published') then
    return jsonb_build_object('ok', false, 'code', 'results_published');
  end if;
  -- The scripts for share before asking what blocks the approval: none changes state until this ends.
  perform 1 from public.scripts s where s.exam_id = p_exam order by s.id for share;
  if jsonb_array_length(public.marking_approval_blocks(p_exam)) > 0 then
    return jsonb_build_object('ok', false, 'code', 'approval_stale');
  end if;
  select count(*)::int into v_missing from public.results_missing(p_exam);
  if v_missing > 0 then
    return jsonb_build_object('ok', false, 'code', 'missing_scripts', 'count', v_missing);
  end if;

  perform 1 from public.results r where r.exam_id = p_exam order by r.booking_id for update;
  perform public.results_write(p_exam, null);
  perform public.results_rank(p_exam);
  v_cohort := public.results_cohort(p_exam);
  v_counts := public.results_counts(p_exam);
  -- Final review: preparing again is the admin acting on an earlier failed publication, so the failure goes.
  update public.exam_results r
  set state = 'prepared', version = r.version + 1, prepared_at = now(), prepared_by = v_actor, cohort = v_cohort,
    publish_failed_at = null, publish_failed_reason = null
  where r.exam_id = p_exam
  returning r.version into v_version;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'results_prepared', 'exam', p_exam,
    format('version %s: %s present, %s absent, %s withdrawn, %s incomplete, %s disqualified', v_version,
      v_counts ->> 'present', v_counts ->> 'absent', v_counts ->> 'withdrawn', v_counts ->> 'incomplete',
      v_counts ->> 'disqualified'));
  return jsonb_build_object('ok', true, 'version', v_version, 'counts', v_counts, 'cohort', v_cohort);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal: the minute job, as 20261126000003, and (final review) an exam whose publication raised an error has the
-- failure recorded (publish_failed_at kept from the first failure, publish_failed_reason 'internal', one audit row the
-- first time) and stays scheduled, so the next minute tries it again. Nothing else changed.
-- ---------------------------------------------------------------------------------------------
create or replace function public.results_tick(p_now timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := public.paper_clock(p_now);
  v_exam uuid;
  v_approved timestamptz;
  v_er public.exam_results%rowtype;
  v_code text;
  v_n int;
  v_failed_at timestamptz;
  v_version int;
begin
  for v_exam in
    select r.exam_id from public.exam_results r where r.state = 'scheduled' and r.publish_at <= v_now order by r.exam_id
  loop
    -- One exam's failure is its own: what it did is undone, the others still run, and the next minute tries it again.
    -- The log line names the exam and the error's SQLSTATE only: an error's message can quote a row.
    begin
      select m.approved_at into v_approved from public.exam_marking m where m.exam_id = v_exam for share;
      select * into v_er from public.exam_results r where r.exam_id = v_exam for update;
      -- Published by hand, cancelled, or published by another run since it was listed: nothing to do.
      if v_er.state is distinct from 'scheduled' or v_er.publish_at > v_now then
        continue;
      end if;
      v_code := null;
      if v_approved is null then
        v_code := 'marking_not_approved';
      else
        perform 1 from public.scripts s where s.exam_id = v_exam order by s.id for share;
        if jsonb_array_length(public.marking_approval_blocks(v_exam)) > 0 then
          v_code := 'approval_stale';
        else
          perform 1 from public.results r where r.exam_id = v_exam order by r.booking_id for update;
          if not public.results_unchanged(v_exam) then
            v_code := 'results_changed';
          end if;
        end if;
      end if;

      if v_code is null then
        v_n := public.results_publish_now(v_exam, null, v_now);
        insert into public.audit_log (actor_id, action, target_type, target_id, reason)
        values (null, 'results_published', 'exam', v_exam,
          format('version %s: %s %s at the time set%s', v_er.version, v_n, case when v_n = 1 then 'candidate' else 'candidates' end,
            case when v_er.first_published_at is not null then ', published again (no email)' else '' end));
      else
        update public.exam_results r
        set state = 'prepared', publish_at = null, publish_failed_at = v_now, publish_failed_reason = v_code
        where r.exam_id = v_exam;
        insert into public.audit_log (actor_id, action, target_type, target_id, reason)
        values (null, 'results_publish_failed', 'exam', v_exam, format('version %s: %s', v_er.version, v_code));
      end if;
    exception when others then
      raise warning 'results_tick: the publication of exam % failed (SQLSTATE %)', v_exam, sqlstate;
      -- Final review: the admin is told (the admin home and the exam page list it), and the results stay scheduled, so
      -- the next minute tries again. The first failure's time is kept, and audited once. This block's own failure is a
      -- warning only: the other exams still run.
      begin
        select r.publish_failed_at, r.version into v_failed_at, v_version
        from public.exam_results r where r.exam_id = v_exam and r.state = 'scheduled' for update;
        if found then
          update public.exam_results r
          set publish_failed_at = coalesce(v_failed_at, v_now), publish_failed_reason = 'internal'
          where r.exam_id = v_exam;
          if v_failed_at is null then
            insert into public.audit_log (actor_id, action, target_type, target_id, reason)
            values (null, 'results_publish_failed', 'exam', v_exam, format('version %s: internal', v_version));
          end if;
        end if;
      exception when others then
        raise warning 'results_tick: the failure of exam % was not recorded (SQLSTATE %)', v_exam, sqlstate;
      end;
    end;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- remark_assign: as 20261126000006 (with Ruling R25's name_visible_open), and (final review) refused not_present unless
-- the candidate's result is present, in the row and in its published version, read once the locks are held. Nothing
-- else changed.
-- ---------------------------------------------------------------------------------------------
create or replace function public.remark_assign(p_request uuid, p_marker uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_q public.remark_requests%rowtype;
  v_state public.results_state;
  v_x public.scripts%rowtype;
  v_n int := 0;
  u record;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_request is null or p_marker is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  select * into v_q from public.remark_requests q where q.id = p_request;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- The locks (see the header), then every check on what they hold.
  perform pg_advisory_xact_lock_shared(hashtextextended('marker:' || p_marker::text, 0));
  perform 1 from public.exam_marking m where m.exam_id = v_q.exam_id for share;
  select er.state into v_state from public.exam_results er where er.exam_id = v_q.exam_id for share;
  perform public.script_bookings_lock(array[v_q.booking_id]);
  select * into v_x from public.scripts s where s.booking_id = v_q.booking_id for no key update;
  perform 1 from public.marking_units w where w.script_id = v_x.id order by w.id for update;
  select * into v_q from public.remark_requests q where q.id = p_request for update;
  if v_q.state <> 'paid' then
    return jsonb_build_object('ok', false, 'code', 'invalid_state');
  end if;
  if v_state is distinct from 'published' then
    return jsonb_build_object('ok', false, 'code', 'being_checked');
  end if;
  -- Final review: only a present candidate's script is re-marked (as remark_request asks): a correction since the request
  -- that made the candidate absent, incomplete or disqualified stops it here. (The exam's results row held for share and
  -- the booking's lock keep the row as it is.)
  if not exists (select 1 from public.results r
                 join public.result_versions v on v.result_id = r.id and v.version = r.version
                 where r.booking_id = v_q.booking_id and r.status = 'present' and v.snapshot ->> 'status' = 'present') then
    return jsonb_build_object('ok', false, 'code', 'not_present');
  end if;
  if v_x.id is null or v_x.state <> 'checked' or v_x.taken_back_at is not null
     or not exists (select 1 from public.marking_units w where w.script_id = v_x.id)
     or exists (select 1 from public.marking_units w where w.script_id = v_x.id and w.on_hold) then
    return jsonb_build_object('ok', false, 'code', 'not_ready');
  end if;
  -- 4A Ruling R25: a blind re-mark stays blind: nobody is given it while a name shows on the script.
  if public.remark_name_showing(v_x.id) then
    return jsonb_build_object('ok', false, 'code', 'name_visible_open');
  end if;
  if not public.remark_marker_ok(v_x.id, p_marker) then
    return jsonb_build_object('ok', false, 'code', 'marker_not_allowed');
  end if;

  -- One remark assignment (no time limit, as an admin's) and one remark marking per piece.
  for u in select w.id from public.marking_units w where w.script_id = v_x.id order by w.id loop
    perform public.marking_unit_take(u.id, p_marker, 'assigned', v_actor, null, 'remark');
    insert into public.markings (unit_id, kind, marker_id, pages_key)
    values (u.id, 'remark', p_marker, public.marking_pages_key(v_x.id));
    v_n := v_n + 1;
  end loop;
  update public.remark_requests q set state = 'marking', marker_id = p_marker, assigned_at = now() where q.id = v_q.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'remark_assigned', 'remark_request', v_q.id,
    format('%s: %s %s',
      (select coalesce(nullif(btrim(p.first_name || ' ' || p.last_name), ''), 'Marker ' || left(p.id::text, 8))
       from public.profiles p where p.id = p_marker),
      v_n, case when v_n = 1 then 'piece' else 'pieces' end));
  return jsonb_build_object('ok', true, 'state', 'marking', 'pieces', v_n);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Privileges, restated for the functions made again (create or replace keeps them).
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.result_script_get(uuid) from public, anon;
revoke execute on function public.results_publish(uuid, int, timestamptz, timestamptz) from public, anon;
revoke execute on function public.results_publish_cancel(uuid) from public, anon;
revoke execute on function public.results_prepare(uuid) from public, anon;
revoke execute on function public.results_tick(timestamptz) from public, anon, authenticated, service_role;
revoke execute on function public.remark_assign(uuid, uuid) from public, anon;
grant execute on function public.result_script_get(uuid) to authenticated;
grant execute on function public.results_publish(uuid, int, timestamptz, timestamptz) to authenticated;
grant execute on function public.results_publish_cancel(uuid) to authenticated;
grant execute on function public.results_prepare(uuid) to authenticated;
grant execute on function public.remark_assign(uuid, uuid) to authenticated;
