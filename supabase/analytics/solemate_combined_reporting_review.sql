-- REVIEW ONLY. Test on isolated Supabase before production authorization.
-- Preserve existing operational records, privileges and legacy reporting fields.
begin;
create or replace function private.steps_merge_demo_totals(h jsonb,a jsonb)
returns jsonb language sql immutable security invoker set search_path='' as $fn$
 with totals as (
 select coalesce((h->>'order_count')::bigint,0)+coalesce((a->>'order_count')::bigint,0) n,
 coalesce((h->>'completed_orders')::bigint,0)+coalesce((a->>'completed_orders')::bigint,0) c,
 coalesce((h->>'pending_orders')::bigint,0)+coalesce((a->>'pending_orders')::bigint,0) p,
 coalesce((h->>'cancelled_orders')::bigint,0)+coalesce((a->>'cancelled_orders')::bigint,0) x,
 coalesce((h->>'completed_revenue')::numeric,0)+coalesce((a->>'completed_revenue')::numeric,0) rev,
 coalesce((h->>'pos_revenue')::numeric,0)+coalesce((a->>'pos_revenue')::numeric,0) pos,
 coalesce((h->>'online_revenue')::numeric,0)+coalesce((a->>'online_revenue')::numeric,0) online
 )
 select jsonb_build_object('org_id','ORG-002','data_origin','Combined demonstration: synthetic and actual','includes_simulated',true,'order_count',n,'completed_orders',c,'pending_orders',p,'cancelled_orders',x,'completed_revenue',rev,'pos_revenue',pos,'online_revenue',online,'completion_rate',coalesce(round(100.0*c/nullif(n,0),2),0),'average_completed_order',coalesce(round(rev/nullif(c,0),2),0),'historical_order_count',(h->>'order_count')::bigint,'actual_order_count',(a->>'order_count')::bigint) from totals
$fn$;
revoke all on function private.steps_merge_demo_totals(jsonb,jsonb) from public,anon,authenticated;
grant execute on function private.steps_merge_demo_totals(jsonb,jsonb) to authenticated;

create or replace function public.steps_manager_combined_report(p_branch text default 'all',p_from date default null,p_to date default null,p_year integer default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare h jsonb; a jsonb; lo date:=p_from; hi date:=p_to;
begin
 if auth.uid() is null or private.current_role() is distinct from 'ROL-002' or private.current_org() is distinct from 'ORG-002' then raise exception 'Reporting access not authorized' using errcode='42501'; end if;
 if p_branch is null or p_branch not in ('all','BRN-004','BRN-005') then raise exception 'Invalid branch'; end if;
 if p_year is not null then
  if p_year not between 2024 and 2099 then raise exception 'Invalid year'; end if;
  lo:=greatest(lo,make_date(p_year,1,1)); hi:=least(hi,make_date(p_year,12,31));
 end if;
 if lo is not null and hi is not null and lo>hi then raise exception 'Invalid date range'; end if;
 -- The historical function is intentionally bounded to the modeled period.
 if (lo is not null and lo>date '2026-12-13') or (hi is not null and hi<date '2024-01-01') then
  h:=jsonb_build_object('order_count',0,'completed_orders',0,'pending_orders',0,'cancelled_orders',0,'completed_revenue',0,'pos_revenue',0,'online_revenue',0);
 else
  h:=private.steps_retail_history('summary',1,p_branch,lo,hi,null);
 end if;
 select jsonb_build_object('order_count',count(*),'completed_orders',count(*) filter(where lower(status)='completed'),'pending_orders',count(*) filter(where lower(status)='pending'),'cancelled_orders',count(*) filter(where lower(status) in ('cancelled','canceled')),'completed_revenue',coalesce(sum(total) filter(where lower(status)='completed'),0),'pos_revenue',coalesce(sum(total) filter(where lower(status)='completed' and source='pos'),0),'online_revenue',coalesce(sum(total) filter(where lower(status)='completed' and source='online'),0)) into a
 from public.orders where org_id='ORG-002' and (p_branch='all' or branch_id=p_branch)
 and (lo is null or created_at >= (lo::timestamp at time zone 'Asia/Manila'))
 and (hi is null or created_at < ((hi+1)::timestamp at time zone 'Asia/Manila'));
 return private.steps_merge_demo_totals(h,a)||jsonb_build_object('branch',p_branch,'from',lo,'to',hi,'actual',a,'historical',h);
end $fn$;
revoke all on function public.steps_manager_combined_report(text,date,date,integer) from public,anon,authenticated;
grant execute on function public.steps_manager_combined_report(text,date,date,integer) to authenticated;

-- Existing private reporting identity checks remain authoritative.
-- Add a new field only; clients using actual/historical continue working.
create or replace function public.steps_super_admin_report()
returns jsonb language sql stable security invoker set search_path='' as $fn$
 with existing as materialized (select private.steps_super_admin_report() r),
 current_report as materialized (select r,private.steps_retail_history('summary',1,'all',null,null,null) h,private.steps_procurement_report('summary',1) lp,private.steps_retail_history('procurement',1,'all',null,null,null) p from existing)
 select (r-'historical')||jsonb_build_object('legacy_historical',r->'historical','legacy_procurement',lp,'historical',h,'procurement',p,'combined_demonstration',private.steps_merge_demo_totals(h,r->'actual')) from current_report
$fn$;
revoke all on function public.steps_super_admin_report() from public,anon,authenticated;
grant execute on function public.steps_super_admin_report() to authenticated;
commit;
