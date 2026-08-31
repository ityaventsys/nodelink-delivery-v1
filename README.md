<<<<<<< HEAD
# NodeLink

Monorepo for the NodeLink last-mile product.

```
nodelink/
  apps/client     Expo — customer send & track
  apps/rider      Expo — rider jobs & node presence
  packages/shared theme, phone helpers, order statuses
  supabase        RLS + RPCs (phase 1 — do this first)
  webhook         existing WhatsApp service (service-role)
```

## Setup

```bash
cd nodelink
npm install
cp apps/client/.env.example apps/client/.env
cp apps/rider/.env.example apps/rider/.env
```

Fill `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`.

```bash
npm run client    # Metro for the customer app
npm run rider     # Metro for the rider app (other terminal)
```

## EAS

```bash
cd apps/client && eas init && eas build --platform android --profile preview
cd apps/rider  && eas init && eas build --platform android --profile preview
```

Two EAS projects. One Expo login.

## Backend first

App screens will not work correctly until RLS + these RPCs exist:

- `find_service_node(lat, lng)`
- `node_has_riders(node_id)`
- `create_order(...)`

See `supabase/README.md`.
=======
# nodelink-delivery-v1
NodeLink Order Delivery App
>>>>>>> fc1d4459448cdd179d002158363ecf4d2d65d5ad
