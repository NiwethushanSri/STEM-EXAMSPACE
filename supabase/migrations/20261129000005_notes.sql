-- ---------------------------------------------------------------------------------------------
-- Phase 4B, Task 9: notes from teachers and tutors, every version kept, and the email that tells a family about one.
--
-- A note is about one child, on one subject and level, and optionally on one of their published results. It is signed with
-- the writer's name as it was when written (author_name), so it outlives the writer's account. Each version of its text is
-- kept in note_versions (append-only, as result_versions is: no client role may write it, and an update or a truncate is
-- refused to anyone). Both tables are readable by admins only; everyone else reaches a note through the functions below.
--
-- Who may write (note_write): an active teacher of the subject when the child has a published result on an exam of that
-- subject and level (the result is published now: its exam's results are published and the result has a published
-- version); an active tutor of the child, on any subject and level. Nobody else: forbidden, owners, admins and correctors
-- included. A note on a result (p_booking) must be on the child's published result of that subject and level, else
-- invalid_input. The text is trimmed of spaces, tabs, CR and LF at both ends and stored trimmed; it must then be 1 to
-- 1,000 characters (code points), else invalid_input. HTML is stored as written; the pages show it as text.
-- Changes: note_edit and note_withdraw are for the note's author only, while it is neither withdrawn nor hidden; note_edit
-- also needs the author to still have the right to write on that child, subject and level (note_may_write, as note_write
-- applies it), while note_withdraw never re-checks it (it only removes text); anyone else,
-- and a note that is withdrawn, hidden or missing, answers not_found. note_hide is for owners and admins (forbidden to anyone
-- else, checked first), takes a reason through script_resolution_reason (3 to 300 characters, else reason_required) and
-- answers not_found for a missing note and conflict for one already hidden. Each write is audited in the same transaction
-- (note_written, note_edited, note_withdrawn, note_hidden with the reason; target_type 'note').
--
-- What is read (notes_json, internal): [{note_id, subject_id, level, booking_id, author_name, author_role, body (the latest
-- version), created_at, updated_at, edited (more than one version)}], newest first. Families see the notes that are neither
-- withdrawn nor hidden, and a note on a result only while that result is published (a withdrawn result takes its notes with
-- it until it is published again). Teachers and tutors see the same, on the subjects they may see (staff_can_see), each with
-- mine. Owners and admins see every note with mine, withdrawn, hidden and hidden_reason.
--
-- Notice: script_notices.note_id (references notes, on delete cascade); the kind note_written (note_id), once per note
-- (script_notices_once_per_note), a family notice handed out, retried and skipped as results_published is. It goes to the
-- note's student and linked parents, active when it is sent, and to nobody when the note is withdrawn or hidden by then.
-- Its content gains {author_name, author_role, subject}: never the note's text. Editing a note queues nothing.
--
-- Changed, each copied from its latest definition (named below), with the same name, grants and answers:
--   script_notices_kind_check, script_notices_owner (20261126000006): the kind note_written (note_id).
--   script_notice_recipients (20261126000003): a notice with a note_id goes to the note's student and linked parents, unless
--     the note is withdrawn or hidden.
--   script_notice_content (20261126000003): a notice with a note_id is about no exam; its content gains author_name,
--     author_role and subject.
--   my_progress, my_result_extras (20261129000003): the answer gains notes (my_result_extras: that booking's notes).
--   staff_progress, staff_result_extras (20261129000004): the answer gains notes (staff_result_extras: that booking's notes);
--     staff_progress's viewer.can_write_notes is true for the child's tutor and for a teacher who sees at least one point on a
--     line (a point with a level: a note needs one); staff_result_extras gains viewer {role, can_write_notes}, true for a
--     teacher or tutor who sees the result when its exam has a level. Nothing else changed.
-- Internal (no client role, the service role included):
--   note_body(p_body)                        the trimmed text, or null when it is not 1 to 1,000 characters.
--   note_may_write(p_student, p_subject, p_level)
--                                            may the caller write a note on this child, subject and level (see above).
--   notes_json(p_student, p_booking, p_view, p_every_subject)
--                                            the notes list (see above); p_view is 'family', 'staff' or 'admin'; p_booking
--                                            limits it to that booking's notes; p_every_subject false limits it to the
--                                            subjects staff_can_see allows.
-- Added (signed-in users): note_write, note_edit, note_withdraw, note_hide.
--
-- Lock order: note_edit, note_withdraw and note_hide lock the note's row (for update), then write note_versions and the audit
-- row. note_write inserts the note, its first version, the notice and the audit row.
-- ---------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------
-- Tables.
-- ---------------------------------------------------------------------------------------------
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete cascade,
  subject_id bigint not null references public.subjects (id),
  level public.exam_level not null,
  booking_id uuid references public.bookings (id) on delete set null,
  author_id uuid references public.profiles (id) on delete set null,
  author_role public.app_role not null check (author_role in ('teacher', 'tutor')),
  author_name text not null,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  hidden_at timestamptz,
  hidden_by uuid,
  hidden_reason text
);
create index notes_student_idx on public.notes (student_id, subject_id, level);
create index notes_booking_idx on public.notes (booking_id) where booking_id is not null;

create table public.note_versions (
  note_id uuid not null references public.notes (id) on delete cascade,
  version int not null,
  body text not null check (char_length(body) between 1 and 1000),
  made_at timestamptz not null,
  primary key (note_id, version)
);

alter table public.notes enable row level security;
alter table public.note_versions enable row level security;
revoke all on public.notes, public.note_versions from anon, authenticated, service_role;
grant select on public.notes, public.note_versions to authenticated;
create policy notes_select on public.notes for select to authenticated using ((select public.is_staff_admin()));
create policy note_versions_select on public.note_versions for select to authenticated using ((select public.is_staff_admin()));

-- A version is never changed: any update or truncate is refused, whoever asks, and so is a delete of a version on its own.
-- Removing a whole note (its foreign key cascades, at trigger depth 2) is not that: nothing in the app does it, but the
-- database keeps its foreign keys honest, so a child's account can still be removed.
create function public.note_versions_frozen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'Note versions never change.';
end;
$$;
create trigger note_versions_frozen before update or delete on public.note_versions
  for each row execute function public.note_versions_frozen();
create trigger note_versions_frozen_truncate before truncate on public.note_versions
  for each statement execute function public.note_versions_frozen();

-- ---------------------------------------------------------------------------------------------
-- Notices: the kind note_written, one per note.
-- ---------------------------------------------------------------------------------------------
alter table public.script_notices add column note_id uuid references public.notes (id) on delete cascade;
alter table public.script_notices drop constraint script_notices_kind_check;
alter table public.script_notices add constraint script_notices_kind_check
  check (kind in ('receipt', 'needs_attention', 'rejected', 'staff_alert', 'marking_alert', 'marker_paused', 'results_published',
                  'remark_done', 'note_written'));
alter table public.script_notices drop constraint script_notices_owner;
alter table public.script_notices add constraint script_notices_owner check (
  (kind = 'staff_alert' and exam_id is not null and exception_kind is not null)
  or (kind = 'marking_alert' and exam_id is not null and alert_id is not null)
  or (kind = 'marker_paused' and exam_id is not null)
  or (kind in ('results_published', 'remark_done') and booking_id is not null and exam_id is not null)
  or (kind = 'note_written' and note_id is not null)
  or (kind not in ('staff_alert', 'marking_alert', 'marker_paused', 'results_published', 'remark_done', 'note_written')
      and submission_id is not null));
create unique index script_notices_once_per_note on public.script_notices (note_id) where kind = 'note_written';

-- ---------------------------------------------------------------------------------------------
-- script_notice_recipients: as 20261126000003, and a notice with a note_id goes to the note's student and the parents
-- linked to them, active, as they are when it is sent; to nobody when the note has been withdrawn or hidden since.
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
-- script_notice_content: as 20261126000003, and a notice with a note_id is about no exam; its content gains author_name,
-- author_role and subject (the writer as named when the note was written, and the note's subject). Never the note's text.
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
-- Internal helpers (see the header).
-- ---------------------------------------------------------------------------------------------
create function public.note_body(p_body text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when char_length(t.v) between 1 and 1000 then t.v end
  from (select regexp_replace(coalesce(p_body, ''), '^[ \t\r\n]+|[ \t\r\n]+$', '', 'g') as v) t
$$;

create function public.note_may_write(p_student uuid, p_subject bigint, p_level public.exam_level)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case me.role
      when 'tutor' then exists (select 1 from public.tutor_students ts where ts.tutor_id = me.id and ts.student_id = p_student)
      when 'teacher' then exists (select 1 from public.teacher_subjects t where t.teacher_id = me.id and t.subject_id = p_subject)
        and exists (select 1
                    from public.bookings b
                    join public.results r on r.booking_id = b.id and r.version > 0
                    join public.exam_results x on x.exam_id = r.exam_id and x.state = 'published'
                    join public.exams e on e.id = r.exam_id
                    where b.student_id = p_student and e.subject_id = p_subject and e.level = p_level)
      else false end
    from public.profiles me
    where me.id = (select auth.uid()) and me.status = 'active'
      and p_student is not null and p_subject is not null and p_level is not null
      and exists (select 1 from public.profiles st where st.id = p_student and st.role = 'student')
  ), false)
$$;

create function public.notes_json(p_student uuid, p_booking uuid, p_view text, p_every_subject boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object('note_id', n.id, 'subject_id', n.subject_id, 'level', n.level::text, 'booking_id', n.booking_id,
      'author_name', n.author_name, 'author_role', n.author_role::text, 'body', v.body, 'created_at', n.created_at,
      'updated_at', n.updated_at, 'edited', n.version > 1)
    || case when p_view = 'family' then '{}'::jsonb
            else jsonb_build_object('mine', coalesce(n.author_id = (select auth.uid()), false)) end
    || case when p_view = 'admin'
            then jsonb_build_object('withdrawn', n.withdrawn_at is not null, 'hidden', n.hidden_at is not null,
                                    'hidden_reason', n.hidden_reason)
            else '{}'::jsonb end
    order by n.created_at desc, n.id desc), '[]'::jsonb)
  from public.notes n
  join public.note_versions v on v.note_id = n.id and v.version = n.version
  where n.student_id = p_student
    and (p_booking is null or n.booking_id = p_booking)
    and (p_view = 'admin'
         or (n.withdrawn_at is null and n.hidden_at is null
             and (n.booking_id is null
                  or exists (select 1 from public.results r
                             join public.exam_results x on x.exam_id = r.exam_id and x.state = 'published'
                             where r.booking_id = n.booking_id and r.version > 0))
             and (p_every_subject or public.staff_can_see(p_student, n.subject_id))))
