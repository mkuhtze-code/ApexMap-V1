-- Apex Back Office — Job data out of projects.metadata
-- Stage 2: layout/roof lay plans, sales orders and purchase orders
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- Additive only: three new tables and their policies. No column drops and no
-- data deletion. projects.metadata keeps every key it has today and stays in
-- step on every write. The backfill copies missing rows only, so a second run
-- changes nothing.

-- ---------------------------------------------------------------------------
-- 1. Layout / roof lay plans (one row per saved plan version)
-- ---------------------------------------------------------------------------
create table if not exists public.job_layout_plans (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.projects(id) on delete cascade,
  plan_id text not null default 'roof-lay',
  revision text not null default 'current',
  status text not null default 'draft',
  stage text not null default 'measuring',
  sheet_count integer not null default 0,
  roof_area_m2 numeric(12, 2),
  start_face_code text,
  saved_at timestamptz not null default now(),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint job_layout_plans_job_plan_revision_unique unique (job_id, plan_id, revision)
);

create index if not exists idx_job_layout_plans_job_updated
  on public.job_layout_plans (job_id, saved_at desc);
create index if not exists idx_job_layout_plans_job_stage
  on public.job_layout_plans (job_id, stage, status);

drop trigger if exists trg_job_layout_plans_updated_at on public.job_layout_plans;
create trigger trg_job_layout_plans_updated_at
  before update on public.job_layout_plans
  for each row execute function public.set_updated_at();

alter table public.job_layout_plans enable row level security;

revoke all on table public.job_layout_plans from anon;
grant select, insert, update on table public.job_layout_plans to authenticated;
grant all on table public.job_layout_plans to service_role;

drop policy if exists job_layout_plans_select_staff on public.job_layout_plans;
create policy job_layout_plans_select_staff on public.job_layout_plans
  for select to authenticated
  using (
    public.is_admin()
    or (
      public.is_project_staff(job_id)
      and public.authority_can('viewCosts')
    )
  );

drop policy if exists job_layout_plans_write_staff on public.job_layout_plans;
create policy job_layout_plans_write_staff on public.job_layout_plans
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

comment on table public.job_layout_plans is
  'One saved layout / roof lay plan version per job, plan id and revision. Stage 2 home for projects.metadata.roofPlanModel.';
comment on column public.job_layout_plans.payload is
  'Full roofPlanModel JSON as saved by the app. The old projects.metadata.roofPlanModel blob stays in step during stage 2.';

-- ---------------------------------------------------------------------------
-- 2. Sales orders
-- ---------------------------------------------------------------------------
create table if not exists public.job_sales_orders (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.projects(id) on delete cascade,
  order_id text not null,
  order_number text not null,
  client_name text,
  quote_id text,
  quote_number text,
  status text not null default 'draft',
  order_date date,
  required_date date,
  revision text,
  gst_percent numeric(6, 2) not null default 15,
  subtotal_nzd numeric(12, 2) not null default 0,
  gst_nzd numeric(12, 2) not null default 0,
  total_nzd numeric(12, 2) not null default 0,
  deposit_nzd numeric(12, 2) not null default 0,
  sent_at timestamptz,
  accepted_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint job_sales_orders_job_order_unique unique (job_id, order_id)
);

create index if not exists idx_job_sales_orders_job_order_date
  on public.job_sales_orders (job_id, order_date desc);
create index if not exists idx_job_sales_orders_job_status
  on public.job_sales_orders (job_id, status);

drop trigger if exists trg_job_sales_orders_updated_at on public.job_sales_orders;
create trigger trg_job_sales_orders_updated_at
  before update on public.job_sales_orders
  for each row execute function public.set_updated_at();

alter table public.job_sales_orders enable row level security;

revoke all on table public.job_sales_orders from anon;
grant select, insert, update on table public.job_sales_orders to authenticated;
grant all on table public.job_sales_orders to service_role;

drop policy if exists job_sales_orders_select_staff on public.job_sales_orders;
create policy job_sales_orders_select_staff on public.job_sales_orders
  for select to authenticated
  using (
    public.is_admin()
    or (
      public.is_project_staff(job_id)
      and public.authority_can('viewCosts')
    )
  );

