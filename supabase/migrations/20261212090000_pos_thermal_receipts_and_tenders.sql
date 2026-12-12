-- POS thermal receipt identifiers and payment tender details.
-- Existing cashier_complete_sale remains responsible for stock locking/deduction and order creation.
alter table public.orders add column if not exists txn_id text;
alter table public.orders add column if not exists receipt_no text;
alter table public.payments add column if not exists wallet_provider text;
alter table public.payments add column if not exists cash_received numeric(12,2);
alter table public.payments add column if not exists change_given numeric(12,2);

create unique index if not exists orders_txn_id_unique on public.orders(txn_id) where txn_id is not null;
create unique index if not exists orders_receipt_no_unique on public.orders(receipt_no) where receipt_no is not null;
create index if not exists orders_pos_receipt_lookup on public.orders(source, branch_id, created_at desc) where source='pos';

create table if not exists private.pos_receipt_counters (
  business_date date primary key,
  next_number integer not null default 1 check (next_number > 0),
  updated_at timestamptz not null default now()
);
revoke all on private.pos_receipt_counters from public, anon, authenticated;

-- Backfill receipt identifiers for historical POS orders so they can be reprinted.
with numbered as (
 select id,(created_at at time zone 'Asia/Manila')::date as business_date,
        row_number() over(partition by (created_at at time zone 'Asia/Manila')::date order by created_at,id) as seq
 from public.orders where source='pos' and txn_id is null
)
update public.orders o
set txn_id='TXN-'||to_char(n.business_date,'YYYYMMDD')||'-'||lpad(n.seq::text,3,'0'),
    receipt_no='POS-'||to_char(n.business_date,'YYYYMMDD')||'-'||lpad(n.seq::text,4,'0')
from numbered n where o.id=n.id;

insert into private.pos_receipt_counters as counters(business_date,next_number)
select (created_at at time zone 'Asia/Manila')::date,
       max(split_part(txn_id,'-',3)::integer)+1
from public.orders where source='pos' and txn_id is not null
group by (created_at at time zone 'Asia/Manila')::date
on conflict (business_date) do update
set next_number=greatest(counters.next_number,excluded.next_number),updated_at=now();

