-- COD lifecycle and defer online stock deduction until staff confirmation.
alter table public.orders add column if not exists stock_deducted_at timestamptz;
update public.orders set stock_deducted_at=created_at
where source='online' and stock_deducted_at is null
  and exists(select 1 from public.inventory_movements m where m.reference_type='order' and m.reference_id=orders.id and m.movement_type='sale');

alter table public.orders drop constraint if exists orders_payment_status_check;
alter table public.orders add constraint orders_payment_status_check
 check (payment_status = any(array['pending','unpaid','paid','failed','expired','refunded','partially_refunded']));

alter table public.payments drop constraint if exists payments_provider_check;
alter table public.payments add constraint payments_provider_check
 check (provider = any(array['cash','gcash','maya','paypal','qrph','demo','GCash','Maya','GrabPay','ShopeePay','cod']));

alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments add constraint payments_status_check
 check (status = any(array['pending','unpaid','paid','failed','expired','refunded','partially_refunded']));

create or replace function public.customer_place_online_order_checkout(
 p_address_id uuid,
 p_payment_method text,
 p_ewallet_provider text default null,
 p_cart_item_ids uuid[] default null
)
returns table(order_id uuid,order_number text,total numeric,payment_reference text)
language plpgsql
security definer
set search_path=''
as $function$
declare
 v_method text:=lower(coalesce(p_payment_method,''));
 v_provider text;
 v_created record;
 v_branch text;
begin
 if auth.uid() is null or private."current_role"()<>'ROL-006' then raise exception 'Customer access required'; end if;
 if v_method not in ('e_wallet','cod') then raise exception 'Choose E-Wallet or Cash on Delivery'; end if;
 if v_method='e_wallet' then
   v_provider:=nullif(trim(coalesce(p_ewallet_provider,'')),'');
   if v_provider not in ('GCash','Maya','GrabPay','ShopeePay') then raise exception 'Select a valid E-Wallet provider'; end if;
 else
   -- Existing online-order routine is reused for cart/address validation, then its
   -- temporary stock movement is reversed before this transaction commits.
   v_provider:='GCash';
 end if;

 select * into v_created from private.customer_place_online_order(p_address_id,v_provider,p_cart_item_ids);
 select branch_id into v_branch from public.orders where id=v_created.order_id;

 update public.inventory i
 set quantity=i.quantity-m.quantity_change,updated_at=now()
 from (
   select branch_id,product_id,colorway_id,size_id,sum(quantity_change) as quantity_change
   from public.inventory_movements
   where reference_type='order' and reference_id=v_created.order_id and movement_type='sale'
   group by branch_id,product_id,colorway_id,size_id
 ) m
 where i.branch_id=m.branch_id and i.product_id=m.product_id
   and i.colorway_id=m.colorway_id and i.size_id=m.size_id;

 delete from public.inventory_movements
 where reference_type='order' and reference_id=v_created.order_id and movement_type='sale';

 if exists(
   select 1 from public.order_items oi
   left join public.inventory i on i.branch_id=v_branch and i.product_id=oi.product_id
      and i.colorway_id=oi.colorway_id and i.size_id=oi.size_id
   where oi.order_id=v_created.order_id and (i.product_id is null or i.quantity<oi.quantity)
 ) then
   raise exception 'All items must be available at the assigned fulfillment branch. Your order was not placed.';
 end if;

 update public.orders set stock_deducted_at=null where id=v_created.order_id;
 if v_method='cod' then
   update public.orders set payment_method='cod',payment_status='unpaid',payment_reference=null
   where id=v_created.order_id;
   update public.payments set provider='cod',provider_reference=null,status='unpaid',verified_at=null,updated_at=now()
   where order_id=v_created.order_id;
   update public.payment_logs set event_type='cod.order.placed',provider_event_id='cod-'||v_created.order_number,
     payload=jsonb_build_object('source','online','provider','cod','amount',v_created.total),verified=false
   where order_id=v_created.order_id;
 else
   update public.orders set payment_method='E-wallet ('||v_provider||')',payment_status='pending'
   where id=v_created.order_id;
 end if;
 return query select v_created.order_id,v_created.order_number,v_created.total,
   case when v_method='cod' then null::text else v_created.payment_reference end;
end
$function$;

revoke all on function public.customer_place_online_order_checkout(uuid,text,text,uuid[]) from public,anon;
grant execute on function public.customer_place_online_order_checkout(uuid,text,text,uuid[]) to authenticated;

create or replace function private.staff_update_online_order(
 p_order_id uuid,p_next_status text,p_note text default null,
 p_courier text default null,p_tracking_number text default null
)
returns void
language plpgsql
security definer
set search_path=''
as $function$
declare
 v_role text:=private."current_role"();
 v_old text;v_customer uuid;v_number text;v_user uuid;v_branch text;
 v_order_branch text;v_payment_method text;v_payment_status text;v_stock_deducted timestamptz;
 v_item record;v_available integer;
