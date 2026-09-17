-- One-time customer policy acceptance (NodeLink_Customer_Risk_Policy.pdf,
-- v1.0, September 2026) — gated by app/(auth)/policy.js, shown once
-- between login and Home. `clients` is mobile-owned (see supabase/README.md
-- -> "Identity"), same as the full_name column below, so this lives here
-- rather than in a portal request.
--
-- Both nullable, no default: a fresh signup has no clients row at all yet
-- (create_order() creates it on first order, with phone) — acceptance is
-- tracked client-side first (expo-secure-store, lib/policyGate.js) and
-- best-effort written here once a row exists. Null means "hasn't accepted
-- the current version" (or no row yet), same reading either way.
--
-- No new grant/policy needed: clients already has select/insert/update
-- granted to authenticated (20260907000000_grant_clients_to_authenticated.sql)
-- and clients_update_own scopes it to the caller's own row.
alter table public.clients add column if not exists policy_version text;
alter table public.clients add column if not exists policy_accepted_at timestamptz;
