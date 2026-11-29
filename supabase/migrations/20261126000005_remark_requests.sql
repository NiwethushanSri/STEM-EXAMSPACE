-- ---------------------------------------------------------------------------------------------
-- Phase 4A, Task 8: re-mark requests within 14 days, with fees recorded by an admin.
--
-- A family (the candidate, or a parent linked to them, not suspended: the family rows of Task 6, results_family_rows)
-- asks for a blind re-mark of the whole script (Call 16): one request per candidate per exam, for a present candidate
-- only, while the exam's results are published, within 14 days of their first publication. Re-marks are closed for an
-- exam until an admin sets its fee (exam_results.remark_fee_pence, 0 to 100,000 pence; null closes them again). Payment
-- is offline: an admin records it. No card payment is built.
--
-- The 14 days (Ruling R20): the London date of the exam's first publication (exam_results.first_published_at) is day
-- 0; requests are taken until the end of London day 14 and refused from 00:00 UK time on day 15 (closes_at), worked out
-- in Europe/London, so a clock change inside the window moves nothing. Republished after a withdrawal, the window still
-- runs from the first publication. Time is read through public.paper_clock(p_now).
--
-- A request's life (remark_state): requested (the fee is due; a fee of 0 makes it paid at once) -> paid (an admin
-- recorded the payment) -> marking -> done (Task 9 assigns a fresh marker and re-marks blind; it records total_before,
-- total_after, changed and refund_due). An admin may refuse a request while requested or paid (a paid one then owes its
-- fee back: refund_due), and record the refund once it is made (refunded_at). The family may cancel it while requested;
-- asked again, the same request (one per booking) waits again, with the new asker, reason and fee. A refused request is
-- final: it is not asked for again.
--
-- What families see (Rulings R13, R15): my_result gains remark. While the results are being checked (any state other
-- than published once they were first published) a request is refused being_checked and none is offered; the family's
-- own request still shows its state, but not whether the mark changed. Never the marker, an admin's note or reason, the
-- totals, or the family's own reason (the reason is read by admins only, never by markers).
--
-- Added:
--   enum remark_state (requested, paid, marking, done, refused, cancelled); table remark_requests (one row per booking),
--     row-level security, select for admins only; no client role (the service role included) writes it.
--   remark_fee_set(p_exam, p_fee_pence, p_reason) (admins): {ok, fee_pence}. The fee in pence, 0 to 100,000; null
--     closes re-marks. An optional reason of 3 to 300 characters. Refused forbidden, invalid_input, not_found. An exam
--     with no exam_results row gets one (state none), as grade_boundaries_set does, so the fee can be set before the
--     results are prepared. Audited remark_fee_set ("Re-mark fee £5.00 (was closed); <reason>").
--   remark_request(p_booking, p_reason, p_now) (family): {ok, request_id, state, fee_pence}. A reason of 0 to 500
--     characters (trimmed; blank is none). Refused, in this order: invalid_input (a longer reason), not_found (as Task 6:
--     not the caller's family, unknown, null, or never published), being_checked, not_present ("Only a marked script can
--     be re-marked."), already_requested (any request not cancelled, a refused one included), remarks_closed ("Re-marks
--     are not open for this exam."), too_late {closes_at} ("Re-marks for this exam closed on {date}.", naming day 14).
--     Audited remark_requested (the fee; never the family's reason).
--   remark_cancel(p_request) (family: any family member who may see the booking, not only the asker): {ok, request_id,
--     state, already}. Only while requested (invalid_state otherwise; already true when cancelled before); not_found as
--     remark_request. Audited remark_cancelled.
--   remark_mark_paid(p_request, p_note), remark_refuse(p_request, p_reason), remark_refund_recorded(p_request, p_note)
--     (admins): {ok, state, already} (refuse adds refund_due; the refund answers {ok, refunded_at, already}). Each needs
--     a note or reason of 3 to 300 characters. Refused forbidden, invalid_input (no request), reason_required,
--     not_found, invalid_state: paid only from requested (already when paid); refused only from requested or paid
--     (already when refused; refund_due when it was paid and its fee is above 0); a refund only when one is due
--     (already when recorded). Audited remark_paid, remark_refused, remark_refund_recorded, each with its note.
--   remarks_list(p_exam) (admins): {ok, requests: [{id, exam_id, exam_title, booking_id, name, index_number, state,
--     fee_pence, requested_at, reason, paid_at, marker_name, done_at, total_before, total_after, changed, refund_due,
--     refunded_at}], more}: the exam's requests (every exam's when null), newest first, at most 2,000 (more says there
--     are others). not_found for an unknown exam.
-- Internal (no client role, the service role included):
--   remark_closes_at(first_published_at): when re-marks close (R20). remark_pounds(pence): '£1,000.00' for the audit.
--   remark_refusal(p_booking, p_now): the refusal remark_request would answer now (after invalid_input), or null when a
--     request may be made. my_result's can_request is that refusal being null, so the two never disagree.
-- Changed, from its latest definition (20261126000004):
--   my_result: gains remark: {state, fee_pence, can_request, closes_at, requested_at, done_at, changed} or null.
--     - a request that is not cancelled: its state and fee, when it was asked for and done, changed (null while being
--       checked), can_request false;
--     - otherwise, while published, for a present candidate, with a fee set: state null, the fee now, can_request
--       (remark_refusal is null at the database clock: my_result keeps its signature, with no p_now), the other times
--       null;
--     - otherwise null (no fee set, not present, or being checked with no request).
--     Nothing else in it changed.
--
-- Lock order (Phase 4A): exam_results -> booking advisory lock -> ... -> results -> result_versions -> remark_requests.
--   remark_request: the exam's results row for share (the fee, the state and a withdrawal cannot change meanwhile), the
--     booking's advisory lock (two family members asking at once take turns), the candidate's results row for share,
--     then its remark_requests row for update; the checks are made again once these are held.
--   remark_cancel: the booking's advisory lock, then the request for update.
--   remark_fee_set: the exam's results row for update.
--   remark_mark_paid, remark_refuse, remark_refund_recorded: the request for update only.
-- Not built here (Task 9): assigning the re-marker, the re-marking itself and the new result version (Ruling R16).
-- ---------------------------------------------------------------------------------------------
create type public.remark_state as enum ('requested', 'paid', 'marking', 'done', 'refused', 'cancelled');

create table public.remark_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id),
  exam_id uuid not null references public.exams (id),
  result_id uuid not null references public.results (id),
  -- Who asked (the student or a linked parent); kept as a record, so no reference.
  requested_by uuid not null,
  requested_at timestamptz not null,
  reason text check (char_length(reason) <= 500),
  fee_pence int not null check (fee_pence between 0 and 100000),
  state public.remark_state not null,
  paid_at timestamptz,
  paid_by uuid references public.profiles (id) on delete set null,
  paid_note text,
  marker_id uuid references public.profiles (id) on delete set null,
  assigned_at timestamptz,
  done_at timestamptz,
  total_before numeric(6,1),
  total_after numeric(6,1),
  changed boolean,
  refund_due boolean not null default false,
  refunded_at timestamptz,
  refunded_by uuid references public.profiles (id) on delete set null,
  refund_note text,
  refused_at timestamptz,
  refused_by uuid references public.profiles (id) on delete set null,
  refused_reason text,
  updated_at timestamptz not null default now()
);
create index remark_requests_exam_idx on public.remark_requests (exam_id);