begin
 if auth.uid() is null or v_role not in ('ROL-003','ROL-002') then raise exception 'Staff or Manager access required'; end if;
 if p_next_status not in ('confirmed','preparing','ready_for_shipment','shipped','out_for_delivery','delivered','completed') then
   raise exception 'Invalid fulfillment status';
 end if;
 if v_role='ROL-003' then v_branch:=private.current_branch(); end if;
 select fulfillment_status,customer_id,order_number,branch_id,payment_method,payment_status,stock_deducted_at
 into v_old,v_customer,v_number,v_order_branch,v_payment_method,v_payment_status,v_stock_deducted
 from public.orders
 where id=p_order_id and org_id=private.current_org() and source='online'
   and (v_role='ROL-002' or branch_id=v_branch)
   and (payment_status='paid' or (payment_method='cod' and payment_status='unpaid'))
 for update;
 if not found then raise exception 'Eligible online order not found in your permitted branch'; end if;
 if not (
   (coalesce(v_old,'pending')='pending' and p_next_status='confirmed') or
   (v_old='confirmed' and p_next_status='preparing') or
   (v_old='preparing' and p_next_status='ready_for_shipment') or
   (v_old='ready_for_shipment' and p_next_status='shipped') or
   (v_old='shipped' and p_next_status='out_for_delivery') or
   (v_old='out_for_delivery' and p_next_status='delivered') or
   (v_old='delivered' and p_next_status='completed')
 ) then raise exception 'This fulfillment transition is not allowed'; end if;

 if p_next_status='confirmed' and v_stock_deducted is null then
   for v_item in select product_id,colorway_id,size_id,quantity,product_name,size_label
     from public.order_items where order_id=p_order_id
   loop
     select quantity into v_available from public.inventory
     where branch_id=v_order_branch and product_id=v_item.product_id
       and colorway_id=v_item.colorway_id and size_id=v_item.size_id for update;
     if not found or v_available<v_item.quantity then
       raise exception 'Insufficient stock at % for % (%). Available: %, requested: %',
         v_order_branch,v_item.product_name,v_item.size_label,coalesce(v_available,0),v_item.quantity;
     end if;
     update public.inventory set quantity=quantity-v_item.quantity,updated_at=now()
     where branch_id=v_order_branch and product_id=v_item.product_id
       and colorway_id=v_item.colorway_id and size_id=v_item.size_id;
     insert into public.inventory_movements(branch_id,product_id,colorway_id,size_id,movement_type,quantity_change,reference_type,reference_id,notes,performed_by)
     values(v_order_branch,v_item.product_id,v_item.colorway_id,v_item.size_id,'sale',-v_item.quantity,'order',p_order_id,
       'Online order confirmed '||v_number,auth.uid());
   end loop;
   update public.orders set stock_deducted_at=now() where id=p_order_id;
 end if;

 update public.orders set fulfillment_status=p_next_status,
   status=case when p_next_status='completed' then 'completed' else status end,
   courier=coalesce(nullif(trim(p_courier),''),courier),
   tracking_number=coalesce(nullif(trim(p_tracking_number),''),tracking_number),updated_at=now()
 where id=p_order_id;
 insert into public.order_status_history(order_id,old_status,new_status,note,changed_by)
 values(p_order_id,v_old,p_next_status,nullif(trim(coalesce(p_note,'')),''),auth.uid());
 select user_id into v_user from public.customers where id=v_customer;
 if v_user is not null then
   insert into public.notifications(user_id,title,message,category)
   values(v_user,'Order update · '||v_number,'Your fulfillment status is now '||replace(p_next_status,'_',' ')||'.','order');
 end if;
 insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
 values(private.current_org(),auth.uid(),'online_order_fulfillment_updated','order',p_order_id::text,
   jsonb_build_object('order_number',v_number,'old_fulfillment_status',v_old,'new_fulfillment_status',p_next_status,
   'stock_deducted_at_confirmation',p_next_status='confirmed' and v_stock_deducted is null));
end
$function$;

