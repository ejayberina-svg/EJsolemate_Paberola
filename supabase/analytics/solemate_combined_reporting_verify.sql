-- Read-only verification; run in a test database. No payment, inventory or order mutations.
with combined as (
 select branch_id,sale_date day,lower(status) status,total,'synthetic' origin from retail_history.orders where org_id='ORG-002'
 union all
 select branch_id,(created_at at time zone 'Asia/Manila')::date,lower(status),total,'actual' from public.orders where org_id='ORG-002'
)
select case when grouping(branch_id)=1 then 'all' else branch_id end branch,
 count(*) orders,count(*) filter(where status='completed') completed,count(*) filter(where status='pending') pending,
 count(*) filter(where status in ('cancelled','canceled')) cancelled,
 sum(total) filter(where status='completed') revenue,
 round(100.0*count(*) filter(where status='completed')/nullif(count(*),0),2) completion_rate
from combined group by grouping sets ((),(branch_id)) order by branch;
-- Before release: test both manager and authorized Super Admin identities.
-- Verify anon/customer/staff/cashier cannot call the manager RPC, and unauthorized users cannot call the Super Admin RPC.
-- Test date boundaries in Asia/Manila, a post-2026 actual order, and a pending-to-completed transition using isolated fixtures.
-- Check combined totals against source sums; keep actual-only revenue unchanged.
