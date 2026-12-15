-- Apex Back Office — Dashboard slice 2: quote facts for server-built home numbers
-- Safe to run in the Supabase SQL Editor (idempotent).
--
-- Additive only. These nullable columns let the server build the morning home
-- dashboard from stored records without reading line items on the phone.
-- Cost stays in staff-only quotes_meta and never enters client_quotes.
-- Old rows stay null and are labelled "no data" until that quote is saved once.

alter table public.quotes_meta
  add column if not exists quote_id text,
  add column if not exists base_quote_number text,
  add column if not exists client_name text,
  add column if not exists site_address text,
  add column if not exists subtotal_ex_gst numeric(12, 2),
  add column if not exists cost_ex_gst numeric(12, 2),
  add column if not exists issue_date date,
  add column if not exists sent_at timestamptz,
  add column if not exists decided_at timestamptz,
  add column if not exists follow_up_days integer,
  add column if not exists follow_up_due_date date,
  add column if not exists next_action text,
  add column if not exists last_contact_at timestamptz,
  add column if not exists client_reply_count integer not null default 0;

create index if not exists idx_quotes_meta_project_number
  on public.quotes_meta (project_id, quote_number);

comment on column public.quotes_meta.subtotal_ex_gst is
  'Accepted or quoted sell ex GST. Staff-only; never copied to client_quotes.';
comment on column public.quotes_meta.cost_ex_gst is
  'Quoted cost budget ex GST. Staff-only; never copied to client_quotes.';
comment on column public.quotes_meta.decided_at is
  'When the client accepted or declined the quote, if known.';
