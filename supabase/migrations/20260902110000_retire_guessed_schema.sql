-- Retires everything from 20260902100000_core_tables.sql and its follow-up
-- RPC migrations except `clients`. See the mobile dev conversation for full
-- context; short version:
--
-- - node_riders / clock_into_node / clock_out modeled rider presence from
--   scratch, guessing at how check-in works. The real system already has
--   rider_self_check_in(lat, lng) / rider_location_ping(lat, lng), portal-
--   owned. This was a second, competing presence system — never should have
--   been built. Also, clock_into_node inserted directly into `riders`,
--   which portal has stated explicitly must never happen from any code:
--   riders.id is independently generated, linked via a separate
--   auth_user_id column, and a row is only ever created by
--   approve_rider_application() after full human-reviewed onboarding.
--
-- - find_service_node / node_has_riders were written against guessed
--   service_nodes columns (lat, lng, radius_meters, active) that don't
--   match the real schema (latitude, longitude, geofence_radius_meters,
--   status). Never functioned against the real table and never will as
--   written.
--
-- - orders is set aside for now per product decision — may become
--   mobile-owned later, may end up part of a future portal Orders/Billing
--   module. Not deciding that here; just not building against it until
--   there's a real answer.
--
-- clients is NOT touched — separately confirmed via information_schema
-- before it was ever created, genuinely mobile-owned (order/account
-- identity, not rider or node data), and has no relationship to any of
-- the above.

drop function if exists public.clock_into_node(uuid);
drop function if exists public.clock_out();
drop function if exists public.create_order(
  uuid, double precision, double precision, text, double precision, double precision, text, text
);
drop function if exists public.node_has_riders(uuid);
drop function if exists public.find_service_node(double precision, double precision);

drop table if exists public.orders;
drop table if exists public.node_riders;
