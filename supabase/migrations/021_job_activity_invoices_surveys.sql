-- Apex Back Office — Job data out of projects.metadata
-- Stage 3: job activity log, invoices/progress claims, site survey/measure records
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- Additive only: three new tables and their policies. No table or column drops
-- and no data deletion. projects.metadata keeps every key it has today and
-- stays in step on every write. The backfill copies missing rows only, so a
-- second run changes nothing.

-- ---------------------------------------------------------------------------
-- 1. Job activity log (one row per activity entry)
-- ---------------------------------------------------------------------------
create table if not exists public.job_activity_log (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.projects(id) on delete cascade,
  entry_id text not null,
  type text not null default 'note',
  title text not null,
  details text,
  author text,
  entity_id text,
  entity_type text,
  occurred_at timestamptz,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint job_activity_log_job_entry_unique unique (job_id, entry_id)
);

create index if not exists idx_job_activity_log_job_occurred
  on public.job_activity_log (job_id, occurred_at desc);
create index if not exists idx_job_activity_log_job_type
  on public.job_activity_log (job_id, type);

drop trigger if exists trg_job_activity_log_updated_at on public.job_activity_log;
create trigger trg_job_activity_log_updated_at
  before update on public.job_activity_log
  for each row execute function public.set_updated_at();

alter table public.job_activity_log enable row level security;

revoke all on table public.job_activity_log from anon;
grant select, insert, update on table public.job_activity_log to authenticated;
grant all on table public.job_activity_log to service_role;

drop policy if exists job_activity_log_select_staff on public.job_activity_log;
create policy job_activity_log_select_staff on public.job_activity_log
  for select to authenticated
  using (
    public.is_admin()
    or (
      public.is_project_staff(job_id)
      and public.authority_can('viewCosts')
    )
  );

drop policy if exists job_activity_log_write_staff on public.job_activity_log;
create policy job_activity_log_write_staff on public.job_activity_log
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

comment on table public.job_activity_log is
  'One job activity log entry per job and entry id. Stage 3 home for projects.metadata.activityFeed.';
comment on column public.job_activity_log.payload is
  'Full activity entry JSON as saved by the app. The old projects.metadata.activityFeed blob stays in step during stage 3.';
comment on column public.job_activity_log.occurred_at is
  'When the activity happened. Drives the activity stream order.';

-- ---------------------------------------------------------------------------
-- 2. Invoices and progress claims (one row per invoice)
-- ---------------------------------------------------------------------------
create table if not exists public.job_invoices (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.projects(id) on delete cascade,
  invoice_id text not null,
  invoice_number text not null,
  quote_id text,
  quote_version integer,
  claim_stage text,
  status text not null default 'draft',
  date_issued date,
  due_date date,
  paid_at timestamptz,
  amount_nzd numeric(12, 2) not null default 0,
  gst_nzd numeric(12, 2) not null default 0,
  total_nzd numeric(12, 2) not null default 0,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint job_invoices_job_invoice_unique unique (job_id, invoice_id)
);

create index if not exists idx_job_invoices_job_issued
  on public.job_invoices (job_id, date_issued desc);
create index if not exists idx_job_invoices_job_status
  on public.job_invoices (job_id, status);
create index if not exists idx_job_invoices_job_claim_stage
  on public.job_invoices (job_id, claim_stage);

drop trigger if exists trg_job_invoices_updated_at on public.job_invoices;
create trigger trg_job_invoices_updated_at
  before update on public.job_invoices
  for each row execute function public.set_updated_at();

alter table public.job_invoices enable row level security;

revoke all on table public.job_invoices from anon;
grant select, insert, update on table public.job_invoices to authenticated;
grant all on table public.job_invoices to service_role;

drop policy if exists job_invoices_select_staff on public.job_invoices;
create policy job_invoices_select_staff on public.job_invoices
  for select to authenticated
  using (
    public.is_admin()
    or (
      public.is_project_staff(job_id)
      and public.authority_can('viewCosts')
    )
  );

drop policy if exists job_invoices_write_staff on public.job_invoices;
create policy job_invoices_write_staff on public.job_invoices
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

comment on table public.job_invoices is
  'One job invoice / progress claim per job and invoice id. Stage 3 home for projects.metadata.invoices, with claim stage and money totals for lists.';
