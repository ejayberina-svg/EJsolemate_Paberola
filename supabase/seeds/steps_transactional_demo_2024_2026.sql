-- Opt-in seed for a local or staging copy only. Run with
-- PGOPTIONS="-c paberola.allow_demo_seed=on" psql ... -v ON_ERROR_STOP=1 -f <this file>.
begin;
set local timezone = 'Asia/Manila';

do $$
begin
  if current_setting('paberola.allow_demo_seed', true) is distinct from 'on' then
    raise exception 'Demo seed requires an explicitly opted-in local or staging database';
  end if;
  if (select count(*) from public.branches where org_id = 'ORG-002'
      and branch_id in ('BRN-004', 'BRN-005')) <> 2 then
    raise exception 'Both ORG-002 branches are required';
  end if;
  if (select count(*) from public.products where org_id = 'ORG-002'
      and id between 'FTW-P-0001' and 'FTW-P-0018') <> 18 then
    raise exception 'The original 18 ORG-002 products are required';
  end if;
  if not exists (select 1 from public.suppliers where org_id = 'ORG-002' and status = 'active') then
    raise exception 'Create or copy an active ORG-002 supplier before seeding';
  end if;
end $$;

select pg_advisory_xact_lock(hashtext('ORG-002-transactional-demo-2024-2026'));
select pg_advisory_xact_lock(hashtext('ORG-002-po-number-sequence'));
lock table public.orders, public.purchase_orders in share row exclusive mode;

-- Use the canonical product and variant IDs. Historical orders can reference
-- retired products, including products for which a size was never recorded.
create temporary table steps_demo_catalog on commit drop as
select p.id, p.name, p.status, p.retail_price, p.cost_price,
       s.id as size_id, s.size_label, c.id as colorway_id, c.color_name,
       row_number() over (order by p.id) as slot
from public.products p
left join lateral (
  select id, size_label from public.product_sizes where product_id = p.id
  order by sort_order, size_label, id limit 1
) s on true
left join lateral (
  select id, color_name from public.product_colorways where product_id = p.id
  order by color_name, id limit 1
) c on true
where p.org_id = 'ORG-002' and p.id between 'FTW-P-0001' and 'FTW-P-0018';

create temporary table steps_demo_orders on commit drop as
with days as (
  select day::date as day
  from generate_series(timestamp '2024-01-01', timestamp '2026-12-13', interval '1 day') day
), candidates as (
  select day, slot, md5('org002-demo-order-v1-' || to_char(day, 'YYYYMMDD') || '-' || slot) as key
  from days
  cross join lateral generate_series(
    1, 1 + (extract(isodow from day) >= 5)::int
         + (extract(month from day) in (11, 12))::int
         + (extract(year from day) = 2026 and extract(isodow from day) in (2, 4))::int
  ) slot
), traits as (
  select *, get_byte(decode(key, 'hex'), 0) as branch_roll,
            get_byte(decode(key, 'hex'), 1) as channel_roll,
            get_byte(decode(key, 'hex'), 2) as status_roll,
            get_byte(decode(key, 'hex'), 3) as payment_roll,
            get_byte(decode(key, 'hex'), 4) as time_roll
  from candidates
)
select key::uuid as id, day, slot, key,
       case when branch_roll < 158 then 'BRN-004' else 'BRN-005' end as branch_id,
       case when channel_roll < 146 then 'POS' else 'Online' end as channel,
       case when status_roll < 16 then 'Cancelled'
            when day >= date '2026-11-01' and status_roll < 55 then 'Pending'
            else 'Completed' end as status,
       case when payment_roll < 105 then 'Cash' else 'E-wallet' end as payment_method,
       case when payment_roll >= 105 then (array['GCash','Maya','QR Ph'])[1 + payment_roll % 3] end as wallet,
       day + time '09:00' + (slot * 67 + time_roll) * interval '1 minute' as sold_at
from traits;

create temporary table steps_demo_order_items on commit drop as
select o.id as order_id, md5(o.key || '-line-' || line)::uuid as id,
       p.id as product_id, p.name, p.size_id, coalesce(p.size_label, 'Unspecified') as size_label,
       p.colorway_id, p.color_name, p.retail_price as unit_price,
       1 + (get_byte(decode(o.key, 'hex'), 7) % 11 = 0)::int as quantity
from steps_demo_orders o
cross join lateral generate_series(1, 1 + (get_byte(decode(o.key, 'hex'), 5) % 5) / 2) line
join steps_demo_catalog p on p.slot = 1 + (get_byte(decode(o.key, 'hex'), 6) + 5 * line) % 18;

