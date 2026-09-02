-- Core schema for phase 1: client identity, rider identity, service nodes,
-- rider presence, and orders. See supabase/README.md for the access model
-- this implements (RLS for self-owned rows, RPC-only for everything else).

create extension if not exists pgcrypto;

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
-- riders — separate identity table, id = auth.uid(), not the clients row
-- (see supabase/README.md → Identity). Same self-only RLS shape as clients.
-- ---------------------------------------------------------------------------
create table if not exists public.riders (
  id uuid primary key references auth.users (id) on delete cascade,
  phone text not null unique,
  name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.riders enable row level security;

create policy "riders_select_own" on public.riders
  for select using (id = auth.uid());

create policy "riders_insert_own" on public.riders
  for insert with check (id = auth.uid());

create policy "riders_update_own" on public.riders
  for update using (id = auth.uid()) with check (id = auth.uid());

-- ---------------------------------------------------------------------------
-- service_nodes — deliberately no RLS policies at all. Not even "authenticated
-- can read": exposing every node's exact coordinates would let anyone map out
-- the whole network. The only access path is the find_service_node() RPC,
-- which is SECURITY DEFINER and returns just the nearest match.
-- ---------------------------------------------------------------------------
create table if not exists public.service_nodes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  lat double precision not null,
  lng double precision not null,
  radius_meters integer not null default 600,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.service_nodes enable row level security;

-- Real GRA node, replacing the client-side stub in packages/shared/src/serviceNodes.js.
-- Fixed id so this is safe to re-run and so the client stub's id ('stub-gra')
-- is easy to grep for once it's deleted in a follow-up commit.
insert into public.service_nodes (id, name, lat, lng, radius_meters)
values ('11111111-1111-1111-1111-111111111111', 'GRA Node', 4.8156, 7.0498, 600)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- node_riders — presence log. A rider is "online" at a node while
-- clocked_out_at is null. Also no direct RLS policies: written only by
-- clock_into_node()/clock_out(), read only via node_has_riders() and the
-- rider_count subquery inside find_service_node().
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
-- ---------------------------------------------------------------------------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.clients (id),
  pickup_node_id uuid not null references public.service_nodes (id),
  pickup_label text not null,
  pickup_lat double precision not null,
  pickup_lng double precision not null,
  dropoff_label text not null,
  -- Nullable: dropoff.js is address-text-only for now (no map picker there
  -- yet, unlike pickup). Backfill these once dropoff gets real geocoding.
  dropoff_lat double precision,
  dropoff_lng double precision,
  receiver_phone text not null,
  price_naira integer not null,
  status text not null default 'created'
    check (status in ('created', 'assigned', 'picked_up', 'in_transit', 'delivered')),
  assigned_rider_id uuid references public.riders (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.orders enable row level security;

create policy "orders_select_own_as_customer" on public.orders
  for select using (customer_id = auth.uid());

create policy "orders_select_own_as_rider" on public.orders
  for select using (assigned_rider_id = auth.uid());
