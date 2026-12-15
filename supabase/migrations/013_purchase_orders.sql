-- Apex Back Office — Piece 5: purchase orders and receipts
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- Additive reporting tables. The app keeps project PO records in project
-- metadata for local-first use; these tables give Supabase a normalised home
-- for the same PO and receipt records as reporting moves onto the server.

create table if not exists public.purchase_orders (
  id uuid primary key,
  job_id uuid,
  po_number text not null unique,
  status text not null check (
    status in ('Draft', 'Ready to send', 'Sent', 'Part received', 'Received', 'Cancelled')
  ),
  supplier text not null,
  order_date date,
  required_by date,
  notes text,
  gst_percent numeric(5,2) not null default 15,
  delivery_destination text check (delivery_destination in ('site', 'yard')),
  delivery_address text,
  lines jsonb not null default '[]'::jsonb,
  subtotal_ex_gst numeric(12,2) not null default 0,
  gst numeric(12,2) not null default 0,
  total_inc_gst numeric(12,2) not null default 0,
  sent_by text,
  sent_at timestamptz,
  sent_channel text,
  sent_to text,
  sent_note text,
  cancelled_by text,
  cancelled_at timestamptz,
  cancel_reason text,
  source_fingerprint text,
  source_revision text,
  source_captured_at timestamptz,
  legacy boolean not null default false,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_purchase_orders_job_status
  on public.purchase_orders (job_id, status);
create index if not exists idx_purchase_orders_supplier
  on public.purchase_orders (supplier);

create table if not exists public.purchase_order_receipts (
  id uuid primary key,
  po_id uuid not null references public.purchase_orders(id) on delete cascade,
  received_at timestamptz not null default now(),
  received_by text not null,
  invoice_number text,
  invoice_date date,
  lines jsonb not null default '[]'::jsonb,
  subtotal_ex_gst numeric(12,2) not null default 0,
  gst numeric(12,2) not null default 0,
  total_inc_gst numeric(12,2) not null default 0,
  cost_pending boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_purchase_order_receipts_po
  on public.purchase_order_receipts (po_id, received_at);

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_receipts enable row level security;

drop policy if exists purchase_orders_read_staff on public.purchase_orders;
create policy purchase_orders_read_staff on public.purchase_orders
  for select to authenticated
  using (public.is_active_user());

drop policy if exists purchase_orders_write_staff on public.purchase_orders;
create policy purchase_orders_write_staff on public.purchase_orders
  for all to authenticated
  using (public.is_active_user())
  with check (public.is_active_user());

drop policy if exists purchase_order_receipts_read_staff on public.purchase_order_receipts;
create policy purchase_order_receipts_read_staff on public.purchase_order_receipts
  for select to authenticated
  using (public.is_active_user());

drop policy if exists purchase_order_receipts_write_staff on public.purchase_order_receipts;
create policy purchase_order_receipts_write_staff on public.purchase_order_receipts
  for all to authenticated
  using (public.is_active_user())
  with check (public.is_active_user());
