-- Client link life cycle: expiry and revoke.
alter table public.client_quotes
  add column if not exists expires_at date,
  add column if not exists revoked_at timestamptz;

-- Use the quote validity date when it is a valid ISO date.
update public.client_quotes
set expires_at = (payload->'quote'->>'validUntil')::date
where expires_at is null
  and (payload->'quote'->>'validUntil') ~ '^\d{4}-\d{2}-\d{2}';

-- Fall back to 30 days after publish.
update public.client_quotes
set expires_at = (published_at + interval '30 days')::date
where expires_at is null;

alter table public.client_quotes
  alter column expires_at set default (current_date + 30),
  alter column expires_at set not null;

create index if not exists client_quotes_expires_at_idx
  on public.client_quotes (expires_at);

comment on column public.client_quotes.expires_at is
  'Last day the client link is valid. The server rejects the link after this date.';
comment on column public.client_quotes.revoked_at is
  'When staff revoked the link. A reissue with a new token clears this.';
