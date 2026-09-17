// Sends the 6-digit delivery-verification PIN to an order's receiver by
// SMS. Companion to the portal's `generate_delivery_pin(p_order_id)` RPC
// (migration 0048, live — supabase/docs/2026-09-14_client_app_order_pin_verification.md).
// That RPC only *generates* the PIN and returns it once, plaintext, to
// whoever called it — per the portal's own doc: "Your app generates it and
// sends it to the receiver by SMS... this is not tied to any particular
// provider." The portal deliberately doesn't send it, so this function
// exists on the client's own Supabase project, reusing the exact Termii
// setup `send-sms-hook` already has (same secrets, no new ones needed).
//
// Deployed WITH default JWT verification (no --no-verify-jwt) — calls come
// directly from the app with a real customer session, same posture as
// places-proxy. Unlike send-sms-hook (a GoTrue hook, signed by Supabase
// Auth, never called by the app directly), this IS invoked directly by
// the client: `supabase.functions.invoke('send-delivery-pin', { body })`.
//
// The client passes the PIN it already has (from calling
// generate_delivery_pin itself, per the portal doc's own client-facing
// example) rather than this function generating it — this function's only
// job is delivery, matching send-sms-hook's division of labour. It does
// NOT trust p_order_id/phone blindly, though: it looks up the order
// server-side and checks `orders.customer_id` against the caller's own
// verified identity before sending anything, so an authenticated user
// can't use this to spam SMS to a receiver on someone else's order.
//
// Second caller, added for the portal's server-side trigger (see
// supabase/PORTAL_REQUEST_delivery_pin_server_trigger.md and the portal's
// 0049 migration): a `pg_net` call from the portal's own DB, fired when a
// rider marks an order `picked_up`, and from their `rider_request_pin_resend`
// RPC. Neither has a customer session, so they authenticate instead with a
// shared secret in the `x-pin-secret` header, verified against
// DELIVERY_PIN_SEND_SECRET below — order ownership isn't re-checked on this
// path since the portal already verified the caller server-side (the
// trigger fires off its own trusted data; the resend RPC checks
// assigned_rider_id) before ever reaching this function.
//
// Setup: nothing new — reuses send-sms-hook's TERMII_API_KEY/TERMII_SENDER_ID
// secrets, and needs SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY, which Supabase
// auto-injects into every edge function already. New secret for the portal
// path:
//   npx supabase secrets set DELIVERY_PIN_SEND_SECRET=<random value>
//   npx supabase functions deploy send-delivery-pin

import { createClient } from 'jsr:@supabase/supabase-js@2';

const TERMII_API_KEY = Deno.env.get('TERMII_API_KEY');
const TERMII_SENDER_ID = Deno.env.get('TERMII_SENDER_ID') ?? 'NodeLink';
const DELIVERY_PIN_SEND_SECRET = Deno.env.get('DELIVERY_PIN_SEND_SECRET');

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-pin-secret',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

// Same PIN → order can no longer be changed states generate_delivery_pin
// itself rejects on — checked again here so a stale PIN never gets
// re-sent for an order that moved on between the two calls.
const TERMINAL_STATUSES = ['delivered', 'failed', 'cancelled'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (!TERMII_API_KEY) {
    console.error('Missing TERMII_API_KEY secret');
    return jsonResponse({ error: 'server not configured' }, 500);
  }

  let payload: { order_id?: string; pin?: string };
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: 'invalid JSON body' }, 400);
  }

  const { order_id, pin } = payload;
  if (!order_id || !pin || !/^\d{6}$/.test(pin)) {
    return jsonResponse({ error: 'order_id and a 6-digit pin are required' }, 400);
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const pinSecret = req.headers.get('x-pin-secret');
  const isTrustedServerCall = !!DELIVERY_PIN_SEND_SECRET && pinSecret === DELIVERY_PIN_SEND_SECRET;

  let receiverPhone: string;

  if (isTrustedServerCall) {
    // Portal's picked_up trigger or rider_request_pin_resend RPC — no
    // customer session to check ownership against; the portal already
    // verified the caller before it ever reached us.
    const { data: order, error: orderErr } = await supabase
      .from('orders')
      .select('receiver_phone, status')
      .eq('id', order_id)
      .maybeSingle();

    if (orderErr || !order) {
      return jsonResponse({ error: 'order not found' }, 404);
    }
    if (TERMINAL_STATUSES.includes(order.status)) {
      return jsonResponse({ error: 'this order can no longer be changed' }, 409);
    }
    if (!order.receiver_phone) {
      return jsonResponse({ error: 'order has no receiver phone on file' }, 422);
    }
    receiverPhone = order.receiver_phone;
  } else {
    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '');
    if (!token) {
      return jsonResponse({ error: 'missing bearer token' }, 401);
    }

    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData.user) {
      return jsonResponse({ error: 'invalid session' }, 401);
    }

    const { data: order, error: orderErr } = await supabase
      .from('orders')
      .select('customer_id, receiver_phone, status')
      .eq('id', order_id)
      .maybeSingle();

    if (orderErr || !order) {
      return jsonResponse({ error: 'order not found' }, 404);
    }
    if (order.customer_id !== userData.user.id) {
      return jsonResponse({ error: 'not your order' }, 403);
    }
    if (TERMINAL_STATUSES.includes(order.status)) {
      return jsonResponse({ error: 'this order can no longer be changed' }, 409);
    }
    if (!order.receiver_phone) {
      return jsonResponse({ error: 'order has no receiver phone on file' }, 422);
    }
    receiverPhone = order.receiver_phone;
  }

  // Termii wants international format with no leading "+" — same
  // normalisation send-sms-hook already does.
  const to = String(receiverPhone).replace(/^\+/, '');

  const termiiRes = await fetch('https://api.ng.termii.com/api/sms/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: TERMII_API_KEY,
      to,
      from: TERMII_SENDER_ID,
      sms: `Your NodeLink delivery verification code is ${pin}. Give this to your rider only when your package arrives.`,
      type: 'plain',
      channel: 'generic',
    }),
  });

  if (!termiiRes.ok) {
    const body = await termiiRes.text();
    console.error('Termii send failed', termiiRes.status, body);
    return jsonResponse({ error: 'sms provider rejected the message' }, 502);
  }

  return jsonResponse({ ok: true });
});
