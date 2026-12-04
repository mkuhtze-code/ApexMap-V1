-- ApexMap MCP App-Issued API Keys — Schema & Row Level Security
-- Safe to run idempotently in Supabase SQL Editor.

create extension if not exists "pgcrypto";

create table if not exists public.mcp_api_keys (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default '{}'::text[],
  role_hint text not null default 'estimator'
    check (role_hint in ('admin', 'pm', 'estimator', 'site_lead', 'lbp')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz
);

create index if not exists idx_mcp_api_keys_hash on public.mcp_api_keys (key_hash);
create index if not exists idx_mcp_api_keys_created_at on public.mcp_api_keys (created_at desc);

alter table public.mcp_api_keys enable row level security;

drop policy if exists mcp_api_keys_admin_select on public.mcp_api_keys;
create policy mcp_api_keys_admin_select on public.mcp_api_keys
  for select to authenticated
  using (public.is_admin());

drop policy if exists mcp_api_keys_admin_insert on public.mcp_api_keys;
create policy mcp_api_keys_admin_insert on public.mcp_api_keys
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists mcp_api_keys_admin_update on public.mcp_api_keys;
create policy mcp_api_keys_admin_update on public.mcp_api_keys
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists mcp_api_keys_admin_delete on public.mcp_api_keys;
create policy mcp_api_keys_admin_delete on public.mcp_api_keys
  for delete to authenticated
  using (public.is_admin());