comment on column public.job_invoices.payload is
  'Full invoice JSON as saved by the app, including progress notes and line items. The old projects.metadata.invoices blob stays in step during stage 3.';
comment on column public.job_invoices.total_nzd is
  'Invoice total in NZD including GST, used by lists and dashboard totals.';

-- ---------------------------------------------------------------------------
-- 3. Site survey and site measure records (one row per record)
-- ---------------------------------------------------------------------------
create table if not exists public.job_site_surveys (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.projects(id) on delete cascade,
  record_id text not null,
  source_key text not null default 'siteSurvey',
  survey_number text not null,
  status text not null default 'draft',
  survey_date date,
  surveyor_name text,
  pitch_deg numeric(8, 2),
  ridge_length_lm numeric(12, 2),
  eaves_length_lm numeric(12, 2),
  barge_length_lm numeric(12, 2),
  valley_length_lm numeric(12, 2),
  pan_tray_count integer,
  longest_tray_lm numeric(12, 2),
  moisture_content_percent numeric(8, 2),
  signed_off boolean,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint job_site_surveys_job_record_unique unique (job_id, record_id),
  constraint job_site_surveys_source_key_check check (source_key in ('siteSurvey', 'siteMeasures'))
);

create index if not exists idx_job_site_surveys_job_source
  on public.job_site_surveys (job_id, source_key, survey_date desc);
create index if not exists idx_job_site_surveys_job_status
  on public.job_site_surveys (job_id, status);

drop trigger if exists trg_job_site_surveys_updated_at on public.job_site_surveys;
create trigger trg_job_site_surveys_updated_at
  before update on public.job_site_surveys
  for each row execute function public.set_updated_at();

alter table public.job_site_surveys enable row level security;

revoke all on table public.job_site_surveys from anon;
grant select, insert, update on table public.job_site_surveys to authenticated;
grant all on table public.job_site_surveys to service_role;

drop policy if exists job_site_surveys_select_staff on public.job_site_surveys;
create policy job_site_surveys_select_staff on public.job_site_surveys
  for select to authenticated
  using (
    public.is_admin()
    or (
      public.is_project_staff(job_id)
      and public.authority_can('viewCosts')
    )
  );

drop policy if exists job_site_surveys_write_staff on public.job_site_surveys;
create policy job_site_surveys_write_staff on public.job_site_surveys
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

comment on table public.job_site_surveys is
  'One site survey or site measure record per job and record id. Stage 3 home for projects.metadata.siteSurvey and projects.metadata.siteMeasures.';
comment on column public.job_site_surveys.payload is
  'Full survey or measure JSON as saved by the app, including line items and substrate checklist. The old projects.metadata blobs stay in step during stage 3.';
comment on column public.job_site_surveys.source_key is
  'Which old blob the record came from: siteSurvey (single record) or siteMeasures (list records).';

-- ---------------------------------------------------------------------------
-- Backfill 1: projects.metadata.activityFeed -> job_activity_log
-- Safe to run twice: the (job_id, entry_id) conflict rule does nothing on a
-- row that is already present.
-- ---------------------------------------------------------------------------
insert into public.job_activity_log (
  job_id,
  entry_id,
  type,
  title,
  details,
  author,
  entity_id,
  entity_type,
  occurred_at,
  payload,
  created_at,
  updated_at
)
select
  p.id as job_id,
  coalesce(nullif(e.payload ->> 'id', ''), nullif(e.payload ->> 'title', '')) as entry_id,
  coalesce(nullif(e.payload ->> 'type', ''), 'note') as type,
  coalesce(nullif(e.payload ->> 'title', ''), 'Activity') as title,
  nullif(e.payload ->> 'details', '') as details,
  nullif(e.payload ->> 'author', '') as author,
  coalesce(nullif(e.payload ->> 'entityId', ''), p.id::text) as entity_id,
  coalesce(nullif(e.payload ->> 'entityType', ''), 'project') as entity_type,
  case
    when (e.payload ->> 'timestamp') ~ '^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?'
      then (e.payload ->> 'timestamp')::timestamptz
    else null
  end as occurred_at,
  e.payload || jsonb_build_object('entityId', coalesce(nullif(e.payload ->> 'entityId', ''), p.id::text), 'entityType', coalesce(nullif(e.payload ->> 'entityType', ''), 'project')) as payload,
  coalesce(
    case
      when (e.payload ->> 'timestamp') ~ '^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?'
        then (e.payload ->> 'timestamp')::timestamptz
      else null
    end,
    now()
  ) as created_at,
  coalesce(
    case
      when (e.payload ->> 'timestamp') ~ '^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?'
        then (e.payload ->> 'timestamp')::timestamptz
      else null
    end,
    now()
  ) as updated_at
