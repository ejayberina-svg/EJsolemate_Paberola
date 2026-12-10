-- EJsolemate / PABEROLA Steps: schema, auth profile provisioning, RLS and storage.
-- Apply to a fresh Supabase project. No Super Admin role is defined.
create extension if not exists pgcrypto;
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, anon;

create table public.organizations(
 org_id text primary key, org_name text not null, industry text not null default 'Footwear',
 status text not null default 'active' check(status in('active','inactive')), created_at timestamptz default now()
);
create table public.branches(
 branch_id text primary key, org_id text not null references public.organizations(org_id),
 branch_name text not null, address text, status text not null default 'active' check(status in('active','inactive'))
);
create table public.roles(
 role_id text primary key check(role_id in('ROL-002','ROL-003','ROL-004','ROL-005','ROL-006')),
 role_name text not null unique, description text
);
create table public.suppliers(
 id uuid primary key default gen_random_uuid(), org_id text not null references public.organizations(org_id),
 supplier_code text not null, supplier_name text not null, contact_name text, email text, phone text, address text,
 user_id uuid unique references auth.users(id) on delete set null, status text not null default 'active',
 created_at timestamptz default now(), unique(org_id,supplier_code)
);
create table public.profiles(
 user_id uuid primary key references auth.users(id) on delete cascade,
 org_id text not null references public.organizations(org_id) default 'ORG-002',
 role_id text not null references public.roles(role_id) default 'ROL-006',
 branch_id text references public.branches(branch_id), full_name text not null default '', phone text, avatar_path text,
 status text not null default 'active' check(status in('active','inactive','suspended')),
 created_at timestamptz default now(), updated_at timestamptz default now(),
 check(role_id not in('ROL-003','ROL-004') or branch_id is not null)
);
create table public.customers(
 id uuid primary key default gen_random_uuid(), user_id uuid not null unique references auth.users(id) on delete cascade,
 customer_code text not null unique, created_at timestamptz default now()
);
create table public.customer_addresses(
 id uuid primary key default gen_random_uuid(), customer_id uuid not null references public.customers(id) on delete cascade,
 label text default 'Home', recipient_name text not null, phone text not null, address_line text not null,
 barangay text, city text not null, province text not null, postal_code text, is_default boolean default false,
 created_at timestamptz default now()
);
create table public.products(
 id text primary key, org_id text not null references public.organizations(org_id) default 'ORG-002',
 name text not null, category text not null, brand text not null,
 gender text not null default 'unisex' check(gender in('men','women','unisex','kids')),
 description text, cost_price numeric(12,2) not null default 0 check(cost_price>=0),
 retail_price numeric(12,2) not null check(retail_price>=0),
 status text not null default 'active' check(status in('active','inactive','archived')),
 created_by uuid references auth.users(id), created_at timestamptz default now(), updated_at timestamptz default now()
);
create table public.product_colorways(
 id uuid primary key default gen_random_uuid(), product_id text not null references public.products(id) on delete cascade,
 color_name text not null, color_hex text, created_at timestamptz default now(), unique(product_id,color_name)
);
create table public.product_sizes(
 id uuid primary key default gen_random_uuid(), product_id text not null references public.products(id) on delete cascade,
 size_label text not null, sort_order integer default 0, created_at timestamptz default now(), unique(product_id,size_label)
);
create table public.product_images(
 id uuid primary key default gen_random_uuid(), product_id text not null references public.products(id) on delete cascade,
 colorway_id uuid references public.product_colorways(id) on delete cascade, storage_path text not null,
 alt_text text, is_primary boolean default false, sort_order integer default 0,
 uploaded_by uuid references auth.users(id), created_at timestamptz default now()
);
create table public.inventory(
 id uuid primary key default gen_random_uuid(), branch_id text not null references public.branches(branch_id),
 product_id text not null references public.products(id), colorway_id uuid references public.product_colorways(id),
 size_id uuid not null references public.product_sizes(id), quantity integer not null default 0 check(quantity>=0),
 reorder_level integer not null default 3 check(reorder_level>=0), updated_at timestamptz default now(),
 unique(branch_id,product_id,colorway_id,size_id)
);
create table public.inventory_movements(
 id uuid primary key default gen_random_uuid(), branch_id text not null references public.branches(branch_id),
 product_id text not null references public.products(id), colorway_id uuid references public.product_colorways(id),
 size_id uuid not null references public.product_sizes(id),
 movement_type text not null check(movement_type in('stock_in','stock_out','adjustment','sale','return','transfer_in','transfer_out')),
 quantity_change integer not null check(quantity_change<>0), reference_type text, reference_id uuid, notes text,
 performed_by uuid references auth.users(id), created_at timestamptz default now()
);
create table public.purchase_orders(
 id uuid primary key default gen_random_uuid(), po_number text not null unique,
 org_id text not null references public.organizations(org_id) default 'ORG-002',
 branch_id text not null references public.branches(branch_id), supplier_id uuid not null references public.suppliers(id),
 status text not null default 'draft' check(status in('draft','sent','acknowledged','in_transit','partially_received','received','cancelled')),
 expected_at timestamptz, notes text, created_by uuid references auth.users(id),
 created_at timestamptz default now(), updated_at timestamptz default now()
);
create table public.purchase_order_items(
 id uuid primary key default gen_random_uuid(), purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
 product_id text not null references public.products(id), colorway_id uuid references public.product_colorways(id),
 size_id uuid not null references public.product_sizes(id), quantity_ordered integer not null check(quantity_ordered>0),
 quantity_received integer not null default 0 check(quantity_received>=0 and quantity_received<=quantity_ordered),
 unit_cost numeric(12,2) not null check(unit_cost>=0)
);
create table public.orders(
 id uuid primary key default gen_random_uuid(), order_number text not null unique,
 org_id text not null references public.organizations(org_id) default 'ORG-002',
 customer_id uuid references public.customers(id), branch_id text references public.branches(branch_id),
 source text not null check(source in('online','pos')),
 status text not null default 'pending' check(status in('pending','confirmed','preparing','ready_for_shipment','shipped','out_for_delivery','delivered','completed','cancelled','expired')),
 fulfillment_status text, subtotal numeric(12,2) not null check(subtotal>=0),
 discount numeric(12,2) not null default 0 check(discount>=0), total numeric(12,2) not null check(total>=0),
 payment_method text, payment_status text not null default 'pending' check(payment_status in('pending','paid','failed','expired','refunded','partially_refunded')),
 payment_reference text, delivery_address jsonb, customer_name text, customer_phone text, notes text,
 placed_at timestamptz default now(), created_by uuid references auth.users(id), created_at timestamptz default now(), updated_at timestamptz default now()
);
create table public.order_items(
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id) on delete cascade,
 product_id text not null references public.products(id), colorway_id uuid references public.product_colorways(id),
 size_id uuid references public.product_sizes(id), product_name text not null, color_name text, size_label text not null,
 unit_price numeric(12,2) not null check(unit_price>=0), quantity integer not null check(quantity>0),
 line_total numeric(12,2) not null check(line_total>=0)
);
create table public.order_status_history(
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id) on delete cascade,
 old_status text, new_status text not null, note text, changed_by uuid references auth.users(id), created_at timestamptz default now()
);
create table public.payments(
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id),
 provider text not null check(provider in('cash','gcash','maya','paypal','qrph','demo')),
 provider_reference text, amount numeric(12,2) not null check(amount>=0), currency text default 'PHP',
 status text not null default 'pending' check(status in('pending','paid','failed','expired','refunded','partially_refunded')),
 provider_payment_id text, verified_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now()
);
create table public.payment_logs(
 id uuid primary key default gen_random_uuid(), payment_id uuid references public.payments(id), order_id uuid references public.orders(id),
 event_type text not null, provider_event_id text unique, payload jsonb not null default '{}'::jsonb,
 verified boolean default false, created_at timestamptz default now()
);
create table public.carts(
 id uuid primary key default gen_random_uuid(), customer_id uuid not null unique references public.customers(id) on delete cascade,
 created_at timestamptz default now(), updated_at timestamptz default now()
);
create table public.cart_items(
 id uuid primary key default gen_random_uuid(), cart_id uuid not null references public.carts(id) on delete cascade,
 product_id text not null references public.products(id) on delete cascade, colorway_id uuid references public.product_colorways(id),
 size_id uuid references public.product_sizes(id), quantity integer not null default 1 check(quantity>0),
 created_at timestamptz default now(), updated_at timestamptz default now(), unique(cart_id,product_id,colorway_id,size_id)
);
create table public.notifications(
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 title text not null, message text not null, category text default 'general', read_at timestamptz, created_at timestamptz default now()
);
create table public.audit_logs(
 id uuid primary key default gen_random_uuid(), org_id text references public.organizations(org_id),
 actor_id uuid references auth.users(id), action text not null, entity_type text not null, entity_id text,
 details jsonb default '{}'::jsonb, created_at timestamptz default now()
);

