-- Direct Supabase payment + reservation flow aligned to the PABEROLA schema.
-- Additive compatibility migration: existing records and legacy columns remain intact.

alter table public.inventory
  add column if not exists reserved_qty integer not null default 0;

alter table public.inventory
  drop constraint if exists inventory_reserved_qty_check;
alter table public.inventory
  add constraint inventory_reserved_qty_check
  check (reserved_qty >= 0 and reserved_qty <= quantity);

alter table public.cart_items
  add column if not exists status text;

update public.cart_items
set status = case
  when coalesce(is_active,true) = false or deleted_at is not null then 'Inactive'
  else 'Active'
end
where status is null;

alter table public.cart_items
  alter column status set default 'Active',
  alter column status set not null;

alter table public.cart_items
  drop constraint if exists cart_items_status_check;
alter table public.cart_items
  add constraint cart_items_status_check
  check (status in ('Active','Inactive'));

alter table public.orders
  add column if not exists channel text,
  add column if not exists ewallet_provider text,
  add column if not exists delivery_method text;

update public.orders
set channel = case when source='pos' then 'POS' else 'Online' end
where channel is null;

update public.orders
set delivery_method = case
  when source='pos' then 'In-store'
  when lower(coalesce(payment_method,'')) like '%pickup%' then 'Pickup'
  else 'Delivery'
end
where delivery_method is null;

alter table public.orders
  alter column channel set not null;

alter table public.orders
  drop constraint if exists orders_channel_check;
alter table public.orders
  add constraint orders_channel_check
  check (channel in ('Online','POS'));

alter table public.orders
  drop constraint if exists orders_ewallet_provider_check;
alter table public.orders
  add constraint orders_ewallet_provider_check
  check (ewallet_provider is null or ewallet_provider in ('GCash','Maya','QR Ph'));

alter table public.orders
  drop constraint if exists orders_delivery_method_check;
alter table public.orders
  add constraint orders_delivery_method_check
  check (delivery_method is null or delivery_method in ('Delivery','Pickup','In-store'));

alter table public.orders
  drop constraint if exists orders_status_check;
alter table public.orders
  add constraint orders_status_check
  check (status in (
    'pending','confirmed','completed','cancelled','expired',
    'Pending','Confirmed','Completed','Cancelled'
  ));

alter table public.orders
  drop constraint if exists orders_fulfillment_status_check;
alter table public.orders
  add constraint orders_fulfillment_status_check
  check (
    fulfillment_status is null or fulfillment_status in (
      'pending','confirmed','preparing','ready_for_shipment','shipped','out_for_delivery','delivered','completed','cancelled',
      'Placed','Confirmed','Packed','Delivered','Cancelled'
    )
  );

alter table public.orders
  drop constraint if exists orders_payment_status_check;
alter table public.orders
  add constraint orders_payment_status_check
  check (payment_status in (
    'pending','pending_verification','unpaid','paid','failed','expired','refunded','partially_refunded','cancelled'
  ));

alter table public.payments
  drop constraint if exists payments_status_check;
alter table public.payments
  add constraint payments_status_check
  check (status in (
    'pending','pending_verification','unpaid','paid','failed','expired','refunded','partially_refunded','cancelled'
  ));

alter table public.payment_logs
  add column if not exists status text,
  add column if not exists payment_reference text;

alter table public.payment_logs
  drop constraint if exists payment_logs_status_check;
alter table public.payment_logs
  add constraint payment_logs_status_check
  check (status is null or status in ('Pending','Completed','Cancelled'));

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations(org_id),
  branch_id text not null references public.branches(branch_id),
  product_id text not null references public.products(id),
  colorway_id uuid references public.product_colorways(id),
  size_id uuid not null references public.product_sizes(id),
  order_id uuid references public.orders(id),
  movement_type text not null check (movement_type in ('RESERVE','OUT','RELEASE')),
  quantity_delta integer not null check (quantity_delta <> 0),
  notes text,
  performed_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_order_idx
  on public.stock_movements(order_id,created_at desc);
create index if not exists stock_movements_branch_created_idx
  on public.stock_movements(branch_id,created_at desc);

alter table public.stock_movements enable row level security;

revoke insert,update,delete on public.stock_movements from anon,authenticated;
grant select on public.stock_movements to authenticated;
grant all on public.stock_movements to service_role;

drop policy if exists stock_movements_staff_select on public.stock_movements;
create policy stock_movements_staff_select
on public.stock_movements
for select
to authenticated
using (
  org_id = private.current_org()
  and (
    private."current_role"() = 'ROL-002'
    or (
      private."current_role"() in ('ROL-003','ROL-004')
      and branch_id = private.current_branch()
    )
  )
);

