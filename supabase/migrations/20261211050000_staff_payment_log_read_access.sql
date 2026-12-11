-- Staff may read payment logs for their organization as required by the access matrix.
create policy "payment_logs_staff_select"
on public.payment_logs
for select
to authenticated
using (
  exists (
    select 1
    from public.orders o
    where o.id = payment_logs.order_id
      and o.org_id = private.current_org()
  )
);
