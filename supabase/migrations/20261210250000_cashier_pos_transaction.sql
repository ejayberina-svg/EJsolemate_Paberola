create or replace function private.cashier_complete_sale(
 p_items jsonb,p_amount_received numeric,p_customer_name text default null,p_customer_phone text default null
) returns table(order_id uuid,order_number text,total numeric,change_due numeric)
language plpgsql security definer set search_path=''
as $$
declare v_branch text;v_subtotal numeric:=0;v_number text;v_seq integer;v_order uuid;v_payment uuid;
 v_item record;v_on_hand integer;v_total_items integer;v_valid_items integer;
begin
 if auth.uid() is null or private.current_role()<>'ROL-004' then raise exception 'Cashier access required'; end if;
 v_branch:=private.current_branch();if v_branch is null then raise exception 'Cashier account has no assigned branch'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 or jsonb_array_length(p_items)>50 then raise exception 'Add between 1 and 50 sale items'; end if;
 if p_amount_received is null or p_amount_received<0 then raise exception 'Enter a valid cash received amount'; end if;
 if exists(select 1 from jsonb_to_recordset(p_items) as x(product_id text,colorway_id uuid,size_id uuid,quantity integer) where quantity is null or quantity<1 or quantity>20) then raise exception 'Each quantity must be between 1 and 20'; end if;
 select count(*) into v_total_items from (select product_id,colorway_id,size_id from jsonb_to_recordset(p_items) as x(product_id text,colorway_id uuid,size_id uuid,quantity integer) group by product_id,colorway_id,size_id) a;
 select count(*) into v_valid_items from (
  select x.product_id,x.colorway_id,x.size_id from jsonb_to_recordset(p_items) as x(product_id text,colorway_id uuid,size_id uuid,quantity integer)
  join public.products p on p.id=x.product_id and p.org_id=private.current_org() and p.status='active'
  join public.product_colorways c on c.id=x.colorway_id and c.product_id=p.id
  join public.product_sizes s on s.id=x.size_id and s.product_id=p.id
  group by x.product_id,x.colorway_id,x.size_id
 ) valid_rows;
 if v_total_items<>v_valid_items then raise exception 'One or more products, sizes, or colorways are invalid or unavailable'; end if;
 for v_item in
  select x.product_id,x.colorway_id,x.size_id,sum(x.quantity)::integer as qty,p.name,p.retail_price,c.color_name,s.size_label
  from jsonb_to_recordset(p_items) as x(product_id text,colorway_id uuid,size_id uuid,quantity integer)
  join public.products p on p.id=x.product_id and p.org_id=private.current_org() and p.status='active'
  join public.product_colorways c on c.id=x.colorway_id and c.product_id=p.id
  join public.product_sizes s on s.id=x.size_id and s.product_id=p.id
  group by x.product_id,x.colorway_id,x.size_id,p.name,p.retail_price,c.color_name,s.size_label
 loop
  select quantity into v_on_hand from public.inventory where branch_id=v_branch and product_id=v_item.product_id and colorway_id=v_item.colorway_id and size_id=v_item.size_id for update;
  if not found then raise exception 'No stock record for % / % / %',v_item.name,v_item.color_name,v_item.size_label; end if;
  if v_on_hand<v_item.qty then raise exception 'Insufficient stock for % (%). Available: %, requested: %',v_item.name,v_item.size_label,v_on_hand,v_item.qty; end if;
  v_subtotal:=v_subtotal+(v_item.retail_price*v_item.qty);
 end loop;
 if v_subtotal<=0 then raise exception 'Sale items are invalid'; end if;
 if p_amount_received<v_subtotal then raise exception 'Cash received is less than the sale total'; end if;
 perform pg_advisory_xact_lock(hashtext('ORG-002-pos-order-'||to_char(now(),'YYYYMMDD')));
 select coalesce(max(substring(order_number from '^FTW-O-[0-9]{8}-([0-9]+)$')::integer),0)+1 into v_seq
 from public.orders where order_number like 'FTW-O-'||to_char(now(),'YYYYMMDD')||'-%';
 v_number:='FTW-O-'||to_char(now(),'YYYYMMDD')||'-'||lpad(v_seq::text,4,'0');
 insert into public.orders(order_number,org_id,branch_id,source,status,fulfillment_status,subtotal,discount,total,payment_method,payment_status,customer_name,customer_phone,created_by)
 values(v_number,private.current_org(),v_branch,'pos','completed','completed',v_subtotal,0,v_subtotal,'cash','paid',nullif(trim(coalesce(p_customer_name,'')),''),nullif(trim(coalesce(p_customer_phone,'')),''),auth.uid())
 returning id into v_order;
 for v_item in
  select x.product_id,x.colorway_id,x.size_id,sum(x.quantity)::integer as qty,p.name,p.retail_price,c.color_name,s.size_label
  from jsonb_to_recordset(p_items) as x(product_id text,colorway_id uuid,size_id uuid,quantity integer)
  join public.products p on p.id=x.product_id and p.org_id=private.current_org() and p.status='active'
  join public.product_colorways c on c.id=x.colorway_id and c.product_id=p.id
  join public.product_sizes s on s.id=x.size_id and s.product_id=p.id
  group by x.product_id,x.colorway_id,x.size_id,p.name,p.retail_price,c.color_name,s.size_label
 loop
  insert into public.order_items(order_id,product_id,colorway_id,size_id,product_name,color_name,size_label,unit_price,quantity,line_total)
  values(v_order,v_item.product_id,v_item.colorway_id,v_item.size_id,v_item.name,v_item.color_name,v_item.size_label,v_item.retail_price,v_item.qty,v_item.retail_price*v_item.qty);
  update public.inventory set quantity=quantity-v_item.qty,updated_at=now() where branch_id=v_branch and product_id=v_item.product_id and colorway_id=v_item.colorway_id and size_id=v_item.size_id;
  insert into public.inventory_movements(branch_id,product_id,colorway_id,size_id,movement_type,quantity_change,reference_type,reference_id,notes,performed_by)
  values(v_branch,v_item.product_id,v_item.colorway_id,v_item.size_id,'sale',-v_item.qty,'order',v_order,'POS sale '||v_number,auth.uid());
 end loop;
 insert into public.order_status_history(order_id,old_status,new_status,note,changed_by) values(v_order,null,'completed','POS cash sale',auth.uid());
 insert into public.payments(order_id,provider,amount,currency,status,verified_at) values(v_order,'cash',v_subtotal,'PHP','paid',now()) returning id into v_payment;
 insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
 values(private.current_org(),auth.uid(),'pos_sale_completed','order',v_order::text,jsonb_build_object('order_number',v_number,'branch_id',v_branch,'total',v_subtotal,'payment_id',v_payment));
 return query select v_order,v_number,v_subtotal,p_amount_received-v_subtotal;
end $$;
revoke all on function private.cashier_complete_sale(jsonb,numeric,text,text) from public,anon;
grant execute on function private.cashier_complete_sale(jsonb,numeric,text,text) to authenticated;

create or replace function public.cashier_complete_sale(p_items jsonb,p_amount_received numeric,p_customer_name text default null,p_customer_phone text default null)
returns table(order_id uuid,order_number text,total numeric,change_due numeric)
language sql security invoker set search_path=''
as $$ select * from private.cashier_complete_sale(p_items,p_amount_received,p_customer_name,p_customer_phone); $$;
revoke all on function public.cashier_complete_sale(jsonb,numeric,text,text) from public,anon;
grant execute on function public.cashier_complete_sale(jsonb,numeric,text,text) to authenticated;