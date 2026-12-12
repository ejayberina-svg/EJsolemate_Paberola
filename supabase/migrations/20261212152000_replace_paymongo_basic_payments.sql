-- Replace gateway-dependent checkout with direct Supabase order creation.
-- Existing order/payment/product rows are preserved. New payments keep payment and fulfillment status separate.

create unique index if not exists orders_payment_reference_unique
on public.orders(payment_reference)
where payment_reference is not null;

create or replace function private.customer_place_basic_order(
  p_address_id uuid,
  p_payment_method text,
  p_cart_item_ids uuid[] default null
)
returns table(order_id uuid, order_number text, total numeric, payment_reference text)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_customer record;
  v_addr record;
  v_cart_id uuid;
  v_item record;
  v_subtotal numeric := 0;
  v_shipping numeric := 0;
  v_total numeric := 0;
  v_seq integer;
  v_number text;
  v_ref text;
  v_order uuid;
  v_payment uuid;
  v_branch text;
  v_count integer := 0;
  v_method text := lower(trim(coalesce(p_payment_method,'')));
  v_method_label text;
  v_provider text;
  v_payment_status text;
  v_event_type text;
begin
  if auth.uid() is null or private.current_role() <> 'ROL-006' then
    raise exception 'Customer access required';
  end if;

  if v_method not in ('cod','cash_on_pickup','gcash','bank_transfer') then
    raise exception 'Choose Cash on Delivery, Cash on Pickup, GCash, or Bank Transfer';
  end if;

  v_method_label := case v_method
    when 'cod' then 'Cash on Delivery'
    when 'cash_on_pickup' then 'Cash on Pickup'
    when 'gcash' then 'Manual GCash'
    when 'bank_transfer' then 'Manual Bank Transfer'
  end;
  v_provider := case v_method
    when 'cod' then 'cash_on_delivery'
    when 'cash_on_pickup' then 'cash_on_pickup'
    when 'gcash' then 'gcash_manual'
    when 'bank_transfer' then 'bank_transfer_manual'
  end;
  v_payment_status := case when v_method in ('cod','cash_on_pickup') then 'unpaid' else 'pending_verification' end;
  v_event_type := case v_method
    when 'cod' then 'cash_on_delivery.order.placed'
    when 'cash_on_pickup' then 'cash_on_pickup.order.placed'
    when 'gcash' then 'manual_gcash.payment.pending'
    when 'bank_transfer' then 'manual_bank_transfer.payment.pending'
  end;

  select c.id, p.full_name, p.phone
  into v_customer
  from public.customers c
  join public.profiles p on p.user_id = c.user_id
  where c.user_id = auth.uid();
  if not found then raise exception 'Customer profile not found'; end if;

  select *
  into v_addr
  from public.customer_addresses
  where id = p_address_id and customer_id = v_customer.id;
  if not found then raise exception 'Select a valid contact or delivery address'; end if;

  select id into v_cart_id from public.carts where customer_id = v_customer.id;
  if not found then raise exception 'Your cart is empty'; end if;

  for v_item in
    select ci.id as cart_item_id, ci.product_id, ci.colorway_id, ci.size_id, ci.quantity,
           p.name, p.retail_price, c.color_name, s.size_label
    from public.cart_items ci
    join public.products p on p.id = ci.product_id and p.status = 'active'
    join public.product_colorways c on c.id = ci.colorway_id
    join public.product_sizes s on s.id = ci.size_id
    where ci.cart_id = v_cart_id
      and ci.is_active = true
      and ci.deleted_at is null
      and (p_cart_item_ids is null or ci.id = any(p_cart_item_ids))
  loop
    v_count := v_count + 1;
    v_subtotal := v_subtotal + (v_item.retail_price * v_item.quantity);
  end loop;

  if v_count = 0 then raise exception 'No cart items selected for checkout'; end if;

  select i.branch_id
  into v_branch
  from public.inventory i
  join public.cart_items ci
    on ci.product_id = i.product_id
   and ci.colorway_id = i.colorway_id
   and ci.size_id = i.size_id
  where ci.cart_id = v_cart_id
    and ci.is_active = true
    and ci.deleted_at is null
    and (p_cart_item_ids is null or ci.id = any(p_cart_item_ids))
    and i.quantity >= ci.quantity
  group by i.branch_id
  having count(*) = v_count
  order by case when i.branch_id = 'BRN-004' then 0 else 1 end, i.branch_id
  limit 1;

  if v_branch is null then
    raise exception 'All selected items must be available at one fulfillment branch. Your order was not placed.';
  end if;

  v_shipping := case when v_method='cash_on_pickup' then 0 when v_subtotal >= 5000 then 0 else 85 end;
  v_total := v_subtotal + v_shipping;

  perform pg_advisory_xact_lock(hashtext('ORG-002-online-order-' || to_char(now(), 'YYYYMMDD')));
  select coalesce(max(substring(o.order_number from '^FTW-O-[0-9]{8}-([0-9]+)$')::integer), 0) + 1
  into v_seq
  from public.orders as o
  where o.order_number like 'FTW-O-' || to_char(now(), 'YYYYMMDD') || '-%';
  v_number := 'FTW-O-' || to_char(now(), 'YYYYMMDD') || '-' || lpad(v_seq::text, 4, '0');

  loop
    v_ref := 'EJ-' || to_char(clock_timestamp(), 'YYYYMMDD') || '-' ||
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    exit when not exists(select 1 from public.orders o where o.payment_reference = v_ref);
  end loop;

  insert into public.orders(
    order_number, org_id, customer_id, branch_id, source, status, fulfillment_status,
    subtotal, discount, total, payment_method, payment_status, payment_reference,
    delivery_address, customer_name, customer_phone, created_by
  )
  values(
    v_number, private.current_org(), v_customer.id, v_branch, 'online', 'pending', 'pending',
    v_subtotal, 0, v_total, v_method_label, v_payment_status, v_ref,
    jsonb_build_object(
      'recipient_name', v_addr.recipient_name,
      'phone', v_addr.phone,
      'address_line', v_addr.address_line,
      'barangay', v_addr.barangay,
      'city', v_addr.city,
      'province', v_addr.province,
      'postal_code', v_addr.postal_code
    ),
    v_addr.recipient_name, v_addr.phone, auth.uid()
  )
  returning id into v_order;

  for v_item in
    select ci.id as cart_item_id, ci.product_id, ci.colorway_id, ci.size_id, ci.quantity,
           p.name, p.retail_price, c.color_name, s.size_label
    from public.cart_items ci
    join public.products p on p.id = ci.product_id and p.status = 'active'
    join public.product_colorways c on c.id = ci.colorway_id
    join public.product_sizes s on s.id = ci.size_id
    where ci.cart_id = v_cart_id
      and ci.is_active = true
      and ci.deleted_at is null
      and (p_cart_item_ids is null or ci.id = any(p_cart_item_ids))
  loop
    insert into public.order_items(
      order_id, product_id, colorway_id, size_id, product_name, color_name, size_label,
      unit_price, quantity, line_total
    )
    values(
      v_order, v_item.product_id, v_item.colorway_id, v_item.size_id, v_item.name,
      v_item.color_name, v_item.size_label, v_item.retail_price, v_item.quantity,
      v_item.retail_price * v_item.quantity
    );
  end loop;

  delete from public.cart_items
  where cart_id = v_cart_id
    and (p_cart_item_ids is null or id = any(p_cart_item_ids));

  insert into public.order_status_history(order_id, old_status, new_status, note, changed_by)
  values(
    v_order, null, 'pending',
    v_method_label || ' order placed · Reference ' || v_ref,
    auth.uid()
  );

  insert into public.payments(
    order_id, provider, wallet_provider, provider_reference, amount, currency, status
  )
  values(
    v_order,
    v_provider,
    case when v_method='gcash' then 'GCash' else null end,
    v_ref,
    v_total,
    'PHP',
    v_payment_status
  )
  returning id into v_payment;

  insert into public.payment_logs(
    payment_id, order_id, event_type, provider_event_id, payload, verified
  )
  values(
    v_payment,
    v_order,
    v_event_type,
    v_ref,
    jsonb_build_object(
      'source','online',
      'method',v_method,
      'provider',v_provider,
      'reference_code',v_ref,
      'amount',v_total
    ),
    false
  );

  insert into public.audit_logs(org_id, actor_id, action, entity_type, entity_id, details)
  values(
    private.current_org(),
    auth.uid(),
    'online_order_placed',
    'order',
    v_order::text,
    jsonb_build_object(
      'order_number',v_number,
      'total',v_total,
      'payment_method',v_method,
      'reference_code',v_ref
    )
  );

  return query select v_order, v_number, v_total, v_ref;
