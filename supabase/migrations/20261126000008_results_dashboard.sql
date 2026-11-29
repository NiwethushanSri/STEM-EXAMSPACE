-- Phase 4A Task 11: the results figures of the admin home page.
--
-- Added:
--   results_dashboard(p_now) (admins only; p_now is read through paper_clock, as the other time rules do). Read only.
--   Answers {ok, to_prepare, prepared, scheduled, failed, published_recent, remarks_waiting, remarks_marking, refunds_due}:
--     to_prepare       exams whose marking is approved and whose results are not yet prepared (state none, or no results row);
--     prepared         exams whose results are prepared and not scheduled (one whose publication failed is prepared too);
--     scheduled        [{exam_id, title, publish_at}] the exams whose publication is set for a time, soonest first;
--     failed           [{exam_id, title, failed_at, reason}] the exams whose publication did not go out at its time
--                      (publish_failed_at set while prepared or scheduled); an exam leaves the list when it is published;
--     published_recent exams whose results were published in the 14 days before p_now;
--     remarks_waiting  re-mark requests asked for or paid and not given to a marker;
--     remarks_marking  re-mark requests with a marker;
--     refunds_due      re-mark fees owed back and not yet recorded as refunded.
--   An exam's title only; nothing here names a candidate, a marker or a family.
-- Everything else is unchanged. No table is added, so no row-level security change.

create function public.results_dashboard(p_now timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := public.paper_clock(p_now);
  v_scheduled jsonb;
  v_failed jsonb;
begin
  if not public.is_staff_admin() then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('exam_id', e.id, 'title', e.title, 'publish_at', x.publish_at)
           order by x.publish_at, e.title), '[]'::jsonb)
  into v_scheduled
  from public.exam_results x
  join public.exams e on e.id = x.exam_id
  where x.state = 'scheduled';

  select coalesce(jsonb_agg(jsonb_build_object('exam_id', e.id, 'title', e.title, 'failed_at', x.publish_failed_at,
           'reason', x.publish_failed_reason) order by x.publish_failed_at, e.title), '[]'::jsonb)
  into v_failed
  from public.exam_results x
  join public.exams e on e.id = x.exam_id
  where x.publish_failed_at is not null and x.state in ('prepared', 'scheduled');

  return jsonb_build_object(
    'ok', true,
    'to_prepare', (
      select count(*)::int
      from public.exam_marking m
      where m.approved_at is not null
        and not exists (select 1 from public.exam_results x where x.exam_id = m.exam_id and x.state <> 'none')),
    'prepared', (select count(*)::int from public.exam_results x where x.state = 'prepared'),
    'scheduled', v_scheduled,
    'failed', v_failed,
    'published_recent', (
      select count(*)::int from public.exam_results x
      where x.state = 'published' and x.published_at > v_now - interval '14 days'),
    'remarks_waiting', (
      select count(*)::int from public.remark_requests q where q.state in ('requested', 'paid') and q.marker_id is null),
    'remarks_marking', (select count(*)::int from public.remark_requests q where q.state = 'marking'),
    'refunds_due', (
      select count(*)::int from public.remark_requests q where q.refund_due and q.refunded_at is null)
  );
end;
$$;

revoke execute on function public.results_dashboard(timestamptz) from public, anon;
grant execute on function public.results_dashboard(timestamptz) to authenticated;
