import { useEffect, useState } from 'react';
import { supabase } from './supabaseClient';

// Card payments with Paystack (portal migration 0096, edge function
// `paystack`). The app never sees the secret key and never sends an amount —
// the server works both out.
//
//  - A card trip (`payment_method = 'online'`) must be paid BEFORE pickup.
//  - `orders.customer_paid_at` says whether the customer has paid.
//    `orders.payment_status` is the RIDER's payout status — never use it here.
//  - The customer pays the card charge on top of the order price.
//
// Checkout runs on Paystack's hosted page inside the app's own checkout sheet
// (components/PaystackCheckout.js, a WebView), which closes itself when
// Paystack redirects to https://portal.nodelink.ng/pay/done. The result is
// then asked from the server — never trusted from the page.

/** Card charge added on top of `amountKobo`, or null if it couldn't be read. */
export async function fetchCardFee(amountKobo) {
  if (!amountKobo) return null;
  const { data, error } = await supabase.rpc('payment_gateway_fee', { p_amount_kobo: amountKobo });
  if (error || data == null) return null;
  return Number(data);
}

/**
 * Switch an order between card ('online') and cash. Allowed until pickup.
 * @returns {Promise<{ ok: boolean, error: string|null }>}
 */
export async function setPaymentMethod(orderId, method) {
  const { error } = await supabase.rpc('customer_set_order_payment_method', {
    p_order_id: orderId,
    p_payment_method: method,
  });
  if (!error) return { ok: true, error: null };
  if (error.hint === 'already_paid') {
    return { ok: false, error: 'This order is already paid by card.' };
  }
  if (error.hint === 'rider_cash_suspended') {
    return { ok: false, error: "Your rider can't take cash right now. Please pay by card." };
  }
  if (error.hint === 'card_payments_off') {
    return { ok: false, error: 'Card payments are not available yet. Please pay cash on delivery.' };
  }
  if (/before pickup/i.test(error.message || '')) {
    return { ok: false, error: 'The payment method can only be changed before pickup.' };
  }
  return { ok: false, error: 'Could not change the payment method. Try again.' };
}

const INIT_ERRORS = {
  not_card: 'This order is set to cash. Switch it to card first.',
  already_paid: 'This is already paid.',
  order_closed: 'This order can no longer be paid for in the app.',
  not_found: 'Order not found.',
  no_claim: 'There is nothing to pay for this order.',
  card_payments_off: 'Card payments are not available yet. Please pay cash.',
};

// Card payments can be switched off on the server (portal 0120) until
// Paystack is live. Read once per app session; anything but a clear "on"
// (including an error) counts as off, so a card button never shows for a
// checkout the server would refuse.
let cardEnabledPromise = null;
export function fetchCardPaymentsEnabled() {
  if (!cardEnabledPromise) {
    cardEnabledPromise = supabase
      .rpc('card_payments_enabled')
      .then(({ data, error }) => {
        if (error) cardEnabledPromise = null; // try again next time
        return !error && data === true;
      });
  }
  return cardEnabledPromise;
}

