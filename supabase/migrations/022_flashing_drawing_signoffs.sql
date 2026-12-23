-- Apex Back Office — Flashing drawing sign-off
-- Stage 1: shared flashing drawing sign-off table
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- Additive only: one new table and its policies. No drops and no deletions.
-- A drawing approved on one device reads as approved on every device. The
-- geometry fingerprint says which profile shape the sign-off applies to.

create table if not exists public.flashing_drawing_signoffs (
  id uuid primary key default gen_random_uuid(),
  preset_id text not null,
  state text not null default 'not_reviewed',
  comment text not null default '',
  signed_off_by text not null default '',
  signed_off_at timestamptz,
  geometry_fingerprint text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint flashing_drawing_signoffs_preset_unique unique (preset_id),
  constraint flashing_drawing_signoffs_state_check
    check (state in ('not_reviewed', 'approved', 'rejected'))
);

create index if not exists idx_flashing_drawing_signoffs_state
  on public.flashing_drawing_signoffs (state);
create index if not exists idx_flashing_drawing_signoffs_updated
  on public.flashing_drawing_signoffs (updated_at desc);

drop trigger if exists trg_flashing_drawing_signoffs_updated_at
  on public.flashing_drawing_signoffs;
create trigger trg_flashing_drawing_signoffs_updated_at
  before update on public.flashing_drawing_signoffs
  for each row execute function public.set_updated_at();

alter table public.flashing_drawing_signoffs enable row level security;

revoke all on table public.flashing_drawing_signoffs from anon;
grant select, insert, update on table public.flashing_drawing_signoffs to authenticated;
grant all on table public.flashing_drawing_signoffs to service_role;

drop policy if exists flashing_drawing_signoffs_select_staff
  on public.flashing_drawing_signoffs;
create policy flashing_drawing_signoffs_select_staff
  on public.flashing_drawing_signoffs
  for select to authenticated
  using (
    public.is_admin()
    or (
      public.authority_can('viewCosts')
      and exists (
        select 1
        from public.projects p
        where public.is_project_staff(p.id)
      )
    )
  );

drop policy if exists flashing_drawing_signoffs_write_staff
  on public.flashing_drawing_signoffs;
create policy flashing_drawing_signoffs_write_staff
  on public.flashing_drawing_signoffs
  for all to authenticated
  using (
    public.is_admin()
    or (
      public.authority_can('createJobs')
      and exists (
        select 1
        from public.projects p
        where public.is_project_staff(p.id)
      )
    )
  )
  with check (
    public.is_admin()
    or (
      public.authority_can('createJobs')
      and exists (
        select 1
        from public.projects p
        where public.is_project_staff(p.id)
      )
    )
  );

comment on table public.flashing_drawing_signoffs is
  'Shared sign-off record for each flashing preset detail drawing. One row per preset id. Read by the review screen, flashing schedule and PDF on every device.';
comment on column public.flashing_drawing_signoffs.preset_id is
  'Flashing preset or profile id the sign-off applies to, for example preset-apron-kick.';
comment on column public.flashing_drawing_signoffs.state is
  'Review state: not_reviewed, approved or rejected.';
comment on column public.flashing_drawing_signoffs.geometry_fingerprint is
  'Fingerprint of the profile geometry at sign-off time. A changed fingerprint sends the drawing back to not reviewed.';
comment on column public.flashing_drawing_signoffs.signed_off_by is
  'Name of the person who approved or rejected the drawing.';
comment on column public.flashing_drawing_signoffs.signed_off_at is
  'Time of the approve or reject sign-off.';
