create or replace function public.customer_add_to_cart(p_product_id text,p_size_id uuid,p_colorway_id uuid,p_quantity integer default 1)
returns uuid language plpgsql security invoker set search_path=''
as $$
declare v_customer uuid;v_cart uuid;v_item uuid;
begin
 if auth.uid() is null or private.current_role()<>'ROL-006' then raise exception 'Customer sign-in required'; end if;
 if p_quantity<1 or p_quantity>20 then raise exception 'Quantity must be between 1 and 20'; end if;
 if not exists(select 1 from public.products where id=p_product_id and org_id=private.current_org() and status='active') then raise exception 'Product is unavailable'; end if;
 if not exists(select 1 from public.product_sizes where id=p_size_id and product_id=p_product_id) then raise exception 'Choose a valid size'; end if;
 if not exists(select 1 from public.product_colorways where id=p_colorway_id and product_id=p_product_id) then raise exception 'Choose a valid colorway'; end if;
 select id into v_customer from public.customers where user_id=auth.uid();
 if v_customer is null then raise exception 'Customer profile was not found'; end if;
 insert into public.carts(customer_id) values(v_customer) on conflict(customer_id) do update set updated_at=now() returning id into v_cart;
 insert into public.cart_items(cart_id,product_id,colorway_id,size_id,quantity)
 values(v_cart,p_product_id,p_colorway_id,p_size_id,p_quantity)
 on conflict(cart_id,product_id,colorway_id,size_id) do update set quantity=public.cart_items.quantity+excluded.quantity,updated_at=now()
 returning id into v_item;
 return v_item;
end $$;
revoke all on function public.customer_add_to_cart(text,uuid,uuid,integer) from public,anon;
grant execute on function public.customer_add_to_cart(text,uuid,uuid,integer) to authenticated;