insert into public.organizations(org_id,org_name,industry) values('ORG-002','PABEROLA Steps','Footwear') on conflict do nothing;
insert into public.branches(branch_id,org_id,branch_name,address) values
('BRN-004','ORG-002','Steps Main Store','Lacson St., Bacolod City, Negros Occidental'),
('BRN-005','ORG-002','Steps Branch 2','Talisay City, Negros Occidental') on conflict do nothing;
insert into public.roles(role_id,role_name,description) values
('ROL-002','Organization Manager','Organization-wide management; no POS; role/branch/status updates only'),
('ROL-003','Staff','Branch inventory, purchase receiving, online fulfillment; no POS'),
('ROL-004','Cashier','Assigned branch POS and sales history'),
('ROL-005','Supplier','Assigned purchase orders and delivery status'),
('ROL-006','Customer','Storefront, cart, addresses and own order tracking') on conflict do nothing;

create or replace function private.current_role() returns text language sql stable security definer set search_path='' as $$select role_id from public.profiles where user_id=auth.uid() and status='active' limit 1$$;
create or replace function private.current_org() returns text language sql stable security definer set search_path='' as $$select org_id from public.profiles where user_id=auth.uid() and status='active' limit 1$$;
create or replace function private.current_branch() returns text language sql stable security definer set search_path='' as $$select branch_id from public.profiles where user_id=auth.uid() and status='active' limit 1$$;
create or replace function private.is_manager() returns boolean language sql stable security definer set search_path='' as $$select coalesce(private.current_role()='ROL-002',false)$$;
create or replace function private.is_staff_manager() returns boolean language sql stable security definer set search_path='' as $$select coalesce(private.current_role() in('ROL-002','ROL-003'),false)$$;
revoke all on all functions in schema private from public,anon;
grant execute on all functions in schema private to authenticated;
grant execute on function private.current_role() to anon;
grant execute on function private.is_staff_manager() to anon;

