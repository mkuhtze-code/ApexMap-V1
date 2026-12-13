-- ApexMap — Shared pricing catalogue and dynamic matrix
-- Safe to run in Supabase SQL Editor (idempotent).

create table if not exists public.pricing_catalogue (
  id text primary key default 'default',
  catalogue jsonb,
  matrix jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_pricing_catalogue_updated_at on public.pricing_catalogue;
create trigger trg_pricing_catalogue_updated_at
  before update on public.pricing_catalogue
  for each row execute function public.set_updated_at();

alter table public.pricing_catalogue enable row level security;

-- Pricing rates can only change for Admin and Estimator roles.
create or replace function public.is_pricing_editor()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_active
      and p.role_default in ('admin', 'estimator')
  );
$$;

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

insert into public.pricing_catalogue (id)
values ('default')
on conflict (id) do nothing;
