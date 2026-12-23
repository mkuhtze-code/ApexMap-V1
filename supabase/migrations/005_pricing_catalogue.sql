-- 005 Pricing catalogue (shared price book)
--
-- Safe to run more than once and safe on a live project with real jobs.
-- It only creates or completes the shared price book table, trigger, RLS
-- policies and the single default row. It never deletes or rewrites jobs,
-- quotes, orders or an existing price book value.
--
-- The live Apex back office reads and writes this table. When the table or
-- the default row is missing, the app stops quoting and ordering and says so.

-- ---------------------------------------------------------------------------
-- 1. Shared timestamp helper (same definition as 001, safe to replace)
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Pricing catalogue table (one shared row, id = 'default')
-- ---------------------------------------------------------------------------
create table if not exists public.pricing_catalogue (
  id text primary key default 'default',
  catalogue jsonb,
  matrix jsonb,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Complete a partially created table without touching existing values.
alter table public.pricing_catalogue add column if not exists catalogue jsonb;
alter table public.pricing_catalogue add column if not exists matrix jsonb;
alter table public.pricing_catalogue add column if not exists updated_by uuid;
alter table public.pricing_catalogue add column if not exists created_at timestamptz not null default now();
alter table public.pricing_catalogue add column if not exists updated_at timestamptz not null default now();

-- ---------------------------------------------------------------------------
-- 3. Updated-at trigger
-- ---------------------------------------------------------------------------
drop trigger if exists trg_pricing_catalogue_updated_at on public.pricing_catalogue;
create trigger trg_pricing_catalogue_updated_at
  before update on public.pricing_catalogue
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Row level security helpers
-- ---------------------------------------------------------------------------
-- Same active-staff check used by the rest of the operational tables.
create or replace function public.is_active_user()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if to_regclass('public.profiles') is null then
    return false;
  end if;
  return exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_active = true
  );
end;
$$;

-- Pricing rates can only change for active Admin and Estimator roles.
-- The to_regclass guard keeps this function safe to create before profiles
-- exists in a fresh environment; it simply returns false until setup is done.
create or replace function public.is_pricing_editor()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if to_regclass('public.profiles') is null then
    return false;
  end if;
  return exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_active
      and p.role_default in ('admin', 'estimator')
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. RLS policies (drop and recreate so reruns stay idempotent)
-- ---------------------------------------------------------------------------
alter table public.pricing_catalogue enable row level security;

drop policy if exists "Active staff can read pricing catalogue" on public.pricing_catalogue;
create policy "Active staff can read pricing catalogue"
  on public.pricing_catalogue
  for select
  to authenticated
  using (public.is_active_user());

drop policy if exists "Pricing editors can insert pricing catalogue" on public.pricing_catalogue;
create policy "Pricing editors can insert pricing catalogue"
  on public.pricing_catalogue
  for insert
  to authenticated
  with check (public.is_pricing_editor());

drop policy if exists "Pricing editors can update pricing catalogue" on public.pricing_catalogue;
create policy "Pricing editors can update pricing catalogue"
  on public.pricing_catalogue
  for update
  to authenticated
  using (public.is_pricing_editor())
  with check (public.is_pricing_editor());

grant select, insert, update on table public.pricing_catalogue to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Seed the single shared row. Existing price book data is never changed.
-- ---------------------------------------------------------------------------
insert into public.pricing_catalogue (id)
values ('default')
on conflict (id) do nothing;
