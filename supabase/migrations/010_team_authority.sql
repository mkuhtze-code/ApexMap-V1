-- ApexMap Teams Step 2 — Per-person authority
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- Adds one jsonb column to the existing profile row. Only overrides are stored.
-- An empty object means "use the role default". Existing accounts read as {}
-- and keep the role defaults, so no backfill is needed.

alter table public.profiles
  add column if not exists authority_overrides jsonb not null default '{}'::jsonb;

comment on column public.profiles.authority_overrides is
  'Per-person switches on top of the role. Empty object means use role defaults.';

-- Stop a non-object value from being stored.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_authority_overrides_object'
  ) then
    alter table public.profiles
      add constraint profiles_authority_overrides_object
      check (jsonb_typeof(authority_overrides) = 'object');
  end if;
end
$$;
