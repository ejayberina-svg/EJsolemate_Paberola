-- Fix checkout RPC field ambiguity and pickup address handling found by rollback-only tests.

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
  v_recipient_name text;
  v_recipient_phone text;
  v_address_line text;
  v_barangay text;
  v_city text;
  v_province text;
  v_postal_code text;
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
    select recipient_name,phone,address_line,barangay,city,province,postal_code
    into v_recipient_name,v_recipient_phone,v_address_line,v_barangay,v_city,v_province,v_postal_code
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
        'recipient_name',v_recipient_name,
        'phone',v_recipient_phone,
        'address_line',v_address_line,
        'barangay',v_barangay,
        'city',v_city,
        'province',v_province,
        'postal_code',v_postal_code
      )
    end,
    case when v_delivery_method='Pickup' then v_customer.full_name else v_recipient_name end,
    case when v_delivery_method='Pickup' then v_customer.phone else v_recipient_phone end,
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

    update public.inventory as inv
    set reserved_qty=inv.reserved_qty+v_item.quantity,updated_at=now()
    where inv.branch_id=v_branch.branch_id
      and inv.product_id=v_item.product_id
      and inv.colorway_id is not distinct from v_item.colorway_id
      and inv.size_id=v_item.size_id;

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

