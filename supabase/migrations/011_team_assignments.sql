-- ApexMap Teams Step 3 — Assign jobs and plain crews
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- A crew is a named group of people. It has no workflow of its own.
-- A job has one assignment: one person or one crew. Both columns are nullable
-- and default to null, so every existing job starts unassigned.

create table if not exists public.crews (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_crews_active on public.crews (is_active);

create table if not exists public.crew_members (
  crew_id uuid not null references public.crews(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (crew_id, profile_id)
);

create index if not exists idx_crew_members_profile on public.crew_members (profile_id);

alter table public.projects
  add column if not exists assigned_profile_id uuid references public.profiles(id) on delete set null;

alter table public.projects
  add column if not exists assigned_crew_id uuid references public.crews(id) on delete set null;

create index if not exists idx_projects_assigned_profile on public.projects (assigned_profile_id);
create index if not exists idx_projects_assigned_crew on public.projects (assigned_crew_id);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'projects_single_assignment'
  ) then
    alter table public.projects
      add constraint projects_single_assignment
      check (not (assigned_profile_id is not null and assigned_crew_id is not null));
  end if;
end
$$;

drop trigger if exists trg_crews_updated_at on public.crews;
create trigger trg_crews_updated_at
  before update on public.crews
  for each row execute function public.set_updated_at();

alter table public.crews enable row level security;
alter table public.crew_members enable row level security;

drop policy if exists crews_select_staff on public.crews;
create policy crews_select_staff on public.crews
  for select to authenticated
  using (public.is_active_user());

drop policy if exists crews_admin_pm_write on public.crews;
create policy crews_admin_pm_write on public.crews
  for all to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.is_active = true
        and p.role_default in ('admin', 'pm')
    )
  )
  with check (
    public.is_admin()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.is_active = true
        and p.role_default in ('admin', 'pm')
    )
  );

drop policy if exists crew_members_select_staff on public.crew_members;
create policy crew_members_select_staff on public.crew_members
  for select to authenticated
  using (public.is_active_user());

drop policy if exists crew_members_admin_pm_write on public.crew_members;
create policy crew_members_admin_pm_write on public.crew_members
  for all to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.is_active = true
        and p.role_default in ('admin', 'pm')
    )
  )
  with check (
    public.is_admin()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.is_active = true
        and p.role_default in ('admin', 'pm')
    )
  );
