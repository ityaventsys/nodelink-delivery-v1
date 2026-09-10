-- Adds an optional display name for the customer, editable from the
-- Profile screen. Nullable — phone is still the only identity-bearing
-- column on clients, this is display-only.
--
-- No new grant/policy needed: clients already has select/insert/update
-- granted to authenticated (20260907000000_grant_clients_to_authenticated.sql)
-- and clients_update_own scopes it to the caller's own row — a table-level
-- GRANT covers all columns, there's no per-column privilege here.
alter table public.clients add column if not exists full_name text;
