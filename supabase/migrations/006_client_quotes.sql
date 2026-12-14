-- Server-side client quote links.
-- Only the service role reads or writes this table. Tokens are stored as hashes.
create table if not exists public.client_quotes (
  quote_id text primary key,
  client_token_hash text not null,
  manage_token_hash text not null,
  payload jsonb not null,
  status text not null,
  published_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  accepted_at timestamptz,
  viewed_at timestamptz
);

create index if not exists client_quotes_updated_at_idx
  on public.client_quotes (updated_at desc);

alter table public.client_quotes enable row level security;

-- The server uses the service role, which bypasses RLS. Browser roles get no access.
revoke all on table public.client_quotes from anon, authenticated;

comment on table public.client_quotes is
  'Client-safe quote snapshots for share links. Tokens are hashed. No cost or margin data.';
