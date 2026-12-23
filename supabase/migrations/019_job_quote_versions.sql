-- Apex Back Office — Job data out of projects.metadata
-- Stage 1: quote versions
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- Additive only: one new table and its policies. No column drops and no data
-- deletion. projects.metadata.quotes stays in place as the source of truth
-- until the move is verified. The backfill copies missing rows only, so a
-- second run changes nothing.

create table if not exists public.job_quote_versions (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.projects(id) on delete cascade,
  quote_id text not null,
  quote_number text not null,
  base_quote_number text,
  version integer not null default 1 check (version >= 1),
  status text not null default 'draft',
  total_nzd numeric(12, 2) not null default 0,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint job_quote_versions_job_quote_unique unique (job_id, quote_id)
);

create index if not exists idx_job_quote_versions_job_number
  on public.job_quote_versions (job_id, quote_number);
create index if not exists idx_job_quote_versions_job_updated
  on public.job_quote_versions (job_id, updated_at desc);

drop trigger if exists trg_job_quote_versions_updated_at on public.job_quote_versions;
create trigger trg_job_quote_versions_updated_at
  before update on public.job_quote_versions
  for each row execute function public.set_updated_at();

alter table public.job_quote_versions enable row level security;

revoke all on table public.job_quote_versions from anon;
grant select, insert, update on table public.job_quote_versions to authenticated;
grant all on table public.job_quote_versions to service_role;

drop policy if exists job_quote_versions_select_staff on public.job_quote_versions;
create policy job_quote_versions_select_staff on public.job_quote_versions
  for select to authenticated
  using (
    public.is_admin()
    or (
      public.is_project_staff(job_id)
      and public.authority_can('viewCosts')
    )
  );

drop policy if exists job_quote_versions_write_staff on public.job_quote_versions;
create policy job_quote_versions_write_staff on public.job_quote_versions
  for all to authenticated
  using (
    public.is_admin()
    or (
      public.is_project_staff(job_id)
      and public.authority_can('createJobs')
    )
  )
  with check (
    public.is_admin()
    or (
      public.is_project_staff(job_id)
      and public.authority_can('createJobs')
    )
  );

comment on table public.job_quote_versions is
  'One full quote version per job and quote id. Stage 1 home for projects.metadata.quotes.';
comment on column public.job_quote_versions.payload is
  'Full Quote JSON as saved by the app. The old projects.metadata.quotes blob stays in step during stage 1.';

-- Backfill: copy existing projects.metadata.quotes rows into the new table.
-- Safe to run twice: the (job_id, quote_id) conflict rule does nothing on a row
-- that is already present.
insert into public.job_quote_versions (
  job_id,
  quote_id,
  quote_number,
  base_quote_number,
  version,
  status,
  total_nzd,
  payload,
  created_at,
  updated_at
)
select
  p.id as job_id,
  coalesce(nullif(q ->> 'id', ''), nullif(q ->> 'quoteNumber', '')) as quote_id,
  coalesce(nullif(q ->> 'quoteNumber', ''), nullif(q ->> 'id', '')) as quote_number,
  nullif(q ->> 'baseQuoteNumber', '') as base_quote_number,
  case
    when (q ->> 'version') ~ '^[0-9]+$' then greatest(1, (q ->> 'version')::integer)
    else 1
  end as version,
  coalesce(nullif(q ->> 'status', ''), 'draft') as status,
  case
    when (q ->> 'totalNZD') ~ '^-?[0-9]+(\.[0-9]+)?$' then (q ->> 'totalNZD')::numeric(12, 2)
    else 0
  end as total_nzd,
  q as payload,
  coalesce(p.created_at, now()) as created_at,
  coalesce(p.updated_at, p.created_at, now()) as updated_at
from public.projects p
cross join lateral jsonb_array_elements(
  case
    when jsonb_typeof(p.metadata -> 'quotes') = 'array' then p.metadata -> 'quotes'
    else '[]'::jsonb
  end
) as q
where jsonb_typeof(p.metadata -> 'quotes') = 'array'
  and jsonb_typeof(q) = 'object'
  and coalesce(nullif(q ->> 'id', ''), nullif(q ->> 'quoteNumber', '')) is not null
on conflict (job_id, quote_id) do nothing;
