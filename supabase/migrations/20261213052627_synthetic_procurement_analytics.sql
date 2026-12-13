
-- Synthetic replacement procurement only. No operational rows or stock are modified.
create table analytics_demo.suppliers (
 supplier_code text primary key,
 org_id text not null check(org_id='ORG-002'),
 supplier_name text not null,
 data_origin text not null default 'Synthetic' check(data_origin='Synthetic')
);
create table analytics_demo.purchase_orders (
 po_number text primary key,
 org_id text not null check(org_id='ORG-002'),
 branch_id text not null,
 supplier_code text not null references analytics_demo.suppliers(supplier_code),
 month date not null,
 created_at timestamptz not null,
 received_at timestamptz not null check(received_at>=created_at),
 status text not null default 'received' check(status='received'),
 data_origin text not null default 'Synthetic' check(data_origin='Synthetic')
);
create table analytics_demo.purchase_order_items (
 purchase_order_id text not null references analytics_demo.purchase_orders(po_number),
 variant_id bigint not null references analytics_demo.variants(id),
 quantity_ordered integer not null check(quantity_ordered>0),
 quantity_received integer not null check(quantity_received=quantity_ordered),
 unit_cost numeric not null check(unit_cost>=0),
 primary key(purchase_order_id,variant_id)
);
alter table analytics_demo.suppliers enable row level security;
alter table analytics_demo.purchase_orders enable row level security;
alter table analytics_demo.purchase_order_items enable row level security;
revoke all on analytics_demo.suppliers,analytics_demo.purchase_orders,analytics_demo.purchase_order_items from public,anon,authenticated;
create index demo_po_month_idx on analytics_demo.purchase_orders(month,branch_id);
create index demo_po_supplier_idx on analytics_demo.purchase_orders(supplier_code);
create index demo_poi_variant_idx on analytics_demo.purchase_order_items(variant_id);
insert into analytics_demo.suppliers(supplier_code,org_id,supplier_name) values
 ('DEMO-SUP-01','ORG-002','Synthetic Footwear Supplier A'),
 ('DEMO-SUP-02','ORG-002','Synthetic Footwear Supplier B'),
 ('DEMO-SUP-03','ORG-002','Synthetic Footwear Supplier C');

-- Each monthly, branch and supplier order models replacement of units sold.
-- Costs use the existing synthetic variant catalog; no claim of historical invoices.
create temporary table demo_procurement_seed on commit drop as
select date_trunc('month',m.created_at at time zone 'Asia/Manila')::date as month,
 m.branch_id, 'DEMO-SUP-0'||(1+get_byte(decode(md5(v.product_id),'hex'),0)%3)::text supplier_code,
 v.id variant_id,(-sum(m.quantity_delta))::integer quantity,
 v.cost_price unit_cost,min(m.created_at) first_at,max(m.created_at) last_at
from analytics_demo.stock_movements m join analytics_demo.variants v on v.id=m.variant_id and v.branch_id=m.branch_id
where m.org_id='ORG-002' and m.movement_type='OUT' and m.quantity_delta<0
group by 1,2,3,4,6;
insert into analytics_demo.purchase_orders(po_number,org_id,branch_id,supplier_code,month,created_at,received_at)
select 'DEMO-PO-'||to_char(month,'YYYYMM')||'-'||branch_id||'-'||supplier_code,'ORG-002',branch_id,supplier_code,month,min(first_at),max(last_at)
from demo_procurement_seed group by month,branch_id,supplier_code;
insert into analytics_demo.purchase_order_items(purchase_order_id,variant_id,quantity_ordered,quantity_received,unit_cost)
select 'DEMO-PO-'||to_char(month,'YYYYMM')||'-'||branch_id||'-'||supplier_code,variant_id,quantity,quantity,unit_cost
from demo_procurement_seed;

