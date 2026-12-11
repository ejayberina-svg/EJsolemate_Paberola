-- Additional query-path indexes and RLS init-plan optimization.
create index if not exists cart_items_live_cart_idx
  on public.cart_items(cart_id, created_at desc)
  where is_active=true and deleted_at is null;
create index if not exists purchase_orders_org_branch_status_created_idx
  on public.purchase_orders(org_id, branch_id, status, created_at desc);
create index if not exists profiles_org_status_role_idx
  on public.profiles(org_id, status, role_id);
create index if not exists inventory_movements_branch_product_created_idx
  on public.inventory_movements(branch_id, product_id, created_at desc);
create index if not exists product_images_product_primary_idx
  on public.product_images(product_id, is_primary desc);

do $$
declare p record; u text; c text; stmt text;
begin
  for p in
    select pol.oid, pol.polname, pol.polrelid::regclass as rel,
           pg_get_expr(pol.polqual,pol.polrelid) as using_expr,
           pg_get_expr(pol.polwithcheck,pol.polrelid) as check_expr
    from pg_policy pol
    join pg_class cls on cls.oid=pol.polrelid
    join pg_namespace ns on ns.oid=cls.relnamespace
    where ns.nspname='public'
      and (
        coalesce(pg_get_expr(pol.polqual,pol.polrelid),'') like '%auth.uid()%'
        or coalesce(pg_get_expr(pol.polwithcheck,pol.polrelid),'') like '%auth.uid()%'
        or coalesce(pg_get_expr(pol.polqual,pol.polrelid),'') like '%auth.role()%'
        or coalesce(pg_get_expr(pol.polwithcheck,pol.polrelid),'') like '%auth.role()%'
      )
  loop
    u:=p.using_expr;
    c:=p.check_expr;
    if u is not null then
      u:=replace(replace(u,'auth.uid()','(select auth.uid())'),'auth.role()','(select auth.role())');
    end if;
    if c is not null then
      c:=replace(replace(c,'auth.uid()','(select auth.uid())'),'auth.role()','(select auth.role())');
    end if;
    stmt:=format('alter policy %I on %s',p.polname,p.rel);
    if u is not null then stmt:=stmt||format(' using (%s)',u); end if;
    if c is not null then stmt:=stmt||format(' with check (%s)',c); end if;
    execute stmt;
  end loop;
end $$;