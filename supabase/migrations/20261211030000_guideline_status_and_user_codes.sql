-- Align ORG-002 record statuses and human-readable user codes with the PABEROLA master guidelines.
-- No business records are hard-deleted by this migration.

alter table public.products drop constraint if exists products_status_check;
alter table public.products
  add constraint products_status_check
  check (status in ('active', 'inactive'));

alter table public.profiles drop constraint if exists profiles_status_check;
alter table public.profiles
  add constraint profiles_status_check
  check (status in ('active', 'inactive'));

alter table public.suppliers drop constraint if exists suppliers_status_check;
alter table public.suppliers
  add constraint suppliers_status_check
  check (status in ('active', 'inactive'));

create sequence if not exists public.steps_user_code_seq start with 2000;

alter table public.profiles
  add column if not exists user_code text;

with numbered as (
  select user_id,
         case
           when role_id = 'ROL-002' then 'USR-0003'
           else 'USR-' || lpad((1999 + row_number() over (order by created_at, user_id))::text, 4, '0')
         end as assigned_code
  from public.profiles
)
update public.profiles p
set user_code = numbered.assigned_code
from numbered
where p.user_id = numbered.user_id
  and p.user_code is null;

select setval(
  'public.steps_user_code_seq',
  greatest(
    2000,
    coalesce((
      select max(substring(user_code from '^USR-([0-9]+)$')::bigint)
      from public.profiles
      where user_code ~ '^USR-[0-9]+$'
        and user_code <> 'USR-0003'
    ), 1999) + 1
  ),
  false
);

alter table public.profiles
  alter column user_code set default ('USR-' || lpad(nextval('public.steps_user_code_seq')::text, 4, '0'));

create unique index if not exists profiles_user_code_uidx
  on public.profiles(user_code);

alter table public.profiles
  add constraint profiles_user_code_format_check
  check (user_code = 'USR-0003' or user_code ~ '^USR-2[0-9]{3,}$');

