-- find_service_node(lat, lng) — returns the single nearest active service
-- node, its geofence radius, distance from the given point, and how many
-- riders are currently clocked in. The client decides "inside" vs "outside"
-- by comparing distance_meters to radius_meters (same logic it already runs
-- against the stub in packages/shared/src/geo.js — this just gives it real
-- numbers instead of hardcoded ones).
--
-- SECURITY DEFINER because service_nodes has no RLS policies at all (see
-- core_tables migration) — this function is the only sanctioned read path.
create or replace function public.find_service_node(p_lat double precision, p_lng double precision)
returns table (
  id uuid,
  name text,
  distance_meters double precision,
  radius_meters integer,
  rider_count integer
)
language sql
security definer
set search_path = public
stable
as $$
  select
    n.id,
    n.name,
    6371000 * acos(
      least(1, greatest(-1,
        cos(radians(p_lat)) * cos(radians(n.lat)) * cos(radians(n.lng) - radians(p_lng))
        + sin(radians(p_lat)) * sin(radians(n.lat))
      ))
    ) as distance_meters,
    n.radius_meters,
    (
      select count(*)::integer
      from public.node_riders nr
      where nr.node_id = n.id and nr.clocked_out_at is null
    ) as rider_count
  from public.service_nodes n
  where n.active
  order by distance_meters asc
  limit 1
$$;

revoke all on function public.find_service_node(double precision, double precision) from public;
grant execute on function public.find_service_node(double precision, double precision) to authenticated;
