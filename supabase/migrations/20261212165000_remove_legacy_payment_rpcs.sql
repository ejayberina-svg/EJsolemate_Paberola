-- Remove legacy payment/order RPCs after the new direct-flow frontend is live.
-- These retired functions expose superseded payment methods, manual E-wallet references,
-- old fulfillment stock semantics, or hard-delete cart behavior.

drop function if exists public.cashier_complete_sale_with_receipt(jsonb,text,numeric,text,text,text,text);
drop function if exists public.cashier_complete_sale(jsonb,numeric,text,text);
drop function if exists public.cashier_complete_sale(jsonb,numeric,text,text,numeric,text,text,text,boolean,text);
drop function if exists private.cashier_complete_sale(jsonb,numeric,text,text);
drop function if exists private.cashier_complete_sale(jsonb,numeric,text,text,numeric,text,text,text,boolean,text);

drop function if exists public.customer_place_basic_order(uuid,text,uuid[]);
drop function if exists private.customer_place_basic_order(uuid,text,uuid[]);

drop function if exists public.staff_verify_manual_payment(uuid);
drop function if exists private.staff_verify_manual_payment(uuid);
drop function if exists public.staff_mark_cash_paid(uuid);
drop function if exists private.staff_mark_cash_paid(uuid);

drop function if exists public.staff_update_online_order(uuid,text,text);
drop function if exists public.staff_update_online_order(uuid,text,text,text,text);
drop function if exists private.staff_update_online_order(uuid,text,text);
drop function if exists private.staff_update_online_order(uuid,text,text,text,text);
