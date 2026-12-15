-- Apex Back Office — Piece 6: client-approved variations
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- One row per variation edition. Only the client-safe payload is stored.
-- Approval records stay tied to the exact edition and content hash sent.

create table if not exists public.client_variations (
  variation_id text primary key,
  group_id text not null,
  version integer not null check (version >= 1),
  client_token_hash text not null,
  manage_token_hash text not null,
  payload jsonb not null,
  status text not null default 'sent' check (status in ('sent', 'approved', 'declined')),
  published_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at date not null,
  viewed_at timestamptz,
  approved_at timestamptz,
  declined_at timestamptz,
  superseded_at timestamptz,
  superseded_by_variation_id text,
  superseded_by_label text
);

create index if not exists idx_client_variations_group on public.client_variations (group_id, version desc);

alter table public.client_variations enable row level security;

drop policy if exists client_variations_read_staff on public.client_variations;
create policy client_variations_read_staff on public.client_variations
  for select to authenticated
  using (public.is_active_user());
