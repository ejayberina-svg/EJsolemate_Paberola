-- Ensure checkout ignores soft-deleted cart lines.
CREATE OR REPLACE FUNCTION private.customer_place_online_order(p_address_id uuid, p_ewallet_provider text, p_cart_item_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(order_id uuid, order_number text, total numeric, payment_reference text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_customer record;
  v_addr record;
  v_cart_id uuid;
  v_item record;
  v_inv record;
  v_subtotal numeric := 0;
  v_shipping numeric := 0;
  v_total numeric := 0;
  v_seq integer;
  v_number text;
  v_ref text;
  v_order uuid;
  v_payment uuid;
  v_branch text := 'BRN-004';
  v_count integer := 0;
begin
  if auth.uid() is null or private.current_role() <> 'ROL-006' then
    raise exception 'Customer access required';
  end if;
  if p_ewallet_provider not in ('GCash', 'Maya', 'GrabPay', 'ShopeePay') then
    raise exception 'Select a valid PayMongo E-wallet provider';
  end if;

  select c.id, p.full_name, p.phone into v_customer
  from public.customers c
  join public.profiles p on p.user_id = c.user_id
  where c.user_id = auth.uid();
  if not found then raise exception 'Customer profile not found'; end if;

  select * into v_addr from public.customer_addresses
  where id = p_address_id and customer_id = v_customer.id;
  if not found then raise exception 'Select a valid delivery address'; end if;

  select id into v_cart_id from public.carts where customer_id = v_customer.id;
  if not found then raise exception 'Your cart is empty'; end if;

  for v_item in
    select ci.id as cart_item_id, ci.product_id, ci.colorway_id, ci.size_id, ci.quantity,
           p.name, p.retail_price, c.color_name, s.size_label
    from public.cart_items ci
    join public.products p on p.id = ci.product_id and p.status = 'active'
    join public.product_colorways c on c.id = ci.colorway_id
    join public.product_sizes s on s.id = ci.size_id
    where ci.cart_id = v_cart_id and ci.is_active = true and ci.deleted_at is null
      and (p_cart_item_ids is null or ci.id = any(p_cart_item_ids))
  loop
    v_count := v_count + 1;
    select branch_id, quantity into v_inv from public.inventory
    where product_id = v_item.product_id and colorway_id = v_item.colorway_id and size_id = v_item.size_id and quantity >= v_item.quantity
    order by case when branch_id = 'BRN-004' then 0 else 1 end
    limit 1 for update;
    if not found then
      raise exception 'Insufficient stock for % (% · %)', v_item.name, v_item.color_name, v_item.size_label;
    end if;
    if v_count = 1 then v_branch := v_inv.branch_id; end if;
    v_subtotal := v_subtotal + (v_item.retail_price * v_item.quantity);
  end loop;

  if v_count = 0 then raise exception 'No cart items selected for checkout'; end if;
  v_shipping := case when v_subtotal >= 5000 then 0 else 85 end;
  v_total := v_subtotal + v_shipping;
  v_ref := 'pay_pm_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);

  perform pg_advisory_xact_lock(hashtext('ORG-002-online-order-' || to_char(now(), 'YYYYMMDD')));
  select coalesce(max(substring(order_number from '^FTW-O-[0-9]{8}-([0-9]+)$')::integer), 0) + 1 into v_seq
  from public.orders where order_number like 'FTW-O-' || to_char(now(), 'YYYYMMDD') || '-%';
  v_number := 'FTW-O-' || to_char(now(), 'YYYYMMDD') || '-' || lpad(v_seq::text, 4, '0');

  insert into public.orders(
    order_number, org_id, customer_id, branch_id, source, status, fulfillment_status,
    subtotal, discount, total, payment_method, payment_status, payment_reference,
    delivery_address, customer_name, customer_phone, created_by
  )
  values(
    v_number, private.current_org(), v_customer.id, v_branch, 'online', 'pending', 'pending',
    v_subtotal, 0, v_total, 'E-wallet (' || p_ewallet_provider || ')', 'pending', v_ref,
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
    where ci.cart_id = v_cart_id and ci.is_active = true and ci.deleted_at is null
      and (p_cart_item_ids is null or ci.id = any(p_cart_item_ids))
  loop
    select branch_id into v_inv from public.inventory
    where product_id = v_item.product_id and colorway_id = v_item.colorway_id and size_id = v_item.size_id and quantity >= v_item.quantity
    order by case when branch_id = v_branch then 0 else 1 end
    limit 1 for update;

    insert into public.order_items(order_id, product_id, colorway_id, size_id, product_name, color_name, size_label, unit_price, quantity, line_total)
    values(v_order, v_item.product_id, v_item.colorway_id, v_item.size_id, v_item.name, v_item.color_name, v_item.size_label, v_item.retail_price, v_item.quantity, v_item.retail_price * v_item.quantity);

    update public.inventory set quantity = quantity - v_item.quantity, updated_at = now()
    where branch_id = v_inv.branch_id and product_id = v_item.product_id and colorway_id = v_item.colorway_id and size_id = v_item.size_id;

    insert into public.inventory_movements(branch_id, product_id, colorway_id, size_id, movement_type, quantity_change, reference_type, reference_id, notes, performed_by)
    values(v_inv.branch_id, v_item.product_id, v_item.colorway_id, v_item.size_id, 'sale', -v_item.quantity, 'order', v_order, 'Online order ' || v_number, auth.uid());
  end loop;

  delete from public.cart_items
  where cart_id = v_cart_id and (p_cart_item_ids is null or id = any(p_cart_item_ids));

  insert into public.order_status_history(order_id, old_status, new_status, note, changed_by)
  values(v_order, null, 'pending', 'PayMongo E-wallet (' || p_ewallet_provider || ') checkout initialized · Ref ' || v_ref, auth.uid());

  insert into public.payments(order_id, provider, provider_reference, amount, currency, status)
  values(v_order, p_ewallet_provider, v_ref, v_total, 'PHP', 'pending')
  returning id into v_payment;

  insert into public.payment_logs(payment_id, order_id, event_type, provider_event_id, payload, verified)
  values(v_payment, v_order, 'checkout_session.created', v_ref, jsonb_build_object('source', 'online', 'provider', p_ewallet_provider, 'amount', v_total), false);

  insert into public.audit_logs(org_id, actor_id, action, entity_type, entity_id, details)
  values(private.current_org(), auth.uid(), 'online_order_placed', 'order', v_order::text, jsonb_build_object('order_number', v_number, 'total', v_total, 'provider', p_ewallet_provider));

  return query select v_order, v_number, v_total, v_ref;
end
$function$
;
