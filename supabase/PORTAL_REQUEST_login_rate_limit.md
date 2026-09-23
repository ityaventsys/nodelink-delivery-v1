# Portal request — rate-limit the `login` action server-side

Status: **draft, not yet sent**.

Follow-up to `PORTAL_GUIDE_rider_auth_security.md` (2026-09-23). That guide
asked mobile to add a lockout since "a 6-digit PIN can be guessed by
repeated calls to `login` or to `login_rider_with_pin`," and said
`login_rider_with_pin` would be revoked from `anon` once the app's fallback
was removed.

**Done on our side:** the app no longer calls `login_rider_with_pin` —
`sign-in.js` only calls `rider-auth`'s `login` action now. It's clear to
revoke the RPC from `anon`. We also added a client-side counter (5 failed
attempts locks the sign-in screen for 15 minutes, per phone number,
persisted on-device).

**Why that's not enough:** the client-side lockout only slows down someone
tapping through the app UI. `login` is called with the public anon key, so
anyone can call the edge function directly with a phone number and guessed
PINs in a loop, skipping the app entirely — our lockout never sees those
calls. Revoking `login_rider_with_pin` closes one path, but `login` itself
is the one path that's now load-bearing for every real sign-in, and it has
no attempt limit of its own.

## What we need from the portal

Rate-limit or lock out repeated `login` failures **inside `rider-auth`**,
keyed by phone number (and/or caller IP, whichever you already have
infrastructure for) — e.g. 5 failed PINs for a phone number in some window
→ reject further attempts for that phone for 15 minutes, independent of
which client or device is calling.

## Please confirm

- Whether you'd rather track this in a table (e.g. `login_attempts`) or an
  existing rate-limiting layer in front of the function.
- The response shape/status code you want `login` to return once locked out
  (we'll surface it as the same "too many attempts" message the app already
  shows for its own local counter).

No mobile changes pending this — happy to revoke `login_rider_with_pin`
access on our end whenever you do.
