-- Single small shop preview. No browser role may access the encrypted state.
begin;
create table public.suraj_preview (
  id smallint primary key check (id = 1),
  revision bigint not null default 0 check (revision >= 0),
  payload text,
  check ((revision = 0 and payload is null) or (revision > 0 and payload is not null))
);
alter table public.suraj_preview enable row level security;
revoke all on public.suraj_preview from public, anon, authenticated, service_role;
grant select, update on public.suraj_preview to service_role;
insert into public.suraj_preview(id) values (1);
commit;
