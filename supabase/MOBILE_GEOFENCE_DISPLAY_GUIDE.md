# NodeLink Mobile — Displaying a Service Node's Geofence

New as of migration `0016_mobile_geofence_display.sql` (already run on
the shared Supabase project). Two read-only RPCs, both callable with
the rider's own authenticated session (publishable key + their JWT —
never the secret key). No schema changes were needed; these just expose
columns that already existed on `service_nodes` (`latitude`,
`longitude`, `geofence_radius_meters`) in a way `authenticated` is
actually allowed to read — direct table access is still blocked by
design (zero RLS policies, zero direct grants; every read goes through
a `SECURITY DEFINER` function, same as everything else in this project).

## The two functions

### `nearby_service_node(p_lat, p_lng)`

Call this when you have the rider's current location and want to find
and display the nearest node — the main "am I near a node" screen.

```ts
const { data, error } = await supabase.rpc("nearby_service_node", {
  p_lat: currentLocation.latitude,
  p_lng: currentLocation.longitude,
})
```

Returns a single row (or none, if no active node exists):

```ts
{
  node_id: string
  node_name: string
  latitude: number
  longitude: number
  geofence_radius_meters: number
  distance_meters: number
  within_geofence: boolean
}
```

This is read-only — safe to call repeatedly (e.g. on every location
update) without side effects. It does **not** check anyone in. When
the rider actually taps "Check in," call `rider_self_check_in(p_lat,
p_lng)` separately — that's the one that actually commits the action.

### `get_service_node_geofence(p_node_id)`

Call this when you already know which node you care about — most
commonly, the `node_id` returned by `my_current_presence()` while the
rider is already checked in — and just need to redraw its circle
without re-running a nearest-node search.

```ts
const { data, error } = await supabase.rpc("get_service_node_geofence", {
  p_node_id: currentPresence.node_id,
})
```

Returns:

```ts
{
  node_id: string
  node_name: string
  latitude: number
  longitude: number
  geofence_radius_meters: number
  status: string
}
```

## Rendering it (react-native-maps)

The field names map directly onto `react-native-maps`' `Marker` and
`Circle` props — no translation needed:

```tsx
import MapView, { Marker, Circle } from "react-native-maps"

function NodeGeofenceMap({ node, userLocation }: {
  node: { latitude: number; longitude: number; geofence_radius_meters: number; node_name: string }
  userLocation: { latitude: number; longitude: number } | null
}) {
  return (
    <MapView
      style={{ flex: 1 }}
      initialRegion={{
        latitude: node.latitude,
        longitude: node.longitude,
        latitudeDelta: 0.01,
        longitudeDelta: 0.01,
      }}
    >
      <Marker
        coordinate={{ latitude: node.latitude, longitude: node.longitude }}
        title={node.node_name}
      />
      <Circle
        center={{ latitude: node.latitude, longitude: node.longitude }}
        radius={node.geofence_radius_meters}
        strokeColor="#008751"
        fillColor="rgba(0, 135, 81, 0.15)"
      />
      {userLocation && (
        <Marker coordinate={userLocation} pinColor="#0066FF" title="You" />
      )}
    </MapView>
  )
}
```

This mirrors exactly what the portal's `geofence-viewer-map.tsx` does
with vanilla Leaflet — same colors (`#008751` green circle, `#0066FF`
blue "you are here" marker), same data shape, different map library
because it's a different platform.

## Reminders that still apply

- These are read-only. Nothing here creates or modifies a `riders` row,
  a presence record, or anything else — display only.
- Still requires an authenticated rider session (`supabase.auth`
  session must be active) — these are `SECURITY DEFINER` but still
  `grant execute ... to authenticated`, not `anon`. A signed-out call
  will fail.
- Still never use the secret/service-role key anywhere in this app —
  publishable key + the rider's own session only, same as always.
