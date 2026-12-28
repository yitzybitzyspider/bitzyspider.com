-- Private pages (D-101): the calendar and the health page read one row each from here, signed in as the owner only.
-- An agent on the Mac writes the rows with the service key. The browser may read and nothing else. The site repo is
-- public, so his health figures, his calendar and his picture live here and never in a file.
create table public.hq_pages (
  name       text primary key check (name in ('calendar', 'health', 'health-picture')),
  data       jsonb not null check (pg_column_size(data) < 2000000),
  updated_at timestamptz not null default now()
);
alter table public.hq_pages enable row level security;
revoke all on public.hq_pages from public, anon, authenticated, service_role;
grant select on public.hq_pages to authenticated;
grant select, insert, update on public.hq_pages to service_role;
create policy hq_pages_owner_select on public.hq_pages for select to authenticated using (public.hq_is_owner());