/** True once the server says card payments are on; false until then. */
export function useCardPaymentsEnabled() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetchCardPaymentsEnabled().then((on) => {
      if (!cancelled) setEnabled(on);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return enabled;
}

// functions.invoke puts a non-2xx body on error.context (a Response).
async function invokePaystack(body) {
  const { data, error } = await supabase.functions.invoke('paystack', { body });
  if (!error) return { data, code: null, message: null };
  let payload = null;
  try {
    payload = await error.context?.json?.();
  } catch (_) {}
  return { data: null, code: payload?.code ?? null, message: payload?.error ?? error.message ?? null };
}

// The checkout sheet (components/PaystackCheckout.js) registers itself here.
// It resolves when Paystack sends the payer back to PAYMENT_DONE_URL
// ('done') or the customer closes it ('closed').
export const PAYMENT_DONE_URL = 'https://portal.nodelink.ng/pay/done';
let presenter = null;
export function setCheckoutPresenter(fn) {
  presenter = fn;
}

function openCheckout(url) {
  return presenter ? presenter(url) : Promise.resolve('unavailable');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function verify(reference, attempts) {
  // "pending" = not confirmed yet; give Paystack a few seconds.
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const { data } = await invokePaystack({ action: 'verify', reference });
    if (data?.status && data.status !== 'pending') return data;
    if (attempt < attempts - 1) await sleep(3000);
  }
  return { status: 'pending', applied: false };
}

/**
 * Runs one card checkout end to end.
 * @param {{ purpose: 'order'|'return_claim', orderId: string }} params
 * @returns {Promise<{ outcome: 'paid'|'refund'|'pending'|'not_paid'|'error', message: string }>}
 *   paid     — money received and used (orders.customer_paid_at / claim paid_at set)
 *   refund   — money received but the order had changed; queued for refund
 *   pending  — not confirmed yet; the webhook will record it if it went through
 *   not_paid — the customer left without paying, or the card was declined
 */
export async function payByCard({ purpose, orderId }) {
  const init = await invokePaystack({ action: 'init', purpose, order_id: orderId });
  if (!init.data?.authorization_url || !init.data?.reference) {
    return {
      outcome: init.code === 'already_paid' ? 'paid' : 'error',
      message: INIT_ERRORS[init.code] || 'Could not start the payment. Try again.',
    };
  }

  const closedBy = await openCheckout(init.data.authorization_url);
  if (closedBy === 'unavailable') {
    return { outcome: 'error', message: 'Could not open the payment page. Try again.' };
  }

  // Reached the done page: wait for confirmation. Closed by hand: one check
  // is enough to catch a payment that did go through.
  const result = await verify(init.data.reference, closedBy === 'done' ? 5 : 1);
  if (result.status === 'success') {
    return result.applied
      ? { outcome: 'paid', message: 'Payment received.' }
      : { outcome: 'refund', message: 'Your payment will be refunded.' };
  }
  if (result.status === 'pending' && closedBy !== 'done') {
    return { outcome: 'not_paid', message: 'Payment not completed. No money was taken.' };
  }
  if (result.status === 'pending') {
    return {
      outcome: 'pending',
      message: 'Payment not confirmed yet. If you paid, it will show here in a moment.',
    };
  }
  return { outcome: 'not_paid', message: 'Payment not completed. No money was taken.' };
}

/** The customer's latest successful payment for an order (for refund status). */
export async function fetchOrderPayment(orderId) {
  const { data, error } = await supabase
    .from('customer_payments')
    .select('status, applied, amount_kobo, fee_kobo, paid_at, refund_status, refund_amount_kobo')
    .eq('order_id', orderId)
    .eq('purpose', 'order')
    .eq('status', 'success')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return error ? null : data;
}

/**
 * How the customer paid NodeLink for an order: 'paystack' (card in the app),
 * 'pos' (at the NodeLink point), or null when unknown.
 */
export async function fetchOrderPaymentProvider(orderId) {
  const { data, error } = await supabase
    .from('customer_payments')
    .select('provider')
    .eq('order_id', orderId)
    .eq('purpose', 'order')
    .eq('status', 'success')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return error ? null : data?.provider || null;
}

/** What to tell the customer about a refund, or null if there isn't one. */
export function refundStatusText(payment) {
  switch (payment?.refund_status) {
    case 'requested':
      return 'Refund requested. NodeLink will review it.';
    case 'approved':
    case 'processing':
      return 'Refund approved. It takes a few working days to reach your card.';
    case 'processed':
      return 'Refunded.';
    case 'failed':
      return 'The refund could not be sent. NodeLink support will contact you.';
    case 'declined':
      return 'The refund was declined. Contact NodeLink support.';
    default:
      return null;
  }
}