drop policy if exists job_sales_orders_write_staff on public.job_sales_orders;
create policy job_sales_orders_write_staff on public.job_sales_orders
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

comment on table public.job_sales_orders is
  'One sales order per job and order id with facts for lists and totals in NZD. Stage 2 home for projects.metadata.salesOrders.';
comment on column public.job_sales_orders.payload is
  'Full ProjectSalesOrder JSON as saved by the app. The old projects.metadata.salesOrders blob stays in step during stage 2.';

-- ---------------------------------------------------------------------------
-- 3. Purchase orders
-- ---------------------------------------------------------------------------
create table if not exists public.job_purchase_orders (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.projects(id) on delete cascade,
  order_id text not null,
  order_number text not null,
  supplier text,
  status text not null default 'Draft',
  order_date date,
  required_by_date date,
  revision text,
  gst_percent numeric(6, 2) not null default 15,
  subtotal_nzd numeric(12, 2) not null default 0,
  gst_nzd numeric(12, 2) not null default 0,
  total_nzd numeric(12, 2) not null default 0,
  sent_at timestamptz,
  received_at timestamptz,
  cancelled_at timestamptz,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint job_purchase_orders_job_order_unique unique (job_id, order_id)
);

create index if not exists idx_job_purchase_orders_job_order_date
  on public.job_purchase_orders (job_id, order_date desc);
create index if not exists idx_job_purchase_orders_job_required
  on public.job_purchase_orders (job_id, required_by_date);
create index if not exists idx_job_purchase_orders_job_status
  on public.job_purchase_orders (job_id, status);

drop trigger if exists trg_job_purchase_orders_updated_at on public.job_purchase_orders;
create trigger trg_job_purchase_orders_updated_at
  before update on public.job_purchase_orders
  for each row execute function public.set_updated_at();

alter table public.job_purchase_orders enable row level security;

revoke all on table public.job_purchase_orders from anon;
grant select, insert, update on table public.job_purchase_orders to authenticated;
grant all on table public.job_purchase_orders to service_role;

drop policy if exists job_purchase_orders_select_staff on public.job_purchase_orders;
create policy job_purchase_orders_select_staff on public.job_purchase_orders
  for select to authenticated
  using (
    public.is_admin()
    or (
      public.is_project_staff(job_id)
      and public.authority_can('viewCosts')
    )
  );

drop policy if exists job_purchase_orders_write_staff on public.job_purchase_orders;
create policy job_purchase_orders_write_staff on public.job_purchase_orders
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

comment on table public.job_purchase_orders is
  'One purchase order per job and order id with facts for lists and totals in NZD. Stage 2 home for projects.metadata.materialOrders.';
comment on column public.job_purchase_orders.payload is
  'Full OnsiteMaterialOrder JSON as saved by the app. The old projects.metadata.materialOrders blob stays in step during stage 2.';

