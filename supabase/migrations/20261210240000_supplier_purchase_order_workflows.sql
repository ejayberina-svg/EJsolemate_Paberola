create or replace function public.manager_create_supplier(p_name text,p_contact text,p_email text,p_phone text,p_address text)
returns uuid language plpgsql security invoker set search_path=''
as $$
declare v_id uuid;v_next integer;v_code text;
begin
 if auth.uid() is null or not private.is_manager() then raise exception 'Manager access required'; end if;
 if nullif(trim(p_name),'') is null then raise exception 'Supplier name is required'; end if;
 perform pg_advisory_xact_lock(hashtext('ORG-002-supplier-code-sequence'));
 select coalesce(max(substring(supplier_code from '^FTW-SUP-([0-9]+)$')::integer),0)+1 into v_next from public.suppliers where org_id=private.current_org() and supplier_code ~ '^FTW-SUP-[0-9]+$';
 v_code:='FTW-SUP-'||lpad(v_next::text,4,'0');
 insert into public.suppliers(org_id,supplier_code,supplier_name,contact_name,email,phone,address,status)
 values(private.current_org(),v_code,trim(p_name),nullif(trim(coalesce(p_contact,'')),''),nullif(trim(coalesce(p_email,'')),''),nullif(trim(coalesce(p_phone,'')),''),nullif(trim(coalesce(p_address,'')),''),'active') returning id into v_id;
 insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details) values(private.current_org(),auth.uid(),'supplier_created','supplier',v_id::text,jsonb_build_object('supplier_code',v_code,'supplier_name',p_name));
 return v_id;
end $$;
revoke all on function public.manager_create_supplier(text,text,text,text,text) from public,anon;
grant execute on function public.manager_create_supplier(text,text,text,text,text) to authenticated;

create or replace function public.manager_create_purchase_order(
 p_supplier_id uuid,p_branch_id text,p_product_id text,p_colorway_id uuid,p_size_id uuid,
 p_quantity integer,p_unit_cost numeric,p_expected_at timestamptz,p_notes text
) returns uuid language plpgsql security invoker set search_path=''
as $$
declare v_id uuid;v_next integer;v_number text;
begin
 if auth.uid() is null or not private.is_manager() then raise exception 'Manager access required'; end if;
 if p_quantity<=0 or p_unit_cost<0 then raise exception 'Enter valid quantity and unit cost'; end if;
 if not exists(select 1 from public.suppliers where id=p_supplier_id and org_id=private.current_org() and status='active') then raise exception 'Select an active supplier'; end if;
 if not exists(select 1 from public.branches where branch_id=p_branch_id and org_id=private.current_org() and status='active') then raise exception 'Select a valid branch'; end if;
 if not exists(select 1 from public.products where id=p_product_id and org_id=private.current_org() and status='active') then raise exception 'Select an active product'; end if;
 if not exists(select 1 from public.product_sizes where id=p_size_id and product_id=p_product_id) then raise exception 'Size does not belong to selected product'; end if;
 if not exists(select 1 from public.product_colorways where id=p_colorway_id and product_id=p_product_id) then raise exception 'Colorway does not belong to selected product'; end if;
 perform pg_advisory_xact_lock(hashtext('ORG-002-po-number-sequence'));
 select coalesce(max(substring(po_number from '^FTW-PO-([0-9]+)$')::integer),0)+1 into v_next from public.purchase_orders where org_id=private.current_org() and po_number ~ '^FTW-PO-[0-9]+$';
 v_number:='FTW-PO-'||lpad(v_next::text,4,'0');
 insert into public.purchase_orders(po_number,org_id,branch_id,supplier_id,status,expected_at,notes,created_by)
 values(v_number,private.current_org(),p_branch_id,p_supplier_id,'draft',p_expected_at,nullif(trim(coalesce(p_notes,'')),''),auth.uid()) returning id into v_id;
 insert into public.purchase_order_items(purchase_order_id,product_id,colorway_id,size_id,quantity_ordered,unit_cost)
 values(v_id,p_product_id,p_colorway_id,p_size_id,p_quantity,p_unit_cost);
 insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
 values(private.current_org(),auth.uid(),'purchase_order_created','purchase_order',v_id::text,jsonb_build_object('po_number',v_number,'branch_id',p_branch_id,'quantity',p_quantity));
 return v_id;