from public.projects p
cross join lateral jsonb_array_elements(
  case
    when jsonb_typeof(p.metadata -> 'activityFeed') = 'array'
      then p.metadata -> 'activityFeed'
    else '[]'::jsonb
  end
) as e(payload)
where jsonb_typeof(e.payload) = 'object'
  and coalesce(nullif(e.payload ->> 'id', ''), nullif(e.payload ->> 'title', '')) is not null
on conflict (job_id, entry_id) do nothing;

-- ---------------------------------------------------------------------------
-- Backfill 2: projects.metadata.invoices -> job_invoices
-- Safe to run twice: the (job_id, invoice_id) conflict rule does nothing on a
-- row that is already present.
-- ---------------------------------------------------------------------------
insert into public.job_invoices (
  job_id,
  invoice_id,
  invoice_number,
  quote_id,
  quote_version,
  claim_stage,
  status,
  date_issued,
  due_date,
  paid_at,
  amount_nzd,
  gst_nzd,
  total_nzd,
  payload,
  created_at,
  updated_at
)
select
  p.id as job_id,
  coalesce(nullif(i.payload ->> 'id', ''), nullif(i.payload ->> 'invoiceNumber', '')) as invoice_id,
  coalesce(nullif(i.payload ->> 'invoiceNumber', ''), nullif(i.payload ->> 'id', '')) as invoice_number,
  nullif(i.payload ->> 'quoteId', '') as quote_id,
  case
    when (i.payload ->> 'quoteVersion') ~ '^[0-9]+$'
      then (i.payload ->> 'quoteVersion')::integer
    when (i.payload ->> 'quoteVersion') ~ '^[0-9]+\.0*$'
      then trunc((i.payload ->> 'quoteVersion')::numeric)::integer
    else null
  end as quote_version,
  nullif(i.payload ->> 'claimStage', '') as claim_stage,
  coalesce(nullif(i.payload ->> 'status', ''), 'draft') as status,
  case
    when (i.payload ->> 'dateIssued') ~ '^\d{4}-\d{2}-\d{2}'
      then substring(i.payload ->> 'dateIssued' from 1 for 10)::date
    else null
  end as date_issued,
  case
    when (i.payload ->> 'dueDate') ~ '^\d{4}-\d{2}-\d{2}'
      then substring(i.payload ->> 'dueDate' from 1 for 10)::date
    else null
  end as due_date,
  case
    when (i.payload ->> 'paidAt') ~ '^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?'
      then (i.payload ->> 'paidAt')::timestamptz
    else null
  end as paid_at,
  coalesce(
    case
      when (i.payload ->> 'amountNZD') ~ '^-?[0-9]+(\.[0-9]+)?$'
        then round((i.payload ->> 'amountNZD')::numeric, 2)::numeric(12, 2)
      else null
    end,
    0
  ) as amount_nzd,
  coalesce(
    case
      when (i.payload ->> 'gstNZD') ~ '^-?[0-9]+(\.[0-9]+)?$'
        then round((i.payload ->> 'gstNZD')::numeric, 2)::numeric(12, 2)
      else null
    end,
    0
  ) as gst_nzd,
  coalesce(
    case
      when (i.payload ->> 'totalNZD') ~ '^-?[0-9]+(\.[0-9]+)?$'
        then round((i.payload ->> 'totalNZD')::numeric, 2)::numeric(12, 2)
      else round(
        coalesce(
          case
            when (i.payload ->> 'amountNZD') ~ '^-?[0-9]+(\.[0-9]+)?$'
              then (i.payload ->> 'amountNZD')::numeric
            else 0
          end,
          0
        ) + coalesce(
          case
            when (i.payload ->> 'gstNZD') ~ '^-?[0-9]+(\.[0-9]+)?$'
              then (i.payload ->> 'gstNZD')::numeric
            else 0
          end,
          0
        ),
        2
      )::numeric(12, 2)
    end,
    0
  ) as total_nzd,
  i.payload || jsonb_build_object('projectId', coalesce(nullif(i.payload ->> 'projectId', ''), p.id::text)) as payload,
  coalesce(
    case
      when (i.payload ->> 'dateIssued') ~ '^\d{4}-\d{2}-\d{2}'
        then (substring(i.payload ->> 'dateIssued' from 1 for 10) || 'T00:00:00.000Z')::timestamptz
      else null
    end,
    now()
  ) as created_at,
  coalesce(
    case
      when (i.payload ->> 'paidAt') ~ '^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?'
        then (i.payload ->> 'paidAt')::timestamptz
      else null
    end,
    now()
  ) as updated_at
