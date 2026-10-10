// Proxies Google Places API (New) — Autocomplete, Place Details, Routes
// directions, and (classic) Geocoding reverse-geocode — so the real keys
// live only here, never in the app. Unlike send-sms-hook,
// this is deployed WITH the default JWT verification (no --no-verify-jwt):
// calls come directly from the app with a real user session, so Supabase's
// platform rejects unauthenticated requests before this code even runs.
//
// Why this exists instead of calling Google directly from the client (as
// apps/client/app/(main)/dropoff.js originally did via
// react-native-google-places-textinput): Android's API-key "Android apps"
// restriction (package + SHA-1) only works for calls made through Google's
// native Play Services SDK, which attaches special identifying headers.
// Plain HTTP calls from JS never get those headers attached, so a key
// restricted that way is blocked with "Requests from this Android client
// application <empty> are blocked" — confirmed against a real device, not
// theoretical. The only way to keep the real key genuinely restricted is to
// never ship it to the client at all.
//
// Setup:
//   supabase functions deploy places-proxy
//   supabase secrets set GOOGLE_PLACES_SERVER_KEY=...
//   supabase secrets set GOOGLE_ROUTES_SERVER_KEY=...
//   supabase secrets set GOOGLE_GEOCODING_SERVER_KEY=...
// Each key should be restricted (Cloud Console) to "IP addresses" —
// Supabase Edge Functions run from a known, stable set of egress IPs — or
// left with no application restriction if that's impractical, but always
// API-restricted to just the one API it's for (Places API (New) / Routes
// API / Geocoding API) to limit blast radius. Deliberately a separate key
// per API, not one shared key with all of them enabled — same reasoning,
// narrower scope.

import { createClient } from 'jsr:@supabase/supabase-js@2';

const GOOGLE_PLACES_SERVER_KEY = Deno.env.get('GOOGLE_PLACES_SERVER_KEY');
const GOOGLE_ROUTES_SERVER_KEY = Deno.env.get('GOOGLE_ROUTES_SERVER_KEY');
// Separate key/API from Places (New) above — reverse geocoding lives on the
// classic Geocoding API (maps.googleapis.com/maps/api/geocode/json), which
// isn't part of Places (New). Same narrow-scope-per-key convention as the
// other two: restrict this one (Cloud Console) to just "Geocoding API".
const GOOGLE_GEOCODING_SERVER_KEY = Deno.env.get('GOOGLE_GEOCODING_SERVER_KEY');

// navigation-route calls one user may make per hour (see
// 20260921000000_nav_route_rate_limit.sql). A normal leg is 1-2 calls plus a
// few reroutes, so this only bites on a runaway client. Override with
// `supabase secrets set NAV_ROUTE_HOURLY_LIMIT=...`.
const NAV_ROUTE_HOURLY_LIMIT = Number(Deno.env.get('NAV_ROUTE_HOURLY_LIMIT') ?? '40');

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

// The platform has already verified the JWT (this function is deployed with
// default JWT verification), so reading `sub` out of it needs no re-check.
function userIdFromRequest(req: Request): string | null {
  try {
    const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    const payloadB64 = token?.split('.')[1];
    if (!payloadB64) return null;
    const json = atob(payloadB64.replace(/-/g, '+').replace(/_/g, '/'));
    const sub = JSON.parse(json)?.sub;
    return typeof sub === 'string' ? sub : null;
  } catch {
    return null;
  }
}

// Fails open: if the limiter itself errors (e.g. the migration isn't applied
// yet), let the call through rather than break rider navigation. The Cloud
// Console quota on the Routes API is the hard backstop.
async function withinNavRouteQuota(userId: string): Promise<boolean> {
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data, error } = await admin.rpc('consume_nav_route_quota', {
      p_user_id: userId,
      p_limit: NAV_ROUTE_HOURLY_LIMIT,
    });
    if (error) {
      console.error('nav route quota check failed, allowing call', error.message);
      return true;
    }
    return data !== false;
  } catch (err) {
    console.error('nav route quota check threw, allowing call', err);
    return true;
  }
}

