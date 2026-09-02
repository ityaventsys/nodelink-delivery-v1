-- Core schema for phase 1: client identity, rider presence, and orders.
-- See supabase/README.md for the access model this implements (RLS for
-- self-owned rows, RPC-only for everything else).
--
-- IMPORTANT: this migration does NOT create or drop `riders` or
-- `service_nodes`. Both are real, portal-owned tables with their own
-- lifecycle (riders: 30+ columns including pin_hash/auth_user_id;
-- service_nodes: node_agent, contact_number, real geocoded coordinates).
-- An earlier version of this file wrongly created minimal guessed versions
-- of both and dropped the real ones twice in the process — that mistake is
-- why this comment exists. Mobile only references them by id via foreign
-- key from here on.

create extension if not exists pgcrypto;

-- Old WhatsApp-webhook contact table (phone, profile_name, privacy_accepted…)
-- from before the webhook was dropped entirely. Confirmed via
-- information_schema before dropping — different purpose, different shape
-- than the clients table below, and genuinely webhook-only (unlike riders/
-- service_nodes, which is why only this one gets dropped here).
drop table if exists public.clients cascade;

-- ---------------------------------------------------------------------------
-- clients — order identity, one row per customer, id = auth.uid().
-- Upserted via create_order() (see rpc migration); also safe for the app to
-- upsert directly since RLS restricts every operation to the caller's own row.
-- ---------------------------------------------------------------------------
create table if not exists public.clients (
  id uuid primary key references auth.users (id) on delete cascade,
  phone text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.clients enable row level security;

create policy "clients_select_own" on public.clients
  for select using (id = auth.uid());

create policy "clients_insert_own" on public.clients
  for insert with check (id = auth.uid());

create policy "clients_update_own" on public.clients
  for update using (id = auth.uid()) with check (id = auth.uid());

-- ---------------------------------------------------------------------------
-- node_riders — presence log. A rider is "online" at a node while
-- clocked_out_at is null. No RLS policies here: written only by
-- clock_into_node()/clock_out(), read only via node_has_riders() and the
-- rider_count subquery inside find_service_node() (both SECURITY DEFINER).
--
-- FK targets assume public.riders(id) and public.service_nodes(id) exist
-- with those exact names/types — confirm against the real portal schema;
-- if riders' real key is e.g. auth_user_id instead of id, this needs to
-- change to match.
-- ---------------------------------------------------------------------------
create table if not exists public.node_riders (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.riders (id) on delete cascade,
  node_id uuid not null references public.service_nodes (id) on delete cascade,
  clocked_in_at timestamptz not null default now(),
  clocked_out_at timestamptz
);

create index if not exists node_riders_active_idx
  on public.node_riders (node_id)
  where clocked_out_at is null;

alter table public.node_riders enable row level security;

-- ---------------------------------------------------------------------------
-- orders — status values match packages/shared/src/orderStatus.js exactly.
-- No insert/update policy: creation only via create_order(); status
-- transitions (assign/pick up/deliver) get their own RPCs later, not built
-- yet. Select is open to the customer who placed it and the rider it's
-- assigned to — nobody else, and never via raw insert/update.
--
-- Same FK caveat as node_riders above re: service_nodes(id)/riders(id).
-- ---------------------------------------------------------------------------
create table if not exists public.orders (
  id uuid primary key default