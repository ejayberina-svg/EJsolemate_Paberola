-- Set every valid ORG-002 product/size/colorway combination
-- to 5 pairs at every ORG-002 branch.
-- Re-runnable: existing inventory rows are reset to 5; missing rows are inserted.
with valid_variants as (
  select
    b.branch_id,
    p.id as product_id,
    c.id as colorway_id,
    s.id as size_id
  from public.branches b
  cross join public.products p
  join public.product_sizes s on s.product_id = p.id
  join public.product_colorways c on c.product_id = p.id
  where b.org_id = 'ORG-002'
    and p.org_id = 'ORG-002'
)
insert into public.inventory (
  branch_id,
  product_id,
  colorway_id,
  size_id,
  quantity,
  updated_at
)
select
  branch_id,
  product_id,
  colorway_id,
  size_id,
  5,
  now()
from valid_variants
on conflict (branch_id, product_id, colorway_id, size_id)
do update
set quantity = 5,
    updated_at = now();
