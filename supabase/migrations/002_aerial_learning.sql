-- Aerial Learning Admin Schema — Regions, Outline Cache, Suburb Profiles, Typology Library & Gold Labels
-- Safe to run idempotently in Supabase SQL Editor.

create table if not exists public.training_regions (
  id text primary key,
  name text not null,
  type text not null check (type in ('suburb', 'postal_code', 'custom')),
  bbox jsonb,
  postal_codes jsonb not null default '[]'::jsonb,
  suburb_aliases jsonb not null default '[]'::jsonb,
  status text not null default 'draft' check (status in ('draft', 'ready', 'archived')),
  priors_active boolean not null default false,
  last_ingest_at timestamptz,
  outline_count integer not null default 0,
  profile_version integer not null default 0,
  curator_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.region_outline_cache (
  id text primary key,
  region_id text not null references public.training_regions(id) on delete cascade,
  outline_id text not null,
  area_m2 numeric(10, 2) not null default 0,
  perimeter_m numeric(10, 2) not null default 0,
  compactness numeric(6, 3) not null default 0,
  footprint_class text not null default 'rect' check (footprint_class in ('rect', 'L', 'T', 'complex')),
  nearest_neighbor_dist_m numeric(10, 2),
  nearby_count_50m integer not null default 0,
  feature jsonb not null,
  ingested_at timestamptz not null default now(),
  unique (region_id, outline_id)
);

create index if not exists idx_region_outline_cache_region on public.region_outline_cache (region_id);

create table if not exists public.suburb_profiles (
  id text primary key,
  region_id text not null unique references public.training_regions(id) on delete cascade,
  profile_version integer not null default 1,
  computed_at timestamptz not null default now(),
  main_roof_area jsonb not null,
  secondary_garage_ratio jsonb not null,
  footprint_class_mix jsonb not null,
  typical_separation_m jsonb not null,
  candidate_density jsonb not null,
  locked_main_area_band jsonb,
  override_use_in_ranking boolean not null default true,
  override_use_in_typology_suggest boolean not null default true,
  human_notes text not null default ''
);

create table if not exists public.typology_templates (
  id text primary key,
  name text not null,
  footprint_class text not null check (footprint_class in ('rect', 'L', 'T', 'complex')),
  default_pitch_deg numeric(5, 2) not null default 25,
  seed_typology text not null,
  region_tags jsonb not null default '[]'::jsonb,
  era text not null default '',
  notes text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.typology_region_links (
  id text primary key,
  region_id text not null references public.training_regions(id) on delete cascade,
  typology_id text not null references public.typology_templates(id) on delete cascade,
  preference_order integer not null default 0,
  unique (region_id, typology_id)
);

create table if not exists public.aerial_gold_labels (
  id text primary key,
  region_id text not null references public.training_regions(id) on delete cascade,
  site_centroid jsonb not null,
  pin_point jsonb not null,
  candidate_outlines jsonb not null,
  confirmed_primary_outline_id text not null,
  footprint_class text not null check (footprint_class in ('rect', 'L', 'T', 'complex')),
  confirmed_typology text not null,
  typology_template_id text,
  notes text not null default '',
  labeled_by text not null default 'Admin',
  labeled_at timestamptz not null default now()
);

create index if not exists idx_aerial_gold_labels_region on public.aerial_gold_labels (region_id);

-- Row Level Security: Admins manage all learning tables; authenticated estimators may read active priors/templates.
alter table public.training_regions enable row level security;
alter table public.region_outline_cache enable row level security;
alter table public.suburb_profiles enable row level security;
alter table public.typology_templates enable row level security;
alter table public.typology_region_links enable row level security;
alter table public.aerial_gold_labels enable row level security;

create or replace function public.is_admin_user()
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active = true and p.role_default = 'admin'
  );
$$;

drop policy if exists training_regions_admin_all on public.training_regions;
create policy training_regions_admin_all on public.training_regions
  for all using (public.is_admin_user()) with check (public.is_admin_user());

drop policy if exists training_regions_read_active on public.training_regions;
create policy training_regions_read_active on public.training_regions
  for select using (priors_active = true and status <> 'archived');

drop policy if exists suburb_profiles_admin_all on public.suburb_profiles;
create policy suburb_profiles_admin_all on public.suburb_profiles
  for all using (public.is_admin_user()) with check (public.is_admin_user());

drop policy if exists suburb_profiles_read_active on public.suburb_profiles;
create policy suburb_profiles_read_active on public.suburb_profiles
  for select using (
    exists (
      select 1 from public.training_regions r
      where r.id = region_id and r.priors_active = true and r.status <> 'archived'
    )
  );

drop policy if exists typology_templates_admin_all on public.typology_templates;
create policy typology_templates_admin_all on public.typology_templates
  for all using (public.is_admin_user()) with check (public.is_admin_user());

drop policy if exists typology_templates_read_active on public.typology_templates;
create policy typology_templates_read_active on public.typology_templates
  for select using (is_active = true);

drop policy if exists typology_region_links_admin_all on public.typology_region_links;
create policy typology_region_links_admin_all on public.typology_region_links
  for all using (public.is_admin_user()) with check (public.is_admin_user());

drop policy if exists typology_region_links_read_all on public.typology_region_links;
create policy typology_region_links_read_all on public.typology_region_links
  for select using (auth.uid() is not null);

drop policy if exists region_outline_cache_admin_all on public.region_outline_cache;
create policy region_outline_cache_admin_all on public.region_outline_cache
  for all using (public.is_admin_user()) with check (public.is_admin_user());

drop policy if exists aerial_gold_labels_admin_all on public.aerial_gold_labels;
create policy aerial_gold_labels_admin_all on public.aerial_gold_labels
  for all using (public.is_admin_user()) with check (public.is_admin_user());
