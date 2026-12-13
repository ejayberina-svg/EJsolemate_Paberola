-- SOLEMATE release validation: run after the reviewed migrations on an isolated database.
-- Read-only. No operational data or privilege changes.
begin read only;
do $verify$
declare c text; r record; n bigint; revenue numeric; historical_n bigint;
begin
 if not (select relrowsecurity from pg_class where oid='public.profiles'::regclass) then raise exception 'Profiles RLS missing'; end if;
 foreach c in array array['user_id','org_id','role_id','branch_id','status','user_code','created_at'] loop
  if has_column_privilege('authenticated','public.profiles',c,'UPDATE') or has_column_privilege('anon','public.profiles',c,'UPDATE') then raise exception 'Protected profile privilege remains: %',c; end if;
 end loop;
 foreach c in array array['full_name','phone','avatar_path','updated_at'] loop
  if not has_column_privilege('authenticated','public.profiles',c,'UPDATE') then raise exception 'Account settings privilege missing: %',c; end if;
 end loop;
 if to_regclass('public.solemate_banners') is null then raise exception 'Banner migration missing'; end if;
 if not (select relrowsecurity from pg_class where oid='public.solemate_banners'::regclass) then raise exception 'Banner RLS missing'; end if;
 if has_table_privilege('anon','public.solemate_banners','INSERT') or has_table_privilege('anon','public.solemate_banners','UPDATE') then raise exception 'Anonymous banner write privilege'; end if;
 if has_table_privilege('authenticated','public.solemate_banners','DELETE') then raise exception 'Banner removal must use deactivation'; end if;
 for r in select * from (values ('solemate-banner-images',500000::bigint,array['image/jpeg','image/png','image/webp']),('solemate-banner-videos',5000000::bigint,array['video/mp4'])) as expected(id,max_bytes,mimes) loop
  if not exists(select 1 from storage.buckets b where b.id=r.id and b.public and b.file_size_limit=r.max_bytes and b.allowed_mime_types @> r.mimes and b.allowed_mime_types <@ r.mimes) then raise exception 'Media bucket settings incorrect: %',r.id; end if;
 end loop;
 if to_regprocedure('public.steps_manager_combined_report(text,date,date,integer)') is null then raise exception 'Shared report missing'; end if;
 if has_function_privilege('anon','public.steps_manager_combined_report(text,date,date,integer)','EXECUTE') or has_function_privilege('anon','public.steps_super_admin_report()','EXECUTE') then raise exception 'Anonymous reporting access'; end if;
 select count(*),coalesce(sum(total) filter(where lower(status)='completed'),0) into historical_n,revenue from retail_history.orders where org_id='ORG-002';
 if historical_n<>1800 or revenue<>10086953.00 then raise exception 'Historical baseline changed: % / %',historical_n,revenue; end if;
 select count(*) into n from retail_history.order_items i left join retail_history.orders o on o.id=i.order_id where o.id is null;
 if n<>0 then raise exception 'Historical orphan items: %',n; end if;
end $verify$;
-- Reconcile with current actual transactions rather than forcing a stale target.
with orders as (
 select 'synthetic' origin,branch_id,lower(status) status,total from retail_history.orders where org_id='ORG-002'
 union all
 select 'actual',branch_id,lower(status),total from public.orders where org_id='ORG-002'
)
select case when grouping(branch_id)=1 then 'all' else branch_id end branch,
 count(*) as orders, count(*) filter(where status='completed') as completed,
 count(*) filter(where status='pending') as pending,
 count(*) filter(where status in ('cancelled','canceled')) as cancelled,
 coalesce(sum(total) filter(where status='completed'),0) as completed_revenue
from orders group by grouping sets ((),(branch_id)) order by branch;
rollback;
-- This metadata check cannot prove row-level behavior. In disposable authenticated fixtures,
-- verify customer/staff/cashier/supplier cannot edit protected profile fields or banners,
-- manager can update personal settings, upload, preview, publish and deactivate,
-- guest sees only published active settings, and unauthorized identities cannot query reports.
-- Exercise new order lifecycle only with isolated test records; never create real charges.
