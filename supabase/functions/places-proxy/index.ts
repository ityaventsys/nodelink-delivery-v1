// Proxies Google Places API (New) — Autocomplete and Place Details — so the
// real Places key lives only here, never in the app. Unlike send-sms-hook,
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
// The key itself should be restricted (Cloud Console) to "IP addresses" —
// Supabase Edge Functions run from a known, stable set of egress IPs — or
// left with no application restriction if that's impractical, but always
// API-restricted to just "Places API (New)" to limit blast radius.

const GOOGLE_PLACES_SERVER_KEY = Deno.env.get('GOOGLE_PLACES_SERVER_KEY');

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

  if (!GOOGLE_PLACES_SERVER_KEY) {
    console.error('Missing GOOGLE_PLACES_SERVER_KEY secret');
    return jsonResponse({ error: 'server not configured' }, 500);
  }

  let payload: { action?: string; input?: string; placeId?: string; sessionToken?: string };
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: 'invalid JSON body' }, 400);
  }

  if (payload.action === 'autocomplete') {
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
    if (!payload.placeId) {
      return jsonResponse({ error: 'placeId is required' }, 400);
    }

    const googleRes = await fetch(`https://places.googleapis.com/v1/places/${payload.placeId}`, {
      method: 'GET',
      headers: {
        'X-Goog-Api-Key': GOOGLE_PLACES_SERVER_KEY,
        'X-Goog-FieldMask': 'formattedAddress,location',
      },
    });

    if (!googleRes.ok) {
      const body = await googleRes.text();
      console.error('Places details failed', googleRes.status, body);
      return jsonResponse({ error: 'details failed' }, 502);
    }

    const data = await googleRes.json();
    return jsonResponse({
      formattedAddress: data.formattedAddress ?? null,
      latitude: data.location?.latitude ?? null,
      longitude: data.location?.longitude ?? null,
    });
  }

  return jsonResponse({ error: 'unknown action, expected "autocomplete" or "details"' }, 400);
});