from public.projects p
cross join lateral jsonb_array_elements(
  case
    when jsonb_typeof(p.metadata -> 'invoices') = 'array'
      then p.metadata -> 'invoices'
    else '[]'::jsonb
  end
) as i(payload)
where jsonb_typeof(i.payload) = 'object'
  and coalesce(nullif(i.payload ->> 'id', ''), nullif(i.payload ->> 'invoiceNumber', '')) is not null
  and coalesce(nullif(i.payload ->> 'invoiceNumber', ''), nullif(i.payload ->> 'id', '')) is not null
on conflict (job_id, invoice_id) do nothing;

-- ---------------------------------------------------------------------------
-- Backfill 3: projects.metadata.siteSurvey and siteMeasures -> job_site_surveys
-- Safe to run twice: the (job_id, record_id) conflict rule does nothing on a
-- row that is already present.
-- ---------------------------------------------------------------------------
insert into public.job_site_surveys (
  job_id,
  record_id,
  source_key,
  survey_number,
  status,
  survey_date,
  surveyor_name,
  pitch_deg,
  ridge_length_lm,
  eaves_length_lm,
  barge_length_lm,
  valley_length_lm,
  pan_tray_count,
  longest_tray_lm,
  moisture_content_percent,
  signed_off,
  payload,
  created_at,
  updated_at
)
select
  p.id as job_id,
  coalesce(
    nullif(s.payload ->> 'id', ''),
    nullif(s.payload ->> 'surveyNumber', ''),
    s.source_key || '-' || case when s.source_key = 'siteMeasures' then s.ordinality else 1 end
  ) as record_id,
  s.source_key,
  coalesce(
    nullif(s.payload ->> 'surveyNumber', ''),
    nullif(s.payload ->> 'id', ''),
    s.source_key || '-' || case when s.source_key = 'siteMeasures' then s.ordinality else 1 end
  ) as survey_number,
  coalesce(nullif(s.payload ->> 'status', ''), 'draft') as status,
  case
    when coalesce(nullif(s.payload ->> 'date', ''), nullif(s.payload ->> 'dateSurveyed', '')) ~ '^\d{4}-\d{2}-\d{2}'
      then substring(coalesce(nullif(s.payload ->> 'date', ''), nullif(s.payload ->> 'dateSurveyed', '')) from 1 for 10)::date
    else null
  end as survey_date,
  coalesce(
    nullif(s.payload ->> 'surveyorName', ''),
    nullif(s.payload ->> 'surveyor', ''),
    nullif(s.payload ->> 'measuredBy', '')
  ) as surveyor_name,
  case
    when coalesce(
      case when (s.payload ->> 'pitchDeg') ~ '^-?[0-9]+(\.[0-9]+)?$' then (s.payload ->> 'pitchDeg')::numeric else null end,
      case when (s.payload ->> 'roofPitchDegrees') ~ '^-?[0-9]+(\.[0-9]+)?$' then (s.payload ->> 'roofPitchDegrees')::numeric else null end
    ) > 0
      then coalesce(
        case when (s.payload ->> 'pitchDeg') ~ '^-?[0-9]+(\.[0-9]+)?$' then (s.payload ->> 'pitchDeg')::numeric else null end,
        case when (s.payload ->> 'roofPitchDegrees') ~ '^-?[0-9]+(\.[0-9]+)?$' then (s.payload ->> 'roofPitchDegrees')::numeric else null end
      )::numeric(8, 2)
    else null
  end as pitch_deg,
  case
    when (s.payload ->> 'ridgeLengthLm') ~ '^-?[0-9]+(\.[0-9]+)?$'
      and (s.payload ->> 'ridgeLengthLm')::numeric > 0
      then (s.payload ->> 'ridgeLengthLm')::numeric(12, 2)
    else null
  end as ridge_length_lm,
  case
    when (s.payload ->> 'eavesLengthLm') ~ '^-?[0-9]+(\.[0-9]+)?$'
      and (s.payload ->> 'eavesLengthLm')::numeric > 0
      then (s.payload ->> 'eavesLengthLm')::numeric(12, 2)
    else null
  end as eaves_length_lm,
  case
    when (s.payload ->> 'bargeLengthLm') ~ '^-?[0-9]+(\.[0-9]+)?$'
      and (s.payload ->> 'bargeLengthLm')::numeric > 0
      then (s.payload ->> 'bargeLengthLm')::numeric(12, 2)
    else null
  end as barge_length_lm,
  case
    when (s.payload ->> 'valleyLengthLm') ~ '^-?[0-9]+(\.[0-9]+)?$'
      and (s.payload ->> 'valleyLengthLm')::numeric > 0
      then (s.payload ->> 'valleyLengthLm')::numeric(12, 2)
    else null
  end as valley_length_lm,
  case
    when (s.payload ->> 'panTrayCount') ~ '^-?[0-9]+(\.[0-9]+)?$'
      and (s.payload ->> 'panTrayCount')::numeric >= 0
      then round((s.payload ->> 'panTrayCount')::numeric)::integer
    else null
  end as pan_tray_count,
  case
    when (s.payload ->> 'longestTrayLm') ~ '^-?[0-9]+(\.[0-9]+)?$'
      and (s.payload ->> 'longestTrayLm')::numeric > 0
      then (s.payload ->> 'longestTrayLm')::numeric(12, 2)
    else null
  end as longest_tray_lm,
  coalesce(
    case when (s.payload ->> 'moistureContentPercent') ~ '^-?[0-9]+(\.[0-9]+)?$' then (s.payload ->> 'moistureContentPercent')::numeric else null end,
    case when (s.payload ->> 'substrateMoisturePercent') ~ '^-?[0-9]+(\.[0-9]+)?$' then (s.payload ->> 'substrateMoisturePercent')::numeric else null end
  )::numeric(8, 2) as moisture_content_percent,
  case
    when jsonb_typeof(s.payload -> 'signedOff') = 'boolean'
      then (s.payload ->> 'signedOff')::boolean
    else null
  end as signed_off,
  s.payload || jsonb_build_object('projectId', coalesce(nullif(s.payload ->> 'projectId', ''), p.id::text)) as payload,
  coalesce(
    case
      when nullif(s.payload ->> 'createdAt', '') is not null
        then (s.payload ->> 'createdAt')::timestamptz
      else null
    end,
    case
      when coalesce(nullif(s.payload ->> 'date', ''), nullif(s.payload ->> 'dateSurveyed', '')) ~ '^\d{4}-\d{2}-\d{2}'
        then (substring(coalesce(nullif(s.payload ->> 'date', ''), nullif(s.payload ->> 'dateSurveyed', '')) from 1 for 10) || 'T00:00:00.000Z')::timestamptz
      else null
    end,
    now()
  ) as created_at,
  coalesce(
    case
      when nullif(s.payload ->> 'updatedAt', '') is not null
        then (s.payload ->> 'updatedAt')::timestamptz
      else null
    end,
    case
      when nullif(s.payload ->> 'createdAt', '') is not null
        then (s.payload ->> 'createdAt')::timestamptz
      else null
    end,
    now()
  ) as updated_at
from public.projects p
cross join lateral (
  select
    'siteSurvey'::text as source_key,
    1 as ordinality,
    p.metadata -> 'siteSurvey' as payload
  where jsonb_typeof(p.metadata -> 'siteSurvey') = 'object'
  union all
  select
    'siteMeasures'::text as source_key,
    m.ordinality::integer,
    m.payload
  from jsonb_array_elements(
    case
      when jsonb_typeof(p.metadata -> 'siteMeasures') = 'array'
        then p.metadata -> 'siteMeasures'
      else '[]'::jsonb
    end
  ) with ordinality as m(payload, ordinality)
  where jsonb_typeof(m.payload) = 'object'
) as s
where jsonb_typeof(s.payload) = 'object'
  and coalesce(
    nullif(s.payload ->> 'id', ''),
    nullif(s.payload ->> 'surveyNumber', ''),
    s.source_key || '-' || case when s.source_key = 'siteMeasures' then s.ordinality else 1 end
  ) is not null
on conflict (job_id, record_id) do nothing;