create or replace function private.customer_checkout_order(
  p_address_id uuid,
  p_payment_mode text,
  p_ewallet_provider text default null,
  p_pickup_branch_id text default null,
  p_cart_item_ids uuid[] default null
)
returns table(
  order_id uuid,
  order_number text,
  total numeric,
  shipping_fee numeric,
  payment_reference text,
  branch_id text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_customer record;
  v_addr record;
  v_cart_id uuid;
  v_item record;
  v_inventory record;
  v_branch record;
  v_subtotal numeric := 0;
  v_shipping numeric := 0;
  v_total numeric := 0;
  v_count integer := 0;
  v_seq integer;
  v_number text;
  v_order uuid := gen_random_uuid();
  v_ref text;
  v_mode text := lower(trim(coalesce(p_payment_mode,'')));
  v_provider text := nullif(trim(coalesce(p_ewallet_provider,'')),'');
  v_payment_id uuid;
  v_payment_provider text;
  v_payment_method text;
  v_delivery_method text;
  v_event_type text;
begin
  if auth.uid() is null or private.current_role() <> 'ROL-006' then
    raise exception 'Customer access required';
  end if;

  if v_mode not in ('cod','cash_on_pickup','e_wallet') then
    raise exception 'Choose Cash on Delivery, Cash on Pickup, or E-wallet';
  end if;

  if v_mode='e_wallet' and v_provider not in ('GCash','Maya','QR Ph') then
    raise exception 'Choose GCash, Maya, or QR Ph';
  end if;
  if v_mode<>'e_wallet' then v_provider := null; end if;

  select c.id,p.full_name,p.phone
  into v_customer
  from public.customers c
  join public.profiles p on p.user_id=c.user_id
  where c.user_id=auth.uid();
  if not found then raise exception 'Customer profile not found'; end if;

  if v_mode<>'cash_on_pickup' then
    if p_address_id is null then raise exception 'Select a delivery address'; end if;
    select *
    into v_addr
    from public.customer_addresses
    where id=p_address_id and customer_id=v_customer.id;
    if not found then raise exception 'Select a valid delivery address'; end if;
  end if;

  select id into v_cart_id
  from public.carts
  where customer_id=v_customer.id;
  if not found then raise exception 'Your cart is empty'; end if;

  for v_item in
    select ci.id,ci.product_id,ci.colorway_id,ci.size_id,ci.quantity,
           p.name,p.retail_price,c.color_name,s.size_label
    from public.cart_items ci
    join public.products p on p.id=ci.product_id and p.status='active'
    join public.product_colorways c on c.id=ci.colorway_id
    join public.product_sizes s on s.id=ci.size_id
    where ci.cart_id=v_cart_id
      and ci.status='Active'
      and ci.is_active=true
      and ci.deleted_at is null
      and (p_cart_item_ids is null or ci.id=any(p_cart_item_ids))
  loop
    v_count := v_count + 1;
    v_subtotal := v_subtotal + (v_item.retail_price*v_item.quantity);
  end loop;

  if v_count=0 then raise exception 'No active cart items selected for checkout'; end if;

  if v_mode='cash_on_pickup' then
    select b.branch_id,b.branch_name
    into v_branch
    from public.branches b
    where b.branch_id=p_pickup_branch_id
      and b.org_id=private.current_org()
      and b.status='active';
    if not found then raise exception 'Select a valid pickup branch'; end if;
  else
    select b.branch_id,b.branch_name
    into v_branch
    from public.branches b
    join public.inventory i on i.branch_id=b.branch_id
    join public.cart_items ci
      on ci.product_id=i.product_id
     and ci.colorway_id is not distinct from i.colorway_id
     and ci.size_id=i.size_id
    where b.org_id=private.current_org()
      and b.status='active'
      and ci.cart_id=v_cart_id
      and ci.status='Active'
      and ci.is_active=true
      and ci.deleted_at is null
      and (p_cart_item_ids is null or ci.id=any(p_cart_item_ids))
      and (i.quantity-i.reserved_qty)>=ci.quantity
    group by b.branch_id,b.branch_name
    having count(distinct ci.id)=v_count
    order by case when b.branch_id='BRN-004' then 0 else 1 end,b.branch_id
    limit 1;
    if not found then
      raise exception 'All selected items must be available at one fulfillment branch';
    end if;
  end if;

  for v_item in
    select ci.id,ci.product_id,ci.colorway_id,ci.size_id,ci.quantity,
           p.name,p.retail_price,c.color_name,s.size_label
    from public.cart_items ci
    join public.products p on p.id=ci.product_id and p.status='active'
    join public.product_colorways c on c.id=ci.colorway_id
    join public.product_sizes s on s.id=ci.size_id
    where ci.cart_id=v_cart_id
      and ci.status='Active'
      and ci.is_active=true
      and ci.deleted_at is null
      and (p_cart_item_ids is null or ci.id=any(p_cart_item_ids))
  loop
    select i.id,i.quantity,i.reserved_qty
    into v_inventory
    from public.inventory i
    where i.branch_id=v_branch.branch_id
      and i.product_id=v_item.product_id
      and i.colorway_id is not distinct from v_item.colorway_id
      and i.size_id=v_item.size_id
    for update;

    if not found or (v_inventory.quantity-v_inventory.reserved_qty)<v_item.quantity then
      raise exception 'Insufficient available stock for % (% · %)',v_item.name,v_item.color_name,v_item.size_label;
    end if;
  end loop;

  v_shipping := case
    when v_mode='cash_on_pickup' then 0
    when v_subtotal>=1500 then 0
    else 120
  end;
  v_total := v_subtotal+v_shipping;

  perform pg_advisory_xact_lock(hashtext('ORG-002-online-order-'||to_char(now(),'YYYYMMDD')));
  select coalesce(max(substring(o.order_number from '^FTW-O-[0-9]{8}-([0-9]+)$')::integer),0)+1
  into v_seq
  from public.orders o
  where o.order_number like 'FTW-O-'||to_char(now(),'YYYYMMDD')||'-%';
  v_number := 'FTW-O-'||to_char(now(),'YYYYMMDD')||'-'||lpad(v_seq::text,4,'0');

  v_ref := case
    when v_mode='cod' then 'COD-'||v_order::text
    when v_mode='cash_on_pickup' then 'PICKUP-'||v_order::text
    when v_provider='GCash' then 'GCASH-'||v_order::text
    when v_provider='Maya' then 'MAYA-'||v_order::text
    else 'QR PH-'||v_order::text
  end;

  v_payment_method := case when v_mode='e_wallet' then 'E-wallet' else 'Cash' end;
  v_delivery_method := case when v_mode='cash_on_pickup' then 'Pickup' else 'Delivery' end;
  v_payment_provider := case
    when v_mode<>'e_wallet' then 'cash'
    when v_provider='GCash' then 'gcash'
    when v_provider='Maya' then 'maya'
    else 'qrph'
  end;
  v_event_type := case
    when v_mode='cod' then 'online.cod.pending'
    when v_mode='cash_on_pickup' then 'online.pickup.pending'
    else 'online.ewallet.pending'
  end;

  insert into public.orders(
    id,order_number,org_id,customer_id,branch_id,source,channel,status,fulfillment_status,
    subtotal,discount,total,payment_method,payment_status,payment_reference,ewallet_provider,
    delivery_method,delivery_address,customer_name,customer_phone,created_by
  )
  values(
    v_order,v_number,private.current_org(),v_customer.id,v_branch.branch_id,'online','Online','Pending','Placed',
    v_subtotal,0,v_total,v_payment_method,'pending',v_ref,v_provider,
    v_delivery_method,
    case when v_delivery_method='Pickup'
      then jsonb_build_object('pickup_branch_id',v_branch.branch_id,'pickup_branch_name',v_branch.branch_name)
      else jsonb_build_object(
        'recipient_name',v_addr.recipient_name,
        'phone',v_addr.phone,
        'address_line',v_addr.address_line,
        'barangay',v_addr.barangay,
        'city',v_addr.city,
        'province',v_addr.province,
        'postal_code',v_addr.postal_code
      )
    end,
    case when v_delivery_method='Pickup' then v_customer.full_name else v_addr.recipient_name end,
    case when v_delivery_method='Pickup' then v_customer.phone else v_addr.phone end,
    auth.uid()
  );

  for v_item in
    select ci.id,ci.product_id,ci.colorway_id,ci.size_id,ci.quantity,
           p.name,p.retail_price,c.color_name,s.size_label
    from public.cart_items ci
    join public.products p on p.id=ci.product_id and p.status='active'
    join public.product_colorways c on c.id=ci.colorway_id
    join public.product_sizes s on s.id=ci.size_id
    where ci.cart_id=v_cart_id
      and ci.status='Active'
      and ci.is_active=true
      and ci.deleted_at is null
      and (p_cart_item_ids is null or ci.id=any(p_cart_item_ids))
  loop
    insert into public.order_items(
      order_id,product_id,colorway_id,size_id,product_name,color_name,size_label,unit_price,quantity,line_total
    )
    values(
      v_order,v_item.product_id,v_item.colorway_id,v_item.size_id,v_item.name,v_item.color_name,v_item.size_label,
      v_item.retail_price,v_item.quantity,v_item.retail_price*v_item.quantity
    );

    update public.inventory
    set reserved_qty=reserved_qty+v_item.quantity,updated_at=now()
    where branch_id=v_branch.branch_id
      and product_id=v_item.product_id
      and colorway_id is not distinct from v_item.colorway_id
      and size_id=v_item.size_id;

    insert into public.stock_movements(
      org_id,branch_id,product_id,colorway_id,size_id,order_id,movement_type,quantity_delta,notes,performed_by
    )
    values(
      private.current_org(),v_branch.branch_id,v_item.product_id,v_item.colorway_id,v_item.size_id,v_order,
      'RESERVE',-v_item.quantity,'Online order reservation '||v_number,auth.uid()
    );
  end loop;

  insert into public.order_status_history(order_id,old_status,new_status,note,changed_by)
  values(v_order,null,'Placed','Online order placed · Reference '||v_ref,auth.uid());

  insert into public.payments(
    order_id,provider,wallet_provider,provider_reference,amount,currency,status
  )
  values(v_order,v_payment_provider,v_provider,v_ref,v_total,'PHP','pending')
  returning id into v_payment_id;

  insert into public.payment_logs(
    payment_id,order_id,event_type,provider_event_id,payload,verified,status,payment_reference
  )
  values(
    v_payment_id,v_order,v_event_type,v_ref,
    jsonb_build_object(
      'channel','Online','payment_method',v_payment_method,'ewallet_provider',v_provider,
      'delivery_method',v_delivery_method,'shipping_fee',v_shipping,'amount',v_total
    ),
    false,'Pending',v_ref
  );

  update public.cart_items
  set status='Inactive',is_active=false,updated_at=now()
  where cart_id=v_cart_id
    and status='Active'
    and (p_cart_item_ids is null or id=any(p_cart_item_ids));

  insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
  values(
    private.current_org(),auth.uid(),'online_order_placed','order',v_order::text,
    jsonb_build_object(
      'order_number',v_number,'branch_id',v_branch.branch_id,'total',v_total,
      'shipping_fee',v_shipping,'payment_reference',v_ref
    )
  );

  return query select v_order,v_number,v_total,v_shipping,v_ref,v_branch.branch_id;
end
$function$;

create or replace function public.customer_checkout_order(
  p_address_id uuid,
  p_payment_mode text,
  p_ewallet_provider text default null,
  p_pickup_branch_id text default null,
  p_cart_item_ids uuid[] default null
)
returns table(
  order_id uuid,
  order_number text,
  total numeric,
  shipping_fee numeric,
  payment_reference text,
  branch_id text
)
language sql
security invoker
set search_path = ''
as $function$
  select * from private.customer_checkout_order(
    p_address_id,p_payment_mode,p_ewallet_provider,p_pickup_branch_id,p_cart_item_ids
  );
$function$;

create or replace function private.staff_fulfill_online_order(
  p_order_id uuid,
  p_next_stage text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text := private."current_role"();
  v_branch text := private.current_branch();
  v_order public.orders%rowtype;
  v_current text;
  v_next text := trim(coalesce(p_next_stage,''));
  v_item record;
  v_inventory record;
  v_payment_id uuid;
  v_user uuid;
begin
  if auth.uid() is null or v_role not in ('ROL-002','ROL-003') then
    raise exception 'Staff or Manager access required';
  end if;
  if v_next not in ('Confirmed','Packed','Delivered') then
    raise exception 'Next fulfillment stage must be Confirmed, Packed, or Delivered';
  end if;

  select *
  into v_order
  from public.orders
  where id=p_order_id
    and org_id=private.current_org()
    and source='online'
    and lower(status) not in ('completed','cancelled')
    and (v_role='ROL-002' or branch_id=v_branch)
  for update;
  if not found then raise exception 'Pending online order not found in your permitted scope'; end if;

  v_current := case lower(coalesce(v_order.fulfillment_status,''))
    when 'placed' then 'Placed'
    when 'pending' then 'Placed'
    when 'confirmed' then 'Confirmed'
    when 'packed' then 'Packed'
    when 'preparing' then 'Packed'
    when 'ready_for_shipment' then 'Packed'
    when 'shipped' then 'Packed'
    when 'out_for_delivery' then 'Packed'
    when 'delivered' then 'Delivered'
    when 'completed' then 'Delivered'
    else 'Placed'
  end;

  if not (
    (v_current='Placed' and v_next='Confirmed')
    or (v_current='Confirmed' and v_next='Packed')
    or (v_current='Packed' and v_next='Delivered')
  ) then
    raise exception 'This fulfillment transition is not allowed';
  end if;

  if v_next='Delivered' and v_order.stock_deducted_at is null then
    for v_item in
      select product_id,colorway_id,size_id,quantity,product_name,size_label
      from public.order_items
      where order_id=p_order_id
    loop
      select id,quantity,reserved_qty
      into v_inventory
      from public.inventory
      where branch_id=v_order.branch_id
        and product_id=v_item.product_id
        and colorway_id is not distinct from v_item.colorway_id
        and size_id=v_item.size_id
      for update;

      if not found then
        raise exception 'Inventory row missing for % (%)',v_item.product_name,v_item.size_label;
      end if;

      if v_inventory.reserved_qty>=v_item.quantity then
        if v_inventory.quantity<v_item.quantity then
          raise exception 'Insufficient on-hand stock for % (%)',v_item.product_name,v_item.size_label;
        end if;
        update public.inventory
        set reserved_qty=reserved_qty-v_item.quantity,
            quantity=quantity-v_item.quantity,
            updated_at=now()
        where id=v_inventory.id;
      else
        if (v_inventory.quantity-v_inventory.reserved_qty)<v_item.quantity then
          raise exception 'Insufficient unreserved stock for legacy order item % (%)',v_item.product_name,v_item.size_label;
        end if;
        update public.inventory
        set quantity=quantity-v_item.quantity,updated_at=now()
        where id=v_inventory.id;
      end if;

      insert into public.stock_movements(
        org_id,branch_id,product_id,colorway_id,size_id,order_id,movement_type,quantity_delta,notes,performed_by
      )
      values(
        v_order.org_id,v_order.branch_id,v_item.product_id,v_item.colorway_id,v_item.size_id,p_order_id,
        'OUT',-v_item.quantity,'Online order delivered '||v_order.order_number,auth.uid()
      );
    end loop;

    update public.orders
    set stock_deducted_at=now()
    where id=p_order_id;
  end if;

  update public.orders
  set fulfillment_status=v_next,
      status=case when v_next='Delivered' then 'Completed' else 'Pending' end,
      payment_status=case when v_next='Delivered' then 'paid' else payment_status end,
      updated_at=now()
  where id=p_order_id;

  insert into public.order_status_history(order_id,old_status,new_status,note,changed_by)
  values(p_order_id,v_current,v_next,'Online fulfillment updated',auth.uid());

  if v_next='Delivered' then
    select id into v_payment_id
    from public.payments
    where order_id=p_order_id
    order by created_at desc
    limit 1;

    if v_payment_id is not null then
      update public.payments
      set status='paid',verified_at=now(),updated_at=now()
      where id=v_payment_id;
    end if;

    insert into public.payment_logs(
      payment_id,order_id,event_type,provider_event_id,payload,verified,status,payment_reference
    )
    values(
      v_payment_id,p_order_id,'online.payment.completed','COMPLETE-'||p_order_id::text,
      jsonb_build_object(
        'channel','Online','payment_method',v_order.payment_method,
        'ewallet_provider',v_order.ewallet_provider,'amount',v_order.total
      ),
      true,'Completed',v_order.payment_reference
    )
    on conflict(provider_event_id) do nothing;
  end if;

  select user_id into v_user from public.customers where id=v_order.customer_id;
  if v_user is not null then
    insert into public.notifications(user_id,title,message,category)
    values(
      v_user,'Order update · '||v_order.order_number,
      'Your order is now '||v_next||'.','order'
    );
  end if;

  insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
  values(
    v_order.org_id,auth.uid(),'online_order_fulfillment_updated','order',p_order_id::text,
    jsonb_build_object('old_stage',v_current,'new_stage',v_next)
  );
end
$function$;

create or replace function public.staff_fulfill_online_order(
  p_order_id uuid,
  p_next_stage text
)
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.staff_fulfill_online_order(p_order_id,p_next_stage);
$function$;

create or replace function private.staff_cancel_online_order(
  p_order_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text := private."current_role"();
  v_branch text := private.current_branch();
  v_order public.orders%rowtype;
  v_item record;
  v_inventory record;
  v_payment_id uuid;
begin
  if auth.uid() is null or v_role not in ('ROL-002','ROL-003') then
    raise exception 'Staff or Manager access required';
  end if;

  select *
  into v_order
  from public.orders
  where id=p_order_id
    and org_id=private.current_org()
    and source='online'
    and lower(status)<>'cancelled'
    and (v_role='ROL-002' or branch_id=v_branch)
  for update;
  if not found then raise exception 'Online order not found in your permitted scope'; end if;

  for v_item in
    select product_id,colorway_id,size_id,quantity,product_name,size_label
    from public.order_items
    where order_id=p_order_id
  loop
    select id,quantity,reserved_qty
    into v_inventory
    from public.inventory
    where branch_id=v_order.branch_id
      and product_id=v_item.product_id
      and colorway_id is not distinct from v_item.colorway_id
      and size_id=v_item.size_id
    for update;

    if not found then
      raise exception 'Inventory row missing for % (%)',v_item.product_name,v_item.size_label;
    end if;

    if v_order.stock_deducted_at is not null then
      update public.inventory
      set quantity=quantity+v_item.quantity,updated_at=now()
      where id=v_inventory.id;

      insert into public.stock_movements(
        org_id,branch_id,product_id,colorway_id,size_id,order_id,movement_type,quantity_delta,notes,performed_by
      )
      values(
        v_order.org_id,v_order.branch_id,v_item.product_id,v_item.colorway_id,v_item.size_id,p_order_id,
        'RELEASE',v_item.quantity,'Cancelled order stock restored '||v_order.order_number,auth.uid()
      );
    elsif v_inventory.reserved_qty>=v_item.quantity then
      update public.inventory
      set reserved_qty=reserved_qty-v_item.quantity,updated_at=now()
      where id=v_inventory.id;

      insert into public.stock_movements(
        org_id,branch_id,product_id,colorway_id,size_id,order_id,movement_type,quantity_delta,notes,performed_by
      )
      values(
        v_order.org_id,v_order.branch_id,v_item.product_id,v_item.colorway_id,v_item.size_id,p_order_id,
        'RELEASE',v_item.quantity,'Cancelled order reservation released '||v_order.order_number,auth.uid()
      );
    end if;
  end loop;

  update public.orders
  set status='Cancelled',fulfillment_status='Cancelled',payment_status='cancelled',
      stock_released_at=now(),updated_at=now()
  where id=p_order_id;

  update public.payments
  set status='cancelled',updated_at=now()
  where order_id=p_order_id and status<>'paid';

  select id into v_payment_id
  from public.payments
  where order_id=p_order_id
  order by created_at desc
  limit 1;

  insert into public.order_status_history(order_id,old_status,new_status,note,changed_by)
  values(p_order_id,v_order.fulfillment_status,'Cancelled','Online order cancelled',auth.uid());

  insert into public.payment_logs(
    payment_id,order_id,event_type,provider_event_id,payload,verified,status,payment_reference
  )
  values(
    v_payment_id,p_order_id,'online.order.cancelled','CANCEL-'||p_order_id::text,
    jsonb_build_object('channel','Online','amount',v_order.total),true,'Cancelled',v_order.payment_reference
  )
  on conflict(provider_event_id) do nothing;

  insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
  values(v_order.org_id,auth.uid(),'online_order_cancelled','order',p_order_id::text,
    jsonb_build_object('order_number',v_order.order_number));
end
$function$;

create or replace function public.staff_cancel_online_order(
  p_order_id uuid
)
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.staff_cancel_online_order(p_order_id);
$function$;

create or replace function private.pos_complete_sale_direct(
  p_items jsonb,
  p_payment_method text,
  p_amount_received numeric default null,
  p_ewallet_provider text default null,
  p_customer_name text default null,
  p_customer_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_branch text := private.current_branch();
  v_method text := lower(trim(coalesce(p_payment_method,'')));
  v_provider text := nullif(trim(coalesce(p_ewallet_provider,'')),'');
  v_item record;
  v_inventory record;
  v_subtotal numeric := 0;
  v_order uuid := gen_random_uuid();
  v_ref text;
  v_order_number text;
  v_day date := (now() at time zone 'Asia/Manila')::date;
  v_seq integer;
  v_order_seq integer;
  v_txn text;
  v_receipt text;
  v_payment_id uuid;
  v_change numeric := 0;
  v_count integer := 0;
  v_payment_provider text;
begin
  if auth.uid() is null or private.current_role()<>'ROL-004' then
    raise exception 'Cashier access required';
  end if;
  if v_branch is null then raise exception 'Cashier account has no assigned branch'; end if;
  if v_method not in ('cash','e_wallet') then raise exception 'Choose Cash or E-wallet'; end if;
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 or jsonb_array_length(p_items)>50 then
    raise exception 'Add between 1 and 50 sale items';
  end if;
  if exists(
    select 1
    from jsonb_to_recordset(p_items) as x(product_id text,colorway_id uuid,size_id uuid,quantity integer)
    where x.quantity is null or x.quantity<1 or x.quantity>20
  ) then raise exception 'Each quantity must be between 1 and 20'; end if;

  if v_method='e_wallet' and v_provider not in ('GCash','Maya','QR Ph') then
    raise exception 'Choose GCash, Maya, or QR Ph';
  end if;
  if v_method='cash' then v_provider:=null; end if;

  if exists(
    select 1
    from jsonb_to_recordset(p_items) as x(product_id text,colorway_id uuid,size_id uuid,quantity integer)
    left join public.products p on p.id=x.product_id and p.status='active'
    left join public.product_colorways c on c.id=x.colorway_id and c.product_id=x.product_id
    left join public.product_sizes s on s.id=x.size_id and s.product_id=x.product_id
    where p.id is null or c.id is null or s.id is null
  ) then raise exception 'One or more POS items are invalid or inactive'; end if;

  for v_item in
    select x.product_id,x.colorway_id,x.size_id,sum(x.quantity)::integer as qty,
           p.name,p.retail_price,c.color_name,s.size_label
    from jsonb_to_recordset(p_items) as x(product_id text,colorway_id uuid,size_id uuid,quantity integer)
    join public.products p on p.id=x.product_id and p.status='active'
    join public.product_colorways c on c.id=x.colorway_id
    join public.product_sizes s on s.id=x.size_id
    group by x.product_id,x.colorway_id,x.size_id,p.name,p.retail_price,c.color_name,s.size_label
  loop
    v_count:=v_count+1;
    select id,quantity,reserved_qty
    into v_inventory
    from public.inventory
    where branch_id=v_branch
      and product_id=v_item.product_id
      and colorway_id is not distinct from v_item.colorway_id
      and size_id=v_item.size_id
    for update;

    if not found or (v_inventory.quantity-v_inventory.reserved_qty)<v_item.qty then
      raise exception 'Insufficient available stock for % (% · %)',v_item.name,v_item.color_name,v_item.size_label;
    end if;
    v_subtotal:=v_subtotal+(v_item.retail_price*v_item.qty);
  end loop;

  if v_count=0 then raise exception 'No valid POS items'; end if;
  if v_method='cash' then
    if p_amount_received is null or p_amount_received<v_subtotal then
      raise exception 'Cash received must cover the total due';
    end if;
    v_change:=p_amount_received-v_subtotal;
  end if;

  perform pg_advisory_xact_lock(hashtext('ORG-002-pos-manila-order-'||to_char(v_day,'YYYYMMDD')));
  select coalesce(max(substring(order_number from '^FTW-O-[0-9]{8}-([0-9]+)$')::integer),0)+1
  into v_order_seq
  from public.orders
  where order_number like 'FTW-O-'||to_char(v_day,'YYYYMMDD')||'-%';
  v_order_number:='FTW-O-'||to_char(v_day,'YYYYMMDD')||'-'||lpad(v_order_seq::text,4,'0');

  insert into private.pos_receipt_counters(business_date,next_number)
  values(v_day,2)
  on conflict (business_date) do update
  set next_number=private.pos_receipt_counters.next_number+1,updated_at=now()
  returning next_number-1 into v_seq;

  v_txn:='TXN-'||to_char(v_day,'YYYYMMDD')||'-'||lpad(v_seq::text,3,'0');
  v_receipt:='POS-'||to_char(v_day,'YYYYMMDD')||'-'||lpad(v_seq::text,4,'0');

  if v_method='e_wallet' then
    v_ref:=case
      when v_provider='GCash' then 'GCASH-'||v_order::text
      when v_provider='Maya' then 'MAYA-'||v_order::text
      else 'QR PH-'||v_order::text
    end;
  end if;

  v_payment_provider:=case
    when v_method='cash' then 'cash'
    when v_provider='GCash' then 'gcash'
    when v_provider='Maya' then 'maya'
    else 'qrph'
  end;

  insert into public.orders(
    id,order_number,org_id,branch_id,source,channel,status,fulfillment_status,
    subtotal,discount,total,payment_method,payment_status,payment_reference,ewallet_provider,
    delivery_method,customer_name,customer_phone,created_by,txn_id,receipt_no,stock_deducted_at
  )
  values(
    v_order,v_order_number,private.current_org(),v_branch,'pos','POS','Completed','Delivered',
    v_subtotal,0,v_subtotal,case when v_method='cash' then 'Cash' else 'E-wallet' end,'paid',
    v_ref,v_provider,'In-store',nullif(trim(coalesce(p_customer_name,'')),''),
    nullif(trim(coalesce(p_customer_phone,'')),''),auth.uid(),v_txn,v_receipt,now()
  );

  for v_item in
    select x.product_id,x.colorway_id,x.size_id,sum(x.quantity)::integer as qty,
           p.name,p.retail_price,c.color_name,s.size_label
    from jsonb_to_recordset(p_items) as x(product_id text,colorway_id uuid,size_id uuid,quantity integer)
    join public.products p on p.id=x.product_id and p.status='active'
    join public.product_colorways c on c.id=x.colorway_id
    join public.product_sizes s on s.id=x.size_id
    group by x.product_id,x.colorway_id,x.size_id,p.name,p.retail_price,c.color_name,s.size_label
  loop
    insert into public.order_items(
      order_id,product_id,colorway_id,size_id,product_name,color_name,size_label,unit_price,quantity,line_total
    )
    values(
      v_order,v_item.product_id,v_item.colorway_id,v_item.size_id,v_item.name,v_item.color_name,v_item.size_label,
      v_item.retail_price,v_item.qty,v_item.retail_price*v_item.qty
    );

    update public.inventory
    set quantity=quantity-v_item.qty,updated_at=now()
    where branch_id=v_branch
      and product_id=v_item.product_id
      and colorway_id is not distinct from v_item.colorway_id
      and size_id=v_item.size_id;

    insert into public.stock_movements(
      org_id,branch_id,product_id,colorway_id,size_id,order_id,movement_type,quantity_delta,notes,performed_by
    )
    values(
      private.current_org(),v_branch,v_item.product_id,v_item.colorway_id,v_item.size_id,v_order,
      'OUT',-v_item.qty,'POS sale '||v_order_number,auth.uid()
    );
  end loop;

  insert into public.order_status_history(order_id,old_status,new_status,note,changed_by)
  values(v_order,null,'Delivered','POS sale completed',auth.uid());

  insert into public.payments(
    order_id,provider,wallet_provider,provider_reference,amount,currency,status,verified_at,cash_received,change_given
  )
  values(
    v_order,v_payment_provider,v_provider,v_ref,v_subtotal,'PHP','paid',now(),
    case when v_method='cash' then p_amount_received else null end,v_change
  )
  returning id into v_payment_id;

  insert into public.payment_logs(
    payment_id,order_id,event_type,provider_event_id,payload,verified,status,payment_reference
  )
  values(
    v_payment_id,v_order,
    case when v_method='cash' then 'pos.cash.completed' else 'pos.ewallet.completed' end,
    case when v_ref is null then 'POSLOG-'||v_order::text else v_ref end,
    jsonb_build_object(
      'channel','POS','payment_method',case when v_method='cash' then 'Cash' else 'E-wallet' end,
      'ewallet_provider',v_provider,'amount',v_subtotal,
      'cash_received',case when v_method='cash' then p_amount_received else null end,
      'change_given',v_change
    ),
    true,'Completed',v_ref
  );

  insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
  values(
    private.current_org(),auth.uid(),'pos_sale_completed','order',v_order::text,
    jsonb_build_object('order_number',v_order_number,'txn_id',v_txn,'receipt_no',v_receipt,'branch_id',v_branch)
  );

  return jsonb_build_object(
    'order_id',v_order,
    'order_number',v_order_number,
    'txn_id',v_txn,
    'receipt_no',v_receipt,
    'total',v_subtotal,
    'change_due',v_change,
    'payment_method',v_method,
    'ewallet_provider',v_provider,
    'payment_reference',v_ref,
    'cash_received',case when v_method='cash' then p_amount_received else null end
  );
end
$function$;

create or replace function public.pos_complete_sale_direct(
  p_items jsonb,
  p_payment_method text,
  p_amount_received numeric default null,
  p_ewallet_provider text default null,
  p_customer_name text default null,
  p_customer_phone text default null
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.pos_complete_sale_direct(
    p_items,p_payment_method,p_amount_received,p_ewallet_provider,p_customer_name,p_customer_phone
  );
$function$;

grant usage on schema private to authenticated;

revoke execute on function private.customer_checkout_order(uuid,text,text,text,uuid[]) from public,anon;
revoke execute on function private.staff_fulfill_online_order(uuid,text) from public,anon;
revoke execute on function private.staff_cancel_online_order(uuid) from public,anon;
revoke execute on function private.pos_complete_sale_direct(jsonb,text,numeric,text,text,text) from public,anon;

grant execute on function private.customer_checkout_order(uuid,text,text,text,uuid[]) to authenticated;
grant execute on function private.staff_fulfill_online_order(uuid,text) to authenticated;
grant execute on function private.staff_cancel_online_order(uuid) to authenticated;
grant execute on function private.pos_complete_sale_direct(jsonb,text,numeric,text,text,text) to authenticated;

revoke execute on function public.customer_checkout_order(uuid,text,text,text,uuid[]) from public,anon;
revoke execute on function public.staff_fulfill_online_order(uuid,text) from public,anon;
revoke execute on function public.staff_cancel_online_order(uuid) from public,anon;
revoke execute on function public.pos_complete_sale_direct(jsonb,text,numeric,text,text,text) from public,anon;

grant execute on function public.customer_checkout_order(uuid,text,text,text,uuid[]) to authenticated;
grant execute on function public.staff_fulfill_online_order(uuid,text) to authenticated;
grant execute on function public.staff_cancel_online_order(uuid) to authenticated;
grant execute on function public.pos_complete_sale_direct(jsonb,text,numeric,text,text,text) to authenticated;
