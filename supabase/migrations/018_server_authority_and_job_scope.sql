-- ApexMap Teams Step 5 — Server authority and job scope
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- Adds:
--   1. authority_can(permission): one SQL source for role defaults + per-person
--      authority_overrides, matching src/lib/teamAuthority.ts.
--   2. Job scope helpers: See all jobs off means assigned person, assigned
--      active crew, or created by the signed-in person.
--   3. Cost-safe read view staff_jobs_safe: strips cost/GP fields from project
--      metadata JSON when See costs and GP is off.
--   4. Project insert/update triggers that enforce the switches for direct
--      browser writes and server/MCP writes that carry a user JWT.
--   5. Tightened profile self-update: a person cannot change their own role,
--      active flag, authority_overrides or email.
--
-- Service role and migrations run with auth.uid() null. The triggers skip that
-- case so automation and server jobs keep working. Server routes and MCP
-- enforce the same switches in TypeScript.

-- ---------------------------------------------------------------------------
-- 1. AUTHORITY SWITCHES
-- ---------------------------------------------------------------------------
create or replace function public.authority_can(permission text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select case
        when m.role_default = 'client' then false
        when jsonb_typeof(coalesce(m.authority_overrides, '{}'::jsonb) -> permission) = 'boolean'
          then (coalesce(m.authority_overrides, '{}'::jsonb) ->> permission)::boolean
        when m.role_default = 'admin' then
          permission = any (array[
            'viewAllJobs', 'viewCosts', 'createJobs', 'changeStage',
            'manageTeam', 'approveItems', 'uploadFiles', 'manageSettings'
          ])
        when m.role_default = 'pm' then
          permission = any (array[
            'viewAllJobs', 'viewCosts', 'createJobs', 'changeStage',
            'manageTeam', 'approveItems', 'uploadFiles'
          ])
        when m.role_default = 'estimator' then
          permission = any (array['viewCosts', 'createJobs', 'changeStage', 'uploadFiles'])
        when m.role_default = 'site_lead' then
          permission = any (array['changeStage', 'uploadFiles'])
        when m.role_default = 'lbp' then
          permission = any (array['changeStage', 'approveItems', 'uploadFiles'])
        else false
      end
      from public.profiles m
      where m.id = auth.uid()
        and m.is_active = true
    ),
    false
  );
$$;

comment on function public.authority_can(text) is
  'Resolves one authority switch for the signed-in person from role defaults plus authority_overrides.';

revoke all on function public.authority_can(text) from public, anon;
grant execute on function public.authority_can(text) to authenticated, service_role;

create or replace function public.is_staff_active()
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
      and p.role_default <> 'client'
  );
$$;

revoke all on function public.is_staff_active() from public, anon;
grant execute on function public.is_staff_active() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. COST FIELD HELPERS (must match src/lib/projectCostRedaction.ts)
-- ---------------------------------------------------------------------------
create or replace function public.is_cost_field_key(k text)
returns boolean
language sql
immutable
as $$
  select k = any (array[
    'costTotalNZD', 'costExGst', 'cost_ex_gst', 'costNZD',
    'unitCostNZD', 'unitCost', 'costPriceNZD', 'defaultCostNZD', 'additionalCostNZD',
    'invoiceUnitCostNZD', 'invoiceCostNZD',
    'materialCostNZD', 'flashingsCostNZD', 'hardwareCostNZD', 'freightCostNZD', 'labourCostNZD',
    'markupAmountNZD', 'markupPercent', 'markupMode',
    'marginPercent', 'categoryMarkups',
    'gpPercent', 'gpExGst', 'grossProfit', 'grossProfitNZD',
    'forecastGpExGst', 'forecastGpPercent', 'defaultMarkupPercent',
    'jobCostEntries', 'extraFoldCostPerLm', 'coilCostPerLm', 'costPending'
  ]);
$$;

