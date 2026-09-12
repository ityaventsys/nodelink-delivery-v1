# NodeLink Mobile — Zone Geocoding: Keeping Client and Rider in Sync

For the rider-app team, building the "set my active zone" control from
`2026-09-12_rider_app_zones_and_earnings.md` (`rider_set_active_zone(p_zone)`).
Read this before writing any geocoding code for that screen.

## The one rule that matters

`rider_set_active_zone()`'s own doc says the zone string's format is
**not enforced server-side** — matching against `orders.dropoff_zone` is
**case/whitespace-insensitive only**, nothing smarter:

> "Mpape, Abuja" matches "mpape, abuja" and "Mpape,  Abuja" (extra
> space), but it does **not** match "Mpape, FCT" or "Mpape" alone —
> those are different strings as far as the matcher is concerned, even
> though a human would read them as the same place.

That means if the rider app derives zone strings with different logic
than the client app — a different Google address-component priority, a
different separator, dropping the state/city part — a rider's active
zone can silently stop matching customer orders for the exact
neighbourhood they said they're working, with no error anywhere to
notice it by.

**The fix is not "write matching logic carefully" — it's "call the same
code."** Don't reimplement reverse geocoding in `apps/rider`. Call the
exact same backend endpoint the client app already uses.

## What already exists — call this, don't rebuild it

Both apps are built to point at the same Supabase project —
`apps/rider/.env.example` and `apps/client/.env` both use the same
`EXPO_PUBLIC_SUPABASE_URL`/`EXPO_PUBLIC_SUPABASE_ANON_KEY` shape (rider's
own `.env` isn't created yet; when it is, point it at the same project
client's `.env` already uses) — and `places-proxy` is one shared Edge Function
under `supabase/functions/places-proxy/` — not per-app. Its
`reverse-geocode` action is **already deployed**, with
`GOOGLE_GEOCODING_SERVER_KEY` already set. There is nothing to deploy or
provision for the rider app to use it — it's the same endpoint,
already live.

### The contract

Request (JWT-authenticated — any signed-in `authenticated` user, rider
or client, works the same way):

```js
const { data, error } = await supabase.functions.invoke('places-proxy', {
  body: { action: 'reverse-geocode', lat: <number>, lng: <number> },
});
```

Response body (`data`, once `error` is null):

```ts
{ ok: true, zone: string | null }   // zone is null on ZERO_RESULTS etc — not an error
```

or, on a real failure (also reflected as a non-2xx status, which
`supabase.functions.invoke` surfaces as `error` instead):

```ts
{ ok: false, error: string }
```

`zone` is derived as `"<neighbourhood>, <city>"` — preferring Google's
`sublocality_level_1` / `sublocality` / `neighborhood` component for the
first part (falling back to `locality` if none exist), paired with
`locality` / `administrative_area_level_2` / `administrative_area_level_1`
for the second (see `supabase/functions/places-proxy/index.ts`, action
`'reverse-geocode'`, for the exact fallback chain). You don't need to
reimplement this chain — just call the action and use `zone` as-is.

### The wrapper to add

Mirror `apps/client/lib/placesProxy.js`'s `reverseGeocodeZone()` in
`apps/rider/lib/placesProxy.js` (or wherever rider's places helpers
live) verbatim:

```js
/**
 * Same reverse-geocode action the client app uses for orders.dropoff_zone —
 * call this, don't reimplement the Google address-component logic locally.
 * Keeping both apps on one shared endpoint is what keeps a rider's active
 * zone string comparable to an order's dropoff_zone (matching is
 * case/whitespace-insensitive ONLY — different wording won't match).
 *
 * @returns {Promise<{ zone: string|null, error: string|null }>}
 */
export async function reverseGeocodeZone(lat, lng) {
  const { data, error } = await supabase.functions.invoke('places-proxy', {
    body: { action: 'reverse-geocode', lat, lng },
  });
  if (error) {
    return { zone: null, error: error.message ?? 'Could not resolve zone' };
  }
  return { zone: data?.zone ?? null, error: data?.ok === false ? data?.error ?? null : null };
}
```

If `apps/rider/lib/placesProxy.js` doesn't exist yet, also port
`autocompletePlaces()` / `getPlaceDetails()` / `newSessionToken()` from
the same client file — you'll want them for the picker UX below, and
they're the same shared `places-proxy` function, same reasoning (the
real Google Places key must never ship to either app).

## Recommended UX (mirrors `apps/client/app/(main)/dropoff.js`)

`rider_set_active_zone()` takes a zone string, not coordinates, but a
rider picking "type the name of my neighbourhood" invites exactly the
free-text drift this doc is warning about. Resolve through coordinates
instead, same as the client app's dropoff flow:

1. **Search a place** — `autocompletePlaces(input, sessionToken)` +
   `getPlaceDetails(placeId, sessionToken)` to get lat/lng, same
   session-token pairing pattern as `dropoff.js`. *Or* **use current
   location** (`expo-location`, same permission story as the client app
   — see `DEVELOPMENT.md` → "Runtime permissions").
2. **Reverse-geocode the resolved point** — `reverseGeocodeZone(lat, lng)`
   — to get the canonical zone string, the same one that would land on
   an order dropped at that same point.
3. **Show it back before committing** — e.g. "Set your active zone to
   *Mpape, Abuja*?" — so the rider can confirm/re-pick if the derived
   text looks wrong, rather than silently calling
   `rider_set_active_zone()` with something unreviewed.
4. **Call the RPC**:

```js
await supabase.rpc('rider_set_active_zone', { p_zone: zone });
// pass null or '' to clear it — surface a "Stop targeting a zone" action too
```

Don't let the rider free-type a zone with no coordinate step at all —
that's the exact path that silently drifts out of sync with
`dropoff_zone`.

## Reminders that still apply

- **Never call Google directly from the rider app** — same reasoning as
  the client app's `places-proxy` (Android key restrictions don't work
  for plain HTTP calls; see the header comment in
  `supabase/functions/places-proxy/index.ts`). Always go through the
  shared Edge Function.
- **No new secret needed.** `GOOGLE_GEOCODING_SERVER_KEY` is already set
  on the one shared Supabase project both apps use — don't provision a
  second key or a rider-specific proxy.
- **If the reverse-geocode chain in `places-proxy` ever changes** (e.g.
  the component-priority order), both apps pick up the change for free
  since they share the one deployed function — that's the whole point.
  Resist any request to "just special-case this for rider" inside the
  function; a divergent code path there reintroduces the exact drift
  this doc exists to prevent.
- `zone` can be `null` (no result, or the lookup failed) — treat that as
  "couldn't resolve a zone here," same as the client app does for
  `dropoff_zone`: don't block the flow on it, and don't fall back to
  free text as a silent substitute.
