-- Fix PL/pgSQL output-column ambiguity in the shared online-order routine.
-- order_number is both a RETURNS TABLE output variable and a public.orders column.
do $fix$
declare
  v_definition text;
begin
  select pg_get_functiondef('private.customer_place_online_order(uuid,text,uuid[])'::regprocedure)
    into v_definition;

  if position('substring(order_number from' in v_definition) > 0
     and position('from public.orders where order_number like' in v_definition) > 0 then
    v_definition := replace(
      v_definition,
      'substring(order_number from',
      'substring(o.order_number from'
    );
    v_definition := replace(
      v_definition,
      'from public.orders where order_number like',
      'from public.orders as o where o.order_number like'
    );
    execute v_definition;
  elsif position('substring(o.order_number from' in v_definition) = 0 then
    raise exception 'Expected online-order sequence query was not found; refusing to change function';
  end if;
end
$fix$;