create or replace function public.strip_cost_fields(value jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  k text;
  v jsonb;
  out jsonb;
begin
  if value is null then
    return null;
  end if;

  case jsonb_typeof(value)
    when 'object' then
      out := '{}'::jsonb;
      for k, v in select e.key, e.val from jsonb_each(value) as e(key, val) loop
        if public.is_cost_field_key(k) then
          continue;
        end if;
        out := out || jsonb_build_object(k, public.strip_cost_fields(v));
      end loop;
      return out;
    when 'array' then
      select coalesce(jsonb_agg(public.strip_cost_fields(elem)), '[]'::jsonb)
        into out
      from jsonb_array_elements(value) elem;
      return out;
    else
      return value;
  end case;
end;
$$;

create or replace function public.project_cost_fields(value jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  k text;
  v jsonb;
  out jsonb;
  child jsonb;
begin
  if value is null then
    return null;
  end if;

  case jsonb_typeof(value)
    when 'object' then
      out := '{}'::jsonb;
      for k, v in select e.key, e.val from jsonb_each(value) as e(key, val) loop
        if public.is_cost_field_key(k) then
          out := out || jsonb_build_object(k, v);
        elsif jsonb_typeof(v) = 'object' then
          child := public.project_cost_fields(v);
          if child <> '{}'::jsonb then
            out := out || jsonb_build_object(k, child);
          end if;
        elsif jsonb_typeof(v) = 'array' then
          child := public.project_cost_fields(v);
          if child <> '[]'::jsonb and child <> '[null]'::jsonb then
            out := out || jsonb_build_object(k, child);
          end if;
        end if;
      end loop;
      return out;
    when 'array' then
      select coalesce(
        jsonb_agg(
          case
            when jsonb_typeof(elem) in ('object', 'array') then public.project_cost_fields(elem)
            else null
          end
        ),
        '[]'::jsonb
      )
        into out
      from jsonb_array_elements(value) elem;
      if exists (
        select 1
        from jsonb_array_elements(out) e
        where e is not null
          and e <> '{}'::jsonb
          and e <> '[]'::jsonb
      ) then
        return out;
      end if;
      return '[]'::jsonb;
    else
      return null;
  end case;
end;
$$;

-- Rebuild metadata from the new value but keep old cost fields. A person
-- without viewCosts sends the safe redacted copy, so their non-cost edits must
-- not wipe saved costs.
create or replace function public.preserve_cost_fields(old_value jsonb, new_value jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  k text;
  v jsonb;
  old_v jsonb;
  new_v jsonb;
  out jsonb;
  merged jsonb;
  i integer;
begin
  if jsonb_typeof(new_value) = 'object' then
    out := coalesce(new_value, '{}'::jsonb);
    if jsonb_typeof(old_value) = 'object' then
      for k, old_v in select e.key, e.val from jsonb_each(old_value) as e(key, val) loop
        if public.is_cost_field_key(k) then
          out := out || jsonb_build_object(k, old_v);
        elsif out ? k then
          new_v := out -> k;
          if jsonb_typeof(old_v) = 'object' and jsonb_typeof(new_v) = 'object' then
            out := out || jsonb_build_object(k, public.preserve_cost_fields(old_v, new_v));
          elsif jsonb_typeof(old_v) = 'array' and jsonb_typeof(new_v) = 'array' then
            out := out || jsonb_build_object(k, public.preserve_cost_fields(old_v, new_v));
          end if;
        end if;
      end loop;
    end if;
    return out;
  end if;

  if jsonb_typeof(new_value) = 'array' then
    out := '[]'::jsonb;
    for i in 0 .. jsonb_array_length(new_value) - 1 loop
      new_v := new_value -> i;
      if jsonb_typeof(old_value) = 'array' and i < jsonb_array_length(old_value) then
        old_v := old_value -> i;
        if jsonb_typeof(new_v) = 'object' and jsonb_typeof(old_v) = 'object' then
          merged := public.preserve_cost_fields(old_v, new_v);
        elsif jsonb_typeof(new_v) = 'array' and jsonb_typeof(old_v) = 'array' then
          merged := public.preserve_cost_fields(old_v, new_v);
        else
          merged := new_v;
        end if;
      else
        merged := new_v;
      end if;
      out := out || jsonb_build_array(merged);
    end loop;
    return out;
  end if;

  return new_value;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. JOB SCOPE HELPERS
-- ---------------------------------------------------------------------------
create or replace function public.can_view_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.projects p
    join public.profiles me
      on me.id = auth.uid()
     and me.is_active = true
    where p.id = p_project_id
      and (
        (
          me.role_default = 'client'
          and exists (
            select 1
            from public.project_members pm
            where pm.project_id = p.id
              and pm.user_id = me.id
          )
        )
        or (
          me.role_default <> 'client'
          and (
            public.authority_can('viewAllJobs')
            or p.assigned_profile_id = me.id
            or p.created_by = me.id
            or (
              p.assigned_crew_id is not null
              and exists (
                select 1
                from public.crew_members cm
                join public.crews c on c.id = cm.crew_id
                where cm.crew_id = p.assigned_crew_id
                  and cm.profile_id = me.id
                  and c.is_active = true
              )
            )
          )
        )
      )
  );
$$;

revoke all on function public.can_view_project(uuid) from public, anon;
grant execute on function public.can_view_project(uuid) to authenticated, service_role;

create or replace function public.is_project_member(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin() or public.can_view_project(p_project_id);
$$;

create or replace function public.is_project_staff(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_staff_active() and public.can_view_project(p_project_id);
$$;

-- ---------------------------------------------------------------------------
-- 4. COST-SAFE STAFF JOB READ VIEW
-- ---------------------------------------------------------------------------
create or replace view public.staff_jobs_safe
with (security_barrier = true)
as
select
  p.id,
  p.project_number,
  p.name,
  p.client_name,
  p.site_address,
  p.stage,
  p.status,
  p.drive_folder_id,
  p.roof_area_m2,
  case
    when public.authority_can('viewCosts') then p.metadata
    else public.strip_cost_fields(p.metadata)
  end as metadata,
  p.assigned_profile_id,
  p.assigned_crew_id,
  p.created_by,
  p.created_at,
  p.updated_at
from public.projects p
where public.can_view_project(p.id);

comment on view public.staff_jobs_safe is
  'Job rows scoped to the signed-in person. Cost/GP metadata fields are removed unless authority_can(''viewCosts'') is true.';

revoke all on public.staff_jobs_safe from public, anon;
grant select on public.staff_jobs_safe to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. PROJECT WRITE AUTHORITY TRIGGERS
-- ---------------------------------------------------------------------------
create or replace function public.validate_project_assignment(
  p_profile_id uuid,
  p_crew_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_profile_id is not null then
    if not exists (
      select 1
      from public.profiles p
      where p.id = p_profile_id
        and p.is_active = true
        and p.role_default <> 'client'
    ) then
      raise exception 'Assignment target must be an active staff member.'
        using errcode = '42501';
    end if;
  end if;

  if p_crew_id is not null then
    if not exists (
      select 1
      from public.crews c
      where c.id = p_crew_id
        and c.is_active = true
    ) then
      raise exception 'Assignment target must be an active crew.'
        using errcode = '42501';
    end if;
  end if;
end;
$$;

create or replace function public.projects_enforce_insert_authority()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Service role, migrations and automation have no signed-in user.
  if auth.uid() is null then
    return new;
  end if;

  if not public.is_staff_active() then
    raise exception 'An active staff account is required to create a job.'
      using errcode = '42501';
  end if;

  if not public.authority_can('createJobs') then
    raise exception 'Authority required: Create and edit jobs is off for this account.'
      using errcode = '42501';
  end if;

  if new.created_by is distinct from auth.uid() then
    raise exception 'A job must be created by the signed-in account.'
      using errcode = '42501';
  end if;

  if public.project_cost_fields(coalesce(new.metadata, '{}'::jsonb)) <> '{}'::jsonb
     and not public.authority_can('viewCosts') then
    raise exception 'Authority required: See costs and GP is off for this account.'
      using errcode = '42501';
  end if;

  if new.assigned_profile_id is not null or new.assigned_crew_id is not null then
    if not public.authority_can('manageTeam') then
      raise exception 'Authority required: Manage job team is off for this account.'
        using errcode = '42501';
    end if;
    perform public.validate_project_assignment(new.assigned_profile_id, new.assigned_crew_id);
  end if;

  return new;
end;
$$;

create or replace function public.projects_enforce_update_authority()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_assignment_changed boolean;
  v_stage_changed boolean;
  v_core_changed boolean;
  v_metadata_changed boolean;
  v_non_cost_changed boolean;
  v_cost_changed boolean;
  v_new_cost jsonb;
  v_old_cost jsonb;
begin
  -- Service role, migrations and automation have no signed-in user.
  if auth.uid() is null then
    return new;
  end if;

  if not public.is_staff_active() then
    raise exception 'An active staff account is required to edit a job.'
      using errcode = '42501';
  end if;

  if not public.can_view_project(old.id) then
    raise exception 'You do not have access to this job.'
      using errcode = '42501';
  end if;

  v_assignment_changed :=
    new.assigned_profile_id is distinct from old.assigned_profile_id
    or new.assigned_crew_id is distinct from old.assigned_crew_id;
  v_stage_changed := new.stage is distinct from old.stage;
  v_metadata_changed := new.metadata is distinct from old.metadata;
  v_non_cost_changed :=
    public.strip_cost_fields(coalesce(old.metadata, '{}'::jsonb))
      is distinct from public.strip_cost_fields(coalesce(new.metadata, '{}'::jsonb));
  v_cost_changed :=
    public.project_cost_fields(coalesce(old.metadata, '{}'::jsonb))
      is distinct from public.project_cost_fields(coalesce(new.metadata, '{}'::jsonb));

  v_core_changed :=
    new.project_number is distinct from old.project_number
    or new.name is distinct from old.name
    or new.client_name is distinct from old.client_name
    or new.site_address is distinct from old.site_address
    or new.status is distinct from old.status
    or new.drive_folder_id is distinct from old.drive_folder_id
    or new.roof_area_m2 is distinct from old.roof_area_m2
    or new.created_by is distinct from old.created_by
    or v_non_cost_changed;

  if v_metadata_changed and not public.authority_can('viewCosts') then
    v_old_cost := public.project_cost_fields(coalesce(old.metadata, '{}'::jsonb));
    v_new_cost := public.project_cost_fields(coalesce(new.metadata, '{}'::jsonb));
    -- An empty cost payload means the caller edited a cost-safe copy. Keep
    -- saved costs. A non-empty cost payload must match the saved values.
    if v_new_cost <> '{}'::jsonb and v_new_cost is distinct from v_old_cost then
      raise exception 'Authority required: See costs and GP is off for this account.'
        using errcode = '42501';
    end if;
    new.metadata := public.preserve_cost_fields(
      coalesce(old.metadata, '{}'::jsonb),
      coalesce(new.metadata, '{}'::jsonb)
    );
  end if;

  if v_assignment_changed then
    if not public.authority_can('manageTeam') then
      raise exception 'Authority required: Manage job team is off for this account.'
        using errcode = '42501';
    end if;
    if new.assigned_profile_id is not null and new.assigned_crew_id is not null then
      raise exception 'Assign a job to one person or one crew, not both.'
        using errcode = '42501';
    end if;
    perform public.validate_project_assignment(new.assigned_profile_id, new.assigned_crew_id);
  end if;

  if v_stage_changed and not public.authority_can('changeStage') then
    raise exception 'Authority required: Change job stages is off for this account.'
      using errcode = '42501';
  end if;

  if v_core_changed and not public.authority_can('createJobs') then
    raise exception 'Authority required: Create and edit jobs is off for this account.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_projects_authority_insert on public.projects;
create trigger trg_projects_authority_insert
  before insert on public.projects
  for each row execute function public.projects_enforce_insert_authority();

drop trigger if exists trg_projects_authority_update on public.projects;
create trigger trg_projects_authority_update
  before update on public.projects
  for each row execute function public.projects_enforce_update_authority();

-- ---------------------------------------------------------------------------
-- 6. RLS: PROJECTS, PROFILES AND RELATED JOB TABLES
-- ---------------------------------------------------------------------------
drop policy if exists projects_select_member_or_admin on public.projects;
create policy projects_select_member_or_admin on public.projects
  for select to authenticated
  using (public.can_view_project(id));

drop policy if exists projects_insert_staff on public.projects;
create policy projects_insert_staff on public.projects
  for insert to authenticated
  with check (
    public.is_active_user()
    and public.is_staff_active()
    and public.authority_can('createJobs')
    and created_by = auth.uid()
  );

drop policy if exists projects_update_staff on public.projects;
create policy projects_update_staff on public.projects
  for update to authenticated
  using (public.is_project_staff(id))
  with check (public.is_staff_active());

-- Profiles: a person can edit their own name/contact details, not their own
-- role, active flag, authority switches or email. Admin keeps full control.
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
      and coalesce(authority_overrides, '{}'::jsonb) =
        coalesce(
          (select pr.authority_overrides from public.profiles pr where pr.id = auth.uid()),
          '{}'::jsonb
        )
      and email = (select pr.email from public.profiles pr where pr.id = auth.uid())
    )
  );

-- Approvals: decision rights follow the Approve items switch for staff roles.
drop policy if exists approvals_update_authority on public.approvals;
create policy approvals_update_authority on public.approvals
  for update to authenticated
  using (
    public.is_admin()
    or (
      public.is_project_staff(project_id)
      and public.authority_can('approveItems')
    )
  )
  with check (
    public.is_admin()
    or (
      public.is_project_staff(project_id)
      and public.authority_can('approveItems')
    )
  );

-- Quote cost facts cannot be changed without See costs and GP. A cost-safe
-- write that sends null keeps the saved cost instead of clearing it.
create or replace function public.quotes_meta_enforce_authority()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if not public.is_staff_active() then
    raise exception 'An active staff account is required to edit quote facts.'
      using errcode = '42501';
  end if;

  if not public.authority_can('viewCosts') then
    if tg_op = 'INSERT' then
      if new.cost_ex_gst is not null then
        raise exception 'Authority required: See costs and GP is off for this account.'
          using errcode = '42501';
      end if;
    elsif new.cost_ex_gst is null then
      new.cost_ex_gst := old.cost_ex_gst;
    elsif new.cost_ex_gst is distinct from old.cost_ex_gst then
      raise exception 'Authority required: See costs and GP is off for this account.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_quotes_meta_authority on public.quotes_meta;
create trigger trg_quotes_meta_authority
  before insert or update on public.quotes_meta
  for each row execute function public.quotes_meta_enforce_authority();

-- Quote writes follow the job edit switch and stay inside the visible job.
drop policy if exists quotes_meta_write_staff on public.quotes_meta;
create policy quotes_meta_write_staff on public.quotes_meta
  for all to authenticated
  using (
    public.is_admin()
    or (
      public.is_project_staff(project_id)
      and public.authority_can('createJobs')
    )
  )
  with check (
    public.is_admin()
    or (
      public.is_project_staff(project_id)
      and public.authority_can('createJobs')
    )
  );
