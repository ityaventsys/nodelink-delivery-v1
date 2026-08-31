# Supabase (phase 1)

Do this before wiring real auth or maps.

Same project for webhook, client, and rider.

## Must exist

1. SMS OTP (Termii / Vonage / Twilio) in the Auth dashboard.
2. RLS on every table the apps touch. Today those tables are service-role-only.
3. RPCs:
   - `find_service_node(lat double precision, lng double precision)`
   - `node_has_riders(node_id uuid)` — returns boolean / count only
   - `create_order(...)` — validates + prices + inserts. Client must not raw-insert `orders`.
   - rider: `clock_into_node(node_id uuid)` / `clock_out()` — writes presence as the rider, not the client.

## Identity

After phone OTP, upsert `clients` by E.164 phone and set `orders.customer_id` to `auth.uid()`.

Rider identity is a separate table keyed by `auth.uid()`, not the webhook `clients` row.

## Migrations

Append-only files in `migrations/`. Never edit a file that already ran on shared staging.
