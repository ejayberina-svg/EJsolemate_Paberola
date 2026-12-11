-- Keep legacy three-argument RPC callers on the new fulfillment-only transition logic.
create or replace function private.staff_update_online_order(
  p_order_id uuid, p_next_status text, p_note text default null
) returns void
language sql
security definer
set search_path = ''
as $function$
  select private.staff_update_online_order(p_order_id,p_next_status,p_note,null,null);
$function$;

create or replace function public.staff_update_online_order(
  p_order_id uuid, p_next_status text, p_note text default null
) returns void
language sql
set search_path = ''
as $function$
  select private.staff_update_online_order(p_order_id,p_next_status,p_note,null,null);
$function$;