with new_orders as (
  select o.*, to_char(o.day, 'YYYYMMDD') as day_code,
         row_number() over (partition by o.day order by o.slot) as seq
  from steps_demo_orders o
  where not exists (select 1 from public.orders existing where existing.id = o.id)
), numbered as (
  select o.*, o.seq + coalesce((
    select max(right(existing.order_number, 4)::int)
    from public.orders existing
    where existing.order_number like 'FTW-O-' || o.day_code || '-%'
      and existing.order_number ~ '^FTW-O-[0-9]{8}-[0-9]{4}$'
  ), 0) as order_seq
  from new_orders o
), totals as (
  select order_id, sum(unit_price * quantity) as total
  from steps_demo_order_items group by order_id
), inserted as (
  insert into public.orders (
    id, order_number, org_id, branch_id, source, channel, status, fulfillment_status,
    subtotal, total, payment_method, payment_status, ewallet_provider, delivery_method,
    customer_name, notes, placed_at, created_at, updated_at, is_demo
  )
  select o.id, 'FTW-O-' || o.day_code || '-' || to_char(o.order_seq, 'FM0000'),
         'ORG-002', o.branch_id, lower(o.channel), o.channel, o.status,
         case o.status when 'Completed' then 'Delivered' when 'Cancelled' then 'Cancelled' else 'Placed' end,
         t.total, t.total, o.payment_method,
         case o.status when 'Completed' then 'paid' when 'Cancelled' then 'cancelled' else 'pending' end,
         o.wallet, case when o.channel = 'POS' then 'In-store'
                        when o.slot % 3 = 0 then 'Pickup' else 'Delivery' end,
         case when o.channel = 'POS' then 'Walk-in customer' else 'Demo online customer' end,
         'ORG-002 historical demo', o.sold_at, o.sold_at, o.sold_at, true
  from numbered o join totals t on t.order_id = o.id
  on conflict (id) do nothing
  returning id
)
insert into public.order_items (
  id, order_id, product_id, colorway_id, size_id, product_name, color_name,
  size_label, unit_price, quantity, line_total
)
select i.id, i.order_id, i.product_id, i.colorway_id, i.size_id, i.name, i.color_name,
       i.size_label, i.unit_price, i.quantity, i.unit_price * i.quantity
from steps_demo_order_items i join inserted o on o.id = i.order_id
on conflict (id) do nothing;

-- Seed one monthly replenishment per branch and four additional open orders.
with plan as (
  select month::date + 3 as ordered_on, branch_id, 'Received'::text as status
  from generate_series(timestamp '2024-01-01', timestamp '2026-12-01', interval '1 month') month
  cross join (values ('BRN-004'), ('BRN-005')) branches(branch_id)
  union all values
    (date '2026-12-09', 'BRN-004', 'Ordered'), (date '2026-12-10', 'BRN-005', 'Approved'),
    (date '2026-12-11', 'BRN-004', 'Pending'), (date '2026-12-12', 'BRN-005', 'Draft')
), candidates as (
  select *, md5('org002-demo-po-v1-' || to_char(ordered_on, 'YYYYMMDD') || '-' || branch_id)::uuid as id
  from plan
), numbered as (
  select *, row_number() over (order by ordered_on, branch_id) + (
    select coalesce(max(substring(po_number from '^FTW-PO-([0-9]+)$')::bigint), 0)
    from public.purchase_orders
  ) as seq
  from candidates c
  where not exists (select 1 from public.purchase_orders p where p.id = c.id)
), supplier as (
  select id from public.suppliers where org_id = 'ORG-002' and status = 'active'
  order by supplier_code, id limit 1
), inserted as (
  insert into public.purchase_orders (
    id, po_number, org_id, branch_id, supplier_id, status, expected_at, notes, created_at, updated_at, is_demo
  )
  select n.id, 'FTW-PO-' || lpad(n.seq::text, greatest(4, length(n.seq::text)), '0'),
         'ORG-002', n.branch_id, s.id, n.status, n.ordered_on + interval '7 days',
         'ORG-002 demo replenishment', n.ordered_on + time '10:00',
         n.ordered_on + case when n.status = 'Received' then interval '5 days' else interval '0' end,
         true
  from numbered n cross join supplier s
  on conflict (id) do nothing
  returning id, status
)
insert into public.purchase_order_items (
  id, purchase_order_id, product_id, colorway_id, size_id, quantity_ordered, quantity_received, unit_cost
)
select md5(i.id || '-line-' || line)::uuid, i.id, p.id, p.colorway_id, p.size_id,
       8 + (n.ordered_on - date '2024-01-01' + 7 * line) % 24,
       case when i.status = 'Received' then 8 + (n.ordered_on - date '2024-01-01' + 7 * line) % 24 else 0 end,
       p.cost_price
from inserted i join numbered n on n.id = i.id
cross join generate_series(1, 4) line
cross join lateral (
  select c.* from steps_demo_catalog c where c.status = 'active' and c.size_id is not null
  order by md5(n.id::text || c.id)
  offset (line - 1) limit 1
) p
on conflict (id) do nothing;

do $$
begin
  if exists (
    select 1 from public.orders o
    where o.org_id = 'ORG-002' and o.is_demo
      and o.order_number !~ '^FTW-O-[0-9]{8}-[0-9]{4}$'
  ) then
    raise exception 'A sale day exceeded the four-digit order number range';
  end if;
  if exists (
    select 1 from public.purchase_orders p
    where p.org_id = 'ORG-002' and p.is_demo
      and not exists (select 1 from public.purchase_order_items i where i.purchase_order_id = p.id)
  ) then
    raise exception 'Demo purchase orders need at least one active product with a size';
  end if;
end $$;

commit;
