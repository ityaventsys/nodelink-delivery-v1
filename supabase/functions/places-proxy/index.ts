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

const GOOGLE_PLACES_SERVER_KEY = Deno.env.get('GOOGLE_PLACES_SERVER_KEY');
const GOOGLE_ROUTES_SERVER_KEY = Deno.env.get('GOOGLE_ROUTES_SERVER_KEY');
// Separate key/API from Places (New) above — reverse geocoding lives on the
// classic Geocoding API (maps.googleapis.com/maps/api/geocode/json), which
// isn't part of Places (New). Same narrow-scope-per-key convention as the
// other two: restrict this one (Cloud Console) to just "Geocoding API".
const GOOGLE_GEOCODING_SERVER_KEY = Deno.env.get('GOOGLE_GEOCODING_SERVER_KEY');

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

    return jsonResponse({
      formattedAddress: data.formattedAddress ?? null,
      latitude: data.location?.latitude ?? null,
      longitude: data.location?.longitude ?? null,
      city,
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
        'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline',
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: originLat, longitude: originLng } } },
        destination: { location: { latLng: { latitude: destLat, longitude: destLng } } },
        travelMode: 'DRIVE',
        // TRAFFIC_UNAWARE is the Essentials-tier default — deliberate, so
        // this doesn't silently bump the project into the pricier Advanced
        // SKU (TRAFFIC_AWARE/TRAFFIC_AWARE_OPTIMAL). Revisit if the portal
        // wants live-traffic-adjusted durations badly enough to pay for it.
        routingPreference: 'TRAFFIC_UNAWARE',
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
    const durationSeconds = route?.duration ? parseInt(route.duration, 10) : null;

    if (!route || durationSeconds == null || Number.isNaN(durationSeconds)) {
      return jsonResponse({ error: 'no route found' }, 502);
    }

    return jsonResponse({
      durationSeconds,
      distanceMeters: route.distanceMeters ?? null,
      encodedPolyline: route.polyline?.encodedPolyline ?? null,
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
      return jsonResponse({ ok: true, zone: null });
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

    return jsonResponse({ ok: true, zone });
  }

  return jsonResponse({
    error: 'unknown action, expected "autocomplete", "details", "directions", or "reverse-geocode"',
  }, 400);
});
