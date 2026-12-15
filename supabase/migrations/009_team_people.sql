-- ApexMap Teams Step 1 — People and access
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- Adds contact details to the existing profile row. No table is replaced and
-- no existing column changes type or meaning. Both columns are nullable, so
-- existing accounts keep working without a backfill.

alter table public.profiles
  add column if not exists phone text;

alter table public.profiles
  add column if not exists lbp_number text;

comment on column public.profiles.phone is
  'Optional contact phone shown on the Team screen. Null means not recorded.';

comment on column public.profiles.lbp_number is
  'Optional Licensed Building Practitioner number. Null means not recorded.';

-- The Team screen reads profiles by email and role. The email index already
-- exists in 001_operational_foundation.sql. This index helps role filters.
create index if not exists idx_profiles_role_active
  on public.profiles (role_default, is_active);