create trigger remark_requests_touch_updated_at before update on public.remark_requests
  for each row execute function public.touch_updated_at();

alter table public.remark_requests enable row level security;
revoke all on public.remark_requests from anon, authenticated;
grant select on public.remark_requests to authenticated;
revoke insert, update, delete, truncate, trigger on public.remark_requests from service_role, anon, authenticated;
create policy remark_requests_select on public.remark_requests for select to authenticated using ((select public.is_staff_admin()));

-- ---------------------------------------------------------------------------------------------
-- Internal: when re-marks close (Ruling R20): 00:00 UK time on the 15th London day after the first publication.
-- ---------------------------------------------------------------------------------------------
create function public.remark_closes_at(p_first_published_at timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select ((((p_first_published_at at time zone 'Europe/London')::date) + 15)::timestamp at time zone 'Europe/London')
$$;

-- Internal: a fee in pounds for an audit reason ('£5.00', '£1,000.00'); null for none.
create function public.remark_pounds(p_pence int)
returns text
language sql
immutable
set search_path = ''
as $$
  select '£' || to_char(p_pence / 100.0, 'FM999,990.00')
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal: the refusal remark_request answers for the booking at p_now (see the header), or null when a request may be
-- made. Reads only; callers that write hold the locks first.
-- ---------------------------------------------------------------------------------------------
create function public.remark_refusal(p_booking uuid, p_now timestamptz)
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
begin
  select f.exam_id, f.published, f.shown ->> 'status' as status into v_f
  from public.results_family_rows() f where f.booking_id = p_booking;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not v_f.published then
    return jsonb_build_object('ok', false, 'code', 'being_checked');
  end if;
  if v_f.status is distinct from 'present' then
    return jsonb_build_object('ok', false, 'code', 'not_present');
  end if;
  if exists (select 1 from public.remark_requests q where q.booking_id = p_booking and q.state <> 'cancelled') then
    return jsonb_build_object('ok', false, 'code', 'already_requested');
  end if;
  select x.remark_fee_pence, public.remark_closes_at(x.first_published_at) into v_fee, v_closes
  from public.exam_results x where x.exam_id = v_f.exam_id;
  if v_fee is null then
    return jsonb_build_object('ok', false, 'code', 'remarks_closed');
  end if;
  if p_now >= v_closes then
    return jsonb_build_object('ok', false, 'code', 'too_late', 'closes_at', v_closes);
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- remark_fee_set: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.remark_fee_set(p_exam uuid, p_fee_pence int, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_given text := nullif(btrim(coalesce(p_reason, '')), '');
  v_reason text := public.script_resolution_reason(p_reason);
  v_old int;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_exam is null or (p_fee_pence is not null and p_fee_pence not between 0 and 100000)
     or (v_given is not null and v_reason is null) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if not exists (select 1 from public.exams e where e.id = p_exam) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  insert into public.exam_results (exam_id) values (p_exam) on conflict (exam_id) do nothing;
  select x.remark_fee_pence into v_old from public.exam_results x where x.exam_id = p_exam for update;
  update public.exam_results x set remark_fee_pence = p_fee_pence where x.exam_id = p_exam;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'remark_fee_set', 'exam', p_exam,
    concat_ws('; ', format('%s (was %s)',
      case when p_fee_pence is null then 'Re-marks closed' else 'Re-mark fee ' || public.remark_pounds(p_fee_pence) end,
      coalesce(public.remark_pounds(v_old), 'closed')), v_reason));
  return jsonb_build_object('ok', true, 'fee_pence', p_fee_pence);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- remark_request: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.remark_request(p_booking uuid, p_reason text default null, p_now timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := public.paper_clock(p_now);
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_exam uuid;
  v_fee int;
  v_result uuid;
  v_refusal jsonb;
  v_state public.remark_state;
  v_q public.remark_requests%rowtype;
begin
  if v_reason is not null and char_length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  select f.exam_id into v_exam from public.results_family_rows() f where f.booking_id = p_booking;
  if v_exam is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- The locks (see the header), then every check again on what they hold.
  select x.remark_fee_pence into v_fee from public.exam_results x where x.exam_id = v_exam for share;
  perform public.script_bookings_lock(array[p_booking]);
  select r.id into v_result from public.results r where r.booking_id = p_booking for share;
  select * into v_q from public.remark_requests q where q.booking_id = p_booking for update;
  v_refusal := public.remark_refusal(p_booking, v_now);
  if v_refusal is not null then
    return v_refusal;
  end if;

  -- A fee of 0 is paid at once (Call 16).
  v_state := case when v_fee = 0 then 'paid'::public.remark_state else 'requested'::public.remark_state end;
  if v_q.id is null then
    insert into public.remark_requests (booking_id, exam_id, result_id, requested_by, requested_at, reason, fee_pence, state, paid_at)
    values (p_booking, v_exam, v_result, v_actor, v_now, v_reason, v_fee, v_state, case when v_state = 'paid' then v_now end)
    returning * into v_q;
  else
    -- Cancelled before (remark_refusal lets nothing else through): the one request of the booking waits again.
    update public.remark_requests q
    set result_id = v_result, requested_by = v_actor, requested_at = v_now, reason = v_reason, fee_pence = v_fee, state = v_state,
      paid_at = case when v_state = 'paid' then v_now end, paid_by = null, paid_note = null
    where q.id = v_q.id
    returning * into v_q;
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'remark_requested', 'remark_request', v_q.id,
    'Fee ' || public.remark_pounds(v_q.fee_pence) || case when v_q.state = 'paid' then ': paid at once' else '' end);
  return jsonb_build_object('ok', true, 'request_id', v_q.id, 'state', v_q.state, 'fee_pence', v_q.fee_pence);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- remark_cancel: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.remark_cancel(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_booking uuid;
  v_q public.remark_requests%rowtype;
begin
  select q.booking_id into v_booking
  from public.remark_requests q
  where q.id = p_request and exists (select 1 from public.results_family_rows() f where f.booking_id = q.booking_id);
  if v_booking is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  perform public.script_bookings_lock(array[v_booking]);
  select * into v_q from public.remark_requests q where q.id = p_request for update;
  if v_q.state = 'cancelled' then
    return jsonb_build_object('ok', true, 'request_id', v_q.id, 'state', v_q.state, 'already', true);
  end if;
  if v_q.state <> 'requested' then
    return jsonb_build_object('ok', false, 'code', 'invalid_state');
  end if;
  update public.remark_requests q set state = 'cancelled' where q.id = v_q.id;
  insert into public.audit_log (actor_id, action, target_type, target_id)
  values (v_actor, 'remark_cancelled', 'remark_request', v_q.id);
  return jsonb_build_object('ok', true, 'request_id', v_q.id, 'state', 'cancelled', 'already', false);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- remark_mark_paid: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.remark_mark_paid(p_request uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_note text := public.script_resolution_reason(p_note);
  v_q public.remark_requests%rowtype;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_request is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if v_note is null then
    return jsonb_build_object('ok', false, 'code', 'reason_required');
  end if;
  select * into v_q from public.remark_requests q where q.id = p_request for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_q.state = 'paid' then
    return jsonb_build_object('ok', true, 'state', v_q.state, 'already', true);
  end if;
  if v_q.state <> 'requested' then
    return jsonb_build_object('ok', false, 'code', 'invalid_state');
  end if;
  update public.remark_requests q set state = 'paid', paid_at = now(), paid_by = v_actor, paid_note = v_note where q.id = v_q.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'remark_paid', 'remark_request', v_q.id, public.remark_pounds(v_q.fee_pence) || ' paid: ' || v_note);
  return jsonb_build_object('ok', true, 'state', 'paid', 'already', false);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- remark_refuse: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.remark_refuse(p_request uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := public.script_resolution_reason(p_reason);
  v_q public.remark_requests%rowtype;
  v_due boolean;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_request is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if v_reason is null then
    return jsonb_build_object('ok', false, 'code', 'reason_required');
  end if;
  select * into v_q from public.remark_requests q where q.id = p_request for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_q.state = 'refused' then
    return jsonb_build_object('ok', true, 'state', v_q.state, 'refund_due', v_q.refund_due, 'already', true);
  end if;
  if v_q.state not in ('requested', 'paid') then
    return jsonb_build_object('ok', false, 'code', 'invalid_state');
  end if;
  -- A paid fee is owed back; a free request, paid at once, owes nothing.
  v_due := v_q.state = 'paid' and v_q.fee_pence > 0;
  update public.remark_requests q
  set state = 'refused', refused_at = now(), refused_by = v_actor, refused_reason = v_reason, refund_due = v_due
  where q.id = v_q.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'remark_refused', 'remark_request', v_q.id,
    v_reason || case when v_due then '; ' || public.remark_pounds(v_q.fee_pence) || ' to refund' else '' end);
  return jsonb_build_object('ok', true, 'state', 'refused', 'refund_due', v_due, 'already', false);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- remark_refund_recorded: see the header. refund_due stays true once owed: a refund still due is refund_due with no
-- refunded_at.
-- ---------------------------------------------------------------------------------------------
create function public.remark_refund_recorded(p_request uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_note text := public.script_resolution_reason(p_note);
  v_q public.remark_requests%rowtype;
  v_at timestamptz := now();
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_request is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  if v_note is null then
    return jsonb_build_object('ok', false, 'code', 'reason_required');
  end if;
  select * into v_q from public.remark_requests q where q.id = p_request for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_q.refunded_at is not null then
    return jsonb_build_object('ok', true, 'refunded_at', v_q.refunded_at, 'already', true);
  end if;
  if not v_q.refund_due then
    return jsonb_build_object('ok', false, 'code', 'invalid_state');
  end if;
  update public.remark_requests q set refunded_at = v_at, refunded_by = v_actor, refund_note = v_note where q.id = v_q.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, reason)
  values (v_actor, 'remark_refund_recorded', 'remark_request', v_q.id, public.remark_pounds(v_q.fee_pence) || ' refunded: ' || v_note);
  return jsonb_build_object('ok', true, 'refunded_at', v_at, 'already', false);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- remarks_list: see the header.
-- ---------------------------------------------------------------------------------------------
create function public.remarks_list(p_exam uuid default null)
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
  if p_exam is not null and not exists (select 1 from public.exams e where e.id = p_exam) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  return (
    with q as materialized (
      select r.*, row_number() over (order by r.requested_at desc, r.id) as n
      from public.remark_requests r
      where p_exam is null or r.exam_id = p_exam
    )
    select jsonb_build_object(
      'ok', true,
      'requests', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', q.id, 'exam_id', q.exam_id,
            'exam_title', case when coalesce(btrim(e.paper), '') <> '' and position(lower(btrim(e.paper)) in lower(e.title)) = 0
                               then e.title || ' ' || btrim(e.paper) else e.title end,
            'booking_id', q.booking_id,
            'name', nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''),
            'index_number', d.index_number, 'state', q.state, 'fee_pence', q.fee_pence, 'requested_at', q.requested_at,
            'reason', q.reason, 'paid_at', q.paid_at,
            'marker_name', nullif(btrim(coalesce(mk.first_name, '') || ' ' || coalesce(mk.last_name, '')), ''),
            'done_at', q.done_at, 'total_before', q.total_before, 'total_after', q.total_after, 'changed', q.changed,
            'refund_due', q.refund_due, 'refunded_at', q.refunded_at)
          order by q.n)
        from q
        join public.bookings b on b.id = q.booking_id
        join public.exams e on e.id = q.exam_id
        left join public.profiles p on p.id = b.student_id
        left join public.student_details d on d.profile_id = b.student_id
        left join public.profiles mk on mk.id = q.marker_id
        where q.n <= 2000), '[]'::jsonb),
      'more', exists (select 1 from q where q.n > 2000))
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- my_result: as 20261126000004, and it gains remark (see the header). Nothing else changed.
-- ---------------------------------------------------------------------------------------------
create or replace function public.my_result(p_booking uuid)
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
  v_fee int;
  v_closes timestamptz;
  v_q public.remark_requests%rowtype;
  v_remark jsonb;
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

  -- The re-mark (Task 8): the family's own request, or whether one may be asked for.
  select x.remark_fee_pence, public.remark_closes_at(x.first_published_at) into v_fee, v_closes
  from public.exam_results x where x.exam_id = v_f.exam_id;
  select * into v_q from public.remark_requests q where q.booking_id = p_booking and q.state <> 'cancelled';
  if v_q.id is not null then
    v_remark := jsonb_build_object('state', v_q.state, 'fee_pence', v_q.fee_pence, 'can_request', false, 'closes_at', v_closes,
      'requested_at', v_q.requested_at, 'done_at', v_q.done_at, 'changed', case when v_f.published then v_q.changed end);
  elsif v_f.published and v_f.shown ->> 'status' = 'present' and v_fee is not null then
    v_remark := jsonb_build_object('state', null, 'fee_pence', v_fee,
      'can_request', public.remark_refusal(p_booking, public.paper_clock(null)) is null, 'closes_at', v_closes,
      'requested_at', null, 'done_at', null, 'changed', null);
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
    'remarked', v_f.shown -> 'remarked',
    'remark', v_remark);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Privileges. The internal helpers for these definer functions only; the family and admin functions for signed-in