create or replace function private.handle_new_user() returns trigger language plpgsql security definer set search_path='' as $$
declare n text; c text;
begin
 n:=coalesce(new.raw_user_meta_data->>'full_name',split_part(coalesce(new.email,''),'@',1),'Customer');
 insert into public.profiles(user_id,org_id,role_id,full_name) values(new.id,'ORG-002','ROL-006',n) on conflict do nothing;
 c:='CUS-'||upper(substr(replace(new.id::text,'-',''),1,10));
 insert into public.customers(user_id,customer_code) values(new.id,c) on conflict(user_id) do nothing;
 return new;
end$$;
revoke all on function private.handle_new_user() from public,anon,authenticated;
create trigger on_auth_user_created_paberola after insert on auth.users for each row execute function private.handle_new_user();

create or replace function private.manager_update_user_access(p_user_id uuid,p_role_id text,p_branch_id text,p_status text) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_manager() then raise exception 'Only Organization Manager can update access'; end if;
 if p_role_id not in('ROL-002','ROL-003','ROL-004','ROL-005','ROL-006') or p_status not in('active','inactive','suspended') then raise exception 'Invalid access values'; end if;
 if p_role_id in('ROL-003','ROL-004') and p_branch_id is null then raise exception 'Branch assignment required'; end if;
 if p_role_id not in('ROL-003','ROL-004') then p_branch_id:=null; end if;
 if p_user_id=auth.uid() and p_status<>'active' then raise exception 'Cannot deactivate own account'; end if;
 update public.profiles set role_id=p_role_id,branch_id=p_branch_id,status=p_status,updated_at=now() where user_id=p_user_id and org_id=private.current_org();
 if not found then raise exception 'Profile not found'; end if;
 insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details) values(private.current_org(),auth.uid(),'user_access_updated','profile',p_user_id::text,jsonb_build_object('role_id',p_role_id,'branch_id',p_branch_id,'status',p_status));
