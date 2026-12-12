-- Include the saved courier and tracking details in every customer fulfillment notification.
-- The existing fulfillment RPC continues to own authorization, stock deduction,
-- order_status_history writes, and status transition validation.
do $migration$
declare
  v_definition text;
  v_old text := $old$values(v_user,'Order update · '||v_number,'Your fulfillment status is now '||replace(p_next_status,'_',' ')||'.','order');$old$;
  v_new text := $new$values(
     v_user,
     'Order update · '||v_number,
     'Your fulfillment status is now '||replace(p_next_status,'_',' ')||'.'||
       coalesce((select ' Courier: '||courier from public.orders where id=p_order_id and nullif(trim(courier),'') is not null),'')||
       coalesce((select ' Tracking number: '||tracking_number from public.orders where id=p_order_id and nullif(trim(tracking_number),'') is not null),''),
     'order'
   );$new$;
begin
  select pg_get_functiondef(
    'private.staff_update_online_order(uuid,text,text,text,text)'::regprocedure
  ) into v_definition;

  if position(v_old in v_definition)>0 then
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  elsif position(v_new in v_definition)>0 then
    -- Already applied; make the migration safe to re-run.
    null;
  else
    raise exception 'Expected customer notification statement not found; no function changed';
  end if;
end
$migration$;
