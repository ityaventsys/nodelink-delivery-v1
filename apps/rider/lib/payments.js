import * as SecureStore from 'expo-secure-store';
import * as chunkedStore from './secureChunkedStore';
import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from './supabaseClient';
import { createSupportTicket } from './tickets';
import { session } from './session';
import { ensureRiderSession } from './authSession';

// NodeLink's remittance account is set by an Admin on the portal (0162) and
// read with rider_remittance_account(); never hardcode it here.
const REMIT_ACCOUNT_CACHE_KEY = 'nodelink_remit_account_v1';

export const REMIT_ACCOUNT_NOT_READY =
  "NodeLink's remittance account isn't ready yet. Don't transfer for now; we'll tell you when it is.";

/**
 * rider_remittance_account(): one row (bank_name, account_name,
 * account_number, updated_at), or none while NodeLink hasn't set it or an
 * Admin switched it off.
 *
 * @returns {Promise<{ account: { bankName, accountName, accountNumber, updatedAt } | null, offline: boolean }>}
 *   `offline` = the server couldn't be asked, so `account` is the saved copy
 *   (or null if there is none). No row drops the saved copy: the account may
 *   have been switched off on purpose.
 */
export async function fetchRemittanceAccount() {
  await ensureRiderSession().catch(() => {});
  const { data, error } = await supabase.rpc('rider_remittance_account');
  if (error) {
    console.warn('[Payments] rider_remittance_account failed:', error.message);
    let saved = null;
    try {
      const raw = await SecureStore.getItemAsync(REMIT_ACCOUNT_CACHE_KEY);
      saved = raw ? JSON.parse(raw) : null;
    } catch (_) {}
    return { account: saved, offline: true };
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.account_number) {
    await SecureStore.deleteItemAsync(REMIT_ACCOUNT_CACHE_KEY).catch(() => {});
    return { account: null, offline: false };
  }
  const account = {
    bankName: row.bank_name,
    accountName: row.account_name,
    accountNumber: row.account_number,
    updatedAt: row.updated_at,
  };
  await SecureStore.setItemAsync(REMIT_ACCOUNT_CACHE_KEY, JSON.stringify(account)).catch(() => {});
  return { account, offline: false };
}

export const PLATFORM_FEE_PERCENT = 20; // NodeLink 20% commission
export const RIDER_SHARE_PERCENT = 80;  // Rider 80% share

// The cash debt cap is a portal setting: rider_earnings_summary() returns it
// as cash_debt_limit_kobo. This is only the figure used before that answers.
export const MAX_DEBT_KOBO = 1_000_000;     // ₦10,000
export const WARNING_DEBT_RATIO = 0.7;      // warn the rider from 70% of the cap

/** The cap to show: the server's when it sent one, else the default. */
export function debtLimitKobo(limitKobo) {
  const limit = Number(limitKobo);
  return Number.isFinite(limit) && limit > 0 ? limit : MAX_DEBT_KOBO;
}

/** Debt from which the "approaching the limit" warning shows. */
export function debtWarningKobo(limitKobo) {
  return Math.round(debtLimitKobo(limitKobo) * WARNING_DEBT_RATIO);
}

// v2: v1 held records the app invented locally and that never reached the server.
const REMITTANCES_CACHE_KEY = 'nodelink_rider_remittances_v2';
const EARNINGS_SUMMARY_CACHE_KEY = 'nodelink_earnings_summary_cache_v1';

/**
 * Returns this week's Monday in YYYY-MM-DD format.
 */
function getMondayDateString() {
  const d = new Date();
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d.setDate(diff));
  return monday.toISOString().split('T')[0];
}

/**
 * Calculates 20% platform commission and 80% rider share using exact
 * kobo remainder math (no off-by-one errors from independent roundings):
 *
 * rider_earning_kobo := price_kobo - round(price_kobo * commission_pct / 100.0)
 * commission_kobo    := price_kobo - rider_earning_kobo
 *
 * @param {number} totalKobo
 * @param {number} [commissionPct=20]
 */
export function calculateOrderSplit(totalKobo, commissionPct = 20) {
  const total = Math.max(0, Math.round(Number(totalKobo) || 0));
  const commissionKobo = Math.round((total * commissionPct) / 100.0);
  const riderEarningKobo = total - commissionKobo;
  return {
    totalKobo: total,
    riderEarningKobo,
    platformFeeKobo: commissionKobo,
    commissionKobo,
    commissionPct,
  };
}