create function private.steps_procurement_report(p_kind text default 'summary',p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare v_page int:=least(10000,greatest(1,coalesce(p_page,1))); v_rows jsonb; v_count bigint; v_summary jsonb;
begin
 if auth.uid() is null then raise exception 'Reporting access not authorized' using errcode='42501'; end if;
 if private.current_role() is distinct from 'ROL-002' or private.current_org() is distinct from 'ORG-002' then
   if p_kind is distinct from 'summary' then raise exception 'Organization manager access required' using errcode='42501'; end if;
   perform private.steps_super_admin_report();
 end if;
 if p_kind='summary' then
   select jsonb_build_object('data_origin','Synthetic','purchase_orders',count(distinct p.po_number),'supplier_count',count(distinct p.supplier_code),
    'line_items',count(i.variant_id),'units_received',coalesce(sum(i.quantity_received),0),
    'procurement_cost',coalesce(sum(i.quantity_received*i.unit_cost),0)) into v_summary
   from analytics_demo.purchase_orders p join analytics_demo.purchase_order_items i on i.purchase_order_id=p.po_number where p.org_id='ORG-002';
   return v_summary||jsonb_build_object('monthly',(select coalesce(jsonb_agg(to_jsonb(m) order by m.month),'[]'::jsonb) from (
    select p.month,count(distinct p.po_number) purchase_orders,sum(i.quantity_received) units_received,sum(i.quantity_received*i.unit_cost) procurement_cost
    from analytics_demo.purchase_orders p join analytics_demo.purchase_order_items i on i.purchase_order_id=p.po_number where p.org_id='ORG-002' group by p.month
   ) m),'suppliers',(select coalesce(jsonb_agg(to_jsonb(s) order by s.supplier_code),'[]'::jsonb) from (
    select p.supplier_code,ss.supplier_name,count(distinct p.po_number) purchase_orders,sum(i.quantity_received) units_received,sum(i.quantity_received*i.unit_cost) procurement_cost
    from analytics_demo.purchase_orders p join analytics_demo.purchase_order_items i on i.purchase_order_id=p.po_number join analytics_demo.suppliers ss on ss.supplier_code=p.supplier_code and ss.org_id=p.org_id where p.org_id='ORG-002' group by p.supplier_code,ss.supplier_name
   ) s));
 elsif p_kind='purchase_orders' then
   select count(*) into v_count from analytics_demo.purchase_orders where org_id='ORG-002';
   select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into v_rows from (
    select p.po_number,p.created_at,p.branch_id,s.supplier_name,p.status,p.received_at,sum(i.quantity_received) quantity_received,sum(i.quantity_received*i.unit_cost) total_cost
    from analytics_demo.purchase_orders p join analytics_demo.purchase_order_items i on i.purchase_order_id=p.po_number join analytics_demo.suppliers s on s.supplier_code=p.supplier_code and s.org_id=p.org_id
    where p.org_id='ORG-002' group by p.po_number,s.supplier_name order by p.created_at desc,p.po_number limit 50 offset (v_page-1)*50
   ) t;
 elsif p_kind='purchase_order_items' then
   select count(*) into v_count from analytics_demo.purchase_order_items i join analytics_demo.purchase_orders p on p.po_number=i.purchase_order_id where p.org_id='ORG-002';
   select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into v_rows from (
    select p.po_number,p.created_at,p.branch_id,v.product_name,v.color_name,v.size_label,i.quantity_ordered,i.quantity_received,i.unit_cost,i.quantity_received*i.unit_cost total_cost
    from analytics_demo.purchase_order_items i join analytics_demo.purchase_orders p on p.po_number=i.purchase_order_id join analytics_demo.variants v on v.id=i.variant_id
    where p.org_id='ORG-002' order by p.created_at desc,p.po_number,i.variant_id limit 50 offset (v_page-1)*50
   ) t;
 elsif p_kind='suppliers' then
   select count(*) into v_count from analytics_demo.suppliers where org_id='ORG-002';
   select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into v_rows from (
    select supplier_code,supplier_name from analytics_demo.suppliers where org_id='ORG-002' order by supplier_code limit 50 offset (v_page-1)*50
   ) t;
 else raise exception 'Unknown procurement dataset'; end if;
 return jsonb_build_object('data_origin','Synthetic','page',v_page,'page_size',50,'total',v_count,'rows',v_rows);
end $fn$;
revoke all on function private.steps_procurement_report(text,integer) from public,anon,authenticated;
grant execute on function private.steps_procurement_report(text,integer) to authenticated;
create function public.steps_procurement_report(p_kind text default 'summary',p_page integer default 1)
returns jsonb language sql stable security invoker set search_path='' as $fn$ select private.steps_procurement_report(p_kind,p_page); $fn$;
revoke all on function public.steps_procurement_report(text,integer) from public,anon,authenticated;
grant execute on function public.steps_procurement_report(text,integer) to authenticated;
-- Existing reporting entry point retains its authorization and adds a separate synthetic block.
create or replace function public.steps_super_admin_report()
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select private.steps_super_admin_report()||jsonb_build_object('procurement',private.steps_procurement_report('summary',1));
$fn$;
revoke all on function public.steps_super_admin_report() from public,anon,authenticated;
grant execute on function public.steps_super_admin_report() to authenticated;

