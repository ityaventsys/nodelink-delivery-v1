# Supabase (phase 1)

Do this before wiring real auth or maps.

Same project for client and rider.

## Must exist

1. Phone provider enabled under Authentication -> Providers, plus the
   **Send SMS Hook** pointed at `functions/send-sms-hook` (delivers via
   Termii — see below). Termii isn't one of Supabase's built-in SMS
   providers, so delivery has to go through this hook rather than a
   dashboard provider dropdown.
2. RLS on every table the apps touch. Today those tables are service-role-only.
3. RPCs:
   - `find_service_node(lat double precision, lng double precision)`
   - `node_has_riders(node_id uuid)` — returns boolean / count only
   - `create_order(...)` — validates + prices + inserts. Client must not raw-insert `orders`.
   - rider: `clock_into_node(node_id uuid)` / `clock_out()` — writes presence as the rider, not the client.

## Identity

After phone OTP, upsert `clients` by E.164 phone and set `orders.customer_id` to `auth.uid()`.

Rider identity is a separate table keyed by `auth.uid()`, not the `clients` row used for order identity.

## Migrations

Append-only files in `migrations/`. Never edit a file that already ran on shared staging.

## OTP delivery (Termii via Send SMS Hook)

Supabase generates and verifies the OTP itself; the hook only delivers it.
Client stays on plain `supabase.auth.signInWithOtp({ phone })` /
`verifyOtp({ phone, token, type: 'sms' })` — no custom session logic, no
Termii key anywhere in the app.

```bash
npx supabase functions deploy send-sms-hook --no-verify-jwt
npx supabase secrets set TERMII_API_KEY=... TERMII_SENDER_ID=NodeLink
```

Then in the dashboard: Authentication -> Hooks -> Send SMS hook -> HTTPS,
point it at the deployed function URL, click "Generate secret", and:

```bash
npx supabase secrets set SEND_SMS_HOOK_SECRET=v1,whsec_<generated>
```

Local dev needs the same hook wired in `supabase/config.toml`:

```toml
[auth.hook.send_sms]
enabled = true
uri = "http://host.docker.internal:54321/functions/v1/send-sms-hook"
secret = "env(SEND_SMS_HOOK_SECRET)"
```