export function isCashOrder(order) {
  return (
    order?.payment_method === 'cash' ||
    order?.payment_mode === 'cash' ||
    order?.payment_mode === 'cod' ||
    order?.payment_mode === 'pod'
  );
}

/**
 * False only when the payment method shown on an order is a default rather
 * than something the server said (lib/orders.js normalizeOrder). Orders from
 * other sources (trip history, the offline cache) don't carry the flag and
 * count as known.
 */
export function isPaymentKnown(order) {
  return order?.payment_known !== false;
}

/**
 * Cash the rider collects for an order (portal 0159): `amount_to_collect_kobo`
 * — the price minus the customer's credit, code and coupon on an unpaid cash
 * order. Falls back to `price_kobo` when the column is absent (offer rows,
 * old server). Use it only for cash still to collect; the rider's earning and
 * the commission stay on the full price.
 */
export function cashToCollectKobo(order) {
  const price = Math.max(0, Math.round(Number(order?.price_kobo) || 0));
  if (order?.amount_to_collect_kobo == null) return price;
  // 0 also means "already paid" — only trust a lower figure on an unpaid cash order.
  if (!isCashOrder(order) || order?.customer_paid_at) return price;
  return Math.max(0, Math.round(Number(order.amount_to_collect_kobo) || 0));
}

/** The customer's discount NodeLink pays the rider as credit; 0 when none. */
export function customerDiscountKobo(order) {
  const price = Math.max(0, Math.round(Number(order?.price_kobo) || 0));
  return Math.max(0, price - cashToCollectKobo(order));
}

/**
 * The amounts every job surface shows: the price (`price_kobo` — the same
 * figure the sender sees), the cash to collect after any customer discount,
 * what the rider keeps, and NodeLink's share. Uses the server's earning when
 * present (it carries zone discounts / customer extras), so commission is the
 * remainder, not a flat 20%.
 */
export function getOrderMoney(order) {
  const totalKobo = Math.max(0, Math.round(Number(order?.price_kobo) || 0));
  const earningKobo =
    order?.rider_earning_kobo != null
      ? Math.max(0, Math.round(Number(order.rider_earning_kobo) || 0))
      : calculateOrderSplit(totalKobo).riderEarningKobo;
  return {
    isCash: isCashOrder(order),
    totalKobo,
    collectKobo: cashToCollectKobo(order),
    discountKobo: customerDiscountKobo(order),
    earningKobo,
    commissionKobo: Math.max(0, totalKobo - earningKobo),
  };
}

/**
 * Calculates current rider debt and blocking status.
 * @param {number} outstandingDebtKobo
 * @param {string|null} [cashSuspendedAt=null]
 * @param {number|null} [limitKobo=null] cash_debt_limit_kobo from the server
 */
export function getDebtCapStatus(outstandingDebtKobo, cashSuspendedAt = null, limitKobo = null) {
  const debt = Math.max(0, Number(outstandingDebtKobo) || 0);
  const maxDebtKobo = debtLimitKobo(limitKobo);
  const warningDebtKobo = debtWarningKobo(limitKobo);
  // The server alone suspends: it sets cash_suspended_at when the limit is
  // reached and clears it only on a full payment. Never decided from the debt
  // figure here: the demo rider's debt passes the limit and is never
  // suspended (portal 0109).
  const isBlocked = Boolean(cashSuspendedAt);
  const isWarning = debt >= warningDebtKobo && !isBlocked;
  const remainingRoomKobo = Math.max(0, maxDebtKobo - debt);

  return {
    debtKobo: debt,
    isBlocked, // Cash trips suspended
    isWarning,
    remainingRoomKobo,
    maxDebtKobo,
    warningDebtKobo,
    cashSuspendedAt,
  };
}

/**
 * Fetches the rider's earnings summary from portal RPC 'rider_earnings_summary()'.
 * Returns this week's earnings, lifetime earnings, cash debt, and cash suspension status.
 * Falls back to the last cached server summary, then to local aggregation.
 *
 * @returns {Promise<{
 *   lifetime_earned_kobo: number,
 *   week_start: string,
 *   week_earned_kobo: number,
 *   cash_debt_kobo: number,
 *   cash_debt_limit_kobo: number,
 *   commission_pct: number,
 *   cash_suspended_at: string|null,
 *   isCashSuspended: boolean
 * }>}
 */