-- users (each checks who asks). my_result, made again by create or replace, keeps its own (restated).
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.remark_closes_at(timestamptz) from public, anon, authenticated, service_role;
revoke execute on function public.remark_pounds(int) from public, anon, authenticated, service_role;
revoke execute on function public.remark_refusal(uuid, timestamptz) from public, anon, authenticated, service_role;
revoke execute on function public.remark_fee_set(uuid, int, text) from public, anon;
revoke execute on function public.remark_request(uuid, text, timestamptz) from public, anon;
revoke execute on function public.remark_cancel(uuid) from public, anon;
revoke execute on function public.remark_mark_paid(uuid, text) from public, anon;
revoke execute on function public.remark_refuse(uuid, text) from public, anon;
revoke execute on function public.remark_refund_recorded(uuid, text) from public, anon;
revoke execute on function public.remarks_list(uuid) from public, anon;
revoke execute on function public.my_result(uuid) from public, anon;
grant execute on function public.remark_fee_set(uuid, int, text) to authenticated;
grant execute on function public.remark_request(uuid, text, timestamptz) to authenticated;
grant execute on function public.remark_cancel(uuid) to authenticated;
grant execute on function public.remark_mark_paid(uuid, text) to authenticated;
grant execute on function public.remark_refuse(uuid, text) to authenticated;
grant execute on function public.remark_refund_recorded(uuid, text) to authenticated;
grant execute on function public.remarks_list(uuid) to authenticated;
grant execute on function public.my_result(uuid) to authenticated;