create or replace function public.cashier_complete_sale_with_receipt(
  p_items jsonb,
  p_payment_method text,
  p_amount_received numeric default null,
  p_wallet_provider text default null,
  p_payment_reference text default null,
  p_customer_name text default null,
  p_customer_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_method text := lower(coalesce(p_payment_method, 'cash'));
  v_wallet text;
  v_sale record;
  v_seq integer;
  v_order_seq integer;
  v_day date := (now() at time zone 'Asia/Manila')::date;
  v_txn text;
  v_receipt text;
  v_payment_id uuid;
  v_change numeric(12,2) := 0;
begin
  if auth.uid() is null or private.current_role() <> 'ROL-004' then
    raise exception 'Cashier access required';
  end if;
  if v_method not in ('cash','e_wallet') then
    raise exception 'Choose Cash or E-Wallet';
  end if;
  if v_method = 'cash' then
    if p_amount_received is null or p_amount_received < 0 then
      raise exception 'Enter a valid cash received amount';
    end if;
    select * into v_sale from public.cashier_complete_sale(
      p_items, p_amount_received, p_customer_name, p_customer_phone,
      0, 'cash', null, null, true, null
    );
  else
    v_wallet := nullif(trim(coalesce(p_wallet_provider,'')), '');
    if v_wallet not in ('GCash','Maya') then raise exception 'Choose GCash or Maya'; end if;
    if nullif(trim(coalesce(p_payment_reference,'')), '') is null then
      raise exception 'Enter the E-Wallet reference number';
    end if;
    select * into v_sale from public.cashier_complete_sale(
      p_items, 0, p_customer_name, p_customer_phone,
      0, 'e_wallet', v_wallet, p_payment_reference, true, null
    );
  end if;

  v_change := case when v_method='cash' then greatest(0, p_amount_received-v_sale.total) else 0 end;

  -- Normalize the order number to the Asia/Manila business date as well.
  perform pg_advisory_xact_lock(hashtext('ORG-002-pos-manila-order-'||to_char(v_day,'YYYYMMDD')));
  select coalesce(max(substring(order_number from '^FTW-O-[0-9]{8}-([0-9]+) makes the transaction and receipt counters concurrency-safe.
  insert into private.pos_receipt_counters as counters(business_date,next_number)
  values(v_day,2)
  on conflict (business_date) do update
    set next_number=counters.next_number+1, updated_at=now()
  returning next_number-1 into v_seq;

  v_txn := 'TXN-'||to_char(v_day,'YYYYMMDD')||'-'||lpad(v_seq::text,3,'0');
  v_receipt := 'POS-'||to_char(v_day,'YYYYMMDD')||'-'||lpad(v_seq::text,4,'0');

  update public.orders
    set txn_id=v_txn, receipt_no=v_receipt,
        payment_method=case when v_method='cash' then 'Cash' else 'E-Wallet' end,
        payment_reference=case when v_method='cash' then null else trim(p_payment_reference) end,
        updated_at=now()
    where id=v_sale.order_id;

  select id into v_payment_id from public.payments
    where order_id=v_sale.order_id order by created_at desc limit 1;

  update public.payments
    set wallet_provider=case when v_method='cash' then null else v_wallet end,
        cash_received=case when v_method='cash' then p_amount_received else null end,
        change_given=v_change,
        updated_at=now()
    where id=v_payment_id;

  return jsonb_build_object(
    'order_id',v_sale.order_id,
    'order_number',v_sale.order_number,
    'txn_id',v_txn,
    'receipt_no',v_receipt,
    'total',v_sale.total,
    'change_due',v_change,
    'payment_method',v_method,
    'wallet_provider',v_wallet,
    'payment_reference',case when v_method='cash' then null else trim(p_payment_reference) end,
    'cash_received',case when v_method='cash' then p_amount_received else null end
  );
end
$function$;

revoke all on function public.cashier_complete_sale_with_receipt(jsonb,text,numeric,text,text,text,text) from public, anon;
grant execute on function public.cashier_complete_sale_with_receipt(jsonb,text,numeric,text,text,text,text) to authenticated;
)::integer),0)+1
    into v_order_seq
    from public.orders
    where order_number like 'FTW-O-'||to_char(v_day,'YYYYMMDD')||'-%'
      and id<>v_sale.order_id;
  update public.orders
    set order_number='FTW-O-'||to_char(v_day,'YYYYMMDD')||'-'||lpad(v_order_seq::text,4,'0')
    where id=v_sale.order_id;

  -- A per-day row lock makes the transaction and receipt counters concurrency-safe.
  insert into private.pos_receipt_counters(business_date,next_number)
  values(v_day,2)
  on conflict (business_date) do update
    set next_number=private.pos_receipt_counters.next_number+1, updated_at=now()
  returning next_number-1 into v_seq;

  v_txn := 'TXN-'||to_char(v_day,'YYYYMMDD')||'-'||lpad(v_seq::text,3,'0');
  v_receipt := 'POS-'||to_char(v_day,'YYYYMMDD')||'-'||lpad(v_seq::text,4,'0');

  update public.orders
    set txn_id=v_txn, receipt_no=v_receipt,
        payment_method=case when v_method='cash' then 'Cash' else 'E-Wallet' end,
        payment_reference=case when v_method='cash' then null else trim(p_payment_reference) end,
        updated_at=now()
    where id=v_sale.order_id;

  select id into v_payment_id from public.payments
    where order_id=v_sale.order_id order by created_at desc limit 1;

  update public.payments
    set wallet_provider=case when v_method='cash' then null else v_wallet end,
        cash_received=case when v_method='cash' then p_amount_received else null end,
        change_given=v_change,
        updated_at=now()
    where id=v_payment_id;

  return jsonb_build_object(
    'order_id',v_sale.order_id,
    'order_number',v_sale.order_number,
    'txn_id',v_txn,
    'receipt_no',v_receipt,
    'total',v_sale.total,
    'change_due',v_change,
    'payment_method',v_method,
    'wallet_provider',v_wallet,
    'payment_reference',case when v_method='cash' then null else trim(p_payment_reference) end,
    'cash_received',case when v_method='cash' then p_amount_received else null end
  );
end
$function$;

revoke all on function public.cashier_complete_sale_with_receipt(jsonb,text,numeric,text,text,text,text) from public, anon;
grant execute on function public.cashier_complete_sale_with_receipt(jsonb,text,numeric,text,text,text,text) to authenticated;
