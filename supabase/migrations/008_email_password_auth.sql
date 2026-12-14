-- ApexMap Stage 4 — Email + Password Sign-In
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- Email and password accounts create an auth.users row exactly like Google
-- accounts do. 001_operational_foundation.sql already syncs that row into
-- public.profiles with a trigger. This migration:
--   1. Re-creates that trigger, so this file works when 001 has not been run.
--   2. Adds a narrow self-insert policy on public.profiles, so a new account can
--      create its own profile row if the trigger is missing.
--
-- No table or column changes. Users can only insert their own row, only as
-- 'client' or 'estimator', so this never grants admin access.

-- ---------------------------------------------------------------------------
-- 1. AUTH USER -> PROFILE SYNC (re-created idempotently)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_avatar text;
begin
  v_name := coalesce(
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    split_part(coalesce(new.email, ''), '@', 1)
  );
  v_avatar := coalesce(
    new.raw_user_meta_data ->> 'avatar_url',
    new.raw_user_meta_data ->> 'picture'
  );

  insert into public.profiles (id, full_name, email, avatar_url, role_default, is_active)
  values (new.id, v_name, coalesce(new.email, ''), v_avatar, 'estimator', true)
  on conflict (id) do update
    set full_name = case when excluded.full_name <> '' then excluded.full_name else public.profiles.full_name end,
        email = case when excluded.email <> '' then excluded.email else public.profiles.email end,
        avatar_url = coalesce(excluded.avatar_url, public.profiles.avatar_url),
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- 2. PROFILE SELF-INSERT FOR NEW EMAIL ACCOUNTS
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles
  for insert to authenticated
  with check (
    id = auth.uid()
    and is_active = true
    and role_default in ('client', 'estimator')
  );
