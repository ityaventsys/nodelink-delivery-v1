# NodeLink

Monorepo for the NodeLink last-mile product.

```
nodelink/
  apps/client     Expo — customer send & track
  apps/rider      Expo — rider jobs & node presence
  packages/shared theme, phone helpers, order statuses
  supabase        RLS + RPCs (phase 1 — do this first)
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
## Run COmmand
> npx expo prebuild --clean --platform android
> npx expo start --dev-client --clear
REACT_NATIVE_PACKAGER_HOSTNAME=192.168.x.x npx expo start --host lan
> npx expo start --dev-client 
> npx expo start --host lan --clear
> npx expo run:android

