# Portal request: durable rider policy acceptance

## Problem

The rider app shows the Rider Risk, Safety & Conduct Policy until the rider
accepts the current version (`RIDER_POLICY_VERSION`, now `1.0`). It was meant
to record that acceptance server-side so a reinstall doesn't ask again:

- on accept: `update riders set policy_agreed_version, policy_agreed_at where id = <rider id>`
- on sign-in: `select policy_agreed_version from riders where id = <rider id>`

Neither works against the live schema (checked 2026-10-02):

1. `riders` has no `policy_agreed_version` / `policy_agreed_at` columns.
2. `riders_select_own` / `riders_update_own` are `id = auth.uid()`, but
   `riders.id` is independent of the auth user (linked via `auth_user_id`,
   see `current_rider_id()`), so a rider session never matches its own row.

Both calls failed silently, so riders were re-prompted after every reinstall
and every sign-out.

## What mobile did meanwhile

Acceptance is now stored on the device per rider, outside the login session
(`apps/rider/lib/policyAcceptance.js`). That covers sign-out and app updates,
but not an uninstall/reinstall.

## Ask

Two RPCs, both resolving the rider via `current_rider_id()`:

```sql
-- Stamp acceptance of a policy version for the calling rider.
rider_accept_policy(p_version text) returns void

-- Version the calling rider last accepted, or null.
rider_policy_status() returns table(policy_agreed_version text, policy_agreed_at timestamptz)
```

…backed by whatever columns you prefer on `riders` (or a separate
acceptance-history table, if you want an audit trail of each version
accepted). Once they exist, mobile will call `rider_accept_policy` on accept
and check `rider_policy_status` at sign-in alongside the local record.
