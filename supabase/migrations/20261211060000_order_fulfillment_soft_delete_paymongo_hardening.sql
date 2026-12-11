-- Separate commercial order state from fulfillment progress and enforce cart soft deletion.
-- Existing product, colorway, branch, and inventory records are not changed.

alter table public.orders
  add column if not exists stock_released_at timestamptz;

-- Keep status for the commercial/order lifecycle only. Shipping/preparation belongs in fulfillment_status.
update public.orders
set fulfillment_status = coalesce(fulfillment_status, status),
    status = case
      when payment_status = 'paid' and status not in ('cancelled','expired') then 'confirmed'
      when payment_status in ('expired','failed') then 'expired'
      else 'pending'
    end
where status in ('preparing','ready_for_shipment','shipped','out_for_delivery','delivered');

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders
  add constraint orders_status_check
  check (status in ('pending','confirmed','completed','cancelled','expired'));

alter table public.orders
  add constraint orders_fulfillment_status_check
  check (fulfillment_status is null or fulfillment_status in
    ('pending','confirmed','preparing','ready_for_shipment','shipped','out_for_delivery','delivered','completed','cancelled'));

create index if not exists orders_org_branch_fulfillment_idx
  on public.orders(org_id, branch_id, fulfillment_status, created_at desc);
create index if not exists orders_payment_status_created_idx
  on public.orders(payment_status, created_at desc);
create index if not exists cart_items_active_cart_created_idx
  on public.cart_items(cart_id, created_at desc);

-- Soft-delete cart lines; preserve the historical row and allow the same variant to be re-added.
alter table public.cart_items add column if not exists deleted_at timestamptz;
alter table public.cart_items add column if not exists is_active boolean not null default true;
update public.cart_items set is_active = false, deleted_at = coalesce(deleted_at, now()) where deleted_at is not null;

drop index if exists public.cart_items_cart_id_product_id_colorway_id_size_id_key;
alter table public.cart_items drop constraint if exists cart_items_cart_id_product_id_colorway_id_size_id_key;
create unique index if not exists cart_items_active_variant_uidx
  on public.cart_items(cart_id, product_id, colorway_id, size_id)
  where is_active = true and deleted_at is null;

create or replace function private.soft_delete_cart_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.cart_items
  set is_active = false, deleted_at = coalesce(deleted_at, now()), updated_at = now()
  where id = old.id;
  return null;
end
$function$;

drop trigger if exists cart_items_soft_delete on public.cart_items;
create trigger cart_items_soft_delete
before delete on public.cart_items
for each row execute function private.soft_delete_cart_item();

create or replace function public.customer_add_to_cart(
  p_product_id text, p_size_id uuid, p_colorway_id uuid, p_quantity integer default 1
) returns uuid
language plpgsql
set search_path = ''
as $function$
declare v_customer uuid; v_cart uuid; v_item uuid;
begin
  if auth.uid() is null or private.current_role() <> 'ROL-006' then raise exception 'Customer sign-in required'; end if;
  if p_quantity < 1 or p_quantity > 20 then raise exception 'Quantity must be between 1 and 20'; end if;
  if not exists(select 1 from public.products where id=p_product_id and org_id=private.current_org() and status='active') then raise exception 'Product is unavailable'; end if;
  if not exists(select 1 from public.product_sizes where id=p_size_id and product_id=p_product_id) then raise exception 'Choose a valid size'; end if;
  if not exists(select 1 from public.product_colorways where id=p_colorway_id and product_id=p_product_id) then raise exception 'Choose a valid colorway'; end if;
  select id into v_customer from public.customers where user_id=auth.uid();
  if v_customer is null then raise exception 'Customer profile was not found'; end if;
  insert into public.carts(customer_id) values(v_customer)
    on conflict(customer_id) do update set updated_at=now() returning id into v_cart;
  insert into public.cart_items(cart_id,product_id,colorway_id,size_id,quantity,is_active,deleted_at)
    values(v_cart,p_product_id,p_colorway_id,p_size_id,p_quantity,true,null)
    on conflict(cart_id,product_id,colorway_id,size_id) where is_active=true and deleted_at is null
    do update set quantity=public.cart_items.quantity+excluded.quantity,updated_at=now()
    returning id into v_item;
  return v_item;
end
$function$;