end$$;
revoke all on function private.manager_update_user_access(uuid,text,text,text) from public,anon;
grant execute on function private.manager_update_user_access(uuid,text,text,text) to authenticated;

do $$ declare t text; begin foreach t in array array['organizations','branches','roles','suppliers','profiles','customers','customer_addresses','products','product_colorways','product_sizes','product_images','inventory','inventory_movements','purchase_orders','purchase_order_items','orders','order_items','order_status_history','payments','payment_logs','carts','cart_items','notifications','audit_logs'] loop execute format('alter table public.%I enable row level security',t); end loop; end $$;
grant select on public.organizations,public.branches,public.roles,public.products,public.product_colorways,public.product_sizes,public.product_images to anon,authenticated;
grant select on public.profiles,public.customers,public.suppliers,public.customer_addresses,public.inventory,public.inventory_movements,public.purchase_orders,public.purchase_order_items,public.orders,public.order_items,public.order_status_history,public.payments,public.payment_logs,public.carts,public.cart_items,public.notifications,public.audit_logs to authenticated;
grant update(full_name,phone,avatar_path) on public.profiles to authenticated;
grant select,insert,update,delete on public.customer_addresses,public.carts,public.cart_items to authenticated;
grant insert,update,delete on public.products,public.product_colorways,public.product_sizes,public.product_images,public.suppliers,public.purchase_orders,public.purchase_order_items to authenticated;
grant insert on public.inventory_movements,public.order_status_history,public.payments,public.audit_logs to authenticated;
grant update(status,fulfillment_status,updated_at) on public.orders to authenticated;
grant update(read_at) on public.notifications to authenticated;

create policy org_select on public.organizations for select to authenticated using(org_id=private.current_org());
create policy org_manager_update on public.organizations for update to authenticated using(private.is_manager() and org_id=private.current_org()) with check(private.is_manager() and org_id=private.current_org());
create policy branches_select on public.branches for select to authenticated using(org_id=private.current_org());
create policy branches_manager_all on public.branches for all to authenticated using(private.is_manager() and org_id=private.current_org()) with check(private.is_manager() and org_id=private.current_org());
create policy roles_select on public.roles for select to authenticated using(true);
create policy profiles_select_self_manager on public.profiles for select to authenticated using(user_id=auth.uid() or (private.is_manager() and org_id=private.current_org()));
create policy profiles_update_self on public.profiles for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy suppliers_manager_all on public.suppliers for all to authenticated using(private.is_manager()) with check(private.is_manager());
create policy suppliers_supplier_select on public.suppliers for select to authenticated using(user_id=auth.uid());
create policy customers_self_select on public.customers for select to authenticated using(user_id=auth.uid() or private.is_manager());
create policy addresses_self_all on public.customer_addresses for all to authenticated using(customer_id in(select id from public.customers where user_id=auth.uid())) with check(customer_id in(select id from public.customers where user_id=auth.uid()));