end
$function$;

create or replace function public.customer_place_basic_order(
  p_address_id uuid,
  p_payment_method text,
  p_cart_item_ids uuid[] default null
)
returns table(order_id uuid, order_number text, total numeric, payment_reference text)
language sql
set search_path to ''
as $function$
  select * from private.customer_place_basic_order(p_address_id,p_payment_method,p_cart_item_ids);
$function$;

revoke all on function public.customer_place_basic_order(uuid,text,uuid[]) from public;
grant execute on function public.customer_place_basic_order(uuid,text,uuid[]) to authenticated, service_role;

create or replace function private.staff_verify_manual_payment(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := private.current_role();
  v_branch text := private.current_branch();
  v_order record;
  v_payment record;
begin
  if auth.uid() is null or v_role not in ('ROL-002','ROL-003') then
    raise exception 'Manager or staff access required';
  end if;

  select id,order_number,branch_id,total,payment_method,payment_reference
  into v_order
  from public.orders
  where id=p_order_id
    and org_id=private.current_org()
    and source='online'
    and payment_status='pending_verification'
    and lower(coalesce(payment_method,'')) in ('manual gcash','manual bank transfer')
    and (v_role='ROL-002' or branch_id=v_branch)
  for update;
  if not found then raise exception 'Pending manual payment was not found in your permitted scope'; end if;

  select id,provider
  into v_payment
  from public.payments
  where order_id=p_order_id
    and status='pending_verification'
    and provider in ('gcash_manual','bank_transfer_manual')
  order by created_at desc
  limit 1
  for update;
  if not found then raise exception 'Matching pending payment record was not found'; end if;

  update public.orders
  set payment_status='paid',updated_at=now()
  where id=p_order_id;

  update public.payments
  set status='paid',verified_at=now(),updated_at=now()
  where id=v_payment.id;

  insert into public.payment_logs(payment_id,order_id,event_type,provider_event_id,payload,verified)
  values(
    v_payment.id,
    p_order_id,
    'manual_payment.verified',
    'manual-verified-'||p_order_id::text,
    jsonb_build_object(
      'provider',v_payment.provider,
      'reference_code',v_order.payment_reference,
      'amount',v_order.total,
      'verified_by',auth.uid()
    ),
    true
  )
  on conflict(provider_event_id) do nothing;

  insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
  values(
    private.current_org(),
    auth.uid(),
    'manual_payment_verified',
    'order',
    p_order_id::text,
    jsonb_build_object(
      'order_number',v_order.order_number,
      'payment_method',v_order.payment_method,
      'reference_code',v_order.payment_reference,
      'amount',v_order.total
    )
  );
end
$function$;

create or replace function public.staff_verify_manual_payment(p_order_id uuid)
returns void
language sql
set search_path to ''
as $function$
  select private.staff_verify_manual_payment(p_order_id);
$function$;

revoke all on function public.staff_verify_manual_payment(uuid) from public;
grant execute on function public.staff_verify_manual_payment(uuid) to authenticated, service_role;

create or replace function private.staff_mark_cash_paid(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text:=private.current_role();
  v_branch text:=private.current_branch();
  v_order record;
  v_payment record;
  v_method text;
begin
  if auth.uid() is null or v_role not in ('ROL-003','ROL-004','ROL-002') then
    raise exception 'Staff, cashier, or manager access required';
  end if;

  select id,order_number,branch_id,total,payment_method,payment_reference,fulfillment_status
  into v_order
  from public.orders
  where id=p_order_id
    and org_id=private.current_org()
    and source='online'
    and payment_status='unpaid'
    and lower(coalesce(payment_method,'')) in ('cod','cash on delivery','cash on pickup')
    and (v_role='ROL-002' or branch_id=v_branch)
    and (
      (lower(coalesce(payment_method,'')) in ('cod','cash on delivery') and fulfillment_status in ('delivered','completed'))
      or
      (lower(coalesce(payment_method,''))='cash on pickup' and fulfillment_status in ('ready_for_shipment','delivered','completed'))
    )
  for update;
  if not found then raise exception 'Eligible unpaid cash order was not found in your permitted branch'; end if;

  v_method:=lower(coalesce(v_order.payment_method,''));

  select id,provider
  into v_payment
  from public.payments
  where order_id=p_order_id
  order by created_at desc
  limit 1
  for update;
  if not found then raise exception 'Payment record not found'; end if;

  update public.orders set payment_status='paid',updated_at=now() where id=p_order_id;
  update public.payments set status='paid',verified_at=now(),updated_at=now() where id=v_payment.id;

  insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
  values(
    private.current_org(),
    auth.uid(),
    'cash_payment_collected',
    'order',
    p_order_id::text,
    jsonb_build_object(
      'order_number',v_order.order_number,
      'amount',v_order.total,
      'payment_method',v_order.payment_method,
      'reference_code',v_order.payment_reference,
      'collected_by',auth.uid()
    )
  );

  insert into public.payment_logs(payment_id,order_id,event_type,provider_event_id,payload,verified)
  values(
    v_payment.id,
    p_order_id,
    case when v_method='cash on pickup' then 'cash_on_pickup.payment.collected' else 'cash_on_delivery.payment.collected' end,
    'cash-paid-'||p_order_id::text,
    jsonb_build_object(
      'source','online',
      'provider',v_payment.provider,
      'reference_code',v_order.payment_reference,
      'amount',v_order.total
    ),
    true
  )
  on conflict(provider_event_id) do nothing;
end
$function$;

create or replace function public.staff_mark_cash_paid(p_order_id uuid)
returns void
language sql
set search_path to ''
as $function$
  select private.staff_mark_cash_paid(p_order_id);
$function$;

revoke all on function public.staff_mark_cash_paid(uuid) from public;
grant execute on function public.staff_mark_cash_paid(uuid) to authenticated, service_role;

create or replace function private.staff_update_online_order(
  p_order_id uuid,
  p_next_status text,
  p_note text default null,
  p_courier text default null,
  p_tracking_number text default null
)
returns void
language plpgsql
security definer
set search_path to ''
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
   and (
     payment_status='paid'
     or (
       lower(coalesce(payment_method,'')) in ('cod','cash on delivery','cash on pickup')
       and payment_status='unpaid'
     )
   )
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
   values(
     v_user,
     'Order update · '||v_number,
     'Your fulfillment status is now '||replace(p_next_status,'_',' ')||'.'||
       coalesce((select ' Courier: '||courier from public.orders where id=p_order_id and nullif(trim(courier),'') is not null),'')||
       coalesce((select ' Tracking number: '||tracking_number from public.orders where id=p_order_id and nullif(trim(tracking_number),'') is not null),''),
     'order'
   );
 end if;
 insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
 values(private.current_org(),auth.uid(),'online_order_fulfillment_updated','order',p_order_id::text,
   jsonb_build_object('order_number',v_number,'old_fulfillment_status',v_old,'new_fulfillment_status',p_next_status,
   'stock_deducted_at_confirmation',p_next_status='confirmed' and v_stock_deducted is null));
end
$function$;
