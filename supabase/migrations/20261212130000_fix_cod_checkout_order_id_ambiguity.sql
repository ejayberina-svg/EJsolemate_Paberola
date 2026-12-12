-- Qualify order_id references in the COD branch of the checkout RPC.
-- order_id is also a RETURNS TABLE output variable in this PL/pgSQL function.
do $fix$
declare
  v_definition text;
begin
  select pg_get_functiondef(
    'public.customer_place_online_order_checkout(uuid,text,text,uuid[])'::regprocedure
  ) into v_definition;

  if position('where order_id=v_created.order_id' in v_definition) > 0 then
    v_definition := replace(
      v_definition,
      'update public.payments set provider=',
      'update public.payments as pay set provider='
    );
    v_definition := replace(
      v_definition,
      'update public.payment_logs set event_type=',
      'update public.payment_logs as pl set event_type='
    );
    v_definition := replace(
      v_definition,
      'where order_id=v_created.order_id;',
      'where pay.order_id=v_created.order_id;'
    );
    -- The payment_logs UPDATE follows the payments UPDATE; qualify its predicate separately.
    v_definition := replace(
      v_definition,
      'where pay.order_id=v_created.order_id;\n else',
      'where pl.order_id=v_created.order_id;\n else'
    );

    if position('where pay.order_id=v_created.order_id' in v_definition) = 0
       or position('where pl.order_id=v_created.order_id' in v_definition) = 0 then
      raise exception 'Could not safely qualify both COD order_id predicates';
    end if;
    execute v_definition;
  elsif position('where pay.order_id=v_created.order_id' in v_definition) > 0
    and position('where pl.order_id=v_created.order_id' in v_definition) > 0 then
    -- Already fixed; keep this migration safely re-runnable.
    null;
  else
    raise exception 'Expected COD payment predicates were not found; no function changed';
  end if;
end
$fix$;
