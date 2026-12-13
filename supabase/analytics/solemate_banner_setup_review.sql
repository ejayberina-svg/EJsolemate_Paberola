-- REVIEW ONLY: apply in an isolated database before production authorization.
begin;
create table if not exists public.solemate_banners(
 org_id text not null check(org_id='ORG-002'),
 slot text not null check(slot in ('draft','published')),
 config jsonb not null check(jsonb_typeof(config)='object' and octet_length(config::text)<=8192),
 primary key(org_id,slot)
);
alter table public.solemate_banners enable row level security;
revoke all on public.solemate_banners from public,anon,authenticated;
grant select on public.solemate_banners to anon,authenticated;
grant insert,update on public.solemate_banners to authenticated;
do $policy$
begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='solemate_banners' and policyname='solemate_published_read') then
 create policy solemate_published_read on public.solemate_banners for select to anon,authenticated using (org_id='ORG-002' and slot='published' and config->>'active'='true');
 create policy solemate_manager_read on public.solemate_banners for select to authenticated using (org_id='ORG-002' and (select private.is_manager()) and (select private.current_org())=org_id);
 create policy solemate_manager_insert on public.solemate_banners for insert to authenticated with check (org_id='ORG-002' and (select private.is_manager()) and (select private.current_org())=org_id);
 create policy solemate_manager_update on public.solemate_banners for update to authenticated using (org_id='ORG-002' and (select private.is_manager()) and (select private.current_org())=org_id) with check (org_id='ORG-002' and (select private.is_manager()) and (select private.current_org())=org_id);
 end if;
end $policy$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('solemate-banner-images','solemate-banner-images',true,500000,array['image/jpeg','image/png','image/webp']),
 ('solemate-banner-videos','solemate-banner-videos',true,5000000,array['video/mp4'])
 on conflict(id) do nothing;
do $policy$
begin
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='solemate_banner_manager_list') then
 create policy solemate_banner_manager_list on storage.objects for select to authenticated using (bucket_id in ('solemate-banner-images','solemate-banner-videos') and (storage.foldername(name))[1]='ORG-002' and (select private.is_manager()) and (select private.current_org())='ORG-002');
 create policy solemate_banner_manager_insert on storage.objects for insert to authenticated with check ((select private.is_manager()) and (select private.current_org())='ORG-002' and ((bucket_id='solemate-banner-images' and name ~ '^ORG-002/[a-f0-9]{64}\.(jpg|png|webp)$') or (bucket_id='solemate-banner-videos' and name ~ '^ORG-002/[a-f0-9]{64}\.mp4$')));
 end if;
end $policy$;
commit;
