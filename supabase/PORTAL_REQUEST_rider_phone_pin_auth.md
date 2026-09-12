# Portal request — rider phone verification + PIN auth

Status: **draft, not yet sent**. Raised while scoping rider-app auth, which
is the acknowledged blocker for rider chat, voice calls, and order
accept/reject (all documented in `DEVELOPMENT.md` — "Rider side not built",
"Rider matching → Still open"). This doc covers both what mobile builds and
what needs portal sign-off/new RPCs, the same split as
`PORTAL_REQUEST_rider_accept_reject.md`.

---

## Current state

- **Client app** (`apps/client`) already has a working phone-OTP flow:
  `supabase.auth.signInWithOtp({ phone })` /
  `verifyOtp({ phone, token, type: 'sms' })`, delivered via the Termii Send
  SMS Hook (`supabase/functions/send-sms-hook`). See `apps/client/lib/otpAuth.js`
  and `apps/client/app/(auth)/{sign-up,verify-otp}.js`. This mechanism itself
  needs no rider-specific work — same hook, same Supabase phone provider.
- **Rider app** (`apps/rider`) has UI-only stubs today, no backend wiring:
  - `app/(auth)/sign-up.js` validates the phone shape and navigates to
    `verify-otp`, but never calls `sendOtp`.
  - `app/(auth)/verify-otp.js` navigates to `(main)` once 6 digits are typed
    — it never calls `verifyOtp` or checks the code against anything.
  - `app/index.js` unconditionally redirects to `/(auth)/sign-up` on every
    launch (no `getSession()` check at all — the exact bug the client app
    had until it was fixed, see `DEVELOPMENT.md` → "Sign-up (redesign +
    session-aware launch)").
  - `lib/supabaseClient.js` is also missing the `AppState`
    auto-refresh-pause/resume block the client's has — worth porting here
    too, arguably more so, since riders background the app mid-shift more
    than customers do.
- **`riders` is a real, portal-owned table**, not created or altered by
  mobile migrations (`supabase/README.md` → "Identity";
  `20260902100000_core_tables.sql` header comment). A row is only ever
  created by `approve_rider_application()` after human-reviewed onboarding.
  It already has `pin_hash` and `auth_user_id` columns reserved — mobile has
  just never had a reason to touch either yet.
  `auth_user_id` (linked, **not** the primary key — `riders.id` is
  independently generated) is "often null" per `DEVELOPMENT.md`
  (`call-notify` push-targeting note, portal `0027`).
- `current_rider_id()` already exists server-side and resolves
  `auth.uid()` → `riders.id` via `auth_user_id` — it's already used in
  `orders` RLS (`assigned_rider_id = current_rider_id()`). So the read-side
  plumbing exists; what's missing is (a) the OTP sign-in that creates the
  `auth.users` row in the first place, and (b) the write that actually
  populates `auth_user_id`, plus (c) everything for a PIN.

