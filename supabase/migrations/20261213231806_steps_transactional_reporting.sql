-- The demo seed is opt-in and lives outside the migration directory.
alter table public.orders add column if not exists is_demo boolean not null default false;
alter table public.purchase_orders add column if not exists is_demo boolean not null default false;

-- Keep historical order numbers and legitimate checkout totals (including
-- delivery charges). Normalize tender labels without changing fulfillment.
update public.orders o
set payment_method = 'Cash', ewallet_provider = null
where o.org_id = 'ORG-002'
  and lower(trim(o.payment_method)) in ('cash', 'cash on delivery', 'cod', 'cash on pickup')
  and (o.payment_method, o.ewallet_provider) is distinct from ('Cash', null::text);

with wallet_orders as (
  select o.id, coalesce(o.ewallet_provider,
    case
      when o.payment_method ilike '%gcash%' or p.provider in ('gcash', 'manual_gcash') then 'GCash'
      when o.payment_method ilike '%maya%' or p.provider = 'maya' then 'Maya'
      when o.payment_method ~* 'qr[[:space:]]*ph' or p.provider = 'qrph' then 'QR Ph'
    end) as wallet
  from public.orders o
  left join lateral (
    select lower(coalesce(wallet_provider, provider)) as provider
    from public.payments where order_id = o.id
    order by created_at desc nulls last, id desc limit 1
  ) p on true
  where o.org_id = 'ORG-002'
    and o.payment_method ~* 'wallet|gcash|maya|qr[[:space:]]*ph'
)
update public.orders o
set payment_method = 'E-wallet', ewallet_provider = w.wallet
from wallet_orders w where o.id = w.id
  and (o.payment_method, o.ewallet_provider) is distinct from ('E-wallet', w.wallet);

update public.orders set status = initcap(status)
where org_id = 'ORG-002' and status in ('completed', 'pending', 'cancelled');

alter table public.purchase_orders drop constraint purchase_orders_status_check;
update public.purchase_orders set status = initcap(status);
alter table public.purchase_orders
  alter column status set default 'Draft',
  add constraint purchase_orders_status_check check (status in ('Draft','Pending','Approved','Ordered','Received'));

alter table public.profiles drop constraint profiles_status_check;
update public.profiles set status = initcap(status);
alter table public.profiles
  alter column status set default 'Active',
  add constraint profiles_status_check check (status in ('Active','Inactive'));

alter table public.profiles drop constraint profiles_user_code_format_check;
alter table public.profiles
  alter column user_code set default ('USR-' || nextval('public.steps_user_code_seq')::text),
  add constraint profiles_user_code_format_check
  check (user_code = 'USR-0003' or user_code ~ '^USR-([2-9][0-9]{3}|[1-9][0-9]{4,})$');

with earl as (
  select user_id, count(*) over () as candidates
  from public.profiles
  where org_id = 'ORG-002' and role_id = 'ROL-002' and full_name ~* '^earl([[:space:]]|$)'
)
update public.profiles p set user_code = 'USR-0003'
from earl e
where p.user_id = e.user_id and e.candidates = 1
  and not exists (select 1 from public.profiles where user_code = 'USR-0003');

create or replace function private.current_role()
returns text language sql stable security definer set search_path = '' as $$
  select role_id from public.profiles where user_id = auth.uid() and status = 'Active';
$$;
create or replace function private.current_org()
returns text language sql stable security definer set search_path = '' as $$
  select org_id from public.profiles where user_id = auth.uid() and status = 'Active';
$$;
create or replace function private.current_branch()
returns text language sql stable security definer set search_path = '' as $$
  select branch_id from public.profiles where user_id = auth.uid() and status = 'Active';
$$;

