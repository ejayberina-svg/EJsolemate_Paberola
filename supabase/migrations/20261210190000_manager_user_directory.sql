-- Manager-only user directory and guarded role assignment API.
create or replace function public.manager_user_directory()
returns table (
  user_id uuid, email text, full_name text, role_id text, role_name text,
  branch_id text, branch_name text, status text, created_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_manager() then
    raise exception 'Only Organization Manager can view the user directory';
  end if;
  return query
  select p.user_id, u.email::text, p.full_name, p.role_id, r.role_name,
         p.branch_id, b.branch_name, p.status, p.created_at
  from public.profiles p
  join auth.users u on u.id = p.user_id
  join public.roles r on r.role_id = p.role_id
  left join public.branches b on b.branch_id = p.branch_id
  where p.org_id = private.current_org()
  order by p.created_at desc;
end;
$$;
revoke all on function public.manager_user_directory() from public, anon;
grant execute on function public.manager_user_directory() to authenticated;

create or replace function public.manager_update_user_access(
  p_user_id uuid, p_role_id text, p_branch_id text, p_status text
)
returns void language sql security invoker set search_path = ''
as $$ select private.manager_update_user_access(p_user_id,p_role_id,p_branch_id,p_status); $$;
revoke all on function public.manager_update_user_access(uuid,text,text,text) from public, anon;
grant execute on function public.manager_update_user_access(uuid,text,text,text) to authenticated;
