import * as SecureStore from 'expo-secure-store';
import { supabase } from './supabaseClient';

// Delivery PIN verification (portal migration 0048, live — see
// supabase/docs/2026-09-14_client_app_order_pin_verification.md). Two
// calls, both owned by this app: `generate_delivery_pin()` (the portal
// RPC — generates + returns the plaintext PIN once) then
// `send-delivery-pin` (this repo's own edge function — actually sends it,
// reusing send-sms-hook's Termii setup; the portal deliberately doesn't
// send SMS itself). The rider app verifies it — nothing to do here.

const SENT_KEY_PREFIX = 'nodelink-delivery-pin-sent:';

/**
 * Generates a fresh PIN and sends it to the order's receiver by SMS.
 * Safe to call more than once per order (each call invalidates the
 * previous PIN and resends — that IS the resend flow, per the portal
 * doc; there's no separate resend endpoint). Only ever called from an
 * explicit user tap (track-order.js's "Send"/"Resend" button) — see
 * supabase/PORTAL_REQUEST_delivery_pin_server_trigger.md for why this
 * isn't auto-fired on screen visit. hasSentDeliveryPin()/
 * markDeliveryPinSent() below just track whether this device has already
 * sent one, so the button can read "Send" vs "Resend".
 * @returns {Promise<{ ok: boolean, error: string|null }>}
 */
export async function sendDeliveryPin(orderId) {
  const { data: pin, error: genError } = await supabase.rpc('generate_delivery_pin', {
    p_order_id: orderId,
  });
  if (genError) {
    return { ok: false, error: friendlyError(genError) };
  }

  const { error: sendError } = await supabase.functions.invoke('send-delivery-pin', {
    body: { order_id: orderId, pin },
  });
  if (sendError) {
    return { ok: false, error: sendError.message || 'Could not send the verification code.' };
  }

  await markDeliveryPinSent(orderId);
  return { ok: true, error: null };
}

/**
 * Local-device-only record of "have we already auto-sent a code for this
 * order" — the portal doc gives no way to check server-side whether one
 * already exists (generate_delivery_pin always just generates a fresh
 * one), so this is what stops track-order.js from silently re-sending
 * (and invalidating) a code on every screen visit. Not persisted
 * server-side, so a reinstall or a second device won't know — acceptable
 * since "Resend code" is always available as a manual fallback either way.
 */
export async function hasSentDeliveryPin(orderId) {
  try {
    return (await SecureStore.getItemAsync(SENT_KEY_PREFIX + orderId)) === '1';
  } catch {
    return false;
  }
}

export async function markDeliveryPinSent(orderId) {
  try {
    await SecureStore.setItemAsync(SENT_KEY_PREFIX + orderId, '1');
  } catch {
    // best-effort — worst case this order's auto-send fires again next visit
  }
}

function friendlyError(error) {
  const msg = error?.message ?? '';
  if (/delivered|failed|cancelled/i.test(msg) && /can no longer|already/i.test(msg)) {
    return 'This order can no longer be changed.';
  }
  return msg || 'Could not generate a verification code. Try again.';
}
