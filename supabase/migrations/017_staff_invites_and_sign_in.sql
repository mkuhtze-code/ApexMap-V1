-- ApexMap Teams Step 4 — Staff invites and sign-in tracking
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- Adds:
--   1. profiles.last_signed_in_at, written after a successful sign-in.
--   2. staff_invites, an admin-only queue of people who have been invited.
--   3. Secure functions to prefill a sign-up, claim an invite after a confirmed
--      sign-in, and record the sign-in time.
--   4. New uninvited sign-ups default to client instead of estimator.
--
-- The invite queue works without SUPABASE_SERVICE_ROLE_KEY: an active Admin can
-- insert an invite through RLS, copy the invite message, and send it themselves.

-- ---------------------------------------------------------------------------
-- 1. SIGN-IN TIMESTAMP
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists last_signed_in_at timestamptz;

comment on column public.profiles.last_signed_in_at is
  'Last successful sign-in recorded by the app. Null means never signed in.';

-- ---------------------------------------------------------------------------
-- 2. STAFF INVITES
-- ---------------------------------------------------------------------------
create table if not exists public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  full_name text not null default '',
  role_default text not null default 'estimator' references public.roles(name),
  phone text,
  lbp_number text,
  invited_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '14 days'),
  accepted_at timestamptz,
  accepted_profile_id uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz
);

create index if not exists idx_staff_invites_email
  on public.staff_invites (lower(email));

-- Only one open invite can exist for an email at a time.
create unique index if not exists idx_staff_invites_pending_email
  on public.staff_invites (lower(email))
  where accepted_at is null and revoked_at is null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'staff_invites_email_not_blank'
  ) then
    alter table public.staff_invites
      add constraint staff_invites_email_not_blank
      check (position('@' in email) > 1);
  end if;
end
$$;

alter table public.staff_invites enable row level security;

drop policy if exists staff_invites_admin_all on public.staff_invites;
create policy staff_invites_admin_all on public.staff_invites
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- 3. NEW ACCOUNTS START AS CLIENT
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
  values (new.id, v_name, coalesce(new.email, ''), v_avatar, 'client', true)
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

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles
  for insert to authenticated
  with check (
    id = auth.uid()
    and is_active = true
    and role_default = 'client'
  );

-- ---------------------------------------------------------------------------
-- 4. SECURE INVITE FUNCTIONS
-- ---------------------------------------------------------------------------

-- Sign-up screen prefill: returns the invited name and role for an open invite.
-- Only exact email matches are returned; nothing is listed.
create or replace function public.get_staff_invite_prefill(p_email text)
returns table (full_name text, role_default text)
language sql
stable
security definer
set search_path = public
as $$
  select si.full_name, si.role_default
  from public.staff_invites si
  where lower(si.email) = lower(trim(coalesce(p_email, '')))
    and si.accepted_at is null
    and si.revoked_at is null
    and si.expires_at > now()
  order by si.created_at desc
  limit 1;
$$;

revoke all on function public.get_staff_invite_prefill(text) from public;
grant execute on function public.get_staff_invite_prefill(text) to anon, authenticated;

-- Claim an invite after a confirmed sign-in. The function uses auth.uid() and
-- the auth user's email, so a caller can only claim their own invite.
create or replace function public.claim_staff_invite()
returns table (claimed boolean, role_default text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_invited timestamptz;
  v_invite public.staff_invites%rowtype;
begin
  if v_uid is null then
    return query select false, null::text;
    return;
  end if;

  select u.email, u.email_confirmed_at, u.invited_at
    into v_email, v_confirmed, v_invited
  from auth.users u
  where u.id = v_uid;

  -- Require a confirmed email (or an accepted admin invite) before applying.
  if v_email is null or (v_confirmed is null and v_invited is null) then
    return query select false, null::text;
    return;
  end if;

  select *
    into v_invite
  from public.staff_invites si
  where lower(si.email) = lower(v_email)
    and si.accepted_at is null
    and si.revoked_at is null
    and si.expires_at > now()
  order by si.created_at desc
  limit 1;

  if not found then
    return query select false, null::text;
    return;
  end if;

  update public.profiles p
    set role_default = v_invite.role_default,
        full_name = case when v_invite.full_name <> '' then v_invite.full_name else p.full_name end,
        phone = coalesce(v_invite.phone, p.phone),
        lbp_number = coalesce(v_invite.lbp_number, p.lbp_number),
        is_active = true,
        authority_overrides = '{}'::jsonb,
        updated_at = now()
    where p.id = v_uid
      and p.is_active = true;

  if not found then
    return query select false, null::text;
    return;
  end if;

  update public.staff_invites
    set accepted_at = now(),
        accepted_profile_id = v_uid
    where id = v_invite.id;

  return query select true, v_invite.role_default;
end;
$$;

revoke all on function public.claim_staff_invite() from public, anon;
grant execute on function public.claim_staff_invite() to authenticated;

-- Record the successful sign-in time for the current user.
create or replace function public.touch_staff_sign_in()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return null;
  end if;
  update public.profiles
    set last_signed_in_at = v_now
    where id = v_uid;
  return v_now;
end;
$$;

revoke all on function public.touch_staff_sign_in() from public, anon;
grant execute on function public.touch_staff_sign_in() to authenticated;

comment on table public.staff_invites is
  'Admin-only queue of pending staff invites. Claimed after the invited person confirms and signs in.';
