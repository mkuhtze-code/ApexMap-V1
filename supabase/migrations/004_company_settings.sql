-- ApexMap Operational Foundation — Workspace Company Settings
-- Safe to run in Supabase SQL Editor (idempotent).

create table if not exists public.company_settings (
  id text primary key default 'default',
  version integer not null default 1,
  settings jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_company_settings_updated_at on public.company_settings;
create trigger trg_company_settings_updated_at
  before update on public.company_settings
  for each row execute function public.set_updated_at();

alter table public.company_settings enable row level security;

drop policy if exists "Active staff can read company settings" on public.company_settings;
create policy "Active staff can read company settings"
  on public.company_settings
  for select
  to authenticated
  using (public.is_active_user());

drop policy if exists "Admins can insert company settings" on public.company_settings;
create policy "Admins can insert company settings"
  on public.company_settings
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admins can update company settings" on public.company_settings;
create policy "Admins can update company settings"
  on public.company_settings
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());
