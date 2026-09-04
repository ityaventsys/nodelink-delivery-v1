-- count_riders_at_node (20260904020000) is retired. Superseded by
-- rider_count now being returned directly from nearby_service_node() and
-- get_service_node_geofence() — one call instead of two, and it avoids an
-- unexplained PostgREST "permission denied for function" error this
-- standalone function hit consistently in the app despite every checkable
-- Postgres-level thing (grants, owner, signature, security definer status,
-- search_path) being identical to working functions, confirmed correct
-- even via a direct `set role authenticated` test in SQL. Root cause never
-- found — genuinely unresolved, not worth more time chasing given a working
-- alternative existed. See DEVELOPMENT.md → "Service nodes / rider
-- presence" for the full incident writeup.

drop function if exists count_riders_at_node(uuid);