export async function fetchRiderEarningsSummary() {
  await ensureRiderSession().catch(() => {});

  // 1. Try remote RPC
  try {
    const { data, error } = await supabase.rpc('rider_earnings_summary');
    if (!error && data && data.length > 0) {
      const row = data[0];
      const summary = {
        lifetime_earned_kobo: Number(row.lifetime_earned_kobo) || 0,
        week_start: row.week_start || getMondayDateString(),
        week_earned_kobo: Number(row.week_earned_kobo) || 0,
        cash_debt_kobo: Number(row.cash_debt_kobo) || 0,
        cash_debt_limit_kobo: Number(row.cash_debt_limit_kobo) || MAX_DEBT_KOBO,
        commission_pct: Number(row.commission_pct) || 20,
        cash_suspended_at: row.cash_suspended_at || null,
        isCashSuspended: Boolean(row.cash_suspended_at),
      };

      try {
        await SecureStore.setItemAsync(EARNINGS_SUMMARY_CACHE_KEY, JSON.stringify(summary));
      } catch (_) {}

      return summary;
    }
  } catch (rpcErr) {
    console.warn('[Payments] rider_earnings_summary RPC error, falling back:', rpcErr?.message);
  }

  // 2. Fallback to the last summary the server gave us: debt is only ever
  // settled server-side (staff clearing a remittance), so it beats local maths.
  try {
    const cached = await SecureStore.getItemAsync(EARNINGS_SUMMARY_CACHE_KEY);
    if (cached) {
      return JSON.parse(cached);
    }
  } catch (_) {}

  // 3. Fallback: Aggregate from local trips
  try {
    const trips = await fetchTripHistory().catch(() => []);

    const mondayStr = getMondayDateString();
    const mondayTs = new Date(mondayStr).getTime();

    let lifetimeEarnedKobo = 0;
    let weekEarnedKobo = 0;
    let openCashDebtKobo = 0;

    trips.forEach((t) => {
      const isDelivered = t.order_status === 'delivered';
      const isCash = t.payment_mode === 'cod' || t.payment_mode === 'cash' || t.payment_method === 'cash';
      const split = calculateOrderSplit(t.price_kobo);

      if (isDelivered) {
        lifetimeEarnedKobo += split.riderEarningKobo;

        const tripDate = t.delivered_at || t.updated_at || t.created_at;
        if (tripDate && new Date(tripDate).getTime() >= mondayTs) {
          weekEarnedKobo += split.riderEarningKobo;
        }

        if (isCash) {
          openCashDebtKobo += split.platformFeeKobo;
        }
      }
    });

    const computed = {
      lifetime_earned_kobo: lifetimeEarnedKobo,
      week_start: mondayStr,
      week_earned_kobo: weekEarnedKobo,
      cash_debt_kobo: openCashDebtKobo,
      cash_debt_limit_kobo: MAX_DEBT_KOBO,
      commission_pct: 20,
      // Only the server suspends a rider (portal 0109); a local sum can't.
      cash_suspended_at: null,
      isCashSuspended: false,
    };

    return computed;
  } catch (_) {}

  return {
    lifetime_earned_kobo: 0,
    week_start: getMondayDateString(),
    week_earned_kobo: 0,
    cash_debt_kobo: 0,
    cash_debt_limit_kobo: MAX_DEBT_KOBO,
    commission_pct: 20,
    cash_suspended_at: null,
    isCashSuspended: false,
  };
}

/**
 * Calculates current outstanding COD debt and debt cap status for the signed-in rider.
 */
export async function getRiderDebtStatus() {
  try {
    const summary = await fetchRiderEarningsSummary();
    return getDebtCapStatus(summary.cash_debt_kobo, summary.cash_suspended_at, summary.cash_debt_limit_kobo);
  } catch {
    return getDebtCapStatus(0);
  }
}

/**
 * Formats a kobo value into Nigerian Naira string.
 * Pure Naira numbers (₦), never percentage strings.
 *
 * @param {number|null|undefined} kobo
 * @param {boolean} showSign
 * @returns {string}
 */
