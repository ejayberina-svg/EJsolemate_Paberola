-- Keep exactly four catalog colorways per product while retaining every variant referenced by transactional records.
with ranked as (
 select c.id,
  row_number() over(partition by c.product_id order by
   (exists(select 1 from public.inventory i where i.colorway_id=c.id)) desc,
   (exists(select 1 from public.order_items oi where oi.colorway_id=c.id)) desc,
   (exists(select 1 from public.purchase_order_items pi where pi.colorway_id=c.id)) desc,
   (exists(select 1 from public.cart_items ci where ci.colorway_id=c.id)) desc,
   c.color_name asc
  ) as rn
 from public.product_colorways c
 join public.products p on p.id=c.product_id
 where p.org_id='ORG-002'
)
delete from public.product_colorways c using ranked r
where c.id=r.id and r.rn>4
and not exists(select 1 from public.inventory i where i.colorway_id=c.id)
and not exists(select 1 from public.order_items oi where oi.colorway_id=c.id)
and not exists(select 1 from public.purchase_order_items pi where pi.colorway_id=c.id)
and not exists(select 1 from public.cart_items ci where ci.colorway_id=c.id);
