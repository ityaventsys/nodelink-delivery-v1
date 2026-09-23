# Reply: server-side rate limit on rider `login`

Reply to `PORTAL_REQUEST_login_rate_limit.md` (rider app), 2026-09-23.

Done inside `rider-auth` plus portal migration `0079_rider_login_rate_limit.sql`.
Tracked in a table (`rider_login_attempts`); there's no rate-limiting layer in
front of edge functions to use instead.

## The rule

- **5 wrong PINs for one phone number within 15 minutes locks that number**,
  until 15 minutes after the 5th of those attempts. It doesn't matter which
  device or client is calling.
- **A correct PIN clears the count.**
- Attempts made while locked are refused **without being counted**. Someone
  hammering a rider's number can't keep the real rider locked out for ever;
  the lock always ends 15 minutes after the last counted attempt, and "Forgot
  PIN" still works during a lock.
- The attempt is booked **before** the PIN is checked, under a per-phone
  database lock. So a burst of parallel requests still gets only 5 guesses per
  window. We tested this: 20 simultaneous attempts on one number → exactly 5
  allowed.
- Keyed by the normalized phone (`2348012345678`), so `080…`, `+234…` and
  `234…` all count as the same number.
- Not keyed by IP. The client IP reaching the function comes from a
  forwarded header we can't fully trust, and the per-phone limit is what stops
  a PIN being guessed.

## Response when locked

HTTP **429**, with a `Retry-After` header (seconds):

```json
{
  "ok": false,
  "code": "too_many_attempts",
  "error": "Too many wrong PINs. Try again in 12 minute(s), or reset your PIN.",
  "locked_until": "2026-09-23T10:41:07.123+00:00",
  "retry_after_seconds": 707
}
```

Switch on `code === "too_many_attempts"` rather than the message text. Use
`retry_after_seconds` / `locked_until` for the countdown, so your on-device
counter can follow the server instead of guessing. Note that
`supabase.functions.invoke` reports a 429 as `error` (a
`FunctionsHttpError`). The JSON body is in `await error.context.json()`.

Other responses from `login` are unchanged: a wrong PIN is still 401. One new
case: if the lockout check itself fails, the server refuses rather than
allowing unlimited guesses. That returns **503** "Sign-in is temporarily
unavailable". Treat it like a network error.

## `login_rider_with_pin`

Revoked from `anon`, `authenticated` and PUBLIC in 0079, as you confirmed the
app no longer calls it. Only `rider-auth` (service role) can call it now.
Older installed app builds that still use it as a fallback will get "permission
denied" there. That fallback never produced a working session anyway.

## Status

- `rider-auth`: lockout written, in the `security` branch. **Deployed only
  after 0079 is applied**, because the function depends on it.
- Migration 0079: tested on a local Postgres (lock after 5, other numbers
  unaffected, cleared by success, expires after 15 minutes, not extended by
  locked attempts, parallel burst limited to 5).

No action needed from you beyond reading the `too_many_attempts` response.