export function formatNaira(kobo, showSign = false) {
  if (kobo == null || !Number.isFinite(Number(kobo))) return '₦0';
  const num = Number(kobo) / 100;
  const isNegative = num < 0;
  const formatted = Math.abs(num).toLocaleString('en-NG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });

  if (isNegative) return `-₦${formatted}`;
  if (showSign && num > 0) return `+₦${formatted}`;
  return `₦${formatted}`;
}

/** Legacy formatKobo helper */
export function formatKobo(kobo) {
  return formatNaira(kobo);
}

/**
 * Formats a date string into readable Nigerian date.
 */
export function formatTripDate(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTripTime(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-NG', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Loads the last remittance list the server returned for this rider.
 */
async function getCachedRemittances(riderId) {
  try {
    const raw = await chunkedStore.getItem(REMITTANCES_CACHE_KEY);
    const cached = raw ? JSON.parse(raw) : null;
    return cached && cached.riderId === riderId && Array.isArray(cached.rows) ? cached.rows : [];
  } catch {
    return [];
  }
}

async function saveCachedRemittances(riderId, rows) {
  try {
    await chunkedStore.setItem(REMITTANCES_CACHE_KEY, JSON.stringify({ riderId, rows }));
  } catch (_) {}
}

function mapRemittanceRow(row) {
  return {
    id: row.id,
    amount_kobo: Number(row.amount_kobo) || 0,
    receipt_path: row.receipt_path || null,
    notes: row.notes || '',
    status: row.status || 'pending', // 'pending' | 'cleared' | 'rejected'
    review_note: row.review_note || '',
    created_at: row.created_at || null,
    reviewed_at: row.reviewed_at || null,
  };
}

/**
 * Fetches the rider's remittances, newest first, from portal RPC
 * 'rider_remittances_history' (0076). The server row is the source of truth
 * for `status`; the cache is only what we last saw, for when the call fails.
 *
 * @returns {Promise<{ rows: Array<object>, stale: boolean }>}
 */
export async function fetchRemittances() {
  await ensureRiderSession().catch(() => {});
  const sess = await session.get();
  const riderId = sess?.riderId;

  try {
    const { data, error } = await supabase.rpc('rider_remittances_history', {
      p_from: null,
      p_to: null,
    });
    if (error) throw error;
    const rows = (data || []).map(mapRemittanceRow);
    await saveCachedRemittances(riderId, rows);
    return { rows, stale: false };
  } catch (err) {
    console.warn('[Payments] rider_remittances_history error, using cache:', err?.message);
    return { rows: await getCachedRemittances(riderId), stale: true };
  }
}

/**
 * Fetches trip history using portal RPC 'rider_earnings_history'
 * or fallback direct orders query. Enriched with exact kobo remainder calculations
 * and payment_method ('cash' | 'online').
 *
 * @param {string} [pFrom] - Optional ISO date string YYYY-MM-DD
 * @param {string} [pTo] - Optional ISO date string YYYY-MM-DD
 * @returns {Promise<Array>}
 */
export async function fetchTripHistory(pFrom, pTo) {
  await ensureRiderSession().catch(() => {});

  // 1. Try portal RPC rider_earnings_history
  try {
    const params = {};
    if (pFrom) params.p_from = pFrom;
    if (pTo) params.p_to = pTo;

    const { data, error } = await supabase.rpc('rider_earnings_history', params);
    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map((row) => {
        const split = calculateOrderSplit(row.price_kobo);
        const isCash = row.payment_method === 'cash';
        return {
          order_id: row.order_id,
          reference_id: row.reference || row.order_id?.slice(0, 8).toUpperCase(),
          dropoff_label: row.dropoff_address || row.dropoff_label || 'Delivery destination',
          order_status: 'delivered',
          status: 'delivered',
          outcome: 'completed',
          price_kobo: Number(row.price_kobo) || 0,
          commission_kobo: row.commission_kobo != null ? Number(row.commission_kobo) : split.commissionKobo,
          platform_fee_kobo: row.commission_kobo != null ? Number(row.commission_kobo) : split.commissionKobo,
          rider_earning_kobo: row.rider_earning_kobo != null ? Number(row.rider_earning_kobo) : split.riderEarningKobo,
          payment_method: row.payment_method || (isCash ? 'cash' : 'online'),
          payment_mode: isCash ? 'cod' : 'prepay',
          payment_status: isCash ? 'paid' : 'paid',
          confirmed_by_rider_at: row.confirmed_by_rider_at || null,
          delivered_at: row.delivered_at || row.updated_at,
          created_at: row.delivered_at || row.created_at || new Date().toISOString(),
        };
      });
    }
  } catch (_) {}

  // 2. Fallback: Query my_trip_history or orders directly
  let trips = [];
  try {
    const { data, error } = await supabase.rpc('my_trip_history');
    if (!error && Array.isArray(data)) {
      trips = data;
    }
  } catch (_) {}

  // Order metadata only (reference, payment method). This query used to also
  // select `payment_mode` / `dropoff_address`, which don't exist on `orders`, so
  // it errored silently and ordersMap was always empty — and a "build trips
  // from raw orders when my_trip_history is empty" fallback hung off it that
  // never ran. That fallback is removed rather than revived: it would list
  // every visible order (incl. in-progress ones) as a trip with an estimated
  // earning.
  let ordersMap = {};
  try {
    const { data: ords } = await supabase
      .from('orders')
      .select('id, reference, reference_id, payment_method, price_kobo, status, dropoff_label, created_at, updated_at')
      .order('created_at', { ascending: false })
      .limit(60);

    if (Array.isArray(ords)) {
      ords.forEach((o) => {
        ordersMap[o.id] = o;
      });
    }
  } catch (_) {}

  return trips.map((t) => {
    const ordMeta = ordersMap[t.order_id] || {};
    const isCash =
      ordMeta.payment_method === 'cash' ||
      t.payment_method === 'cash' ||
      t.payment_mode === 'pod' ||
      t.payment_mode === 'cash';

    const split = calculateOrderSplit(t.price_kobo);

    return {
      ...t,
      reference_id: ordMeta.reference || ordMeta.reference_id || t.order_id?.slice(0, 8).toUpperCase(),
      payment_method: isCash ? 'cash' : 'online',
      payment_mode: isCash ? 'cod' : 'prepay',
      platform_fee_kobo: split.platformFeeKobo,
      rider_earning_kobo: t.rider_earning_kobo || split.riderEarningKobo,
    };
  });
}

/**
 * Rider confirms receipt of payout for an order (Online/Prepay flow).
 */
export async function confirmOrderPayment(orderId) {
  if (!orderId) throw new Error('Order ID is required.');
  await ensureRiderSession().catch(() => {});

  const { data, error } = await supabase.rpc('confirm_order_payment_received', {
    p_order_id: orderId,
  });

  if (error) {
    throw new Error(error.message || 'Could not confirm payment receipt.');
  }

  return data;
}

/**
 * Rider reports payment delay for an order.
 * Creates an urgent support ticket.
 */
export async function reportPaymentDelay(orderId, reason) {
  if (!orderId) throw new Error('Order ID is required.');
  if (!reason || !reason.trim()) throw new Error('A reason for the payment delay report is required.');
  await ensureRiderSession().catch(() => {});

  const { data, error } = await supabase.rpc('report_payment_delay', {
    p_order_id: orderId,
    p_delay_reason: reason.trim(),
  });

  if (error) {
    try {
      const sess = await session.get().catch(() => null);
      const ticket = await createSupportTicket({
        riderId: sess?.riderId,
        riderName: sess?.name,
        riderPhone: sess?.phone,
        orderId: orderId,
        category: 'payment_delay',
        subject: `Payment delay for order #${orderId.slice(0, 8)}`,
        description: reason.trim(),
        priority: 'urgent',
      });
      return { ok: true, ticket_id: ticket?.id };
    } catch (fallbackErr) {
      throw new Error(fallbackErr.message || error.message || 'Could not submit payment delay report.');
    }
  }

  return data;
}

/**
 * Submits a remittance payment proof (bank transfer receipt) for open COD debt.
 */
export async function submitRemittanceProof({
  amountNaira,
  receiptUri,
  receiptName,
  receiptMime,
  notes = '',
}) {
  await ensureRiderSession().catch(() => {});
  const sess = await session.get();
  const riderId = sess?.riderId;
  // The server only accepts receipts under the caller's own folder.
  if (!riderId) {
    throw new Error('Please sign in again to submit a remittance.');
  }

  const amountKobo = Math.round(Number(amountNaira) * 100);
  if (!amountKobo || amountKobo <= 0) {
    throw new Error('A valid remittance amount is required.');
  }
  if (!receiptUri) {
    throw new Error('Please upload a screenshot or photo of your payment receipt.');
  }

  const ext = receiptName?.includes('.') ? receiptName.split('.').pop() : 'jpg';
  const cleanFileName = `remit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const storagePath = `remittances/${riderId}/${cleanFileName}`;

  let receiptPath = null;
  try {
    const base64 = await FileSystem.readAsStringAsync(receiptUri, {
      encoding: FileSystem.EncodingType.Base64,
    });

    const uploadRes = await supabase.functions.invoke('rider-auth', {
      body: {
        action: 'upload_chat_attachment',
        bucket: 'rider-documents',
        path: storagePath,
        base64,
        contentType: receiptMime || 'image/jpeg',
      },
    });

    if (!uploadRes.error && uploadRes.data?.ok) {
      receiptPath = uploadRes.data.path || storagePath;
    } else {
      console.warn('[Payments] Receipt upload failed:', uploadRes.error?.message || uploadRes.data?.error);
    }
  } catch (upErr) {
    console.warn('[Payments] Receipt upload failed:', upErr?.message);
  }
  if (!receiptPath) {
    throw new Error('Could not upload your receipt. Please check your connection and try again.');
  }

  const { data, error } = await supabase.rpc('rider_submit_remittance', {
    p_amount_kobo: amountKobo,
    p_receipt_path: receiptPath,
    p_notes: notes.trim(),
  });
  if (error) {
    throw new Error(error.message || 'Could not submit remittance. Please try again.');
  }

  const row = Array.isArray(data) ? data[0] : data;
  const remittanceRecord = mapRemittanceRow({ ...row, receipt_path: row?.receipt_path || receiptPath });

  const cached = await getCachedRemittances(riderId);
  await saveCachedRemittances(riderId, [remittanceRecord, ...cached]);

  return remittanceRecord;
}

// Lines on the rider's cash balance (portal 0160/0161, rider_credit_history):
// positive = owed to NodeLink, negative = credit to the rider. Credits lower
// cash_debt_kobo in rider_earnings_summary, so the remittance owed drops.
export const CREDIT_KIND_LABELS = {
  cash_trip_commission: 'Commission on a cash trip',
  customer_discount: 'Customer discount, paid by NodeLink',
  target_bonus: 'Target bonus',
  referral_reward: 'Rider invite reward',
  adjustment: 'Adjustment',
  settlement: 'Remittance accepted',
  shortfall_hold: 'Shortfall under review',
  shortfall_release: 'Shortfall decided',
  shortfall_credit: 'Shortfall credit',
  trip_cancel_commission: 'Commission on a closed trip',
};

/**
 * rider_credit_history(): id, kind, amount_kobo, note, order_id,
 * order_reference, created_at, expires_at (0161) — newest first. [] when it
 * can't be read.
 */
export async function fetchCreditHistory(limit = 50) {
  await ensureRiderSession().catch(() => {});
  const { data, error } = await supabase.rpc('rider_credit_history', { p_limit: limit });
  if (error) {
    console.warn('[Payments] rider_credit_history failed:', error.message);
    return [];
  }
  return Array.isArray(data) ? data : [];
}

// Welcome credit (portal 0125): the grant's line carries `expires_at` (portal
// 0161; null on every other line). Before 0161 the expiry is worked out from
// the note, "Welcome credit (<campaign>), valid N days", written in the same
// moment: created_at + N days. Whatever is unused then is taken back by a
// line noted "Welcome credit expired (unused part)".
const WELCOME_RE = /^Welcome credit \(.*\), valid (\d+) days?$/;

function welcomeExpiresAt(line) {
  if (line?.expires_at) return line.expires_at;
  const m = line?.kind === 'adjustment' && typeof line.note === 'string' ? line.note.match(WELCOME_RE) : null;
  const given = Date.parse(line?.created_at);
  if (!m || !Number.isFinite(given)) return null;
  return new Date(given + Number(m[1]) * 86400_000).toISOString();
}

/** Row title on the balance history: welcome credit lines get their own wording. */
export function creditLineLabel(line) {
  const expiresAt = welcomeExpiresAt(line);
  if (expiresAt) return `Welcome credit, expires ${formatTripDate(expiresAt)}`;
  if (line?.kind === 'adjustment' && /^Welcome credit expired/.test(line.note || '')) {
    return 'Welcome credit expired (unused part)';
  }
  return CREDIT_KIND_LABELS[line?.kind] || line?.note || line?.kind || 'Balance change';
}

/** Expiry (ISO) of a welcome credit still running, from the history lines; else null. */
export function activeWelcomeCreditExpiry(lines) {
  if ((lines || []).some((l) => l.kind === 'adjustment' && /^Welcome credit expired/.test(l.note || ''))) return null;
  for (const line of lines || []) {
    const expiresAt = welcomeExpiresAt(line);
    if (expiresAt) return Date.parse(expiresAt) > Date.now() ? expiresAt : null;
  }
  return null;
}
