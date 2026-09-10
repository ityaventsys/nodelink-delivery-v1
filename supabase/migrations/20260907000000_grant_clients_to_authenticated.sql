-- Fixes: "permission denied for table clients" on the app's direct upsert
-- in otpAuth.js's verifyOtp(), and the profile screen showing no phone.
--
-- clients_select_own/insert_own/update_own (20260902100000_core_tables.sql)
-- correctly scope RLS to the caller's own row, but the underlying table
-- grant to `authenticated` was never made. RLS only narrows an operation
-- that's already been granted at the table level — it doesn't grant one on
-- its own, same lesson already noted for `orders` (see its "Notable, and
-- different..." grant in 20260904000000_orders_and_create_order.sql).
--
-- create_order()'s p_customer_phone fallback upsert never hit this because
-- it's SECURITY DEFINER and bypasses table grants entirely. A plain
-- `authenticated`-role client call (otpAuth.js's upsert, profile.js's
-- select) does not get that bypass, hence the permission denied error and
-- the profile screen's phone field reading back null.
grant select, insert, update on public.clients to authenticated;
grant all privileges on public.clients to service_role;
