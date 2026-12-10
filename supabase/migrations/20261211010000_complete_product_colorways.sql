-- Complete the prototype catalog and standardize every model to four selectable colorways.
-- Illustrative catalog attributes only; this does not claim that new stock physically exists.
insert into public.products(id,org_id,name,category,brand,gender,description,cost_price,retail_price,status)
values
('FTW-P-0006','ORG-002','Nimbus Junior Velocity','Sneakers','Nimbus','kids','Breathable Knit & Suede',850,1499,'inactive'),
('FTW-P-0014','ORG-002','Oakline Lug-Sole Chelsea','Boots','Oakline','men','Polished Calf & Commando',2800,4699,'inactive'),
('FTW-P-0018','ORG-002','Solemate EJ1 Carbon High','Sneakers','Solemate','unisex','Full-Grain Leather & TPU',2650,4499,'active')
on conflict(id) do nothing;

insert into public.product_sizes(product_id,size_label,sort_order)
select p.id, 'US '||n, n-4 from public.products p cross join generate_series(5,13) n
where p.org_id='ORG-002' on conflict(product_id,size_label) do nothing;

insert into public.product_colorways(product_id,color_name,color_hex) values
('FTW-P-0001','Cobalt/Black','#1746A2'),('FTW-P-0001','Triple White','#F4F5F7'),('FTW-P-0001','Graphite/Volt','#4B5563'),('FTW-P-0001','Ice Blue','#9CCCEB'),
('FTW-P-0002','Cloud White','#F3F4F6'),('FTW-P-0002','Sandstone','#C8B49A'),('FTW-P-0002','Midnight Navy','#182747'),('FTW-P-0002','Rose Taupe','#A98F8A'),
('FTW-P-0003','Black/Charcoal','#25272A'),('FTW-P-0003','Olive/Black','#556044'),('FTW-P-0003','Desert Tan','#C2A078'),('FTW-P-0003','Slate Grey','#69727D'),
('FTW-P-0004','Espresso Brown','#4A2D22'),('FTW-P-0004','Classic Black','#171717'),('FTW-P-0004','Cognac','#A45E32'),('FTW-P-0004','Burgundy','#641E32'),
('FTW-P-0005','Graphite Grey','#555B62'),('FTW-P-0005','Triple Black','#171717'),('FTW-P-0005','Bone White','#E7E0D2'),('FTW-P-0005','Sage Green','#87947C'),
('FTW-P-0006','Cloud White','#F3F4F6'),('FTW-P-0006','Royal Blue','#2455A4'),('FTW-P-0006','Pink/White','#E8A9B8'),('FTW-P-0006','Black/Neon','#202326'),
('FTW-P-0007','Crimson Volt','#C3293A'),('FTW-P-0007','Cobalt/Black','#1746A2'),('FTW-P-0007','Solar Yellow','#E6C83E'),('FTW-P-0007','Triple White','#F4F5F7'),
('FTW-P-0008','Stealth Carbon','#343A40'),('FTW-P-0008','Electric Ice','#A8D7E8'),('FTW-P-0008','Racing Red','#C52B35'),('FTW-P-0008','Silver/Black','#9299A1'),
('FTW-P-0009','Dark Earth','#5B4636'),('FTW-P-0009','Forest Green','#344D3D'),('FTW-P-0009','Black/Orange','#242424'),('FTW-P-0009','Sandstone','#C8B49A'),
('FTW-P-0010','Obsidian Black','#171717'),('FTW-P-0010','Walnut Brown','#68452F'),('FTW-P-0010','Stone Grey','#888A8D'),('FTW-P-0010','Olive','#66704B'),
('FTW-P-0011','Sandstone','#C8B49A'),('FTW-P-0011','Classic Black','#171717'),('FTW-P-0011','Taupe','#A89A88'),('FTW-P-0011','Moss Green','#66745A'),
('FTW-P-0012','Arctic Silver','#B9C0C8'),('FTW-P-0012','White/Blue','#E8EDF2'),('FTW-P-0012','Rose Gold','#B9877B'),('FTW-P-0012','Black/Silver','#42474D'),
('FTW-P-0013','Cloud White','#F3F4F6'),('FTW-P-0013','Blush Pink','#E6B7C2'),('FTW-P-0013','Navy/White','#263B60'),('FTW-P-0013','Classic Black','#171717'),
('FTW-P-0014','Classic Black','#171717'),('FTW-P-0014','Dark Brown','#4A3026'),('FTW-P-0014','Walnut','#725039'),('FTW-P-0014','Tan','#B88A5A'),
('FTW-P-0015','Oxblood','#641E32'),('FTW-P-0015','Black Patent','#171717'),('FTW-P-0015','Ivory','#E9E1D0'),('FTW-P-0015','Navy','#263B60'),
('FTW-P-0016','Olive Drab','#626B43'),('FTW-P-0016','Classic Black','#171717'),('FTW-P-0016','Coral/Teal','#D77F72'),('FTW-P-0016','Sand','#C8B49A'),
('FTW-P-0017','Electric Blue','#2463B5'),('FTW-P-0017','Silver/White','#BFC6CE'),('FTW-P-0017','Pink/White','#E8A9B8'),('FTW-P-0017','Black/Volt','#222629'),
('FTW-P-0018','Triple Black','#171717'),('FTW-P-0018','White/Carbon','#E9ECEF'),('FTW-P-0018','Cobalt/Red','#1746A2'),('FTW-P-0018','Sandstone','#C8B49A')
on conflict(product_id,color_name) do update set color_hex=excluded.color_hex;

