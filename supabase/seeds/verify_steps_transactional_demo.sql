-- Run against the same local/staging database after the seed.
with steps_orders as (
  select * from public.orders where org_id = 'ORG-002'
), steps_pos as (
  select * from public.purchase_orders where org_id = 'ORG-002'
), demo_totals as (
  select o.id, o.total, sum(i.line_total) as item_total
  from steps_orders o left join public.order_items i on i.order_id = o.id
  where o.is_demo group by o.id, o.total
)
select
  (select count(*) from steps_orders) as orders,
  (select count(*) from public.order_items i join steps_orders o on o.id = i.order_id) as order_items,
  (select count(*) from steps_pos) as purchase_orders,
  (select count(*) from public.purchase_order_items i join steps_pos p on p.id = i.purchase_order_id) as purchase_order_items,
  (select count(*) from public.products where org_id = 'ORG-002') as products,
  (select count(*) from public.profiles where org_id = 'ORG-002') as profiles,
  (select count(*) from steps_orders where lower(status) = 'completed') as completed_orders,
  (select coalesce(sum(total),0) from steps_orders where lower(status) = 'completed') as completed_revenue,
  (select count(*) from demo_totals where total is distinct from item_total) as demo_total_mismatches;

select extract(year from created_at at time zone 'Asia/Manila')::int as year,
       branch_id, count(*) as demo_orders,
       coalesce(sum(total) filter (where status = 'Completed'),0) as demo_completed_revenue
from public.orders where org_id = 'ORG-002' and is_demo
group by 1,2 order by 1,2;