create policy products_public_select on public.products for select to anon,authenticated using(status='active' or private.is_staff_manager());
create policy products_manager_all on public.products for all to authenticated using(private.is_manager() and org_id=private.current_org()) with check(private.is_manager() and org_id=private.current_org());
create policy colorways_public_select on public.product_colorways for select to anon,authenticated using(exists(select 1 from public.products p where p.id=product_id and p.status='active') or private.is_staff_manager());
create policy colorways_manager_all on public.product_colorways for all to authenticated using(private.is_manager()) with check(private.is_manager());
create policy sizes_public_select on public.product_sizes for select to anon,authenticated using(exists(select 1 from public.products p where p.id=product_id and p.status='active') or private.is_staff_manager());
create policy sizes_manager_all on public.product_sizes for all to authenticated using(private.is_manager()) with check(private.is_manager());
create policy images_public_select on public.product_images for select to anon,authenticated using(exists(select 1 from public.products p where p.id=product_id and p.status='active') or private.is_staff_manager());
create policy images_staff_all on public.product_images for all to authenticated using(private.is_staff_manager()) with check(private.is_staff_manager());

create policy inventory_branch_select on public.inventory for select to authenticated using(private.is_manager() or (branch_id=private.current_branch() and private.current_role() in('ROL-003','ROL-004')));
create policy movements_branch_select on public.inventory_movements for select to authenticated using(private.is_manager() or (branch_id=private.current_branch() and private.current_role() in('ROL-003','ROL-004')));
create policy po_assigned_select on public.purchase_orders for select to authenticated using(private.is_manager() or (private.current_role()='ROL-003' and branch_id=private.current_branch()) or supplier_id in(select id from public.suppliers where user_id=auth.uid()));
create policy po_manager_staff_all on public.purchase_orders for all to authenticated using(private.is_manager() or (private.current_role()='ROL-003' and branch_id=private.current_branch())) with check(private.is_manager() or (private.current_role()='ROL-003' and branch_id=private.current_branch()));
create policy poi_assigned_select on public.purchase_order_items for select to authenticated using(exists(select 1 from public.purchase_orders po where po.id=purchase_order_id and (private.is_manager() or (private.current_role()='ROL-003' and po.branch_id=private.current_branch()) or po.supplier_id in(select id from public.suppliers where user_id=auth.uid()))));
create policy poi_manager_staff_all on public.purchase_order_items for all to authenticated using(exists(select 1 from public.purchase_orders po where po.id=purchase_order_id and (private.is_manager() or (private.current_role()='ROL-003' and po.branch_id=private.current_branch()))) ) with check(exists(select 1 from public.purchase_orders po where po.id=purchase_order_id and (private.is_manager() or (private.current_role()='ROL-003' and po.branch_id=private.current_branch()))) );