create or replace function public.manager_create_product(
 p_name text,p_category text,p_brand text,p_gender text,p_description text,
 p_cost_price numeric,p_retail_price numeric,p_sizes text[],p_colors text[]
) returns text language plpgsql security invoker set search_path=''
as $$
declare v_id text; v_next integer; v_color_count integer;
begin
 if auth.uid() is null or not private.is_manager() then raise exception 'Manager access required'; end if;
 if nullif(trim(p_name),'') is null or nullif(trim(p_category),'') is null or nullif(trim(p_brand),'') is null then raise exception 'Name, category, and brand are required'; end if;
 if p_gender not in ('men','women','unisex','kids') then raise exception 'Invalid gender'; end if;
 if p_cost_price < 0 or p_retail_price <= 0 then raise exception 'Enter valid prices'; end if;
 if coalesce(array_length(p_sizes,1),0)=0 then raise exception 'At least one size is required'; end if;
 select count(distinct trim(x)) into v_color_count from unnest(coalesce(p_colors,array[]::text[])) x where trim(x)<>'';
 if v_color_count not between 3 and 4 then raise exception 'Each product must have 3 or 4 unique colorways'; end if;
 perform pg_advisory_xact_lock(hashtext('ORG-002-product-id-sequence'));
 select coalesce(max(substring(id from '^FTW-P-([0-9]+)$')::integer),0)+1 into v_next
 from public.products where org_id=private.current_org() and id ~ '^FTW-P-[0-9]+$';
 v_id:='FTW-P-'||lpad(v_next::text,4,'0');
 insert into public.products(id,org_id,name,category,brand,gender,description,cost_price,retail_price,status,created_by)
 values(v_id,private.current_org(),trim(p_name),trim(p_category),trim(p_brand),p_gender,nullif(trim(coalesce(p_description,'')),''),p_cost_price,p_retail_price,'active',auth.uid());
 insert into public.product_sizes(product_id,size_label,sort_order) select v_id,trim(s),row_number() over() from unnest(p_sizes) s where trim(s)<>'' on conflict(product_id,size_label) do nothing;
 insert into public.product_colorways(product_id,color_name) select v_id,trim(c) from unnest(p_colors) c where trim(c)<>'' on conflict(product_id,color_name) do nothing;
 insert into public.audit_logs(org_id,actor_id,action,entity_type,entity_id,details)
 values(private.current_org(),auth.uid(),'product_created','product',v_id,jsonb_build_object('name',p_name,'category',p_category,'brand',p_brand,'colorway_count',v_color_count));
 return v_id;
end $$;
revoke all on function public.manager_create_product(text,text,text,text,text,numeric,numeric,text[],text[]) from public,anon;
grant execute on function public.manager_create_product(text,text,text,text,text,numeric,numeric,text[],text[]) to authenticated;
