-- ApexMap Operational Foundation — Phase 1 Schema & Row Level Security
-- Safe to run in Supabase SQL Editor (idempotent where possible).

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- 1. ROLES
-- ---------------------------------------------------------------------------
create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (name in ('admin', 'pm', 'estimator', 'site_lead', 'lbp', 'client')),
  permissions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

insert into public.roles (name, permissions) values
  ('admin', '{"view_all_projects": true, "create_project": true, "change_stage": true, "manage_members": true, "upload_files": true, "approve_items": true, "manage_roles": true}'::jsonb),
  ('pm', '{"view_all_projects": false, "create_project": true, "change_stage": true, "manage_members": true, "upload_files": true, "approve_items": true, "manage_roles": false}'::jsonb),
  ('estimator', '{"view_all_projects": false, "create_project": true, "change_stage": true, "manage_members": false, "upload_files": true, "approve_items": false, "manage_roles": false}'::jsonb),
  ('site_lead', '{"view_all_projects": false, "create_project": false, "change_stage": true, "manage_members": false, "upload_files": true, "approve_items": false, "manage_roles": false}'::jsonb),
  ('lbp', '{"view_all_projects": false, "create_project": false, "change_stage": true, "manage_members": false, "upload_files": true, "approve_items": true, "manage_roles": false}'::jsonb),
  ('client', '{"view_all_projects": false, "create_project": false, "change_stage": false, "manage_members": false, "upload_files": false, "approve_items": false, "manage_roles": false}'::jsonb)
on conflict (name) do update
  set permissions = excluded.permissions;

-- ---------------------------------------------------------------------------
-- 2. PROFILES (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null,
  avatar_url text,
  role_default text not null default 'estimator' references public.roles(name),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_email on public.profiles (lower(email));

-- ---------------------------------------------------------------------------
-- 3. PROJECTS
-- ---------------------------------------------------------------------------
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  project_number text not null unique,
  name text not null,
  client_name text not null,
  site_address text not null,
  stage text not null default 'enquiry_measure'
    check (stage in ('enquiry_measure', 'quoting', 'quote_sent', 'pre_start', 'active_onsite', 'qa_snagging', 'completed')),
  status text not null default 'pre_construction'
    check (status in ('pre_construction', 'in_progress', 'snagging', 'completed', 'on_hold')),
  drive_folder_id text,
  roof_area_m2 numeric(10, 2) not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_projects_stage on public.projects (stage);
create index if not exists idx_projects_created_at on public.projects (created_at desc);

-- ---------------------------------------------------------------------------
-- 4. PROJECT MEMBERS
-- ---------------------------------------------------------------------------
create table if not exists public.project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete restrict,
  added_at timestamptz not null default now(),
  unique (project_id, user_id)
);

create index if not exists idx_project_members_project on public.project_members (project_id);
create index if not exists idx_project_members_user on public.project_members (user_id);