create policy orders_related_select on public.orders for select to authenticated using(customer_id in(select id from public.customers where user_id=auth.uid()) or private.is_manager() or (private.current_role()='ROL-003' and source='online' and branch_id=private.current_branch()) or (private.current_role()='ROL-004' and source='pos' and branch_id=private.current_branch()));
create policy orders_staff_fulfill on public.orders for update to authenticated using(private.current_role()='ROL-003' and source='online' and branch_id=private.current_branch()) with check(private.current_role()='ROL-003' and source='online' and branch_id=private.current_branch());
create policy order_items_related_select on public.order_items for select to authenticated using(exists(select 1 from public.orders o where o.id=order_id and (o.customer_id in(select id from public.customers where user_id=auth.uid()) or private.is_manager() or (o.branch_id=private.current_branch() and private.current_role() in('ROL-003','ROL-004')))));
create policy order_history_related_select on public.order_status_history for select to authenticated using(exists(select 1 from public.orders o where o.id=order_id and (o.customer_id in(select id from public.customers where user_id=auth.uid()) or private.is_manager() or (o.branch_id=private.current_branch() and private.current_role()='ROL-003'))));
create policy order_history_staff_insert on public.order_status_history for insert to authenticated with check(private.current_role()='ROL-003' and exists(select 1 from public.orders o where o.id=order_id and o.branch_id=private.current_branch() and o.source='online'));
create policy payments_related_select on public.payments for select to authenticated using(exists(select 1 from public.orders o where o.id=order_id and (o.customer_id in(select id from public.customers where user_id=auth.uid()) or private.is_manager() or (o.branch_id=private.current_branch() and private.current_role() in('ROL-003','ROL-004')))));
create policy payments_customer_insert on public.payments for insert to authenticated with check(status='pending' and exists(select 1 from public.orders o where o.id=order_id and o.customer_id in(select id from public.customers where user_id=auth.uid())));
create policy payment_logs_manager_select on public.payment_logs for select to authenticated using(private.is_manager());
create policy carts_customer_all on public.carts for all to authenticated using(customer_id in(select id from public.customers where user_id=auth.uid())) with check(customer_id in(select id from public.customers where user_id=auth.uid()));
create policy cart_items_customer_all on public.cart_items for all to authenticated using(exists(select 1 from public.carts c join public.customers cu on cu.id=c.customer_id where c.id=cart_id and cu.user_id=auth.uid())) with check(exists(select 1 from public.carts c join public.customers cu on cu.id=c.customer_id where c.id=cart_id and cu.user_id=auth.uid()));
create policy notifications_self_select on public.notifications for select to authenticated using(user_id=auth.uid());
create policy notifications_self_update on public.notifications for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy audit_manager_select on public.audit_logs for select to authenticated using(private.is_manager());
create policy audit_actor_insert on public.audit_logs for insert to authenticated with check(actor_id=auth.uid());

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
('product-images','product-images',true,5242880,array['image/jpeg','image/png','image/webp']),
('profile-avatars','profile-avatars',false,2097152,array['image/jpeg','image/png','image/webp']) on conflict(id) do nothing;
create policy product_images_public_storage_read on storage.objects for select to anon,authenticated using(bucket_id='product-images');
create policy product_images_staff_storage_insert on storage.objects for insert to authenticated with check(bucket_id='product-images' and private.is_staff_manager());
create policy product_images_staff_storage_update on storage.objects for update to authenticated using(bucket_id='product-images' and private.is_staff_manager()) with check(bucket_id='product-images' and private.is_staff_manager());
create policy product_images_manager_storage_delete on storage.objects for delete to authenticated using(bucket_id='product-images' and private.is_manager());
create policy avatar_owner_storage_select on storage.objects for select to authenticated using(bucket_id='profile-avatars' and (storage.foldername(name))[1]=auth.uid()::text);
create policy avatar_owner_storage_insert on storage.objects for insert to authenticated with check(bucket_id='profile-avatars' and (storage.foldername(name))[1]=auth.uid()::text);
create policy avatar_owner_storage_update on storage.objects for update to authenticated using(bucket_id='profile-avatars' and (storage.foldername(name))[1]=auth.uid()::text) with check(bucket_id='profile-avatars' and (storage.foldername(name))[1]=auth.uid()::text);
create policy avatar_owner_storage_delete on storage.objects for delete to authenticated using(bucket_id='profile-avatars' and (storage.foldername(name))[1]=auth.uid()::text);

-- Unsafe direct order/inventory writes stay disabled until atomic RPC workflows are installed.
revoke insert on public.orders,public.order_items from authenticated;
revoke insert,update,delete on public.inventory from authenticated;
revoke insert on public.inventory_movements from authenticated;
revoke execute on function public.rls_auto_enable() from public,anon,authenticated;
create index if not exists idx_audit_logs_actor_id on public.audit_logs(actor_id);
create index if not exists idx_branches_org_id on public.branches(org_id);
create index if not exists idx_customer_addresses_customer_id on public.customer_addresses(customer_id);
create index if not exists idx_inventory_size_id on public.inventory(size_id);
create index if not exists idx_inventory_movements_performed_by on public.inventory_movements(performed_by);
create index if not exists idx_order_status_history_changed_by on public.order_status_history(changed_by);
create index if not exists idx_payment_logs_payment_id on public.payment_logs(payment_id);
create index if not exists idx_product_images_colorway_id on public.product_images(colorway_id);
create index if not exists idx_product_images_uploaded_by on public.product_images(uploaded_by);
create index if not exists idx_products_created_by on public.products(created_by);
create index if not exists idx_profiles_branch_id on public.profiles(branch_id);
create index if not exists idx_profiles_role_id on public.profiles(role_id);
create index if not exists idx_purchase_order_items_purchase_order_id on public.purchase_order_items(purchase_order_id);
