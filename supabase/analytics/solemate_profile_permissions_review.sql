-- REVIEW ONLY. Test on isolated Supabase, obtain production authorization before applying.
-- Current self-profile RLS restricts rows, but broad UPDATE grants also cover authorization fields.
-- Existing account UI directly updates full_name, phone, avatar_path and updated_at.
-- Manager access changes use the existing guarded manager_update_user_access RPC.
begin;
revoke update on table public.profiles from public, anon, authenticated;
revoke update (user_id,org_id,role_id,branch_id,status,user_code,created_at,updated_at,full_name,phone,avatar_path) on public.profiles from public, anon, authenticated;
grant update (full_name,phone,avatar_path,updated_at) on public.profiles to authenticated;
-- Assert effective privileges, including inherited grants, before committing.
do $check$
declare c text;
begin
 foreach c in array array['user_id','org_id','role_id','branch_id','status','user_code','created_at'] loop
  if has_column_privilege('authenticated','public.profiles',c,'UPDATE') or has_column_privilege('anon','public.profiles',c,'UPDATE') then
   raise exception 'Unexpected effective update privilege for protected profile column %',c;
  end if;
 end loop;
 foreach c in array array['full_name','phone','avatar_path','updated_at'] loop
  if not has_column_privilege('authenticated','public.profiles',c,'UPDATE') then
   raise exception 'Missing account settings privilege for %',c;
  end if;
 end loop;
end $check$;
commit;