create or replace function private.manager_update_user_access(
  p_user_id uuid, p_role_id text, p_branch_id text, p_status text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  org text := private.current_org();
  next_status text := initcap(p_status);
begin
  if auth.uid() is null or not private.is_manager() or org is distinct from 'ORG-002' then
    raise exception 'Only the Steps Manager can update access';
  end if;
  if p_role_id is null or p_role_id not in ('ROL-002','ROL-003','ROL-004','ROL-005','ROL-006')
     or next_status is null or next_status not in ('Active','Inactive') then
    raise exception 'Invalid access values';
  end if;
  if p_role_id in ('ROL-003','ROL-004') and p_branch_id is null then
    raise exception 'Branch assignment required';
  end if;
  if p_branch_id is not null and not exists (
    select 1 from public.branches where branch_id = p_branch_id and org_id = org
  ) then
    raise exception 'Invalid Steps branch';
  end if;
  if p_user_id = auth.uid() and (next_status <> 'Active' or p_role_id <> 'ROL-002') then
    raise exception 'Cannot remove own Manager access';
  end if;

  update public.profiles set role_id = p_role_id, branch_id = p_branch_id,
    status = next_status, updated_at = now()
  where user_id = p_user_id and org_id = org;
  if not found then raise exception 'Profile not found'; end if;
  insert into public.audit_logs (org_id,actor_id,action,entity_type,entity_id,details)
  values (org,auth.uid(),'user_access_updated','profile',p_user_id::text,
    jsonb_build_object('role_id',p_role_id,'branch_id',p_branch_id,'status',next_status));
end $$;

-- Retain the existing Hub service account's narrow, read-only access.
create or replace function private.is_steps_hub_reader()
returns boolean language sql stable security invoker set search_path = '' as $$
  select auth.uid() is not distinct from 'e87ec1ac-787f-490f-bc0e-e8a826e2b8ad'::uuid
     and private.current_org() is not distinct from 'ORG-002';
$$;
revoke all on function private.is_steps_hub_reader() from public, anon;
grant execute on function private.is_steps_hub_reader() to authenticated;

-- The Hub's database reader can query the same standard tables directly.
-- It has SELECT only, and its row policies are scoped to Steps.
do $$
declare relation text;
begin
  if not exists (select 1 from pg_roles where rolname = 'super_admin_reader') then
    create role super_admin_reader nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
  end if;
  foreach relation in array array['orders','purchase_orders','products','branches','suppliers','profiles'] loop
    execute format('grant select on public.%I to super_admin_reader', relation);
    execute format('create policy steps_hub_read on public.%I for select to super_admin_reader using (org_id = %L)',
                   relation, 'ORG-002');
    execute format('create policy steps_hub_account_read on public.%I for select to authenticated using (org_id = %L and (select private.is_steps_hub_reader()))',
                   relation, 'ORG-002');
  end loop;
end $$;

grant usage on schema public to super_admin_reader;
grant select on public.order_items, public.purchase_order_items to super_admin_reader;
create policy steps_hub_read on public.order_items for select to super_admin_reader
  using (exists (select 1 from public.orders o where o.id = order_id and o.org_id = 'ORG-002'));
create policy steps_hub_read on public.purchase_order_items for select to super_admin_reader
  using (exists (select 1 from public.purchase_orders p where p.id = purchase_order_id and p.org_id = 'ORG-002'));

create policy steps_hub_account_read on public.order_items for select to authenticated
  using ((select private.is_steps_hub_reader())
    and exists (select 1 from public.orders o where o.id = order_id and o.org_id = 'ORG-002'));
create policy steps_hub_account_read on public.purchase_order_items for select to authenticated
  using ((select private.is_steps_hub_reader())
    and exists (select 1 from public.purchase_orders p where p.id = purchase_order_id and p.org_id = 'ORG-002'));

-- Keep existing branch and fulfillment rules, and freeze demo headers for app roles.
create policy steps_demo_order_read_only on public.orders as restrictive for update to authenticated
  using (not is_demo) with check (not is_demo);
-- Fulfillment functions run with elevated database privileges, so the
-- order trigger also protects demo rows reached through those RPCs.
create function private.reject_demo_order_changes()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.is_demo and auth.uid() is not null then
    raise exception 'Demo orders are read-only' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.reject_demo_order_changes() from public, anon, authenticated;
create trigger steps_demo_order_changes before update on public.orders
  for each row execute function private.reject_demo_order_changes();

create policy steps_demo_po_insert on public.purchase_orders as restrictive for insert to authenticated
  with check (not is_demo);
create policy steps_demo_po_read_only on public.purchase_orders as restrictive for update to authenticated
  using (not is_demo) with check (not is_demo);
create policy steps_demo_po_no_removal on public.purchase_orders as restrictive for delete to authenticated
  using (not is_demo);
create policy steps_demo_po_item_insert on public.purchase_order_items as restrictive for insert to authenticated
  with check (exists (select 1 from public.purchase_orders p where p.id = purchase_order_id and not p.is_demo));
create policy steps_demo_po_item_update on public.purchase_order_items as restrictive for update to authenticated
  using (exists (select 1 from public.purchase_orders p where p.id = purchase_order_id and not p.is_demo))
  with check (exists (select 1 from public.purchase_orders p where p.id = purchase_order_id and not p.is_demo));
create policy steps_demo_po_item_no_removal on public.purchase_order_items as restrictive for delete to authenticated
  using (exists (select 1 from public.purchase_orders p where p.id = purchase_order_id and not p.is_demo));

create index if not exists steps_orders_org_created_idx on public.orders (org_id, created_at, id);
create index if not exists steps_purchase_orders_org_created_idx on public.purchase_orders (org_id, created_at, id);

create or replace function public.manager_create_purchase_order(
 p_supplier_id uuid,p_branch_id text,p_product_id text,p_colorway_id uuid,p_size_id uuid,
 p_quantity integer,p_unit_cost numeric,p_expected_at timestamptz,p_notes text
) returns uuid language plpgsql security invoker set search_path=''
as $$
declare v_id uuid;v_next integer;v_number text;
begin
 if auth.uid() is null or not private.is_manager() then raise exception 'Manager access required'; end if;
 if p_quantity is null or p_unit_cost is null or p_quantity<=0 or p_unit_cost<0 then raise exception 'Enter valid quantity and unit cost'; end if;
 if not exists(select 1 from public.suppliers where id=p_supplier_id and org_id=private.current_org() and status='active') then raise exception 'Select an active supplier'; end if;
 if not exists(select 1 from public.branches where branch_id=p_branch_id and org_id=private.current_org() and status='active') then raise exception 'Select a valid branch'; end if;
 if not exists(select 1 from public.products where id=p_product_id and org_id=private.current_org() and status='active') then raise exception 'Select an active product'; end if;
 if not exists(select 1 from public.product_sizes where id=p_size_id and product_id=p_product_id) then raise exception 'Size does not belong to selected product'; end if;
 if not exists(select 1 from public.product_colorways where id=p_colorway_id and product_id=p_product_id) then raise exception 'Colorway does not belong to selected product'; end if;
 perform pg_advisory_xact_lock(hashtext('ORG-002-po-number-sequence'));
 select coalesce(max(substring(po_number from '^FTW-PO-([0-9]+)$')::integer),0)+1 into v_next from public.purchase_orders where org_id=private.current_org() and po_number ~ '^FTW-PO-[0-9]+$';
 v_number:='FTW-PO-'||lpad(v_next::text,greatest(4,length(v_next::text)),'0');
 insert into public.purchase_orders(po_number,org_id,branch_id,supplier_id,status,expected_at,notes,created_by)
 values(v_number,private.current_org(),p_branch_id,p_supplier_id,'Draft',p_expected_at,nullif(trim(coalesce(p_notes,'')),''),auth.uid()) returning id into v_id;
 insert into public.purchase_order_items(purchase_order_id,product_id,colorway_id,size_id,quantity_ordered,unit_cost)
 values(v_id,p_product_id,p_colorway_id,p_size_id,p_quantity,p_unit_cost);
 insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
 values(private.current_org(),auth.uid(),'purchase_order_created','purchase_order',v_id::text,jsonb_build_object('po_number',v_number,'branch_id',p_branch_id,'quantity',p_quantity));
 return v_id;
end $$;

create or replace function private.supplier_update_purchase_order(p_id uuid, p_next_status text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare v_old text;
begin
  if auth.uid() is null or private.current_role() is distinct from 'ROL-005' then
    raise exception 'Supplier access required';
  end if;
  if lower(p_next_status) is distinct from 'received' then
    raise exception 'Supplier can only mark an assigned purchase order as Received';
  end if;
  select po.status into v_old
  from public.purchase_orders po
  join public.suppliers s on s.id = po.supplier_id
  where po.id = p_id and not po.is_demo
    and po.org_id = private.current_org()
    and s.user_id = auth.uid()
  for update of po;
  if not found then
    raise exception 'Purchase order not assigned to your supplier account';
  end if;
  if v_old <> 'Ordered' then
    raise exception 'Only an Ordered purchase order can be marked Received';
  end if;
  update public.purchase_orders
  set status = 'Received', updated_at = now()
  where id = p_id;
  insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
  values(private.current_org(),auth.uid(),'supplier_po_status_updated','purchase_order',p_id::text,
    jsonb_build_object('old_status',v_old,'new_status','Received'));
end
$function$;

create or replace function private.receive_purchase_order(p_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_po record;
  v_item record;
  v_delta integer;
begin
  if auth.uid() is null or not coalesce(private.current_role() in ('ROL-002','ROL-003'), false) then
    raise exception 'Manager or Staff access required';
  end if;
  select * into v_po
  from public.purchase_orders
  where id = p_id and org_id = private.current_org() and not is_demo
  for update;
  if not found then raise exception 'Purchase order not found'; end if;
  if private.current_role() = 'ROL-003'
     and v_po.branch_id is distinct from private.current_branch() then
    raise exception 'Staff can only receive purchase orders for their assigned branch';
  end if;
  if v_po.status not in ('Ordered','Received') then
    raise exception 'Purchase order must be Ordered or marked Received before stock intake';
  end if;
  for v_item in
    select * from public.purchase_order_items
    where purchase_order_id = p_id
    for update
  loop
    v_delta := v_item.quantity_ordered - v_item.quantity_received;
    if v_delta > 0 then
      perform private.adjust_inventory(
        v_po.branch_id,v_item.product_id,v_item.colorway_id,v_item.size_id,
        'stock_in',v_delta,'Received from '||v_po.po_number,3
      );
      update public.purchase_order_items
      set quantity_received = quantity_ordered
      where id = v_item.id;
    end if;
  end loop;
  update public.purchase_orders
  set status = 'Received', updated_at = now()
  where id = p_id;
  insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
  values(private.current_org(),auth.uid(),'purchase_order_received','purchase_order',p_id::text,
    jsonb_build_object('po_number',v_po.po_number,'branch_id',v_po.branch_id));
end
$function$;

create or replace function public.manager_actual_sales_totals()
returns table (completed_orders bigint, completed_revenue numeric, pos_revenue numeric, online_revenue numeric)
language sql stable security invoker set search_path = '' as $$
  select count(*), coalesce(sum(o.total), 0),
         coalesce(sum(o.total) filter (where o.channel = 'POS'), 0),
         coalesce(sum(o.total) filter (where o.channel = 'Online'), 0)
  from public.orders o
  where private.is_manager() and private.current_org() = 'ORG-002'
    and o.org_id = 'ORG-002' and lower(o.status) = 'completed';
$$;

-- Shared, RLS-aware aggregates for the manager dashboard and the
-- authenticated Hub report. No client-side row limit applies to the totals.
create or replace function private.steps_order_summary(
  starts_at timestamptz, ends_at timestamptz, p_branch text, p_demo boolean
) returns jsonb language sql stable security invoker set search_path = '' as $$
    with sales as (
      select o.id, o.channel, o.payment_method, lower(o.status) as status, o.total,
             date_trunc('month', o.created_at at time zone 'Asia/Manila')::date as month
      from public.orders o
      where o.org_id = 'ORG-002' and o.created_at >= starts_at and o.created_at < ends_at
        and (p_demo is null or o.is_demo = p_demo)
        and (p_branch = 'all' or o.branch_id = p_branch)
    ), units_by_month as (
      select s.month, sum(i.quantity) as units
      from sales s join public.order_items i on i.order_id = s.id
      where s.status = 'completed'
      group by s.month
    ), monthly as (
      select s.month, count(*) as order_count, count(*) filter (where status = 'completed') as completed_count,
             count(*) filter (where status = 'cancelled') as cancelled_count,
             count(*) filter (where status = 'pending') as pending_count,
             coalesce(sum(total) filter (where status = 'completed'), 0) as completed_revenue,
             coalesce(sum(total) filter (where status = 'completed' and channel = 'POS'), 0) as pos_revenue,
             coalesce(sum(total) filter (where status = 'completed' and channel = 'Online'), 0) as online_revenue,
             coalesce(sum(total) filter (where status = 'completed' and payment_method = 'Cash'), 0) as cash_revenue,
             coalesce(sum(total) filter (where status = 'completed' and payment_method = 'E-wallet'), 0) as ewallet_revenue,
             coalesce(u.units, 0) as units_sold
      from sales s left join units_by_month u on u.month = s.month
      group by s.month, u.units
    ), yearly as (
      select extract(year from month)::int as year, sum(order_count) as order_count,
             sum(completed_count) as completed_count, sum(cancelled_count) as cancelled_count,
             sum(pending_count) as pending_count, sum(completed_revenue) as completed_revenue
      from monthly group by 1
    )
    select jsonb_build_object(
      'order_count', count(*), 'completed_orders', count(*) filter (where status = 'completed'),
      'cancelled_orders', count(*) filter (where status = 'cancelled'),
      'pending_orders', count(*) filter (where status = 'pending'),
      'completed_revenue', coalesce(sum(total) filter (where status = 'completed'), 0),
      'pos_revenue', coalesce(sum(total) filter (where status = 'completed' and channel = 'POS'), 0),
      'online_revenue', coalesce(sum(total) filter (where status = 'completed' and channel = 'Online'), 0),
      'units_sold', (select coalesce(sum(units_sold), 0) from monthly),
      'monthly', (select coalesce(jsonb_agg(to_jsonb(m) order by month), '[]'::jsonb) from monthly m),
      'yearly', (select coalesce(jsonb_agg(to_jsonb(y) order by year), '[]'::jsonb) from yearly y)
    ) from sales;
$$;

create or replace function private.steps_procurement_totals(
  starts_at timestamptz, ends_at timestamptz, p_branch text
) returns jsonb language sql stable security invoker set search_path = '' as $$
    select jsonb_build_object(
      'purchase_orders', count(distinct p.id), 'supplier_count', count(distinct p.supplier_id),
      'line_items', count(i.id), 'units_received', coalesce(sum(i.quantity_received), 0),
      'procurement_cost', coalesce(sum(i.quantity_received * i.unit_cost), 0)
    )
    from public.purchase_orders p
    left join public.purchase_order_items i on i.purchase_order_id = p.id
    where p.org_id = 'ORG-002' and p.created_at >= starts_at and p.created_at < ends_at
      and (p_branch = 'all' or p.branch_id = p_branch);
$$;

revoke all on function private.steps_order_summary(timestamptz,timestamptz,text,boolean) from public, anon;
grant execute on function private.steps_order_summary(timestamptz,timestamptz,text,boolean) to authenticated;
revoke all on function private.steps_procurement_totals(timestamptz,timestamptz,text) from public, anon;
grant execute on function private.steps_procurement_totals(timestamptz,timestamptz,text) to authenticated;

create or replace function public.steps_transactional_history(
  p_kind text default 'summary', p_page integer default 1, p_branch text default 'all',
  p_from date default null, p_to date default null, p_year integer default null
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  first_day date := greatest(date '2024-01-01', p_from);
  last_day date := least(date '2026-12-31', p_to);
  starts_at timestamptz;
  ends_at timestamptz;
  page_number integer := greatest(1, coalesce(p_page, 1));
  result jsonb;
begin
  if auth.uid() is null or not private.is_manager() or private.current_org() is distinct from 'ORG-002' then
    raise exception 'Steps Manager reporting access required' using errcode = '42501';
  end if;
  if p_branch is null or p_branch not in ('all', 'BRN-004', 'BRN-005') then
    raise exception 'Invalid Steps branch';
  end if;
  if p_year is not null then
    if p_year not between 2024 and 2026 then raise exception 'Invalid reporting year'; end if;
    first_day := greatest(first_day, make_date(p_year, 1, 1));
    last_day := least(last_day, make_date(p_year, 12, 31));
  end if;
  starts_at := first_day::timestamp at time zone 'Asia/Manila';
  ends_at := (last_day + 1)::timestamp at time zone 'Asia/Manila';

  if p_kind = 'summary' then
    return private.steps_order_summary(starts_at, ends_at, p_branch, null);
  elsif p_kind = 'procurement' then
    return private.steps_procurement_totals(starts_at, ends_at, p_branch);
  end if;

  if p_kind is null or p_kind not in ('orders','order_items','payments','payment_logs','stock_movements',
    'order_status_history','purchase_orders','purchase_order_items','suppliers','customers','variants') then
    raise exception 'Invalid Steps reporting dataset';
  end if;

  with sales as not materialized (
    select o.* from public.orders o
    where o.org_id = 'ORG-002' and o.created_at >= starts_at and o.created_at < ends_at
      and (p_branch = 'all' or o.branch_id = p_branch)
  ), purchase_orders as not materialized (
    select p.* from public.purchase_orders p
    where p.org_id = 'ORG-002' and p.created_at >= starts_at and p.created_at < ends_at
      and (p_branch = 'all' or p.branch_id = p_branch)
  ), records as (
    select o.created_at, o.id::text as key, to_jsonb(o) as data
    from sales o where p_kind = 'orders'
    union all
    select o.created_at, i.id::text, to_jsonb(i) || jsonb_build_object(
      'order_number', o.order_number, 'created_at', o.created_at, 'branch_id', o.branch_id,
      'category', p.category, 'is_demo', o.is_demo)
    from sales o join public.order_items i on i.order_id = o.id
    join public.products p on p.id = i.product_id
    where p_kind = 'order_items'
    union all
    select p.created_at, p.id::text, to_jsonb(p) || jsonb_build_object(
      'order_number', o.order_number, 'branch_id', o.branch_id)
    from sales o join public.payments p on p.order_id = o.id where p_kind = 'payments'
    union all
    select l.created_at, l.id::text, to_jsonb(l) || jsonb_build_object(
      'order_number', o.order_number, 'branch_id', o.branch_id, 'status', o.status,
      'payment_reference', o.payment_reference)
    from sales o join public.payment_logs l on l.order_id = o.id where p_kind = 'payment_logs'
    union all
    select h.created_at, h.id::text, to_jsonb(h) || jsonb_build_object(
      'order_number', o.order_number, 'branch_id', o.branch_id)
    from sales o join public.order_status_history h on h.order_id = o.id where p_kind = 'order_status_history'
    union all
    select p.created_at, p.id::text, to_jsonb(p) || jsonb_build_object(
      'supplier_name', s.supplier_name, 'quantity_received', totals.units, 'total_cost', totals.cost)
    from purchase_orders p join public.suppliers s on s.id = p.supplier_id
    cross join lateral (
      select coalesce(sum(i.quantity_received), 0) as units,
             coalesce(sum(i.quantity_ordered * i.unit_cost), 0) as cost
      from public.purchase_order_items i where i.purchase_order_id = p.id
    ) totals where p_kind = 'purchase_orders'
    union all
    select p.created_at, i.id::text, to_jsonb(i) || jsonb_build_object(
      'po_number', p.po_number, 'created_at', p.created_at, 'branch_id', p.branch_id,
      'product_name', item.name, 'color_name', c.color_name, 'size_label', s.size_label,
      'total_cost', i.quantity_ordered * i.unit_cost, 'is_demo', p.is_demo)
    from purchase_orders p join public.purchase_order_items i on i.purchase_order_id = p.id
    join public.products item on item.id = i.product_id
    left join public.product_colorways c on c.id = i.colorway_id
    join public.product_sizes s on s.id = i.size_id where p_kind = 'purchase_order_items'
    union all
    select m.created_at, m.id::text, to_jsonb(m) || jsonb_build_object(
      'order_number', o.order_number, 'product_name', p.name, 'color_name', c.color_name, 'size_label', s.size_label)
    from public.stock_movements m join public.products p on p.id = m.product_id
    left join public.orders o on o.id = m.order_id
    left join public.product_colorways c on c.id = m.colorway_id
    join public.product_sizes s on s.id = m.size_id
    where p_kind = 'stock_movements' and m.org_id = 'ORG-002'
      and m.created_at >= starts_at and m.created_at < ends_at and (p_branch = 'all' or m.branch_id = p_branch)
    union all
    select s.created_at, s.id::text, jsonb_build_object('supplier_code', s.supplier_code, 'supplier_name', s.supplier_name)
    from public.suppliers s where p_kind = 'suppliers' and s.org_id = 'ORG-002'
    union all
    select c.created_at, c.id::text, jsonb_build_object(
      'customer_code', c.customer_code, 'full_name', p.full_name, 'status', p.status)
    from public.customers c join public.profiles p on p.user_id = c.user_id
    where p_kind = 'customers' and p.org_id = 'ORG-002' and p.role_id = 'ROL-006'
      and (p_branch = 'all' or p.branch_id = p_branch)
    union all
    select null::timestamptz, i.id::text, jsonb_build_object(
      'branch_id', i.branch_id, 'product_id', p.id, 'product_name', p.name, 'category', p.category,
      'brand', p.brand, 'color_name', c.color_name, 'size_label', s.size_label,
      'retail_price', p.retail_price, 'cost_price', p.cost_price)
    from public.inventory i join public.products p on p.id = i.product_id
    left join public.product_colorways c on c.id = i.colorway_id
    join public.product_sizes s on s.id = i.size_id
    where p_kind = 'variants' and p.org_id = 'ORG-002' and (p_branch = 'all' or i.branch_id = p_branch)
  )
  select jsonb_build_object('total', (select count(*) from records),
    'rows', (select coalesce(jsonb_agg(r.data order by r.created_at desc nulls last, r.key), '[]'::jsonb)
      from (select * from records order by created_at desc nulls last, key
            limit 50 offset (page_number::bigint - 1) * 50) r)
  ) into result;
  return result;
end $$;

revoke all on function public.manager_actual_sales_totals() from public, anon;
grant execute on function public.manager_actual_sales_totals() to authenticated;
revoke all on function public.steps_transactional_history(text,integer,text,date,date,integer) from public, anon;
grant execute on function public.steps_transactional_history(text,integer,text,date,date,integer) to authenticated;

create or replace function public.manager_update_user_access(
  p_user_id uuid, p_role_id text, p_branch_id text, p_status text
) returns void language sql security invoker set search_path = '' as $$
  select private.manager_update_user_access(p_user_id,p_role_id,p_branch_id,p_status);
$$;

revoke all on function public.manager_update_user_access(uuid,text,text,text) from public, anon;
grant execute on function public.manager_update_user_access(uuid,text,text,text) to authenticated;
grant update (updated_at) on public.profiles to authenticated;

-- Preserve the existing Steps Hub service account and its read-only RPC.
-- This UUID identifies the account already bound to the deployed RPC.
create or replace function private.steps_super_admin_report()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actual jsonb;
  history jsonb;
  combined jsonb;
  inventory jsonb;
  completed bigint;
  orders bigint;
  revenue numeric;
begin
  if not private.is_steps_hub_reader() then
    raise exception 'Reporting access not authorized' using errcode = '42501';
  end if;

  actual := private.steps_order_summary('-infinity', 'infinity', 'all', false);
  history := private.steps_order_summary('2024-01-01 00:00 Asia/Manila', '2027-01-01 00:00 Asia/Manila', 'all', true);
  combined := private.steps_order_summary('-infinity', 'infinity', 'all', null);
  completed := (combined->>'completed_orders')::bigint;
  orders := (combined->>'order_count')::bigint;
  revenue := (combined->>'completed_revenue')::numeric;

  select jsonb_build_object(
    'variants', count(*), 'units_on_hand', coalesce(sum(i.quantity),0),
    'reserved_units', coalesce(sum(i.reserved_qty),0),
    'available_units', coalesce(sum(i.quantity - i.reserved_qty),0)
  ) into inventory
  from public.inventory i join public.branches b on b.branch_id = i.branch_id
  where b.org_id = 'ORG-002';

  return jsonb_build_object(
    'org_id', 'ORG-002', 'inventory', inventory, 'actual', actual,
    'historical', history || jsonb_build_object('data_origin', 'Synthetic'),
    'procurement', private.steps_procurement_totals('-infinity', 'infinity', 'all'),
    'combined_demonstration', combined || jsonb_build_object(
      'org_id', 'ORG-002', 'data_origin', 'Transactional orders',
      'includes_simulated', orders > (actual->>'order_count')::bigint,
      'historical_order_count', (history->>'order_count')::bigint,
      'actual_order_count', (actual->>'order_count')::bigint,
      'completion_rate', coalesce(round(100.0 * completed / nullif(orders,0),2),0),
      'average_completed_order', coalesce(round(revenue / nullif(completed,0),2),0)
    )
  );
end $$;

create or replace function public.steps_super_admin_report()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.steps_super_admin_report();
$$;
revoke all on function private.steps_super_admin_report() from public, anon;
grant execute on function private.steps_super_admin_report() to authenticated;
revoke all on function public.steps_super_admin_report() from public, anon;
grant execute on function public.steps_super_admin_report() to authenticated;