-- Fulfillment changes must never mutate the commercial order status or payment status.
create or replace function private.staff_update_online_order(
  p_order_id uuid, p_next_status text, p_note text default null,
  p_courier text default null, p_tracking_number text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare v_role text := private.current_role(); v_old text; v_customer uuid; v_number text; v_user uuid; v_branch text;
begin
  if auth.uid() is null or v_role not in ('ROL-003','ROL-002') then raise exception 'Staff or Manager access required'; end if;
  if p_next_status not in ('confirmed','preparing','ready_for_shipment','shipped','out_for_delivery','delivered','completed') then
    raise exception 'Invalid fulfillment status';
  end if;
  if v_role='ROL-003' then v_branch:=private.current_branch(); end if;
  select fulfillment_status,customer_id,order_number into v_old,v_customer,v_number
  from public.orders
  where id=p_order_id and org_id=private.current_org() and source='online'
    and (v_role='ROL-002' or branch_id=v_branch)
    and payment_status='paid'
  for update;
  if not found then raise exception 'Paid online order not found in your permitted branch'; end if;
  if not (
    (coalesce(v_old,'pending')='pending' and p_next_status='confirmed') or
    (v_old='confirmed' and p_next_status='preparing') or
    (v_old='preparing' and p_next_status='ready_for_shipment') or
    (v_old='ready_for_shipment' and p_next_status='shipped') or
    (v_old='shipped' and p_next_status='out_for_delivery') or
    (v_old='out_for_delivery' and p_next_status='delivered') or
    (v_old='delivered' and p_next_status='completed')
  ) then raise exception 'This fulfillment transition is not allowed'; end if;
  update public.orders
  set fulfillment_status=p_next_status,
      courier=coalesce(nullif(trim(p_courier),''),courier),
      tracking_number=coalesce(nullif(trim(p_tracking_number),''),tracking_number),
      updated_at=now()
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
    jsonb_build_object('order_number',v_number,'old_fulfillment_status',v_old,'new_fulfillment_status',p_next_status));
end
$function$;

create or replace function public.staff_update_online_order(
  p_order_id uuid, p_next_status text, p_note text default null,
  p_courier text default null, p_tracking_number text default null
) returns void
language sql
set search_path = ''
as $function$
  select private.staff_update_online_order(p_order_id,p_next_status,p_note,p_courier,p_tracking_number);
$function$;

-- Only the service-role webhook route may invoke this function after HMAC validation.
create or replace function public.process_paymongo_webhook(
  p_order_id uuid, p_event_type text, p_event_id text, p_payload jsonb
) returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare v_order public.orders%rowtype; v_payment public.payments%rowtype; v_item record;
begin
  if coalesce(current_setting('request.jwt.claim.role',true),'') <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if p_event_type not in ('checkout_session.payment.paid','payment.paid','checkout_session.payment.expired','payment.failed','payment.expired') then
    raise exception 'Unsupported PayMongo event';
  end if;
  if p_event_id is null or length(p_event_id)=0 then raise exception 'Missing provider event ID'; end if;
  if exists(select 1 from public.payment_logs where provider_event_id=p_event_id and verified=true) then
    return 'duplicate';
  end if;
  select * into v_order from public.orders where id=p_order_id and org_id='ORG-002' for update;
  if not found then raise exception 'Order not found'; end if;
  select * into v_payment from public.payments where order_id=p_order_id order by created_at desc limit 1 for update;
  if not found then raise exception 'Payment record not found'; end if;

  if p_event_type in ('checkout_session.payment.paid','payment.paid') then
    if v_order.payment_status='expired' or v_order.payment_status='failed' then
      raise exception 'Cannot mark an expired or failed order as paid';
    end if;
    update public.orders set payment_status='paid',
      status=case when status in ('pending','expired') then 'confirmed' else status end,
      updated_at=now() where id=p_order_id;
    update public.payments set status='paid',verified_at=now(),updated_at=now() where id=v_payment.id;
  else
    if v_order.payment_status <> 'paid' and v_order.stock_released_at is null then
      for v_item in select * from public.order_items where order_id=p_order_id loop
        update public.inventory set quantity=quantity+v_item.quantity,updated_at=now()
        where branch_id=v_order.branch_id and product_id=v_item.product_id and colorway_id=v_item.colorway_id and size_id=v_item.size_id;
        insert into public.inventory_movements(branch_id,product_id,colorway_id,size_id,movement_type,quantity_change,reference_type,reference_id,notes,performed_by)
        values(v_order.branch_id,v_item.product_id,v_item.colorway_id,v_item.size_id,'return',v_item.quantity,'order',p_order_id,
          'PayMongo payment expired/failed · stock released',null);
      end loop;
      update public.orders set payment_status=case when p_event_type='payment.failed' then 'failed' else 'expired' end,
        status='cancelled',fulfillment_status='cancelled',stock_released_at=now(),updated_at=now()
      where id=p_order_id;
      update public.payments set status=case when p_event_type='payment.failed' then 'failed' else 'expired' end,updated_at=now()
      where id=v_payment.id;
    end if;
  end if;
  insert into public.payment_logs(payment_id,order_id,event_type,provider_event_id,payload,verified)
  values(v_payment.id,p_order_id,p_event_type,p_event_id,coalesce(p_payload,'{}'::jsonb),true);
  insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
  values(v_order.org_id,null,'paymongo_webhook_processed','order',p_order_id::text,
    jsonb_build_object('event_id',p_event_id,'event_type',p_event_type));
  return 'processed';
end
$function$;
revoke all on function public.process_paymongo_webhook(uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.process_paymongo_webhook(uuid,text,text,jsonb) to service_role;
