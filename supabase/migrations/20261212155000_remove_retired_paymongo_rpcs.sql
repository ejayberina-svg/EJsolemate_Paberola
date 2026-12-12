-- Remove the retired PayMongo-era RPC surface after the direct-checkout frontend is live.
-- Historical rows and migration history are intentionally preserved.

drop function if exists public.process_paymongo_webhook(uuid,text,text,jsonb);
drop function if exists public.customer_place_online_order_checkout(uuid,text,text,uuid[]);
drop function if exists public.customer_place_online_order(uuid,text,uuid[]);
drop function if exists private.customer_place_online_order(uuid,text,uuid[]);
drop function if exists public.staff_mark_cod_paid(uuid);