-- ---------------------------------------------------------------------------
-- Backfill 1: projects.metadata.roofPlanModel -> job_layout_plans
-- Current plan version first, then the saved measured revisions in
-- envelopeHistory. Safe to run twice: the (job_id, plan_id, revision)
-- conflict rule does nothing on a row that is already present.
-- ---------------------------------------------------------------------------
insert into public.job_layout_plans (
  job_id,
  plan_id,
  revision,
  status,
  stage,
  sheet_count,
  roof_area_m2,
  start_face_code,
  saved_at,
  payload,
  created_at,
  updated_at
)
select
  p.id as job_id,
  coalesce(nullif(m.model ->> 'planId', ''), nullif(m.model ->> 'id', ''), 'roof-lay') as plan_id,
  coalesce(
    nullif(m.model -> 'envelopeSnapshot' ->> 'revision', ''),
    nullif(m.model ->> 'revision', ''),
    'current'
  ) as revision,
  case when coalesce((m.model ->> 'measureLocked')::boolean, false) then 'locked' else 'draft' end as status,
  coalesce(nullif(m.model ->> 'stage', ''), 'measuring') as stage,
  case
    when jsonb_typeof(m.model -> 'layout' -> 'offcutPlan' -> 'sheetsUsed') = 'number'
      then greatest(0, round((m.model -> 'layout' -> 'offcutPlan' ->> 'sheetsUsed')::numeric))::integer
    when jsonb_typeof(m.model -> 'envelopeSnapshot' -> 'totalSheets') = 'number'
      then greatest(0, round((m.model -> 'envelopeSnapshot' ->> 'totalSheets')::numeric))::integer
    when jsonb_typeof(m.model -> 'bom' -> 'totalSheetsCount') = 'number'
      then greatest(0, round((m.model -> 'bom' ->> 'totalSheetsCount')::numeric))::integer
    else 0
  end as sheet_count,
  case
    when (m.model -> 'envelopeSnapshot' ->> 'areaM2') ~ '^-?[0-9]+(\.[0-9]+)?$'
      then (m.model -> 'envelopeSnapshot' ->> 'areaM2')::numeric(12, 2)
    when (m.model -> 'bom' ->> 'totalRoofAreaM2') ~ '^-?[0-9]+(\.[0-9]+)?$'
      then (m.model -> 'bom' ->> 'totalRoofAreaM2')::numeric(12, 2)
    when (m.model ->> 'roofAreaM2') ~ '^-?[0-9]+(\.[0-9]+)?$'
      then (m.model ->> 'roofAreaM2')::numeric(12, 2)
    else null
  end as roof_area_m2,
  coalesce(
    nullif(m.model -> 'layout' -> 'offcutPlan' ->> 'startFaceCode', ''),
    nullif(m.model -> 'layout' ->> 'startFaceCode', ''),
    nullif(m.model -> 'siteOverride' ->> 'startFaceCode', '')
  ) as start_face_code,
  case
    when (m.model ->> 'lastUpdatedAt') ~ '^\d{4}-\d{2}-\d{2}'
      then (m.model ->> 'lastUpdatedAt')::timestamptz
    when (m.model -> 'envelopeSnapshot' ->> 'createdAt') ~ '^\d{4}-\d{2}-\d{2}'
      then (m.model -> 'envelopeSnapshot' ->> 'createdAt')::timestamptz
    else coalesce(p.updated_at, p.created_at, now())
  end as saved_at,
  m.model as payload,
  coalesce(
    case
      when (m.model -> 'envelopeSnapshot' ->> 'createdAt') ~ '^\d{4}-\d{2}-\d{2}'
        then (m.model -> 'envelopeSnapshot' ->> 'createdAt')::timestamptz
      else null
    end,
    case
      when (m.model ->> 'lastUpdatedAt') ~ '^\d{4}-\d{2}-\d{2}'
        then (m.model ->> 'lastUpdatedAt')::timestamptz
      else null
    end,
    coalesce(p.updated_at, p.created_at, now())
  ) as created_at,
  coalesce(
    case
      when (m.model ->> 'lastUpdatedAt') ~ '^\d{4}-\d{2}-\d{2}'
        then (m.model ->> 'lastUpdatedAt')::timestamptz
      else null
    end,
    coalesce(p.updated_at, p.created_at, now())
  ) as updated_at
from public.projects p
cross join lateral (
  select p.metadata -> 'roofPlanModel' as model
) m
where jsonb_typeof(p.metadata -> 'roofPlanModel') = 'object'
  and p.metadata -> 'roofPlanModel' <> '{}'::jsonb
on conflict (job_id, plan_id, revision) do nothing;