// Reverse geocoding answers with the nearest thing Google has a name for,
// which can be a building or estate hundreds of metres from the point asked
// about. So alongside the name this reports how far that named thing is
// (point results only — a street's or area's location is just its centre),
// and the client words the pickup label as "Near X" unless it is right there.
const POINT_PLACE_TYPES = ['premise', 'subpremise', 'establishment', 'point_of_interest', 'street_address'];
const STREET_PLACE_TYPES = ['route', 'intersection'];
const AREA_PLACE_TYPES = ['neighborhood', 'sublocality', 'sublocality_level_1', 'sublocality_level_2'];
// Past this a building is no longer a useful landmark for the point.
const LANDMARK_MAX_METERS = 300;

function metersBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(a));
}

type NamedPlace = { name: string; area: string | null; kind: 'point' | 'street' | 'area'; distanceMeters: number | null };

function nearestNamedPlace(results: any[], lat: number, lng: number): NamedPlace | null {
  const points: NamedPlace[] = [];
  let street: NamedPlace | null = null;
  let area: NamedPlace | null = null;

  for (const result of results ?? []) {
    const types: string[] = result.types ?? [];
    if (types.includes('plus_code')) continue;
    const components: any[] = result.address_components ?? [];
    const find = (type: string) => components.find((c) => c.types?.includes(type))?.long_name ?? null;
    // Google's placeholder for a road it has no name for — useless as a label.
    const route = /^unnamed road$/i.test(find('route') ?? '') ? null : find('route');
    const context = find('sublocality_level_1') ?? find('sublocality') ?? find('locality');
    const withArea = (name: string) => (context && context !== name ? context : null);

    if (types.some((t) => POINT_PLACE_TYPES.includes(t))) {
      const number = find('street_number');
      const name =
        find('premise') ??
        find('establishment') ??
        find('point_of_interest') ??
        (number && route ? `${number} ${route}` : null);
      const loc = result.geometry?.location;
      if (name && typeof loc?.lat === 'number' && typeof loc?.lng === 'number') {
        points.push({
          name,
          area: withArea(name),
          kind: 'point',
          distanceMeters: Math.round(metersBetween(lat, lng, loc.lat, loc.lng)),
        });
        continue;
      }
      // A numberless street address is only as good as its street.
      if (route && !street) street = { name: route, area: withArea(route), kind: 'street', distanceMeters: null };
      continue;
    }
    if (types.some((t) => STREET_PLACE_TYPES.includes(t))) {
      if (route && !street) street = { name: route, area: withArea(route), kind: 'street', distanceMeters: null };
      continue;
    }
    if (types.some((t) => AREA_PLACE_TYPES.includes(t)) && !area) {
      const name = find('neighborhood') ?? find('sublocality_level_2') ?? find('sublocality_level_1') ?? find('sublocality');
      if (name) area = { name, area: find('locality') !== name ? find('locality') : null, kind: 'area', distanceMeters: null };
    }
  }

  points.sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
  const nearest = points[0] ?? null;
  if (nearest && (nearest.distanceMeters ?? 0) <= LANDMARK_MAX_METERS) return nearest;
  return street ?? area ?? nearest;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  let payload: {
    action?: string;
    input?: string;
    placeId?: string;
    sessionToken?: string;
    originLat?: number;
    originLng?: number;
    destLat?: number;
    destLng?: number;
    lat?: number;
    lng?: number;
  };
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: 'invalid JSON body' }, 400);
  }

  if (payload.action === 'autocomplete') {
    if (!GOOGLE_PLACES_SERVER_KEY) {
      console.error('Missing GOOGLE_PLACES_SERVER_KEY secret');
      return jsonResponse({ error: 'server not configured' }, 500);
    }
    if (!payload.input || payload.input.trim().length < 2) {
      return jsonResponse({ suggestions: [] });
    }

    const googleRes = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_PLACES_SERVER_KEY,
      },
      body: JSON.stringify({
        input: payload.input,
        includedRegionCodes: ['ng'],
        sessionToken: payload.sessionToken,
      }),
    });

    if (!googleRes.ok) {
      const body = await googleRes.text();
      console.error('Places autocomplete failed', googleRes.status, body);
      return jsonResponse({ error: 'autocomplete failed' }, 502);
    }

    const data = await googleRes.json();
    const suggestions = (data.suggestions ?? [])
      .map((s: any) => s.placePrediction)
      .filter(Boolean)
      .map((p: any) => ({
        placeId: p.placeId,
        mainText: p.structuredFormat?.mainText?.text ?? p.text?.text ?? '',
        secondaryText: p.structuredFormat?.secondaryText?.text ?? '',
        // Google's place types (e.g. ["sublocality_level_1","political"] for a
        // whole neighbourhood vs ["route"] / ["establishment"]) — already in
        // the autocomplete response, no extra call. The client uses them to
        // tell an area pick from a street/landmark pick.
        types: p.types ?? [],
      }));

    return jsonResponse({ suggestions });
  }

  if (payload.action === 'details') {
    if (!GOOGLE_PLACES_SERVER_KEY) {
      console.error('Missing GOOGLE_PLACES_SERVER_KEY secret');
      return jsonResponse({ error: 'server not configured' }, 500);
    }
    if (!payload.placeId) {
      return jsonResponse({ error: 'placeId is required' }, 400);
    }

    const googleRes = await fetch(`https://places.googleapis.com/v1/places/${payload.placeId}`, {
      method: 'GET',
      headers: {
        'X-Goog-Api-Key': GOOGLE_PLACES_SERVER_KEY,
        'X-Goog-FieldMask': 'formattedAddress,location,addressComponents',
      },
    });

    if (!googleRes.ok) {
      const body = await googleRes.text();
      console.error('Places details failed', googleRes.status, body);
      return jsonResponse({ error: 'details failed' }, 502);
    }

    const data = await googleRes.json();
    // quote_price() (portal RPC) needs a dropoff city string — Google's
    // closest equivalent is the "locality" component; some rural/edge
    // results don't have one, so fall back to the next-broadest admin area
    // rather than leaving it null outright.
    const components: any[] = data.addressComponents ?? [];
    const findComponent = (type: string) =>
      components.find((c) => c.types?.includes(type))?.longText ?? null;
    const city =
      findComponent('locality') ??
      findComponent('administrative_area_level_2') ??
      findComponent('administrative_area_level_1') ??
      null;

    // True when the place has anything below neighbourhood level (a street,
    // house number, building or named POI). Derived from addressComponents
    // we already fetch — used as a fallback when autocomplete gave no types.
    const streetLevelTypes = ['street_number', 'route', 'premise', 'subpremise', 'establishment', 'point_of_interest'];
    const hasStreetLevel = components.some((c) => c.types?.some((t: string) => streetLevelTypes.includes(t)));

    return jsonResponse({
      formattedAddress: data.formattedAddress ?? null,
      latitude: data.location?.latitude ?? null,
      longitude: data.location?.longitude ?? null,
      city,
      hasStreetLevel,
    });
  }

  if (payload.action === 'directions') {
    if (!GOOGLE_ROUTES_SERVER_KEY) {
      console.error('Missing GOOGLE_ROUTES_SERVER_KEY secret');
      return jsonResponse({ error: 'server not configured' }, 500);
    }
    const { originLat, originLng, destLat, destLng } = payload;
    if (
      typeof originLat !== 'number' ||
      typeof originLng !== 'number' ||
      typeof destLat !== 'number' ||
      typeof destLng !== 'number'
    ) {
      return jsonResponse({ error: 'originLat, originLng, destLat, destLng are required numbers' }, 400);
    }
    // Only price quotes ask for traffic (portal 0092 charges the time in
    // current traffic). TRAFFIC_AWARE is the pricier Advanced SKU, so every
    // other caller (Track's route line, rider directions) stays on the
    // Essentials-tier TRAFFIC_UNAWARE default.
    const withTraffic = payload.traffic === true;

    const googleRes = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_ROUTES_SERVER_KEY,
        // routes.polyline.encodedPolyline is a Compute Routes *Basic* field,
        // same billing tier as duration/distanceMeters — it does not bump the
        // SKU the way routes.legs.steps / routes.travelAdvisory would. Used by
        // track-order.js to draw the real road-following route on the map;
        // routeDuration.js just ignores it.
        'X-Goog-FieldMask':
          'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline' +
          (withTraffic ? ',routes.staticDuration' : ''),
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: originLat, longitude: originLng } } },
        destination: { location: { latLng: { latitude: destLat, longitude: destLng } } },
        travelMode: 'DRIVE',
        routingPreference: withTraffic ? 'TRAFFIC_AWARE' : 'TRAFFIC_UNAWARE',
      }),
    });

    if (!googleRes.ok) {
      const body = await googleRes.text();
      console.error('Routes computeRoutes failed', googleRes.status, body);
      return jsonResponse({ error: 'directions failed' }, 502);
    }

    const data = await googleRes.json();
    const route = data.routes?.[0];
    // duration comes back as a string like "812s".
    const routeSeconds = route?.duration ? parseInt(route.duration, 10) : null;

    if (!route || routeSeconds == null || Number.isNaN(routeSeconds)) {
      return jsonResponse({ error: 'no route found' }, 502);
    }

    // `durationSeconds` always means the drive time WITHOUT traffic — the
    // route rules and Scheduled price are judged on it. With traffic asked
    // for, `duration` is the in-traffic time and `staticDuration` the plain one.
    const staticSeconds = route.staticDuration ? parseInt(route.staticDuration, 10) : null;
    const hasStatic = withTraffic && staticSeconds != null && !Number.isNaN(staticSeconds);

    return jsonResponse({
      durationSeconds: hasStatic ? staticSeconds : routeSeconds,
      trafficDurationSeconds: hasStatic ? routeSeconds : null,
      distanceMeters: route.distanceMeters ?? null,
      encodedPolyline: route.polyline?.encodedPolyline ?? null,
    });
  }

  // Turn-by-turn route for the rider app's in-app navigation. Kept separate
  // from `directions` on purpose: routes.legs.steps.* is what moves Compute
  // Routes out of the cheap Essentials tier, and pricing / track-order call
  // `directions` far more often than a rider starts navigating.
  if (payload.action === 'navigation-route') {
    if (!GOOGLE_ROUTES_SERVER_KEY) {
      console.error('Missing GOOGLE_ROUTES_SERVER_KEY secret');
      return jsonResponse({ error: 'server not configured' }, 500);
    }
    const { originLat, originLng, destLat, destLng } = payload;
    if (
      typeof originLat !== 'number' ||
      typeof originLng !== 'number' ||
      typeof destLat !== 'number' ||
      typeof destLng !== 'number'
    ) {
      return jsonResponse({ error: 'originLat, originLng, destLat, destLng are required numbers' }, 400);
    }

    const userId = userIdFromRequest(req);
    if (!userId) {
      return jsonResponse({ error: 'sign-in required' }, 401);
    }
    if (!(await withinNavRouteQuota(userId))) {
      console.warn('navigation-route rate limit hit', userId);
      return jsonResponse({ error: 'rate limited' }, 429);
    }
    // One line per billed call, for counting calls per user in the logs.
    console.log('navigation-route call', userId);

    const googleRes = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_ROUTES_SERVER_KEY,
        'X-Goog-FieldMask': [
          'routes.duration',
          'routes.distanceMeters',
          'routes.polyline.encodedPolyline',
          'routes.legs.steps.distanceMeters',
          'routes.legs.steps.staticDuration',
          'routes.legs.steps.startLocation',
          'routes.legs.steps.endLocation',
          'routes.legs.steps.navigationInstruction',
        ].join(','),
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: originLat, longitude: originLng } } },
        destination: { location: { latLng: { latitude: destLat, longitude: destLng } } },
        travelMode: 'DRIVE',
        // Traffic-aware so the ETA and route choice match what Google Maps
        // shows the rider (Advanced tier — see billing note above).
        routingPreference: 'TRAFFIC_AWARE',
        languageCode: 'en-US',
        units: 'METRIC',
      }),
    });

    if (!googleRes.ok) {
      const body = await googleRes.text();
      console.error('Routes navigation-route failed', googleRes.status, body);
      return jsonResponse({ error: 'directions failed' }, 502);
    }

    const data = await googleRes.json();
    const route = data.routes?.[0];
    const durationSeconds = route?.duration ? parseInt(route.duration, 10) : null;

    if (!route || durationSeconds == null || Number.isNaN(durationSeconds) || !route.polyline?.encodedPolyline) {
      return jsonResponse({ error: 'no route found' }, 502);
    }

    const steps = (route.legs ?? []).flatMap((leg: any) => leg.steps ?? []).map((s: any) => ({
      maneuver: s.navigationInstruction?.maneuver ?? null,
      instruction: s.navigationInstruction?.instructions ?? null,
      distanceMeters: s.distanceMeters ?? 0,
      durationSeconds: s.staticDuration ? parseInt(s.staticDuration, 10) || 0 : 0,
      startLat: s.startLocation?.latLng?.latitude ?? null,
      startLng: s.startLocation?.latLng?.longitude ?? null,
    }));

    return jsonResponse({
      durationSeconds,
      distanceMeters: route.distanceMeters ?? null,
      encodedPolyline: route.polyline.encodedPolyline,
      steps,
    });
  }

  if (payload.action === 'reverse-geocode') {
    if (!GOOGLE_GEOCODING_SERVER_KEY) {
      console.error('Missing GOOGLE_GEOCODING_SERVER_KEY secret');
      return jsonResponse({ ok: false, error: 'server not configured' }, 500);
    }
    const { lat, lng } = payload;
    if (typeof lat !== 'number' || typeof lng !== 'number') {
      return jsonResponse({ ok: false, error: 'lat and lng are required numbers' }, 400);
    }

    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.searchParams.set('latlng', `${lat},${lng}`);
    url.searchParams.set('key', GOOGLE_GEOCODING_SERVER_KEY);

    const googleRes = await fetch(url.toString());
    if (!googleRes.ok) {
      const body = await googleRes.text();
      console.error('Reverse geocode failed', googleRes.status, body);
      return jsonResponse({ ok: false, error: 'reverse geocode failed' }, 502);
    }

    const data = await googleRes.json();
    if (data.status !== 'OK' || !data.results?.length) {
      // A non-OK status (ZERO_RESULTS etc.) isn't a hard error — dropoff_zone
      // is nullable/optional, so callers just omit it.
      return jsonResponse({ ok: true, zone: null, place: null });
    }

    // Prefer the most specific "neighbourhood" component (dropoff_zone is a
    // locality, not a full address — see the portal spec's "Mpape, Abuja"
    // example), paired with the next-broadest area for context.
    const components: any[] = data.results[0].address_components ?? [];
    const findComponent = (type: string) =>
      components.find((c) => c.types?.includes(type))?.long_name ?? null;

    const primary =
      findComponent('sublocality_level_1') ??
      findComponent('sublocality') ??
      findComponent('neighborhood') ??
      findComponent('locality');
    const secondary =
      findComponent('locality') ??
      findComponent('administrative_area_level_2') ??
      findComponent('administrative_area_level_1');

    let zone: string | null = null;
    if (primary && secondary && primary !== secondary) {
      zone = `${primary}, ${secondary}`;
    } else {
      zone = primary ?? secondary ?? null;
    }

    return jsonResponse({ ok: true, zone, place: nearestNamedPlace(data.results, lat, lng) });
  }

  return jsonResponse({
    error: 'unknown action, expected "autocomplete", "details", "directions", or "reverse-geocode"',
  }, 400);
});