**Rule this request has to respect** (see `DEVELOPMENT.md` → "Errors we
already hit"): mobile migrations/code must never `insert`/`update` `riders`
directly. Every write below has to be a portal-owned `SECURITY DEFINER` RPC,
the same posture as `current_rider_id()` and `rider_self_check_in()`.

---

## Target flows

### A. Phone verification (first login / reinstall)

Proves phone ownership and links the session to the rider's **existing**
portal-approved `riders` row. This is *not* the client's pattern — a client
creates its own `clients` row self-service (`otpAuth.js` upserts it); a
rider's row already exists before they ever open the app, so verification
here is a **lookup + link**, never a create.

1. Rider enters phone → `toE164Ng()` (`packages/shared/src/phone.js`,
   reuse as-is) → `looksLikePhoneNumber()` gate, same as client.
2. `supabase.auth.signInWithOtp({ phone })`.
3. `supabase.auth.verifyOtp({ phone, token, type: 'sms' })` → session.
4. **New, rider-only step:** call `link_rider_auth_user()` (portal RPC,
   §1 below) to set `riders.auth_user_id = auth.uid()` on the matching row.
5. Three distinct outcomes to handle, not one generic error:
   - linked → go to **B.1** (create PIN)
   - no approved rider row matches this phone → "this number isn't approved
     yet — contact your node agent" (expected, not a bug)
   - row already linked to a *different* `auth_user_id` → conflict message,
     do not silently relink

### B. PIN set + unlock

Day-to-day app opens use a PIN instead of a fresh SMS every time — matters
more here than for the client given how often a rider reopens the app
through a shift.

1. Immediately after a first successful link (A.5), show "Create your PIN"
   (enter + confirm) → `rider_set_pin(p_pin)` (§2). Mobile sends the raw PIN
   over TLS exactly once; it never computes or sees a hash.
2. On later launches, a valid session → PIN-entry lock screen (not straight
   into `(main)`) → `rider_verify_pin(p_pin)` (§3). Correct → `(main)`;
   wrong → error + attempt count.
3. Rate limiting **must be server-side** (a client-side counter is
   worthless — trivially reset by reinstalling). Suggest locking after 5
   consecutive wrong attempts, forcing fallback to flow A before a new PIN
   can be set.

### C. Forgot PIN

Recovery factor is phone OTP — the same factor as initial verification, no
second channel (email, security questions), consistent with how the client
app already treats phone as the sole identity anchor.

"Forgot PIN?" on the lock screen → re-run flow A's OTP steps → on success,
always land on "Create your PIN" (B.1), which overwrites the existing
`pin_hash`. No separate reset RPC — `rider_set_pin` just upserts — **as
long as** it only accepts a freshly-OTP'd session, not any merely-still-
logged-in one (open question, §2).

---

## What mobile builds (no portal help needed)

- `apps/rider/lib/otpAuth.js` — mirror `apps/client/lib/otpAuth.js`'s
  `sendOtp`/`verifyOtp` shape (including `friendlyError()`), but
  `verifyOtp` calls `linkRiderAuthUser()` instead of upserting a table, and
  surfaces the three outcomes in A.5 distinctly.
- `apps/rider/lib/riderPin.js` — `setPin(pin)` / `verifyPin(pin)` wrapping
  §2/§3, same friendly-error pattern.
- Wire the existing `apps/rider/app/(auth)/{sign-up,verify-otp}.js` stubs to
  the above (resend-cooldown UX from the client's `verify-otp.js` is worth
  keeping; the privacy-checkbox toast gate is not — riders aren't
  self-service consumer signups).
- New `apps/rider/app/(auth)/create-pin.js` and `enter-pin.js` screens.
- Fix `apps/rider/app/index.js` to actually gate on `supabase.auth.getSession()`
  (client's `index.js` is the reference) and branch three ways: no session
  → sign-up; session, PIN not yet confirmed this check → enter-pin; PIN
  confirmed → `(main)`. Exact "is PIN needed this launch" signal depends on
  §3's answer below.
- Port the `AppState` auto-refresh pause/resume block from
  `apps/client/lib/supabaseClient.js` into the rider one.
- `apps/rider/lib/toast.js` doesn't exist — port `apps/client/lib/toast.js`
  if these screens should use toasts instead of inline error text (team's
  call, client uses both in different screens today).

## What's needed from the portal

Three new `SECURITY DEFINER` RPCs, `authenticated`-only, same posture as
`current_rider_id()` / `rider_self_check_in()`:

### 1. `link_rider_auth_user()`

No params — reads `auth.uid()` and the caller's verified phone
(`auth.users.phone`, already E.164 from `signInWithOtp`/`verifyOtp`)
internally. Finds the `riders` row with a matching phone and null
`auth_user_id`, sets `auth_user_id = auth.uid()`, returns e.g.
`{ rider_id, name, linked: true }`.

Needs distinct, catchable failure modes for:
- no approved rider row for this phone at all
- a rider row for this phone already linked to a **different**
  `auth_user_id` (device/account mismatch — must not silently relink)

Confirm the error shape (raised exception message vs. a status column on
the return row) so mobile's `friendlyError()`-style mapping can target it
precisely, the way it already does for Supabase's own auth errors.

### 2. `rider_set_pin(p_pin text)`

Validates format server-side (length/digits-only — don't trust the
client), hashes with `pgcrypto` (`crypt()`/`gen_salt()` — already enabled,
see `create extension if not exists pgcrypto;` in
`20260902100000_core_tables.sql`), writes `riders.pin_hash` for
`current_rider_id()`.

**Open question:** should this require a "fresh" session (issued within
the last N minutes, i.e. right after an OTP verify) so a PIN reset can't
happen from a merely-still-logged-in session on a stolen unlocked device?
If yes — cleanest check from SQL (`auth.jwt() -> 'iat'`?), or does the
portal want to hand mobile an explicit short-lived reset ticket instead?

### 3. `rider_verify_pin(p_pin text)`

Compares against `pin_hash` for `current_rider_id()`, returns a
boolean/row — never the hash itself.

**Needs server-side attempt limiting** — e.g. `pin_attempt_count` /
`pin_locked_until` on `riders`, or a small separate table. Portal's call on
where that state lives. Also: is a first-time PIN **mandatory** before a
rider reaches `(main)`, or can they stay on phone-OTP-every-launch
indefinitely? Affects whether `rider_set_pin` is ever optional.

---

## Testing / rollout checklist

- [ ] `link_rider_auth_user()` against a real approved-but-unlinked rider
      phone (portal to supply one from staging)
- [ ] OTP verify succeeds but no matching rider → "not approved yet"
      screen shown, not a generic error
- [ ] Conflict case: phone already linked to a different `auth_user_id`
- [ ] Create PIN → force-quit → reopen → PIN lock screen (not sign-up, not
      straight into `(main)`)
- [ ] 5x wrong PIN → locked → falls back to phone OTP → new PIN set
      succeeds
- [ ] Background the app past the access-token lifetime (~1hr) → still
      unlocks with just a PIN, no forced re-OTP (validates the ported
      `AppState` refresh fix)
