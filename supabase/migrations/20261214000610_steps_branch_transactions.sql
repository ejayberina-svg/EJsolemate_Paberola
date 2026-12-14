-- The branch and role come from the signed-in user's profile.
-- Cashiers receive only a transaction projection, including for Online orders.
create or replace function private.steps_branch_transactions(
  p_origin text, p_channel text, p_search text, p_from date, p_to date,
  p_payment text, p_stage text, p_status text, p_page integer, p_size integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  caller_role text := private.current_role();
  caller_org text := private.current_org();
  caller_branch text := private.current_branch();
  staff boolean := caller_role = 'ROL-003';
  page_size integer := case when p_size = 8 then 8 else 50 end;
  search_term text := nullif(lower(left(trim(p_search), 120)), '');
  result jsonb;
begin
  if auth.uid() is null or caller_org is distinct from 'ORG-002'
     or not coalesce(caller_role in ('ROL-003', 'ROL-004'), false) then
    raise exception 'Steps Staff or Cashier access required' using errcode = '42501';
  end if;
  if caller_branch is null or not exists (
    select 1 from public.branches b where b.org_id = caller_org and b.branch_id = caller_branch
  ) then
    raise exception 'A valid branch assignment is required' using errcode = '42501';
  end if;

  with scoped as (
    select o.id, o.created_at, o.status, o.total,
      case lower(coalesce(nullif(o.fulfillment_status, ''), o.status, 'placed'))
        when 'confirmed' then 'Confirmed'
        when 'packed' then 'Packed'
        when 'preparing' then 'Packed'
        when 'ready_for_shipment' then 'Packed'
        when 'shipped' then 'Packed'
        when 'out_for_delivery' then 'Packed'
        when 'delivered' then 'Delivered'
        when 'completed' then 'Delivered'
        when 'cancelled' then 'Cancelled'
        when 'canceled' then 'Cancelled'
        else 'Placed'
      end as stage
    from public.orders o
    where o.org_id = caller_org and o.branch_id = caller_branch
      and ((staff and o.source = 'online') or (not staff and (p_channel = 'all' or lower(o.channel) = p_channel)))
      and (p_origin = 'all' or o.is_demo = (p_origin = 'demo'))
      and (p_from is null or o.created_at >= (p_from::timestamp at time zone 'Asia/Manila'))
      and (p_to is null or o.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Manila'))
      and (p_status = 'all' or lower(o.status) = p_status)
      and (not staff or p_payment = 'all' or lower(o.payment_method) = p_payment
           or lower(o.ewallet_provider) = p_payment)
      and (search_term is null or strpos(lower(o.order_number), search_term) > 0
        or (staff and (
          strpos(lower(coalesce(o.customer_name, '')), search_term) > 0
          or strpos(lower(coalesce(o.payment_reference, '')), search_term) > 0
          or exists (select 1 from public.order_items i
            where i.order_id = o.id
              and strpos(lower(concat_ws(' ', i.product_name, i.color_name, i.size_label)), search_term) > 0)
        )))
  ), filtered as materialized (
    select * from scoped where not staff or p_stage = 'all' or lower(stage) = p_stage
  ), totals as (
    select count(*) as row_count,
           count(*) filter (where stage = 'Placed') as placed,
           count(*) filter (where stage = 'Confirmed') as confirmed,
           count(*) filter (where stage = 'Packed') as packed,
           count(*) filter (where stage = 'Delivered') as delivered,
           count(*) filter (where stage = 'Cancelled') as cancelled,
           coalesce(sum(total) filter (where lower(status) = 'completed'), 0) as completed_sales
    from filtered
  ), bounds as (
    select least(greatest(coalesce(p_page, 1), 1)::bigint,
                 greatest(1, (row_count + page_size - 1) / page_size)) as page
    from totals
  ), page_rows as (
    select f.id, f.stage from filtered f order by f.created_at desc nulls last, f.id
    limit page_size offset ((select page from bounds) - 1) * page_size
  ), rows as (
    select o.id, o.created_at,
      jsonb_build_object(
        'id', o.id, 'order_number', o.order_number, 'created_at', o.created_at,
        'channel', o.channel, 'is_demo', o.is_demo, 'status', o.status,
        'payment_method', o.payment_method, 'total', o.total
      ) || case when staff then jsonb_build_object(
        'branch_id', o.branch_id, 'customer_name', o.customer_name,
        'customer_phone', case when not o.is_demo then o.customer_phone end,
        'delivery_address', case when not o.is_demo then o.delivery_address end,
        'fulfillment_status', f.stage, 'delivery_method', o.delivery_method,
        'payment_reference', o.payment_reference, 'ewallet_provider', o.ewallet_provider,
        'order_items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'product_name', i.product_name, 'color_name', i.color_name,
            'size_label', i.size_label, 'quantity', i.quantity
          ) order by i.id)
          from public.order_items i where i.order_id = o.id
        ), '[]'::jsonb)
      ) else '{}'::jsonb end as payload
    from page_rows f join public.orders o on o.id = f.id
  )
  select jsonb_build_object(
    'total', t.row_count, 'page', b.page, 'page_size', page_size,
    'completed_sales', t.completed_sales, 'placed', t.placed, 'confirmed', t.confirmed,
    'packed', t.packed, 'delivered', t.delivered, 'cancelled', t.cancelled,
    'rows', (select coalesce(jsonb_agg(payload order by created_at desc nulls last, id), '[]'::jsonb) from rows)
  ) into result from totals t cross join bounds b;
  return result;
end $$;

create or replace function public.steps_branch_transactions(
  p_origin text, p_channel text, p_search text, p_from date, p_to date,
  p_payment text, p_stage text, p_status text, p_page integer, p_size integer
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.steps_branch_transactions(
    p_origin, p_channel, p_search, p_from, p_to, p_payment, p_stage, p_status, p_page, p_size
  );
$$;

revoke all on function private.steps_branch_transactions(text,text,text,date,date,text,text,text,integer,integer) from public, anon;
revoke all on function public.steps_branch_transactions(text,text,text,date,date,text,text,text,integer,integer) from public, anon;
grant execute on function private.steps_branch_transactions(text,text,text,date,date,text,text,text,integer,integer) to authenticated;
grant execute on function public.steps_branch_transactions(text,text,text,date,date,text,text,text,integer,integer) to authenticated;

create index if not exists steps_branch_transaction_history_idx
  on public.orders (org_id, branch_id, created_at desc nulls last, id);
