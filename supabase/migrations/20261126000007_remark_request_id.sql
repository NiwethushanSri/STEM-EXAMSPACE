-- Phase 4A Task 10 (Ruling R27): my_result gains remark.request_id, the family's own request id (null when there is no
-- request, as the other request keys are), so a family can cancel a request after the page is read again.
-- Nothing else changed from 20261126000005. Grants as before: signed-in users only; security definer, empty search_path.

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
    v_remark := jsonb_build_object('request_id', v_q.id, 'state', v_q.state, 'fee_pence', v_q.fee_pence, 'can_request', false, 'closes_at', v_closes,
      'requested_at', v_q.requested_at, 'done_at', v_q.done_at, 'changed', case when v_f.published then v_q.changed end);
  elsif v_f.published and v_f.shown ->> 'status' = 'present' and v_fee is not null then
    v_remark := jsonb_build_object('request_id', null, 'state', null, 'fee_pence', v_fee,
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

revoke execute on function public.my_result(uuid) from public, anon;
grant execute on function public.my_result(uuid) to authenticated;
