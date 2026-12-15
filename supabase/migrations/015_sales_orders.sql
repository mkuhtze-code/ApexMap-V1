-- Apex Back Office — Piece 7: sales orders
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- Additive table for normalised reporting. The app stores sales orders in
-- project metadata until server sync uses this table.

create table if not exists public.sales_orders (
  sales_order_id text primary key,
  order_number text not null unique,
  project_id text not null,
  quote_id text,
  client_name text not null,
  site_address text,
  order_date date,
  required_date date,
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'accepted', 'in_progress', 'complete', 'cancelled')),
  total_inc_gst numeric(12, 2) not null default 0,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sales_orders_project on public.sales_orders (project_id);
create index if not exists idx_sales_orders_status on public.sales_orders (status);

alter table public.sales_orders enable row level security;

drop policy if exists sales_orders_read_staff on public.sales_orders;
create policy sales_orders_read_staff on public.sales_orders
  for select to authenticated
  using (public.is_active_user());
