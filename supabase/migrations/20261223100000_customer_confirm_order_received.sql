-- Allow the signed-in customer to confirm delivery receipt or store pickup collection.
-- Payment status is deliberately left unchanged; receipt confirmation is not proof of payment.

create or replace function private.customer_confirm_order_received(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_customer_id uuid;
  v_order public.orders%rowtype;
  v_old_fulfillment text;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null or private."current_role"() <> 'ROL-006' then
    raise exception 'Customer sign-in required';
  end if;

  select id into v_customer_id from public.customers where user_id = v_user_id;
  if v_customer_id is null then raise exception 'Customer profile was not found'; end if;

  select * into v_order
  from public.orders
  where id = p_order_id and customer_id = v_customer_id
    and org_id = private.current_org() and source = 'online'
    and coalesce(is_demo, false) = false
  for update;
  if not found then raise exception 'Order not found in your account'; end if;

  if lower(coalesce(v_order.status, '')) = 'cancelled'
     or lower(coalesce(v_order.fulfillment_status, '')) = 'cancelled' then
    raise exception 'Cancelled orders cannot be confirmed as received';
  end if;
  if v_order.delivery_method not in ('Delivery', 'Pickup') then
    raise exception 'This order does not support customer receipt confirmation';
  end if;

  v_old_fulfillment := coalesce(v_order.fulfillment_status, 'pending');
  if lower(v_old_fulfillment) = 'completed' then return; end if;
  if lower(v_old_fulfillment) <> 'delivered' then
    raise exception 'You can confirm receipt only after the order is marked Delivered or collected';
  end if;

  update public.orders
  set status = 'Completed', fulfillment_status = 'completed', updated_at = now()
  where id = p_order_id;

  insert into public.order_status_history(order_id, old_status, new_status, note, changed_by)
  values (
    p_order_id, v_old_fulfillment, 'completed',
    case when v_order.delivery_method = 'Pickup'
      then 'Customer confirmed order collected at pickup branch.'
      else 'Customer confirmed order received after delivery.'
    end,
    v_user_id
  );

  insert into public.notifications(user_id, title, message, category)
  values (
    v_user_id, 'Order received · ' || v_order.order_number,
    case when v_order.delivery_method = 'Pickup'
      then 'You confirmed that you collected your order.'
      else 'You confirmed that you received your delivery.'
    end,
    'order'
  );

  insert into public.audit_logs(org_id, actor_id, action, entity_type, entity_id, details)
  values (
    v_order.org_id, v_user_id, 'customer_confirmed_order_received', 'order', p_order_id::text,
    jsonb_build_object(
      'order_number', v_order.order_number,
      'delivery_method', v_order.delivery_method,
      'old_fulfillment_status', v_old_fulfillment,
      'new_fulfillment_status', 'completed',
      'payment_status_unchanged', v_order.payment_status
    )
  );
end
$function$;

create or replace function public.customer_confirm_order_received(p_order_id uuid)
returns void
language sql
set search_path = ''
as $function$
  select private.customer_confirm_order_received(p_order_id);
$function$;

revoke all on function private.customer_confirm_order_received(uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.customer_confirm_order_received(uuid) to authenticated;
revoke all on function public.customer_confirm_order_received(uuid) from public, anon;
grant execute on function public.customer_confirm_order_received(uuid) to authenticated;
