-- Authored and run by the portal thread (via SQL Editor, not this repo's
-- `supabase db push`) — recorded here verbatim for history/reference.
-- Since it didn't go through this repo's migration tooling, `supabase
-- migration list` may not know about it; reconcile with `supabase
-- migration repair` if that ever causes a mismatch on a future `db push`.
--
-- See DEVELOPMENT.md → "orders" for the full context: mobile-owned,
-- schema designed jointly with the portal thread specifically to avoid
-- repeating the guessing that caused the incidents in
-- 20260902110000_retire_guessed_schema.sql.

-- NodeLink — orders (mobile-owned data, designed jointly to avoid the
-- schema-guessing that caused prior incidents)
--
-- Depends on: service_nodes (0010+), riders + current_rider_id() (0005,
-- 0014), clients (mobile-owned, already exists — id = auth.users.id
-- directly, a deliberate and confirmed design, distinct from riders'
-- separate auth_user_id pattern).

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references clients(id) on delete restrict,
  pickup_node_id uuid not null references service_nodes(id) on delete restrict,
  pickup_label text not null,
  pickup_lat double precision not null,
  pickup_lng double precision not null,
  dropoff_label text not null,
  dropoff_lat double precision not null,
  dropoff_lng double precision not null,
  receiver_phone text not null,
  price_kobo integer not null check (price_kobo > 0),
  status text not null default 'created'
    check (status in ('created', 'assigned', 'picked_up', 'in_transit', 'delivered', 'failed', 'cancelled')),
  assigned_rider_id uuid references riders(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_orders_customer_id on orders(customer_id);
create index if not exists idx_orders_assigned_rider_id on orders(assigned_rider_id);
create index if not exists idx_orders_pickup_node_id on orders(pickup_node_id);
create index if not exists idx_orders_status on orders(status);

create trigger set_orders_updated_at
before update on orders
for each row
execute function set_updated_at();

-- =========================================================
-- RLS — select only. No insert/update policy at all; every write
-- goes through create_order() below (SECURITY DEFINER, bypasses RLS
-- for its own internal insert).
-- =========================================================

alter table orders enable row level security;

-- RLS policies only take effect on top of a base grant — this is the
-- one table where `authenticated` genuinely needs direct SELECT,
-- unlike everywhere else in this project where we deliberately
-- withhold it and route everything through RPCs instead.
grant select on orders to authenticated;
grant all privileges on orders to service_role;

create policy "Customers see their own orders"
on orders for select
using (customer_id = auth.uid());

-- Uses current_rider_id(), NOT auth.uid() directly — riders.id is an
-- independently generated UUID, never the same value as auth.uid().
-- Comparing assigned_rider_id = auth.uid() here would silently match
-- nothing, ever, for any rider — exactly the class of bug that caused
-- the riders_id_fkey incident, caught before it shipped this time.
create policy "Riders see orders assigned to them"
on orders for select
using (assigned_rider_id = current_rider_id());

-- =========================================================
-- create_order() — the only way an order can ever be created
-- =========================================================

create or replace function create_order(
  p_pickup_node_id uuid,
  p_pickup_label text,
  p_pickup_lat double precision,
  p_pickup_lng double precision,
  p_dropoff_label text,
  p_dropoff_lat double precision,
  p_dropoff_lng double precision,
  p_receiver_phone text,
  p_price_kobo integer,
  p_customer_phone text default null -- only used as a fallback, see below
)
returns orders
security definer
set search_path = public
as $$
declare
  v_customer_id uuid := auth.uid();
  v_order orders;
begin
  if v_customer_id is null then
    raise exception 'create_order: no authenticated client session';
  end if;

  -- Normal path: mobile already created the clients row right after
  -- OTP verification, so this is a no-op. Fallback, in case that step
  -- was ever missed: create it here IF a phone was actually supplied
  -- — never silently insert a blank/placeholder phone.
  if not exists (select 1 from clients where id = v_customer_id) then
    if p_customer_phone is null or p_customer_phone = '' then
      raise exception 'create_order: no client record exists for this session and no phone was provided to create one';
    end if;
    insert into clients (id, phone) values (v_customer_id, p_customer_phone);
  end if;

  if not exists (select 1 from service_nodes where id = p_pickup_node_id and status = 'active') then
    raise exception 'create_order: pickup node is not a valid active service node';
  end if;

  if p_price_kobo <= 0 then
    raise exception 'create_order: price must be greater than zero';
  end if;

  insert into orders (
    customer_id, pickup_node_id, pickup_label, pickup_lat, pickup_lng,
    dropoff_label, dropoff_lat, dropoff_lng, receiver_phone, price_kobo
  ) values (
    v_customer_id, p_pickup_node_id, p_pickup_label, p_pickup_lat, p_pickup_lng,
    p_dropoff_label, p_dropoff_lat, p_dropoff_lng, p_receiver_phone, p_price_kobo
  )
  returning * into v_order;

  return v_order;
end;
$$ language plpgsql;

grant execute on function create_order(
  uuid, text, double precision, double precision,
  text, double precision, double precision,
  text, integer, text
) to authenticated;