-- ---------------------------------------------------------------------------
-- 5. EVENTS (Audit & operational timeline)
-- ---------------------------------------------------------------------------
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  type text not null,
  title text not null,
  details jsonb not null default '{}'::jsonb,
  related_file_id text,
  is_client_visible boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_events_project_created on public.events (project_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 6. APPROVALS
-- ---------------------------------------------------------------------------
create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  type text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  requested_by uuid references public.profiles(id) on delete set null,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_approvals_project_status on public.approvals (project_id, status);

-- ---------------------------------------------------------------------------
-- 7. QUOTES META
-- ---------------------------------------------------------------------------
create table if not exists public.quotes_meta (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  quote_number text not null,
  status text not null default 'draft',
  version integer not null default 1,
  total numeric(12, 2) not null default 0,
  drive_pdf_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_quotes_meta_project on public.quotes_meta (project_id);

-- ---------------------------------------------------------------------------
-- UPDATED_AT & AUTH SYNC TRIGGERS
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_projects_updated_at on public.projects;
create trigger trg_projects_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

drop trigger if exists trg_approvals_updated_at on public.approvals;
create trigger trg_approvals_updated_at
  before update on public.approvals
  for each row execute function public.set_updated_at();

drop trigger if exists trg_quotes_meta_updated_at on public.quotes_meta;
create trigger trg_quotes_meta_updated_at
  before update on public.quotes_meta
  for each row execute function public.set_updated_at();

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
-- PREPARED STAGE TRANSITION GUARD (Phase 2 ready — non-blocking in Phase 1)
-- ---------------------------------------------------------------------------
create or replace function public.is_allowed_stage_transition(old_stage text, new_stage text)
returns boolean
language sql
immutable
as $$
  select case
    when old_stage = new_stage then true
    when old_stage = 'enquiry_measure' and new_stage in ('quoting', 'quote_sent') then true
    when old_stage = 'quoting' and new_stage in ('enquiry_measure', 'quote_sent', 'pre_start') then true
    when old_stage = 'quote_sent' and new_stage in ('quoting', 'pre_start') then true
    when old_stage = 'pre_start' and new_stage in ('quote_sent', 'active_onsite') then true
    when old_stage = 'active_onsite' and new_stage in ('pre_start', 'qa_snagging') then true
    when old_stage = 'qa_snagging' and new_stage in ('active_onsite', 'completed') then true
    when old_stage = 'completed' and new_stage in ('qa_snagging') then true
    else false
  end;
$$;

-- ---------------------------------------------------------------------------
-- RLS HELPER FUNCTIONS
-- ---------------------------------------------------------------------------
create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_active = true
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_active = true
      and p.role_default = 'admin'
  );
$$;

create or replace function public.get_project_role(p_project_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select r.name
  from public.project_members pm
  join public.roles r on r.id = pm.role_id
  join public.profiles p on p.id = pm.user_id
  where pm.project_id = p_project_id
    and pm.user_id = auth.uid()
    and p.is_active = true
  limit 1;
$$;

create or replace function public.is_project_member(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin() or exists (
    select 1
    from public.project_members pm
    join public.profiles p on p.id = pm.user_id
    where pm.project_id = p_project_id
      and pm.user_id = auth.uid()
      and p.is_active = true
  );
$$;

create or replace function public.is_project_staff(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin() or coalesce(public.get_project_role(p_project_id), '') in ('pm', 'estimator', 'site_lead', 'lbp');
$$;

-- ---------------------------------------------------------------------------
-- ENABLE ROW LEVEL SECURITY & POLICIES
-- ---------------------------------------------------------------------------
alter table public.roles enable row level security;
alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.events enable row level security;
alter table public.approvals enable row level security;
alter table public.quotes_meta enable row level security;

-- ROLES
drop policy if exists roles_select_authenticated on public.roles;
create policy roles_select_authenticated on public.roles
  for select to authenticated
  using (true);

drop policy if exists roles_admin_all on public.roles;
create policy roles_admin_all on public.roles
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- PROFILES
drop policy if exists profiles_select_visible on public.profiles;
create policy profiles_select_visible on public.profiles
  for select to authenticated
  using (
    id = auth.uid()
    or public.is_admin()
    or exists (
      select 1
      from public.project_members pm_me
      join public.project_members pm_other on pm_other.project_id = pm_me.project_id
      where pm_me.user_id = auth.uid()
        and pm_other.user_id = public.profiles.id
    )
  );

drop policy if exists profiles_update_self_or_admin on public.profiles;
create policy profiles_update_self_or_admin on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (
    public.is_admin()
    or (
      id = auth.uid()
      and role_default = (select pr.role_default from public.profiles pr where pr.id = auth.uid())
      and is_active = (select pr.is_active from public.profiles pr where pr.id = auth.uid())
    )
  );

-- PROJECTS
drop policy if exists projects_select_member_or_admin on public.projects;
create policy projects_select_member_or_admin on public.projects
  for select to authenticated
  using (public.is_project_member(id));

drop policy if exists projects_insert_staff on public.projects;
create policy projects_insert_staff on public.projects
  for insert to authenticated
  with check (
    public.is_active_user()
    and created_by = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role_default in ('admin', 'pm', 'estimator')
    )
  );

drop policy if exists projects_update_staff on public.projects;
create policy projects_update_staff on public.projects
  for update to authenticated
  using (public.is_project_staff(id))
  with check (public.is_project_staff(id));

drop policy if exists projects_delete_admin on public.projects;
create policy projects_delete_admin on public.projects
  for delete to authenticated
  using (public.is_admin());

-- PROJECT MEMBERS
drop policy if exists project_members_select on public.project_members;
create policy project_members_select on public.project_members
  for select to authenticated
  using (public.is_project_member(project_id));

drop policy if exists project_members_insert_manager_or_creator on public.project_members;
create policy project_members_insert_manager_or_creator on public.project_members
  for insert to authenticated
  with check (
    public.is_admin()
    or public.get_project_role(project_id) = 'pm'
    or (
      user_id = auth.uid()
      and exists (
        select 1 from public.projects pr
        where pr.id = project_id and pr.created_by = auth.uid()
      )
    )
  );

drop policy if exists project_members_update_manager on public.project_members;
create policy project_members_update_manager on public.project_members
  for update to authenticated
  using (public.is_admin() or public.get_project_role(project_id) = 'pm')
  with check (public.is_admin() or public.get_project_role(project_id) = 'pm');

drop policy if exists project_members_delete_manager on public.project_members;
create policy project_members_delete_manager on public.project_members
  for delete to authenticated
  using (public.is_admin() or public.get_project_role(project_id) = 'pm');

-- EVENTS
drop policy if exists events_select_scoped on public.events;
create policy events_select_scoped on public.events
  for select to authenticated
  using (
    public.is_project_staff(project_id)
    or (
      public.get_project_role(project_id) = 'client'
      and is_client_visible = true
    )
  );

drop policy if exists events_insert_staff on public.events;
create policy events_insert_staff on public.events
  for insert to authenticated
  with check (
    public.is_project_staff(project_id)
    and actor_id = auth.uid()
  );

-- APPROVALS
drop policy if exists approvals_select_member on public.approvals;
create policy approvals_select_member on public.approvals
  for select to authenticated
  using (public.is_project_member(project_id));

drop policy if exists approvals_insert_staff on public.approvals;
create policy approvals_insert_staff on public.approvals
  for insert to authenticated
  with check (
    public.is_project_staff(project_id)
    and requested_by = auth.uid()
  );

drop policy if exists approvals_update_authority on public.approvals;
create policy approvals_update_authority on public.approvals
  for update to authenticated
  using (
    public.is_admin()
    or public.get_project_role(project_id) in ('pm', 'lbp')
  )
  with check (
    public.is_admin()
    or public.get_project_role(project_id) in ('pm', 'lbp')
  );

-- QUOTES META
drop policy if exists quotes_meta_select_scoped on public.quotes_meta;
create policy quotes_meta_select_scoped on public.quotes_meta
  for select to authenticated
  using (
    public.is_project_staff(project_id)
    or (
      public.get_project_role(project_id) = 'client'
      and status <> 'draft'
    )
  );

drop policy if exists quotes_meta_write_staff on public.quotes_meta;
create policy quotes_meta_write_staff on public.quotes_meta
  for all to authenticated
  using (public.is_admin() or public.get_project_role(project_id) in ('pm', 'estimator'))
  with check (public.is_admin() or public.get_project_role(project_id) in ('pm', 'estimator'));