end $$;
revoke all on function public.manager_create_purchase_order(uuid,text,text,uuid,uuid,integer,numeric,timestamptz,text) from public,anon;
grant execute on function public.manager_create_purchase_order(uuid,text,text,uuid,uuid,integer,numeric,timestamptz,text) to authenticated;

create or replace function private.supplier_update_purchase_order(p_id uuid,p_next_status text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_old text;
begin
 if auth.uid() is null or private.current_role()<>'ROL-005' then raise exception 'Supplier access required'; end if;
 if p_next_status not in ('acknowledged','in_transit') then raise exception 'Invalid supplier status'; end if;
 select po.status into v_old from public.purchase_orders po join public.suppliers s on s.id=po.supplier_id
 where po.id=p_id and po.org_id=private.current_org() and s.user_id=auth.uid() for update of po;
 if not found then raise exception 'Purchase order not assigned to your supplier account'; end if;
 if not ((v_old='sent' and p_next_status='acknowledged') or (v_old='acknowledged' and p_next_status='in_transit')) then raise exception 'This status transition is not allowed'; end if;
 update public.purchase_orders set status=p_next_status,updated_at=now() where id=p_id;
 insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details) values(private.current_org(),auth.uid(),'supplier_po_status_updated','purchase_order',p_id::text,jsonb_build_object('old_status',v_old,'new_status',p_next_status));
end $$;
revoke all on function private.supplier_update_purchase_order(uuid,text) from public,anon;
grant execute on function private.supplier_update_purchase_order(uuid,text) to authenticated;
create or replace function public.supplier_update_purchase_order(p_id uuid,p_next_status text)
returns void language sql security invoker set search_path=''
as $$ select private.supplier_update_purchase_order(p_id,p_next_status); $$;
revoke all on function public.supplier_update_purchase_order(uuid,text) from public,anon;
grant execute on function public.supplier_update_purchase_order(uuid,text) to authenticated;

create or replace function private.receive_purchase_order(p_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_po record;v_item record;v_delta integer;
begin
 if auth.uid() is null or private.current_role() not in ('ROL-002','ROL-003') then raise exception 'Manager or Staff access required'; end if;
 select * into v_po from public.purchase_orders where id=p_id and org_id=private.current_org() for update;
 if not found then raise exception 'Purchase order not found'; end if;
 if private.current_role()='ROL-003' and v_po.branch_id is distinct from private.current_branch() then raise exception 'Staff can only receive purchase orders for their assigned branch'; end if;
 if v_po.status not in ('sent','acknowledged','in_transit','partially_received') then raise exception 'Purchase order is not ready to receive'; end if;
 for v_item in select * from public.purchase_order_items where purchase_order_id=p_id for update loop
  v_delta:=v_item.quantity_ordered-v_item.quantity_received;
  if v_delta>0 then
   perform private.adjust_inventory(v_po.branch_id,v_item.product_id,v_item.colorway_id,v_item.size_id,'stock_in',v_delta,'Received from '||v_po.po_number,3);
   update public.purchase_order_items set quantity_received=quantity_ordered where id=v_item.id;
  end if;
 end loop;
 update public.purchase_orders set status='received',updated_at=now() where id=p_id;
 insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details) values(private.current_org(),auth.uid(),'purchase_order_received','purchase_order',p_id::text,jsonb_build_object('po_number',v_po.po_number,'branch_id',v_po.branch_id));
end $$;
revoke all on function private.receive_purchase_order(uuid) from public,anon;
grant execute on function private.receive_purchase_order(uuid) to authenticated;
create or replace function public.receive_purchase_order(p_id uuid)
returns void language sql security invoker set search_path=''
as $$ select private.receive_purchase_order(p_id); $$;
revoke all on function public.receive_purchase_order(uuid) from public,anon;
grant execute on function public.receive_purchase_order(uuid) to authenticated;
