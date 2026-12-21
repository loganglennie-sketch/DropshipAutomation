-- Step 1: clients, checklists and monthly results.
-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Every table only lets the signed-in owner read or write their own rows.

-- Keeps updated_at current on every change.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- clients
-- ---------------------------------------------------------------------------
create table public.clients (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name            text not null default 'New client',
  store_name      text,
  store_url       text,
  country         text,
  product         text,
  supplier_url    text,
  build_notes     text,
  deal            text not null default 'undecided'
                  check (deal in ('undecided', 'handover', 'managed')),
  build_fee       numeric(10, 2) check (build_fee >= 0),
  monthly_fee     numeric(10, 2) check (monthly_fee >= 0),
  daily_ad_budget numeric(10, 2) check (daily_ad_budget >= 0),
  ads_by          text check (ads_by in ('in_monthly_fee', 'extra_fee', 'client')),
  pay_day         smallint check (pay_day between 1 and 28),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- Set when a client is removed, so Undo can bring them back with their ticks.
  deleted_at      timestamptz
);

create index clients_owner_idx on public.clients (owner_id) where deleted_at is null;

create trigger clients_updated_at
  before update on public.clients
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- checklist_items
-- key is a build item such as 'b3', or a dated job such as '2026-12-21_c1'
-- (weekly, keyed by the Monday) or '2026-12_n1' (monthly).
-- ---------------------------------------------------------------------------
create table public.checklist_items (
  id        uuid primary key default gen_random_uuid(),
  owner_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  key       text not null,
  done      boolean not null default false,
  done_at   timestamptz,
  unique (client_id, key)
);

create index checklist_items_owner_idx on public.checklist_items (owner_id);

-- ---------------------------------------------------------------------------
-- monthly_results
-- Sales may come from Shopify later (step 4). Ad spend is always typed in.
-- ---------------------------------------------------------------------------
create table public.monthly_results (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id       uuid not null references public.clients (id) on delete cascade,
  month           text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  sales           numeric(12, 2) check (sales >= 0),
  orders          integer check (orders >= 0),
  ad_spend        numeric(12, 2) check (ad_spend >= 0),
  sales_source    text not null default 'manual' check (sales_source in ('manual', 'shopify')),
  sales_synced_at timestamptz,
  updated_at      timestamptz not null default now(),
  unique (client_id, month)
);

create index monthly_results_owner_idx on public.monthly_results (owner_id);

create trigger monthly_results_updated_at
  before update on public.monthly_results
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security: only the owner's user ID can read or write.
-- ---------------------------------------------------------------------------
alter table public.clients         enable row level security;
alter table public.checklist_items enable row level security;
alter table public.monthly_results enable row level security;

create policy "Owner only" on public.clients
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- A checklist item or result must also belong to one of the owner's clients.
create policy "Owner only" on public.checklist_items
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.clients c where c.id = client_id and c.owner_id = (select auth.uid()))
  );

create policy "Owner only" on public.monthly_results
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.clients c where c.id = client_id and c.owner_id = (select auth.uid()))
  );

-- Signed-out visitors get nothing at all. The signed-in owner can use the tables,
-- and the rules above limit them to their own rows.
revoke all on public.clients, public.checklist_items, public.monthly_results from anon;
grant select, insert, update, delete on public.clients, public.checklist_items, public.monthly_results to authenticated;
