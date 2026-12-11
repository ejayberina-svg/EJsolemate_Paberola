-- Enforce the PABEROLA purchase-order lifecycle for ORG-002.
-- Purchase-order fulfillment is separate from customer order status.

update public.purchase_orders
set status = case status
  when 'sent' then 'pending'
  when 'acknowledged' then 'approved'
  when 'in_transit' then 'ordered'
  when 'partially_received' then 'ordered'
  else status
end
where status in ('sent', 'acknowledged', 'in_transit', 'partially_received');

alter table public.purchase_orders drop constraint if exists purchase_orders_status_check;
alter table public.purchase_orders
  add constraint purchase_orders_status_check
  check (status in ('draft', 'pending', 'approved', 'ordered', 'received'));

create or replace function private.supplier_update_purchase_order(p_id uuid, p_next_status text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare v_old text;
begin
  if auth.uid() is null or private.current_role() <> 'ROL-005' then
    raise exception 'Supplier access required';
  end if;
  if p_next_status <> 'received' then
    raise exception 'Supplier can only mark an assigned purchase order as Received';
  end if;
  select po.status into v_old
  from public.purchase_orders po
  join public.suppliers s on s.id = po.supplier_id
  where po.id = p_id
    and po.org_id = private.current_org()
    and s.user_id = auth.uid()
  for update of po;
  if not found then
    raise exception 'Purchase order not assigned to your supplier account';
  end if;
  if v_old <> 'ordered' then
    raise exception 'Only an Ordered purchase order can be marked Received';
  end if;
  update public.purchase_orders
  set status = 'received', updated_at = now()
  where id = p_id;
  insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
  values(private.current_org(),auth.uid(),'supplier_po_status_updated','purchase_order',p_id::text,
    jsonb_build_object('old_status',v_old,'new_status','received'));
end
$function$;

create or replace function private.receive_purchase_order(p_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_po record;
  v_item record;
  v_delta integer;
begin
  if auth.uid() is null or private.current_role() not in ('ROL-002','ROL-003') then
    raise exception 'Manager or Staff access required';
  end if;
  select * into v_po
  from public.purchase_orders
  where id = p_id and org_id = private.current_org()
  for update;
  if not found then raise exception 'Purchase order not found'; end if;
  if private.current_role() = 'ROL-003'
     and v_po.branch_id is distinct from private.current_branch() then
    raise exception 'Staff can only receive purchase orders for their assigned branch';
  end if;
  if v_po.status not in ('ordered','received') then
    raise exception 'Purchase order must be Ordered or marked Received before stock intake';
  end if;
  for v_item in
    select * from public.purchase_order_items
    where purchase_order_id = p_id
    for update
  loop
    v_delta := v_item.quantity_ordered - v_item.quantity_received;
    if v_delta > 0 then
      perform private.adjust_inventory(
        v_po.branch_id,v_item.product_id,v_item.colorway_id,v_item.size_id,
        'stock_in',v_delta,'Received from '||v_po.po_number,3
      );
      update public.purchase_order_items
      set quantity_received = quantity_ordered
      where id = v_item.id;
    end if;
  end loop;
  update public.purchase_orders
  set status = 'received', updated_at = now()
  where id = p_id;
  insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
  values(private.current_org(),auth.uid(),'purchase_order_received','purchase_order',p_id::text,
    jsonb_build_object('po_number',v_po.po_number,'branch_id',v_po.branch_id));
end
$function$;
