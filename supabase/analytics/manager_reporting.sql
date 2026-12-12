-- Apply after the analytics_demo schema and data have been seeded. Read-only manager reporting functions.

create or replace function public.manager_actual_sales_totals()
returns table(completed_orders bigint,completed_revenue numeric,pos_revenue numeric,online_revenue numeric)
language sql stable security invoker set search_path=''
as $$
 select count(*),coalesce(sum(o.total),0),coalesce(sum(o.total) filter(where o.source='pos'),0),coalesce(sum(o.total) filter(where o.source='online'),0)
 from public.orders o
 where auth.uid() is not null and private.current_role()='ROL-002'
 and o.org_id=private.current_org() and lower(o.status)='completed';
$$;
revoke all on function public.manager_actual_sales_totals() from public,anon,authenticated;
grant execute on function public.manager_actual_sales_totals() to authenticated;

create or replace function private.manager_demo_records(p_kind text,p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_page int:=least(10000,greatest(1,coalesce(p_page,1))); v_offset int:=(v_page-1)*50; v_count bigint; v_rows jsonb;
begin
 if auth.uid() is null or private.current_role() is distinct from 'ROL-002' or private.current_org() is distinct from 'ORG-002' then
  raise exception 'Organization manager access required' using errcode='42501';
 end if;
 case p_kind
 when 'orders' then
  select count(*) into v_count from analytics_demo.orders where org_id='ORG-002';
  select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into v_rows from (
   select order_number,created_at,branch_id,channel,status,payment_method,ewallet_provider,delivery_method,total,payment_reference
   from analytics_demo.orders where org_id='ORG-002' order by created_at desc,id desc limit 50 offset v_offset
  ) t;
 when 'payments' then
  select count(*) into v_count from analytics_demo.payments p join analytics_demo.orders o on o.id=p.order_id where o.org_id='ORG-002';
  select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into v_rows from (
   select o.order_number,p.created_at,o.branch_id,p.provider,p.wallet_provider,p.amount,p.status,p.provider_reference
   from analytics_demo.payments p join analytics_demo.orders o on o.id=p.order_id where o.org_id='ORG-002'
   order by p.created_at desc,p.id desc limit 50 offset v_offset
  ) t;
 when 'payment_logs' then
  select count(*) into v_count from analytics_demo.payment_logs p join analytics_demo.orders o on o.id=p.order_id where o.org_id='ORG-002';
  select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into v_rows from (
   select o.order_number,p.created_at,o.branch_id,p.event_type,p.status,p.payment_reference
   from analytics_demo.payment_logs p join analytics_demo.orders o on o.id=p.order_id where o.org_id='ORG-002'
   order by p.created_at desc,p.id desc limit 50 offset v_offset
  ) t;
 when 'stock_movements' then
  select count(*) into v_count from analytics_demo.stock_movements where org_id='ORG-002';
  select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into v_rows from (
   select o.order_number,m.created_at,m.branch_id,m.product_id,v.product_name,v.color_name,v.size_label,m.movement_type,m.quantity_delta
   from analytics_demo.stock_movements m join analytics_demo.orders o on o.id=m.order_id join analytics_demo.variants v on v.id=m.variant_id
   where m.org_id='ORG-002' and o.org_id='ORG-002' order by m.created_at desc,m.id desc limit 50 offset v_offset
  ) t;
 when 'order_items' then
  select count(*) into v_count from analytics_demo.order_items i join analytics_demo.orders o on o.id=i.order_id where o.org_id='ORG-002';
  select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into v_rows from (
   select o.order_number,o.created_at,o.branch_id,i.product_name,i.category,i.color_name,i.size_label,i.quantity,i.unit_price,i.line_total
   from analytics_demo.order_items i join analytics_demo.orders o on o.id=i.order_id where o.org_id='ORG-002' order by o.created_at desc,i.id desc limit 50 offset v_offset
  ) t;

 when 'order_status_history' then
  select count(*) into v_count from analytics_demo.order_status_history h join analytics_demo.orders o on o.id=h.order_id where o.org_id='ORG-002';
  select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into v_rows from (
   select o.order_number,h.created_at,o.branch_id,h.old_status,h.new_status
   from analytics_demo.order_status_history h join analytics_demo.orders o on o.id=h.order_id
   where o.org_id='ORG-002' order by h.created_at desc,h.id desc limit 50 offset v_offset
  ) t;
 when 'customers' then
  select count(*) into v_count from analytics_demo.customers;
  select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into v_rows from (
   select customer_code,segment,region from analytics_demo.customers order by customer_code limit 50 offset v_offset
  ) t;
 when 'variants' then
  select count(*) into v_count from analytics_demo.variants;
  select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into v_rows from (
   select branch_id,product_id,product_name,category,brand,color_name,size_label,retail_price,cost_price
   from analytics_demo.variants order by id limit 50 offset v_offset
  ) t;
 else raise exception 'Unknown historical dataset';
 end case;
 return jsonb_build_object('data_origin','Synthetic','page',v_page,'page_size',50,'total',v_count,'rows',v_rows);
end;
$$;
revoke all on function private.manager_demo_records(text,integer) from public,anon,authenticated;
grant execute on function private.manager_demo_records(text,integer) to authenticated;
create or replace function public.manager_demo_records(p_kind text,p_page integer default 1)
returns jsonb language sql stable security invoker set search_path=''
as $$ select private.manager_demo_records(p_kind,p_page); $$;
revoke all on function public.manager_demo_records(text,integer) from public,anon,authenticated;
grant execute on function public.manager_demo_records(text,integer) to authenticated;
