-- clock_into_node(node_id) / clock_out() — rider-side presence, listed in
-- supabase/README.md's "Must exist" RPCs. Without these node_riders never
-- gets a row, so node_has_riders() can never return true and create_order()
-- can never succeed — they're required for the client flow to be testable
-- end to end, even though the rider app UI itself isn't built yet. Call them
-- directly (e.g. via the Supabase SQL editor's "impersonate user" or a quick
-- script) to seed a rider online at the GRA node for testing.
create or replace function public.clock_into_node(p_node_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
  v_node_active boolean;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select active into v_node_active
  from public.service_nodes
  where service_nodes.id = p_node_id;

  if v_node_active is null or not v_node_active then
    raise exception 'service node not found or inactive';
  end if;

  select phone into v_phone from auth.users where auth.users.id = v_uid;
  if v_phone is null then
    raise exception 'account has no verified phone';
  end if;

  insert into public.riders (id, phone)
  values (v_uid, v_phone)
  on conflict (id) do update set phone = excluded.phone, updated_at = now();

  -- A rider can only be clocked into one node at a time.
  update public.node_riders
  set clocked_out_at = now()
  where rider_id = v_uid and clocked_out_at is null;

  insert into public.node_riders (rider_id, node_id)
  values (v_uid, p_node_id);
end;
$$;

revoke all on function public.clock_into_node(uuid) from public;
grant execute on function public.clock_into_node(uuid) to authenticated;

create or replace function public.clock_out()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  update public.node_riders
  set clocked_out_at = now()
  where rider_id = v_uid and clocked_out_at is null;
end;
$$;

revoke all on function public.clock_out() from public;
grant execute on function public.clock_out() to authenticated;
