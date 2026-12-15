-- Apex Back Office — Piece 4: server-issued document numbering
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- Numbers are issued through one Postgres function so two people saving at the
-- same moment cannot get the same number. Issued numbers are recorded and are
-- never reused. Existing records are not changed.

create table if not exists public.number_sequences (
  type text not null check (type in ('quote', 'job', 'po', 'so', 'invoice', 'variation')),
  scope text not null default 'global',
  prefix text not null default '',
  next_value bigint not null default 1 check (next_value >= 1),
  updated_at timestamptz not null default now(),
  primary key (type, scope)
);

create table if not exists public.issued_numbers (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('quote', 'job', 'po', 'so', 'invoice', 'variation')),
  number text not null unique,
  sequence bigint not null,
  prefix text not null,
  status text not null default 'issued' check (status in ('issued', 'void')),
  record_ref text,
  issued_by text not null default 'staff',
  issued_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by text,
  void_reason text
);

create index if not exists idx_issued_numbers_type on public.issued_numbers (type, issued_at desc);
create index if not exists idx_issued_numbers_status on public.issued_numbers (status);

alter table public.number_sequences enable row level security;
alter table public.issued_numbers enable row level security;

drop policy if exists number_sequences_read_staff on public.number_sequences;
create policy number_sequences_read_staff on public.number_sequences
  for select to authenticated
  using (public.is_active_user());

drop policy if exists issued_numbers_read_staff on public.issued_numbers;
create policy issued_numbers_read_staff on public.issued_numbers
  for select to authenticated
  using (public.is_active_user());

-- Issue the next number for one type. This runs as one locked transaction.
-- The next value is never moved back. An existing or already issued number is
-- skipped, so no duplicate can be issued even after a prefix change.
create or replace function public.next_document_number(
  p_type text,
  p_prefix text,
  p_min_next bigint default 1,
  p_highest_existing bigint default 0,
  p_record_ref text default null,
  p_actor text default 'staff'
)
returns table (id uuid, number text, sequence bigint, prefix text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sequence bigint;
  v_number text;
  v_id uuid;
  v_guard int := 0;
begin
  if p_type not in ('quote', 'job', 'po', 'so', 'invoice', 'variation') then
    raise exception 'Unknown document type';
  end if;

  insert into public.number_sequences (type, scope, prefix, next_value)
  values (p_type, 'global', coalesce(nullif(trim(p_prefix), ''), 'DOC-'), 1)
  on conflict (type, scope) do nothing;

  select ns.next_value
    into v_sequence
    from public.number_sequences ns
    where ns.type = p_type
      and ns.scope = 'global'
    for update;

  v_sequence := greatest(
    coalesce(v_sequence, 1),
    greatest(coalesce(p_min_next, 1), coalesce(p_highest_existing, 0) + 1)
  );
  v_number := coalesce(nullif(trim(p_prefix), ''), 'DOC-') || v_sequence::text;

  while exists (select 1 from public.issued_numbers i where i.number = v_number) loop
    v_sequence := v_sequence + 1;
    v_number := coalesce(nullif(trim(p_prefix), ''), 'DOC-') || v_sequence::text;
    v_guard := v_guard + 1;
    if v_guard > 100000 then
      raise exception 'Could not find a free document number';
    end if;
  end loop;

  insert into public.issued_numbers (type, number, sequence, prefix, status, record_ref, issued_by)
  values (
    p_type,
    v_number,
    v_sequence,
    coalesce(nullif(trim(p_prefix), ''), 'DOC-'),
    'issued',
    p_record_ref,
    coalesce(nullif(trim(p_actor), ''), 'staff')
  )
  returning issued_numbers.id into v_id;

  update public.number_sequences
    set prefix = coalesce(nullif(trim(p_prefix), ''), 'DOC-'),
        next_value = v_sequence + 1,
        updated_at = now()
    where type = p_type
      and scope = 'global';

  return query select v_id, v_number, v_sequence, coalesce(nullif(trim(p_prefix), ''), 'DOC-');
end;
$$;

revoke all on function public.next_document_number(text, text, bigint, bigint, text, text) from public;
revoke all on function public.next_document_number(text, text, bigint, bigint, text, text) from anon;
revoke all on function public.next_document_number(text, text, bigint, bigint, text, text) from authenticated;
grant execute on function public.next_document_number(text, text, bigint, bigint, text, text) to service_role;
