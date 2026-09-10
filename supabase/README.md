# Supabase (phase 1)

## CLI workflow

The Supabase CLI is installed separately from the Node workspace. Run these commands from the repository root:

```bash
npm run supabase:version
npm run supabase:status
npm run supabase:start
npm run supabase:stop
npm run supabase:migration -- add_rider_presence_policy
npm run supabase:db:push
npm run supabase:db:pull
npm run supabase:types
```

The local project configuration is `supabase/config.toml`. Link it to the remote project before using `db push`, `db pull`, or `types` against production:

```bash
supabase link --project-ref YOUR_PROJECT_REF
```

Never commit database passwords, service-role keys, or generated `.temp` files.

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
