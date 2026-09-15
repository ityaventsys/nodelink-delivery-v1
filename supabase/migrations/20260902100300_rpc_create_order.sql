-- create_order(...) — the only way an order gets created. Validates the
-- pickup node is real/active and has riders online, upserts the caller's
-- clients row (belt-and-suspenders alongside any client-side upsert — this
-- guarantees the orders.customer_id foreign key is satisfiable even if that
-- never happened), and returns just enough for the client to move to
-- tracking. Price is a flat stub (see DEVELOPMENT.md → "Not implemented
-- yet: Live price from the server") — swap the constant for real pricing
-- logic later without changing the function's signature or return shape.
create or replace function public.create_order(
  p_pickup_node_id uuid,
  p_pickup_lat double precision,
  p_pickup_lng double precision,
  p_pickup_label text,
  p_dropoff_lat double precision,
  p_dropoff_lng double precision,
  p_dropoff_label text,
  p_receiver_phone text
)
returns table (id uuid, status text, price_naira integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
  v_node_active boolean;
  v_order_id uuid;
  v_price constant integer := 2400;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  if p_receiver_phone is null or length(trim(p_receiver_phone)) < 8 then
    raise exception 'invalid receiver phone';
  end if;

  select active into v_node_active
  from public.service_nodes
  where service_nodes.id = p_pickup_node_id;

  if v_node_active is null then
    raise exception 'pickup node not found';
  end if;

  if not v_node_active then
    raise exception 'pickup node is not active';
  end if;

  if not public.node_has_riders(p_pickup_node_id) then
    raise exception 'no riders online at pickup node';
  end if;

  select phone into v_phone from auth.users where auth.users.id = v_uid;
  if v_phone is null then
    raise exception 'account has no verified phone';
  end if;

  insert into public.clients (id, phone)
  values (v_uid, v_phone)
  on conflict (id) do update set phone = excluded.phone, updated_at = now();

  insert into public.orders (
    customer_id, pickup_node_id, pickup_label, pickup_lat, pickup_lng,
    dropoff_label, dropoff_lat, dropoff_lng, receiver_phone, price_naira, status
  ) values (
    v_uid, p_pickup_node_id, p_pickup_label, p_pickup_lat, p_pickup_lng,
    p_dropoff_label, p_dropoff_lat, p_dropoff_lng, p_receiver_phone, v_price, 'created'
  )
  returning orders.id into v_order_id;

  return query select v_order_id, 'created'::text, v_price;
end;
$$;

revoke all on function public.create_order(
  uuid, double precision, double precision, text, double precision, double precision, text, text
) from public;
grant execute on function public.create_order(
  uuid, double precision, double precision, text, double precision, double precision, text, text
) to authenticated;
