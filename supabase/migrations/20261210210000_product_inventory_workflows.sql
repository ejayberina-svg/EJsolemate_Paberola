-- Product catalog creation and audited inventory adjustment workflows for ORG-002.
create or replace function public.manager_create_product(
  p_name text, p_category text, p_brand text, p_gender text,
  p_description text, p_cost_price numeric, p_retail_price numeric,
  p_sizes text[], p_colors text[]
) returns text
language plpgsql security invoker set search_path = ''
as $$
declare v_id text; v_next integer;
begin
  if auth.uid() is null or not private.is_manager() then raise exception 'Manager access required'; end if;
  if nullif(trim(p_name),'') is null or nullif(trim(p_category),'') is null or nullif(trim(p_brand),'') is null then raise exception 'Name, category, and brand are required'; end if;
  if p_gender not in ('men','women','unisex','kids') then raise exception 'Invalid gender'; end if;
  if p_cost_price < 0 or p_retail_price <= 0 then raise exception 'Enter valid prices'; end if;
  if coalesce(array_length(p_sizes,1),0)=0 or coalesce(array_length(p_colors,1),0)=0 then raise exception 'At least one size and one colorway are required'; end if;
  perform pg_advisory_xact_lock(hashtext('ORG-002-product-id-sequence'));
  select coalesce(max(substring(id from '^FTW-P-([0-9]+)$')::integer),0)+1 into v_next from public.products where org_id=private.current_org() and id ~ '^FTW-P-[0-9]+$';
  v_id := 'FTW-P-' || lpad(v_next::text,4,'0');
  insert into public.products(id,org_id,name,category,brand,gender,description,cost_price,retail_price,status,created_by)
  values(v_id,private.current_org(),trim(p_name),trim(p_category),trim(p_brand),p_gender,nullif(trim(coalesce(p_description,'')),''),p_cost_price,p_retail_price,'active',auth.uid());
  insert into public.product_sizes(product_id,size_label,sort_order) select v_id,trim(s),row_number() over() from unnest(p_sizes) s where trim(s)<>'' on conflict(product_id,size_label) do nothing;
  insert into public.product_colorways(product_id,color_name) select v_id,trim(c) from unnest(p_colors) c where trim(c)<>'' on conflict(product_id,color_name) do nothing;
  insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details) values(private.current_org(),auth.uid(),'product_created','product',v_id,jsonb_build_object('name',p_name,'category',p_category,'brand',p_brand));
  return v_id;
end $$;
revoke all on function public.manager_create_product(text,text,text,text,text,numeric,numeric,text[],text[]) from public,anon;
grant execute on function public.manager_create_product(text,text,text,text,text,numeric,numeric,text[],text[]) to authenticated;

create or replace function private.adjust_inventory(
  p_branch_id text, p_product_id text, p_colorway_id uuid, p_size_id uuid,
  p_movement_type text, p_quantity_change integer, p_notes text, p_reorder_level integer
) returns void language plpgsql security definer set search_path = ''
as $$
declare v_current integer; v_next integer;
begin
  if auth.uid() is null or private.current_role() not in ('ROL-002','ROL-003') then raise exception 'Manager or Staff access required'; end if;
  if p_movement_type not in ('stock_in','stock_out','adjustment','return') or p_quantity_change=0 then raise exception 'Invalid stock movement'; end if;
  if p_reorder_level < 0 then raise exception 'Reorder level cannot be negative'; end if;
  if private.current_role()='ROL-003' and p_branch_id is distinct from private.current_branch() then raise exception 'Staff can only adjust their assigned branch'; end if;
  if not exists(select 1 from public.branches b where b.branch_id=p_branch_id and b.org_id=private.current_org() and b.status='active') then raise exception 'Invalid branch'; end if;
  if not exists(select 1 from public.products p where p.id=p_product_id and p.org_id=private.current_org()) then raise exception 'Product not found'; end if;
  if not exists(select 1 from public.product_sizes s where s.id=p_size_id and s.product_id=p_product_id) then raise exception 'Size does not belong to this product'; end if;
  if p_colorway_id is not null and not exists(select 1 from public.product_colorways c where c.id=p_colorway_id and c.product_id=p_product_id) then raise exception 'Colorway does not belong to this product'; end if;
  insert into public.inventory(branch_id,product_id,colorway_id,size_id,quantity,reorder_level) values(p_branch_id,p_product_id,p_colorway_id,p_size_id,0,p_reorder_level) on conflict(branch_id,product_id,colorway_id,size_id) do nothing;
  select quantity into v_current from public.inventory where branch_id=p_branch_id and product_id=p_product_id and colorway_id=p_colorway_id and size_id=p_size_id for update;
  v_next := v_current + p_quantity_change;
  if v_next < 0 then raise exception 'Stock cannot go below zero'; end if;
  update public.inventory set quantity=v_next,reorder_level=p_reorder_level,updated_at=now() where branch_id=p_branch_id and product_id=p_product_id and colorway_id=p_colorway_id and size_id=p_size_id;
  insert into public.inventory_movements(branch_id,product_id,colorway_id,size_id,movement_type,quantity_change,notes,performed_by) values(p_branch_id,p_product_id,p_colorway_id,p_size_id,p_movement_type,p_quantity_change,nullif(trim(coalesce(p_notes,'')),''),auth.uid());
  insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details) values(private.current_org(),auth.uid(),'inventory_adjusted','inventory',p_product_id,jsonb_build_object('branch_id',p_branch_id,'quantity_change',p_quantity_change,'movement_type',p_movement_type,'new_quantity',v_next));
end $$;
revoke all on function private.adjust_inventory(text,text,uuid,uuid,text,integer,text,integer) from public,anon;
grant execute on function private.adjust_inventory(text,text,uuid,uuid,text,integer,text,integer) to authenticated;
create or replace function public.adjust_inventory(
  p_branch_id text, p_product_id text, p_colorway_id uuid, p_size_id uuid,
  p_movement_type text, p_quantity_change integer, p_notes text, p_reorder_level integer default 3
) returns void language sql security invoker set search_path = ''
as $$ select private.adjust_inventory(p_branch_id,p_product_id,p_colorway_id,p_size_id,p_movement_type,p_quantity_change,p_notes,p_reorder_level); $$;
revoke all on function public.adjust_inventory(text,text,uuid,uuid,text,integer,text,integer) from public,anon;
grant execute on function public.adjust_inventory(text,text,uuid,uuid,text,integer,text,integer) to authenticated;