create or replace function public.staff_mark_cod_paid(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path=''
as $function$
declare v_role text:=private."current_role"();v_branch text:=private.current_branch();v_order record;
begin
 if auth.uid() is null or v_role not in ('ROL-003','ROL-004','ROL-002') then raise exception 'Staff, cashier, or manager access required'; end if;
 select id,order_number,branch_id,total into v_order from public.orders
 where id=p_order_id and org_id=private.current_org() and source='online'
   and payment_method='cod' and payment_status='unpaid'
   and fulfillment_status in ('delivered','completed')
   and (v_role='ROL-002' or branch_id=v_branch)
 for update;
 if not found then raise exception 'Unpaid delivered COD order not found in your permitted branch'; end if;
 update public.orders set payment_status='paid',updated_at=now() where id=p_order_id;
 update public.payments set status='paid',verified_at=now(),updated_at=now()
 where order_id=p_order_id and provider='cod';
 insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
 values(private.current_org(),auth.uid(),'cod_payment_collected','order',p_order_id::text,
   jsonb_build_object('order_number',v_order.order_number,'amount',v_order.total,'collected_by',auth.uid()));
 insert into public.payment_logs(order_id,event_type,provider_event_id,payload,verified)
 values(p_order_id,'cod.payment.collected','cod-paid-'||p_order_id::text,
   jsonb_build_object('source','online','provider','cod','amount',v_order.total),true)
 on conflict(provider_event_id) do nothing;
end
$function$;

revoke all on function public.staff_mark_cod_paid(uuid) from public,anon;
grant execute on function public.staff_mark_cod_paid(uuid) to authenticated;

-- PayMongo failure/expiry releases stock only when confirmation previously deducted it.
create or replace function public.process_paymongo_webhook(
 p_order_id uuid,p_event_type text,p_event_id text,p_payload jsonb
)
returns text
language plpgsql
security definer
set search_path=''
as $function$
declare v_order public.orders%rowtype;v_payment public.payments%rowtype;v_item record;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then raise exception 'Service role required'; end if;
 if p_event_type not in ('checkout_session.payment.paid','payment.paid','checkout_session.payment.expired','payment.failed','payment.expired') then raise exception 'Unsupported PayMongo event'; end if;
 if p_event_id is null or length(p_event_id)=0 then raise exception 'Missing provider event ID'; end if;
 if exists(select 1 from public.payment_logs where provider_event_id=p_event_id and verified=true) then return 'duplicate'; end if;
 select * into v_order from public.orders where id=p_order_id and org_id='ORG-002' for update;
 if not found then raise exception 'Order not found'; end if;
 select * into v_payment from public.payments where order_id=p_order_id order by created_at desc limit 1 for update;
 if not found then raise exception 'Payment record not found'; end if;
 if p_event_type in ('checkout_session.payment.paid','payment.paid') then
   if v_order.payment_status in ('expired','failed','unpaid') then raise exception 'Cannot mark an expired, failed, or COD-unpaid order as paid'; end if;
   update public.orders set payment_status='paid',status=case when status in ('pending','expired') then 'confirmed' else status end,updated_at=now() where id=p_order_id;
   update public.payments set status='paid',verified_at=now(),updated_at=now() where id=v_payment.id;
 else
   if v_order.payment_status<>'paid' and v_order.stock_released_at is null then
     if v_order.stock_deducted_at is not null then
       for v_item in select * from public.order_items where order_id=p_order_id loop
         update public.inventory set quantity=quantity+v_item.quantity,updated_at=now()
         where branch_id=v_order.branch_id and product_id=v_item.product_id and colorway_id=v_item.colorway_id and size_id=v_item.size_id;
         insert into public.inventory_movements(branch_id,product_id,colorway_id,size_id,movement_type,quantity_change,reference_type,reference_id,notes,performed_by)
         values(v_order.branch_id,v_item.product_id,v_item.colorway_id,v_item.size_id,'return',v_item.quantity,'order',p_order_id,'PayMongo payment expired/failed · stock released',null);
       end loop;
     end if;
     update public.orders set payment_status=case when p_event_type='payment.failed' then 'failed' else 'expired' end,
       status='cancelled',fulfillment_status='cancelled',stock_released_at=now(),updated_at=now() where id=p_order_id;
     update public.payments set status=case when p_event_type='payment.failed' then 'failed' else 'expired' end,updated_at=now() where id=v_payment.id;
   end if;
 end if;
 insert into public.payment_logs(payment_id,order_id,event_type,provider_event_id,payload,verified)
 values(v_payment.id,p_order_id,p_event_type,p_event_id,coalesce(p_payload,'{}'::jsonb),true);
 insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
 values(v_order.org_id,null,'paymongo_webhook_processed','order',p_order_id::text,jsonb_build_object('event_id',p_event_id,'event_type',p_event_type));
 return 'processed';
end
$function$;

-- Cashiers may view only COD delivery orders assigned to their own branch so they can record collection.
drop policy if exists cashier_select_branch_cod_orders on public.orders;
create policy cashier_select_branch_cod_orders on public.orders
 for select to authenticated
 using (private."current_role"()='ROL-004' and source='online'
   and payment_method='cod' and branch_id=private.current_branch());
