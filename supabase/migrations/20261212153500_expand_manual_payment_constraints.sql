-- Extend existing payment constraints for the direct/manual checkout methods.
-- Existing allowed values remain unchanged.

alter table public.orders
  drop constraint if exists orders_payment_status_check;
alter table public.orders
  add constraint orders_payment_status_check
  check (payment_status = any (array[
    'pending'::text,
    'pending_verification'::text,
    'unpaid'::text,
    'paid'::text,
    'failed'::text,
    'expired'::text,
    'refunded'::text,
    'partially_refunded'::text
  ]));

alter table public.payments
  drop constraint if exists payments_status_check;
alter table public.payments
  add constraint payments_status_check
  check (status = any (array[
    'pending'::text,
    'pending_verification'::text,
    'unpaid'::text,
    'paid'::text,
    'failed'::text,
    'expired'::text,
    'refunded'::text,
    'partially_refunded'::text
  ]));

alter table public.payments
  drop constraint if exists payments_provider_check;
alter table public.payments
  add constraint payments_provider_check
  check (provider = any (array[
    'cash'::text,
    'gcash'::text,
    'maya'::text,
    'paypal'::text,
    'qrph'::text,
    'demo'::text,
    'GCash'::text,
    'Maya'::text,
    'GrabPay'::text,
    'ShopeePay'::text,
    'cod'::text,
    'cash_on_delivery'::text,
    'cash_on_pickup'::text,
    'gcash_manual'::text,
    'bank_transfer_manual'::text
  ]));