insert into public.job_layout_plans (
  job_id,
  plan_id,
  revision,
  status,
  stage,
  sheet_count,
  roof_area_m2,
  start_face_code,
  saved_at,
  payload,
  created_at,
  updated_at
)
select
  p.id as job_id,
  coalesce(
    nullif(m.model ->> 'planId', ''),
    nullif(m.model ->> 'id', ''),
    nullif(hm.model ->> 'planId', ''),
    nullif(hm.model ->> 'id', ''),
    'roof-lay'
  ) as plan_id,
  coalesce(nullif(h.snap ->> 'revision', ''), 'current') as revision,
  case when coalesce((hm.model ->> 'measureLocked')::boolean, false) then 'locked' else 'draft' end as status,
  coalesce(nullif(hm.model ->> 'stage', ''), 'measuring') as stage,
  case
    when jsonb_typeof(hm.model -> 'layout' -> 'offcutPlan' -> 'sheetsUsed') = 'number'
      then greatest(0, round((hm.model -> 'layout' -> 'offcutPlan' ->> 'sheetsUsed')::numeric))::integer
    when jsonb_typeof(h.snap -> 'totalSheets') = 'number'
      then greatest(0, round((h.snap ->> 'totalSheets')::numeric))::integer
    when jsonb_typeof(hm.model -> 'bom' -> 'totalSheetsCount') = 'number'
      then greatest(0, round((hm.model -> 'bom' ->> 'totalSheetsCount')::numeric))::integer
    else 0
  end as sheet_count,
  case
    when (h.snap ->> 'areaM2') ~ '^-?[0-9]+(\.[0-9]+)?$'
      then (h.snap ->> 'areaM2')::numeric(12, 2)
    when (hm.model -> 'bom' ->> 'totalRoofAreaM2') ~ '^-?[0-9]+(\.[0-9]+)?$'
      then (hm.model -> 'bom' ->> 'totalRoofAreaM2')::numeric(12, 2)
    else null
  end as roof_area_m2,
  coalesce(
    nullif(hm.model -> 'layout' -> 'offcutPlan' ->> 'startFaceCode', ''),
    nullif(hm.model -> 'layout' ->> 'startFaceCode', ''),
    nullif(hm.model -> 'siteOverride' ->> 'startFaceCode', '')
  ) as start_face_code,
  case
    when (h.snap ->> 'createdAt') ~ '^\d{4}-\d{2}-\d{2}'
      then (h.snap ->> 'createdAt')::timestamptz
    when (hm.model ->> 'lastUpdatedAt') ~ '^\d{4}-\d{2}-\d{2}'
      then (hm.model ->> 'lastUpdatedAt')::timestamptz
    else coalesce(p.updated_at, p.created_at, now())
  end as saved_at,
  hm.model as payload,
  coalesce(p.updated_at, p.created_at, now()) as created_at,
  coalesce(p.updated_at, p.created_at, now()) as updated_at
from public.projects p
cross join lateral (
  select p.metadata -> 'roofPlanModel' as model
) m
cross join lateral jsonb_array_elements(
  case
    when jsonb_typeof(m.model -> 'envelopeHistory') = 'array' then m.model -> 'envelopeHistory'
    else '[]'::jsonb
  end
) as h(snap)
cross join lateral (
  select h.snap -> 'model' as model
) hm
where jsonb_typeof(m.model) = 'object'
  and jsonb_typeof(h.snap) = 'object'
  and jsonb_typeof(hm.model) = 'object'
on conflict (job_id, plan_id, revision) do nothing;