$$;

-- ---------------------------------------------------------------------------------------------
-- note_write: see the header. Answers {ok, note_id}.
-- ---------------------------------------------------------------------------------------------
create function public.note_write(p_student uuid, p_subject bigint, p_level text, p_booking uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_me record;
  v_body text;
  v_id uuid;
begin
  select p.role, p.first_name, p.last_name into v_me from public.profiles p where p.id = v_actor and p.status = 'active';
  if not found or v_me.role not in ('teacher', 'tutor') then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_student is null or p_subject is null or p_level is null
     or p_level <> all (enum_range(null::public.exam_level)::text[])
     or not exists (select 1 from public.subjects s where s.id = p_subject) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if not public.note_may_write(p_student, p_subject, p_level::public.exam_level) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_booking is not null and not exists (
      select 1
      from public.bookings b
      join public.results r on r.booking_id = b.id and r.version > 0
      join public.exam_results x on x.exam_id = r.exam_id and x.state = 'published'
      join public.exams e on e.id = r.exam_id
      where b.id = p_booking and b.student_id = p_student and e.subject_id = p_subject and e.level = p_level::public.exam_level) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  v_body := public.note_body(p_body);
  if v_body is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  insert into public.notes (student_id, subject_id, level, booking_id, author_id, author_role, author_name)
  values (p_student, p_subject, p_level::public.exam_level, p_booking, v_actor, v_me.role,
    coalesce(nullif(btrim(coalesce(v_me.first_name, '') || ' ' || coalesce(v_me.last_name, '')), ''),
             case v_me.role when 'tutor' then 'Tutor' else 'Teacher' end))
  returning id into v_id;
  insert into public.note_versions (note_id, version, body, made_at) values (v_id, 1, v_body, now());
  insert into public.script_notices (kind, note_id) values ('note_written', v_id);
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'note_written', 'note', v_id, null);
  return jsonb_build_object('ok', true, 'note_id', v_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- note_edit, note_withdraw: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.note_edit(p_note uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_note public.notes%rowtype;
  v_body text;
begin
  select * into v_note from public.notes n
  where n.id = p_note and n.author_id = v_actor and n.withdrawn_at is null and n.hidden_at is null
    and exists (select 1 from public.profiles p where p.id = v_actor and p.status = 'active' and p.role in ('teacher', 'tutor'))
  for update;
  -- The author must still have the right to write on this child, subject and level (the test note_write applies).
  if not found or not public.note_may_write(v_note.student_id, v_note.subject_id, v_note.level) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  v_body := public.note_body(p_body);
  if v_body is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  insert into public.note_versions (note_id, version, body, made_at) values (v_note.id, v_note.version + 1, v_body, now());
  update public.notes n set version = v_note.version + 1, updated_at = now() where n.id = v_note.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'note_edited', 'note', v_note.id, null);
  return jsonb_build_object('ok', true);
end;
$$;

create function public.note_withdraw(p_note uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
begin
  select n.id into v_id from public.notes n
  where n.id = p_note and n.author_id = v_actor and n.withdrawn_at is null and n.hidden_at is null
    and exists (select 1 from public.profiles p where p.id = v_actor and p.status = 'active' and p.role in ('teacher', 'tutor'))
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  update public.notes n set withdrawn_at = now() where n.id = v_id;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'note_withdrawn', 'note', v_id, null);
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- note_hide: see the header. The role is checked first, then the reason, then the note.
-- ---------------------------------------------------------------------------------------------
create function public.note_hide(p_note uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reason text;
  v_note public.notes%rowtype;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  v_reason := public.script_resolution_reason(p_reason);
  if v_reason is null then
    return jsonb_build_object('ok', false, 'code', 'reason_required');
  end if;
  select * into v_note from public.notes n where n.id = p_note for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_note.hidden_at is not null then
    return jsonb_build_object('ok', false, 'code', 'conflict');
  end if;
  update public.notes n set hidden_at = now(), hidden_by = v_actor, hidden_reason = v_reason where n.id = v_note.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'note_hidden', 'note', v_note.id, v_reason);
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- my_progress: as 20261129000003, and the answer gains notes.
-- ---------------------------------------------------------------------------------------------
create or replace function public.my_progress(p_student uuid)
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
    || public.progress_points(p_student)
    || jsonb_build_object('notes', public.notes_json(p_student, null, 'family', true));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- my_result_extras: as 20261129000003, and the answer gains notes (that booking's).
-- ---------------------------------------------------------------------------------------------
create or replace function public.my_result_extras(p_booking uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_student uuid;
  v_points jsonb;
  v_notes jsonb;
begin
  if not coalesce((public.my_result(p_booking) ->> 'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select f.student_id into v_student from public.results_family_rows() f where f.booking_id = p_booking;
  v_notes := public.notes_json(v_student, p_booking, 'family', true);
  v_points := public.progress_points(v_student, p_booking);
  if jsonb_array_length(v_points -> 'points') = 0 or (v_points -> 'points' -> 0 ->> 'status') is distinct from 'present' then
    return jsonb_build_object('ok', true, 'questions', '[]'::jsonb, 'option_groups', '[]'::jsonb, 'topics', '[]'::jsonb,
      'notes', v_notes);
  end if;
  return jsonb_build_object('ok', true, 'questions', v_points -> 'points' -> 0 -> 'questions',
    'option_groups', v_points -> 'option_groups', 'topics', v_points -> 'topics', 'notes', v_notes);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- staff_progress: as 20261129000004, and the answer gains notes, and viewer.can_write_notes is worked out (see the header).
-- ---------------------------------------------------------------------------------------------
create or replace function public.staff_progress(p_student uuid)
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
  v_can_write boolean;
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

  -- The tutor of the child may write on any subject and level. A teacher who gets this far sees only points of subjects they
  -- teach, each with a published result at its own subject and level, so they may write on every line they see (a line has a
  -- level; a point without one is on no line).
  v_can_write := case v_role
    when 'tutor' then v_full
    when 'teacher' then exists (select 1 from jsonb_array_elements(v_pts) p where p ->> 'level' is not null)
    else false end;

  return jsonb_build_object('ok', true,
    'student', jsonb_build_object('student_id', v_child.id, 'first_name', v_child.first_name, 'last_name', v_child.last_name,
      'index_number', v_child.index_number),
    'viewer', jsonb_build_object('role', v_role::text, 'can_write_notes', v_can_write),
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
    'notes', public.notes_json(p_student, null, case when v_role in ('owner', 'admin') then 'admin' else 'staff' end, v_full),
    'more', v_all -> 'more');
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- staff_result_extras: as 20261129000004, and the answer gains notes (that booking's) and viewer.
-- ---------------------------------------------------------------------------------------------
create or replace function public.staff_result_extras(p_booking uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_student uuid;
  v_points jsonb;
  v_role public.app_role;
  v_viewer jsonb;
  v_notes jsonb;
begin
  if p_booking is null or not public.staff_can_see_result(p_booking) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select b.student_id into v_student from public.bookings b where b.id = p_booking;
  select p.role into v_role from public.profiles p where p.id = (select auth.uid()) and p.status = 'active';
  v_points := public.progress_points(v_student, p_booking);
  v_viewer := jsonb_build_object('role', v_role::text,
    'can_write_notes', v_role in ('teacher', 'tutor') and coalesce(v_points -> 'points' -> 0 ->> 'level', '') <> '');
  v_notes := public.notes_json(v_student, p_booking, case when v_role in ('owner', 'admin') then 'admin' else 'staff' end, true);
  if jsonb_array_length(v_points -> 'points') = 0 or (v_points -> 'points' -> 0 ->> 'status') is distinct from 'present' then
    return jsonb_build_object('ok', true, 'questions', '[]'::jsonb, 'option_groups', '[]'::jsonb, 'topics', '[]'::jsonb,
      'viewer', v_viewer, 'notes', v_notes);
  end if;
  return jsonb_build_object('ok', true, 'questions', v_points -> 'points' -> 0 -> 'questions',
    'option_groups', v_points -> 'option_groups', 'topics', v_points -> 'topics', 'viewer', v_viewer, 'notes', v_notes);
end;
$$;

revoke execute on function public.note_versions_frozen() from public, anon, authenticated, service_role;
revoke execute on function public.note_body(text) from public, anon, authenticated, service_role;
revoke execute on function public.note_may_write(uuid, bigint, public.exam_level) from public, anon, authenticated, service_role;
revoke execute on function public.notes_json(uuid, uuid, text, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.note_write(uuid, bigint, text, uuid, text) from public, anon;
revoke execute on function public.note_edit(uuid, text) from public, anon;
revoke execute on function public.note_withdraw(uuid) from public, anon;
revoke execute on function public.note_hide(uuid, text) from public, anon;
grant execute on function public.note_write(uuid, bigint, text, uuid, text) to authenticated;
grant execute on function public.note_edit(uuid, text) to authenticated;
grant execute on function public.note_withdraw(uuid) to authenticated;
grant execute on function public.note_hide(uuid, text) to authenticated;
