create or replace function private.staff_update_online_order(p_order_id uuid,p_next_status text,p_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare v_old text;v_customer uuid;v_order_number text;v_user uuid;
begin
 if auth.uid() is null or private.current_role()<>'ROL-003' then raise exception 'Staff access required'; end if;
 if p_next_status not in ('confirmed','preparing','ready_for_shipment','shipped','out_for_delivery','delivered','completed') then raise exception 'Invalid fulfillment status'; end if;
 select status,customer_id,order_number into v_old,v_customer,v_order_number
 from public.orders where id=p_order_id and org_id=private.current_org() and branch_id=private.current_branch() and source='online' for update;
 if not found then raise exception 'Online order not found in your assigned branch'; end if;
 if not (
  (v_old='pending' and p_next_status='confirmed') or
  (v_old='confirmed' and p_next_status='preparing') or
  (v_old='preparing' and p_next_status='ready_for_shipment') or
  (v_old='ready_for_shipment' and p_next_status='shipped') or
  (v_old='shipped' and p_next_status='out_for_delivery') or
  (v_old='out_for_delivery' and p_next_status='delivered') or
  (v_old='delivered' and p_next_status='completed')
 ) then raise exception 'This order status transition is not allowed'; end if;
 update public.orders set status=p_next_status,fulfillment_status=p_next_status,updated_at=now() where id=p_order_id;
 insert into public.order_status_history(order_id,old_status,new_status,note,changed_by) values(p_order_id,v_old,p_next_status,nullif(trim(coalesce(p_note,'')),''),auth.uid());
 select user_id into v_user from public.customers where id=v_customer;
 if v_user is not null then
  insert into public.notifications(user_id,title,message,category)
  values(v_user,'Order update · '||v_order_number,'Your order status is now '||replace(p_next_status,'_',' ')||'.','order');
 end if;
 insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
 values(private.current_org(),auth.uid(),'online_order_status_updated','order',p_order_id::text,jsonb_build_object('order_number',v_order_number,'old_status',v_old,'new_status',p_next_status));
end $$;
revoke all on function private.staff_update_online_order(uuid,text,text) from public,anon;
grant execute on function private.staff_update_online_order(uuid,text,text) to authenticated;
create or replace function public.staff_update_online_order(p_order_id uuid,p_next_status text,p_note text default null)
returns void language sql security invoker set search_path=''
as $$ select private.staff_update_online_order(p_order_id,p_next_status,p_note); $$;
revoke all on function public.staff_update_online_order(uuid,text,text) from public,anon;
grant execute on function public.staff_update_online_order(uuid,text,text) to authenticated;