-- ---------------------------------------------------------------------------
-- Backfill 2: projects.metadata.salesOrders -> job_sales_orders
-- Safe to run twice: the (job_id, order_id) conflict rule does nothing on a
-- row that is already present.
-- ---------------------------------------------------------------------------
insert into public.job_sales_orders (
  job_id,
  order_id,
  order_number,
  client_name,
  quote_id,
  quote_number,
  status,
  order_date,
  required_date,
  revision,
  gst_percent,
  subtotal_nzd,
  gst_nzd,
  total_nzd,
  deposit_nzd,
  sent_at,
  accepted_at,
  started_at,
  completed_at,
  cancelled_at,
  payload,
  created_at,
  updated_at
)
select
  p.id as job_id,
  coalesce(nullif(o.payload ->> 'id', ''), nullif(o.payload ->> 'orderNumber', '')) as order_id,
  coalesce(nullif(o.payload ->> 'orderNumber', ''), nullif(o.payload ->> 'id', '')) as order_number,
  nullif(o.payload ->> 'clientName', '') as client_name,
  nullif(o.payload ->> 'quoteId', '') as quote_id,
  nullif(o.payload ->> 'quoteNumber', '') as quote_number,
  coalesce(nullif(o.payload ->> 'status', ''), 'draft') as status,
  case
    when (o.payload ->> 'orderDate') ~ '^\d{4}-\d{2}-\d{2}'
      then (o.payload ->> 'orderDate')::date
    else null
  end as order_date,
  case
    when (o.payload ->> 'requiredDate') ~ '^\d{4}-\d{2}-\d{2}'
      then (o.payload ->> 'requiredDate')::date
    else null
  end as required_date,
  coalesce(
    nullif(o.payload -> 'priceBookRevision' ->> 'label', ''),
    nullif(o.payload -> 'priceBookRevision' ->> 'revision', ''),
    nullif(o.payload ->> 'updatedAt', '')
  ) as revision,
  coalesce(t.gst_percent, 15) as gst_percent,
  t.subtotal_nzd,
  t.gst_nzd,
  t.total_nzd,
  coalesce(t.deposit_nzd, 0) as deposit_nzd,
  case
    when (o.payload ->> 'sentAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'sentAt')::timestamptz
    else null
  end as sent_at,
  case
    when (o.payload ->> 'acceptedAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'acceptedAt')::timestamptz
    else null
  end as accepted_at,
  case
    when (o.payload ->> 'startedAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'startedAt')::timestamptz
    else null
  end as started_at,
  case
    when (o.payload ->> 'completedAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'completedAt')::timestamptz
    else null
  end as completed_at,
  case
    when (o.payload ->> 'cancelledAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'cancelledAt')::timestamptz
    else null
  end as cancelled_at,
  o.payload as payload,
  case
    when (o.payload ->> 'createdAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'createdAt')::timestamptz
    else coalesce(p.updated_at, p.created_at, now())
  end as created_at,
  case
    when (o.payload ->> 'updatedAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'updatedAt')::timestamptz
    when (o.payload ->> 'createdAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'createdAt')::timestamptz
    else coalesce(p.updated_at, p.created_at, now())
  end as updated_at
from public.projects p
cross join lateral jsonb_array_elements(
  case
    when jsonb_typeof(p.metadata -> 'salesOrders') = 'array' then p.metadata -> 'salesOrders'
    else '[]'::jsonb
  end
) as o(payload)
cross join lateral (
  select
    case
      when (o.payload ->> 'gstPercent') ~ '^-?[0-9]+(\.[0-9]+)?$'
        then greatest(0, (o.payload ->> 'gstPercent')::numeric(6, 2))
      else 15
    end as gst_percent,
    coalesce(
      case
        when (o.payload ->> 'subtotalNZD') ~ '^-?[0-9]+(\.[0-9]+)?$'
          then (o.payload ->> 'subtotalNZD')::numeric(12, 2)
        else null
      end,
      case
        when jsonb_typeof(o.payload -> 'lines') = 'array' and jsonb_array_length(o.payload -> 'lines') > 0
          then coalesce((
            select sum(
              case
                when (line ->> 'totalNZD') ~ '^-?[0-9]+(\.[0-9]+)?$'
                  then (line ->> 'totalNZD')::numeric
                else coalesce((line ->> 'quantity')::numeric, 0) * coalesce((line ->> 'rateNZD')::numeric, 0)
              end
            )
            from jsonb_array_elements(o.payload -> 'lines') as line
          ), 0)::numeric(12, 2)
        else null
      end,
      0
    ) as subtotal_nzd,
    coalesce(
      case
        when (o.payload ->> 'gstNZD') ~ '^-?[0-9]+(\.[0-9]+)?$'
          then (o.payload ->> 'gstNZD')::numeric(12, 2)
        else null
      end,
      0
    ) as stored_gst_nzd,
    coalesce(
      case
        when (o.payload ->> 'totalNZD') ~ '^-?[0-9]+(\.[0-9]+)?$'
          then (o.payload ->> 'totalNZD')::numeric(12, 2)
        else null
      end,
      0
    ) as stored_total_nzd,
    coalesce(
      case
        when (o.payload ->> 'depositNZD') ~ '^-?[0-9]+(\.[0-9]+)?$'
          then (o.payload ->> 'depositNZD')::numeric(12, 2)
        else null
      end,
      0
    ) as deposit_nzd
) base
cross join lateral (
  select
    base.gst_percent,
    base.subtotal_nzd,
    base.deposit_nzd,
    case
      when (o.payload ->> 'gstNZD') ~ '^-?[0-9]+(\.[0-9]+)?$'
        then base.stored_gst_nzd
      else round(base.subtotal_nzd * base.gst_percent / 100.0, 2)::numeric(12, 2)
    end as gst_nzd,
    case
      when (o.payload ->> 'totalNZD') ~ '^-?[0-9]+(\.[0-9]+)?$'
        then base.stored_total_nzd
      else round(base.subtotal_nzd + round(base.subtotal_nzd * base.gst_percent / 100.0, 2), 2)::numeric(12, 2)
    end as total_nzd
) t
where jsonb_typeof(o.payload) = 'object'
  and coalesce(nullif(o.payload ->> 'id', ''), nullif(o.payload ->> 'orderNumber', '')) is not null
  and coalesce(nullif(o.payload ->> 'orderNumber', ''), nullif(o.payload ->> 'id', '')) is not null
on conflict (job_id, order_id) do nothing;

-- ---------------------------------------------------------------------------
-- Backfill 3: projects.metadata.materialOrders -> job_purchase_orders
-- Also reads the legacy purchaseOrders key if an old job still has it.
-- Safe to run twice: the (job_id, order_id) conflict rule does nothing on a
-- row that is already present.
-- ---------------------------------------------------------------------------
insert into public.job_purchase_orders (
  job_id,
  order_id,
  order_number,
  supplier,
  status,
  order_date,
  required_by_date,
  revision,
  gst_percent,
  subtotal_nzd,
  gst_nzd,
  total_nzd,
  sent_at,
  received_at,
  cancelled_at,
  payload,
  created_at,
  updated_at
)
select
  p.id as job_id,
  coalesce(
    nullif(o.payload ->> 'id', ''),
    nullif(o.payload ->> 'orderNumber', ''),
    nullif(o.payload ->> 'poNumber', '')
  ) as order_id,
  coalesce(
    nullif(o.payload ->> 'orderNumber', ''),
    nullif(o.payload ->> 'poNumber', ''),
    nullif(o.payload ->> 'id', '')
  ) as order_number,
  nullif(o.payload ->> 'supplier', '') as supplier,
  coalesce(nullif(o.payload ->> 'status', ''), 'Draft') as status,
  case
    when (o.payload ->> 'orderDate') ~ '^\d{4}-\d{2}-\d{2}'
      then (o.payload ->> 'orderDate')::date
    else null
  end as order_date,
  case
    when (o.payload ->> 'requiredByDate') ~ '^\d{4}-\d{2}-\d{2}'
      then (o.payload ->> 'requiredByDate')::date
    else null
  end as required_by_date,
  coalesce(
    nullif(o.payload ->> 'sourceRevision', ''),
    nullif(o.payload -> 'priceBookRevision' ->> 'label', ''),
    nullif(o.payload -> 'priceBookRevision' ->> 'revision', '')
  ) as revision,
  t.gst_percent,
  t.subtotal_nzd,
  t.gst_nzd,
  t.total_nzd,
  case
    when (o.payload ->> 'sentAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'sentAt')::timestamptz
    else null
  end as sent_at,
  case
    when (o.payload ->> 'receivedAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'receivedAt')::timestamptz
    else null
  end as received_at,
  case
    when (o.payload ->> 'cancelledAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'cancelledAt')::timestamptz
    else null
  end as cancelled_at,
  o.payload as payload,
  case
    when (o.payload ->> 'orderDate') ~ '^\d{4}-\d{2}-\d{2}'
      then ((o.payload ->> 'orderDate')::date)::timestamptz
    else coalesce(p.updated_at, p.created_at, now())
  end as created_at,
  coalesce(
    case
      when (o.payload ->> 'sentAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'sentAt')::timestamptz
      else null
    end,
    case
      when (o.payload ->> 'receivedAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'receivedAt')::timestamptz
      else null
    end,
    case
      when (o.payload ->> 'cancelledAt') ~ '^\d{4}-\d{2}-\d{2}' then (o.payload ->> 'cancelledAt')::timestamptz
      else null
    end,
    coalesce(p.updated_at, p.created_at, now())
  ) as updated_at
from public.projects p
cross join lateral (
  select value as payload
  from jsonb_array_elements(
    case
      when jsonb_typeof(p.metadata -> 'materialOrders') = 'array' then p.metadata -> 'materialOrders'
      else '[]'::jsonb
    end
  )
  union all
  select value as payload
  from jsonb_array_elements(
    case
      when jsonb_typeof(p.metadata -> 'purchaseOrders') = 'array' then p.metadata -> 'purchaseOrders'
      else '[]'::jsonb
    end
  )
) as o
cross join lateral (
  select
    case
      when (o.payload ->> 'gstPercent') ~ '^-?[0-9]+(\.[0-9]+)?$'
        then greatest(0, (o.payload ->> 'gstPercent')::numeric(6, 2))
      else 15
    end as gst_percent,
    coalesce((
      select sum(
        case
          when (line ->> 'lineTotalNZD') ~ '^-?[0-9]+(\.[0-9]+)?$'
            then (line ->> 'lineTotalNZD')::numeric
          else coalesce((line ->> 'quantity')::numeric, 0) * coalesce((line ->> 'rateNZD')::numeric, 0)
        end
      )
      from jsonb_array_elements(
        case
          when jsonb_typeof(o.payload -> 'items') = 'array' then o.payload -> 'items'
          when jsonb_typeof(o.payload -> 'lines') = 'array' then o.payload -> 'lines'
          else '[]'::jsonb
        end
      ) as line
    ), 0)::numeric(12, 2) as computed_subtotal_nzd,
    coalesce(
      case
        when (o.payload ->> 'subtotalExGst') ~ '^-?[0-9]+(\.[0-9]+)?$'
          then (o.payload ->> 'subtotalExGst')::numeric(12, 2)
        else null
      end,
      case
        when (o.payload ->> 'subtotal_ex_gst') ~ '^-?[0-9]+(\.[0-9]+)?$'
          then (o.payload ->> 'subtotal_ex_gst')::numeric(12, 2)
        else null
      end,
      0
    ) as stored_subtotal_nzd,
    coalesce(
      case
        when (o.payload ->> 'gst') ~ '^-?[0-9]+(\.[0-9]+)?$'
          then (o.payload ->> 'gst')::numeric(12, 2)
        else null
      end,
      case
        when (o.payload ->> 'gst_nzd') ~ '^-?[0-9]+(\.[0-9]+)?$'
          then (o.payload ->> 'gst_nzd')::numeric(12, 2)
        else null
      end,
      0
    ) as stored_gst_nzd,
    coalesce(
      case
        when (o.payload ->> 'totalIncGst') ~ '^-?[0-9]+(\.[0-9]+)?$'
          then (o.payload ->> 'totalIncGst')::numeric(12, 2)
        else null
      end,
      case
        when (o.payload ->> 'total_inc_gst') ~ '^-?[0-9]+(\.[0-9]+)?$'
          then (o.payload ->> 'total_inc_gst')::numeric(12, 2)
        else null
      end,
      0
    ) as stored_total_nzd
) base
cross join lateral (
  select
    base.gst_percent,
    case
      when base.computed_subtotal_nzd > 0 then base.computed_subtotal_nzd
      else base.stored_subtotal_nzd
    end as subtotal_nzd
) sub
cross join lateral (
  select
    sub.gst_percent,
    sub.subtotal_nzd,
    case
      when base.computed_subtotal_nzd > 0
        then round(sub.subtotal_nzd * sub.gst_percent / 100.0, 2)::numeric(12, 2)
      else round(sub.subtotal_nzd * sub.gst_percent / 100.0, 2)::numeric(12, 2)
    end as gst_nzd,
    case
      when base.computed_subtotal_nzd > 0
        then round(sub.subtotal_nzd + round(sub.subtotal_nzd * sub.gst_percent / 100.0, 2), 2)::numeric(12, 2)
      when base.stored_total_nzd > 0
        then base.stored_total_nzd::numeric(12, 2)
      else round(sub.subtotal_nzd + round(sub.subtotal_nzd * sub.gst_percent / 100.0, 2), 2)::numeric(12, 2)
    end as total_nzd
) t
where jsonb_typeof(o.payload) = 'object'
  and coalesce(
    nullif(o.payload ->> 'id', ''),
    nullif(o.payload ->> 'orderNumber', ''),
    nullif(o.payload ->> 'poNumber', '')
  ) is not null
  and coalesce(
    nullif(o.payload ->> 'orderNumber', ''),
    nullif(o.payload ->> 'poNumber', ''),
    nullif(o.payload ->> 'id', '')
  ) is not null
on conflict (job_id, order_id) do nothing;
