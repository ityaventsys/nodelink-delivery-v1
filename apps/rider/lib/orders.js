import { supabase } from './supabaseClient';
import * as chunkedStore from './secureChunkedStore';
import { setActiveOrder, removeJob, getState } from './riderState';
import { ensureRiderSession, handleUnauthenticated } from './authSession';

// rider-auth now requires the rider's own session token (portal 2026-09-23
// lockdown) — supabase.functions.invoke sends it automatically, unlike a raw
// fetch with the anon key, which the server now rejects with 401.
async function callOrderServerAction(payload) {
  try {
    const { data, error } = await supabase.functions.invoke('rider-auth', { body: payload });
    if (error) {
      if (error.context?.status === 401) {
        handleUnauthenticated().catch(() => {});
      }
      return { ok: false, error: error.message };
    }
    return data;
  } catch (err) {
    return { ok: false, error: err?.message };
  }
}

// Every `orders` column the apps may read. Migration 0068 (2026-09-19) revoked
// table-level SELECT on `orders` and granted column-level SELECT on everything
// EXCEPT `delivery_pin_hash`, so `select('*')` / `select()` now fails with
// "permission denied for table orders" — always name columns. A NEW orders
// column isn't readable until the portal grants it; if a screen gets
// "permission denied" for a column that exists, that's why — tell the portal.
// PIN issue/verify/resend go through RPCs, never through this table.
export const ORDER_COLUMNS =
  'id, customer_id, pickup_node_id, pickup_label, pickup_lat, pickup_lng, dropoff_label, ' +
  'dropoff_lat, dropoff_lng, receiver_phone, price_kobo, status, assigned_rider_id, ' +
  'created_at, updated_at, package_weight_kg, package_type, package_description, ' +
  'package_photo_url, payment_status, rider_earning_kobo, platform_commission_kobo, ' +
  'paid_at, paid_by, payout_method, payout_reference, confirmed_by_rider_at, ' +
  'accepted_by_rider_at, reference, payment_method, commission_kobo, delivery_option, ' +
  'rbt_route_mins, rbt_band, rbt_mins, rbt_latest_arrival_at, dropoff_zone, ' +
  'zone_commission_discount_pct, package_length_cm, package_width_cm, package_height_cm, ' +
  'chargeable_kg, dimensions_missing, cargo_card, option_base_kobo, cargo_surcharge_kobo, ' +
  'modifiers_kobo, delivery_pin_generated_at, delivery_pin_verified_at, ' +
  'delivery_pin_attempts, rider_last_lat, rider_last_lng, rider_last_ping_at, ' +
  'status_reason, sender_name, sender_phone, reference_id, package_pickup_photo_path, ' +
  'vehicle_type, created_by_agent_id, sender_verification_id, rider_arrived_at, ' +
  'return_status, return_settlement, customer_paid_at, cash_received_at, cash_received_from, ' +
  // Portal 0159: cash to collect after the customer's discounts.
  'amount_to_collect_kobo, ' +
  // Portal 0177: in-state Standard re-weigh at pickup.
  'interstate, booking_photo_path, size_extra_status, size_extra_kobo, verified_weight_kg';

const DECLINED_TRIPS_CACHE_KEY = 'nodelink_declined_trips_v1';

/**
 * An `assigned` order with no `accepted_by_rider_at` is an OFFER awaiting
 * the rider's accept/decline choice — not an active job. Treating it as
 * active here would silently adopt it into the rider's state without ever
 * running it through the accept/decline flow.
 */
export function isActiveJobStatus(order) {
  if (!order) return false;
  if (order.status === 'picked_up' || order.status === 'in_transit') return true;
  return order.status === 'assigned' && !!order.accepted_by_rider_at;
}

/**
 * Who holds an order now and in what state, for a job that dropped out of
 * the held list. Null when the row can't be read, which is also what a
 * rider sees once the order is no longer assigned to them.
 */
export async function fetchHeldJobState(orderId) {
  if (!orderId) return null;
  try {
    const { data } = await supabase
      .from('orders')
      .select('id, status, assigned_rider_id, accepted_by_rider_at')
      .eq('id', orderId)
      .maybeSingle();
    return data || null;
  } catch (_) {
    return null;
  }
}

/**
 * Records a declined or cancelled trip into local storage
 * so it appears in the Rider's Trip History under Declined / Cancelled.
 */
export async function recordDeclinedOrCancelledTrip(entry) {
  try {
    const raw = await chunkedStore.getItem(DECLINED_TRIPS_CACHE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const item = {
      id: entry.id || entry.order_id || `trip_${Date.now()}`,
      order_id: entry.order_id,
      ref: entry.ref || formatOrderRef(entry.order_id),
      type: entry.type || 'declined', // 'declined' | 'cancelled'
      reason: entry.reason || (entry.type === 'cancelled' ? 'Cancelled by rider' : 'Declined offer'),
      pickup_label: entry.pickup_label || 'Service Node',
      dropoff_label: entry.dropoff_label || 'Delivery Destination',
      created_at: entry.created_at || new Date().toISOString(),
    };
    const filtered = list.filter((x) => x.order_id !== entry.order_id);
    filtered.unshift(item);
    const capped = filtered.slice(0, 15);
    await chunkedStore.setItem(DECLINED_TRIPS_CACHE_KEY, JSON.stringify(capped));
    return capped;
  } catch (err) {
    console.warn('[Orders] Could not record declined trip:', err?.message);
    return [];
  }
}

/**
 * Compacts an order object for the local active-order cache.
 */
export function compactOrderForCache(norm) {
  if (!norm) return null;
  return {
    id: norm.id,
    ref: norm.ref,
    status: norm.status,
    accepted_by_rider_at: norm.accepted_by_rider_at,
    price_kobo: norm.price_kobo,
    amount_to_collect_kobo: norm.amount_to_collect_kobo,
    rider_earning_kobo: norm.rider_earning_kobo,
    estimated_rider_earning_kobo: norm.estimated_rider_earning_kobo,
    pickup_node_id: norm.pickup_node_id,
    pickup_node_name: norm.pickup_node_name,
    dropoff_address: norm.dropoff_address,
    dropoff_label: norm.dropoff_label,
    dropoff_zone: norm.dropoff_zone,
    pickup_lat: norm.pickup_lat,
    pickup_lng: norm.pickup_lng,
    dropoff_lat: norm.dropoff_lat,
    dropoff_lng: norm.dropoff_lng,
    customer_name: norm.customer_name,
    customer_phone: norm.customer_phone,
    receiver_name: norm.receiver_name,
    receiver_phone: norm.receiver_phone,
    sender_name: norm.sender_name,
    sender_phone: norm.sender_phone,
    pickup_photo_url: norm.pickup_photo_url,
    delivery_option: norm.delivery_option,
    price_boost_kobo: norm.price_boost_kobo,
    matching_mode: norm.matching_mode,
    return_status: norm.return_status,
    rider_arrived_at: norm.rider_arrived_at,
    payment_method: norm.payment_method,
    customer_paid_at: norm.customer_paid_at,
    cash_received_from: norm.cash_received_from,
    interstate: norm.interstate,
    size_extra_status: norm.size_extra_status,
    size_extra_kobo: norm.size_extra_kobo,
  };
}


/**
 * Retrieves all locally cached declined and cancelled trips for Trip History.
 */
export async function getDeclinedAndCancelledTrips() {
  try {
    const raw = await chunkedStore.getItem(DECLINED_TRIPS_CACHE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (_) {
    return [];
  }
}

/**
 * Normalizes an order record from public.orders database schema.
 * Matches exact database columns:
 * id, customer_id, pickup_node_id, pickup_label, pickup_lat, pickup_lng,
 * dropoff_label, dropoff_lat, dropoff_lng, receiver_phone, price_kobo,
 * status, assigned_rider_id, package_weight_kg, package_type,
 * package_description, package_photo_url, payment_status, rider_earning_kobo
/**
 * Formats a short, professional human-readable order reference
 * using the first 8 characters before the hyphen of the order's UUID.
 * Example: 'e9b87a21-4f12-4202-b2d9-36384a86b3dc' -> 'NL-E9B87A21'
 *
 * @param {string|null|undefined} orderId
 * @returns {string}
 */
// Fallback strings some code stores in pickup_label when there's no real one.
const PICKUP_PLACEHOLDERS = new Set(['service node', 'service node merchant', 'inside the service node']);

/**
 * Where the rider actually collects the parcel: the sender's pickup point
 * (orders.pickup_label, e.g. "Near Lekki Phase 1 Gate"), which can be
 * anywhere inside the node's zone. The node name is only the area; show it
 * as a second line. Null when the order has no real pickup label.
 */
export function pickupPlaceText(order) {
  const label = String(order?.pickup_label || '').trim();
  return label && !PICKUP_PLACEHOLDERS.has(label.toLowerCase()) ? label : null;
}

export function formatOrderRef(orderOrId) {
  if (!orderOrId) return 'NL-ORDER';
  if (typeof orderOrId === 'object') {
    return (
      orderOrId.reference ||
      orderOrId.ref ||
      orderOrId.order_code ||
      formatOrderRef(orderOrId.id || orderOrId.order_id)
    );
  }
  const str = String(orderOrId).trim();
  if (str.toUpperCase().startsWith('NL-')) {
    return str.toUpperCase();
  }
  const prefix = str.split('-')[0] || '';
  return `NL-${prefix.slice(0, 8).toUpperCase()}`;
}

export function normalizeOrder(row) {
  if (!row) return null;
  const orderId = row.order_id || row.id;
  const priceKobo = Number(row.price_kobo) || 0;

  // Use precomputed estimated_rider_earning_kobo (with zone discount applied) if present
  const estimatedRiderEarningKobo =
    row.estimated_rider_earning_kobo != null
      ? Number(row.estimated_rider_earning_kobo)
      : null;

  const riderEarningKobo =
    estimatedRiderEarningKobo != null
      ? estimatedRiderEarningKobo
      : (row.rider_earning_kobo != null
          ? Number(row.rider_earning_kobo)
          : Math.round(priceKobo * 0.8));

  const shortRef =
    row.reference ||
    row.ref ||
    row.order_code ||
    formatOrderRef(orderId);

  const customerName =
    row.customer_name ||
    row.sender_name ||
    row.customer?.full_name ||
    row.customer?.name ||
    'Service Node Merchant';

  const customerPhone =
    row.customer_phone ||
    row.sender_phone ||
    row.customer?.phone ||
    row.pickup_phone ||
    '';

  const pickupInstructions =
    row.pickup_instructions ||
    row.pickup_notes ||
    row.pickup_shop_number ||
    (row.shop_number ? `Shop ${row.shop_number}` : '') ||
    'Inside Service Node (Contact merchant for exact stall)';

  const paymentMethod =
    row.payment_method ||
    (row.payment_mode === 'cash' || row.payment_mode === 'pod' ? 'cash' : 'online');
  // rider_available_orders() returns payment_method since portal 0161; older
  // rows (other RPCs, the server before 0161) may not, and then the 'online'
  // above is a guess. Screens must not tell a rider "no cash collection" on a
  // guess — see isPaymentKnown() in lib/payments.js.
  const paymentKnown = row.payment_known ?? Boolean(row.payment_method || row.payment_mode);

  // Who the rider meets at pickup: the named pickup contact when the customer
  // gave one (send-from-elsewhere), otherwise the customer. Null when the
  // server sent neither, unlike customer_name/sender_name which carry a
  // placeholder. A row that has been through here before keeps what it had,
  // since its sender_name is by then the placeholder.
  const alreadyNormalized = row.sender_display_name !== undefined;
  const senderDisplayName = alreadyNormalized
    ? row.sender_display_name
    : row.sender_name || row.customer_name || row.customer?.full_name || row.customer?.name || null;
  const senderDisplayPhone = alreadyNormalized
    ? row.sender_display_phone
    : row.sender_phone || row.customer_phone || row.customer?.phone || null;

  const customerAddress =
    row.customer_address ||
    row.address ||
    row.pickup_label ||
    'Service Node Merchant';

  const customerRating =
    row.customer_rating != null
      ? Number(row.customer_rating)
      : row.rating != null
      ? Number(row.rating)
      : 5.0;

  const pickupNodeName =
    row.pickup_node_name ||
    row.node_name ||
    (row.service_nodes && row.service_nodes.name) ||
    (row.pickup_node && row.pickup_node.name) ||
    null;

  const receiverName =
    row.receiver_name ||
    row.recipient_name ||
    row.receiver?.full_name ||
    row.receiver?.name ||
    row.recipient?.full_name ||
    row.recipient?.name ||
    row.dropoff_contact_name ||
    'Recipient';

  const receiverPhone =
    row.receiver_phone ||
    row.recipient_phone ||
    row.dropoff_contact_phone ||
    '';

  return {
    ...row,
    id: orderId,
    ref: shortRef,
    reference: shortRef,
    customer_id: row.customer_id,
    customer_name: customerName,
    sender_name: customerName,
    customer_phone: customerPhone,
    sender_phone: customerPhone,
    customer_address: customerAddress,
    customer_address_lat: Number(row.customer_address_lat || row.address_lat || row.pickup_lat) || null,
    customer_address_lng: Number(row.customer_address_lng || row.address_lng || row.pickup_lng) || null,
    customer_rating: customerRating,
    payment_method: paymentMethod,
    payment_known: paymentKnown,
    payment_mode: paymentMethod === 'cash' ? 'cod' : 'prepay', // compatibility mapping
    sender_display_name: senderDisplayName,
    sender_display_phone: senderDisplayPhone,
    pickup_instructions: pickupInstructions,
    pickup_node_id: row.pickup_node_id,
    pickup_node_name: pickupNodeName,
    pickup_label: row.pickup_label || customerAddress,
    pickup_lat: Number(row.pickup_lat || row.customer_address_lat),
    pickup_lng: Number(row.pickup_lng || row.customer_address_lng),
    dropoff_label: row.dropoff_label || 'Delivery Destination',
    dropoff_lat: Number(row.dropoff_lat),
    dropoff_lng: Number(row.dropoff_lng),
    receiver_name: receiverName,
    recipient_name: receiverName,
    receiver_phone: receiverPhone,
    recipient_phone: receiverPhone,
    price_kobo: priceKobo,
    // rider_available_orders() carries it since portal 0161, so offers show the
    // discounted cash. Null when a row doesn't — see cashToCollectKobo().
    amount_to_collect_kobo: row.amount_to_collect_kobo != null ? Number(row.amount_to_collect_kobo) : null,
    rider_earning_kobo: riderEarningKobo,
    status: row.status || 'created',
    assigned_rider_id: row.assigned_rider_id || null,
    accepted_by_rider_at: row.accepted_by_rider_at || null,
    distance_meters: row.distance_meters != null ? Number(row.distance_meters) : null,
    // Portal 0111, last three columns of rider_available_orders(): the road
    // trip pickup → drop-off. Null on an order with no drop-off position.
    trip_km: row.trip_km != null ? Number(row.trip_km) : null,
    trip_mins: row.trip_mins != null ? Number(row.trip_mins) : null,
    trip_estimated: row.trip_estimated === true,
    package_weight_kg:
      row.package_weight_kg != null ? Number(row.package_weight_kg) : null,
    package_type: (row.package_type || 'dry').toLowerCase(), // 'wet' | 'dry'
    package_description: row.package_description || null,
    package_photo_url: row.package_photo_url || null,
    payment_status: row.payment_status || 'unpaid',
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.updated_at || new Date().toISOString(),
    // New domain fields from migrations 0042, 0043, 0044, 0045
    delivery_option: (row.delivery_option || 'INSTANT').toUpperCase(),
    dropoff_zone: row.dropoff_zone && String(row.dropoff_zone).trim() ? String(row.dropoff_zone).trim() : null,
    rbt_latest_arrival_at: row.rbt_latest_arrival_at || null,
    zone_commission_discount_pct:
      row.zone_commission_discount_pct != null ? Number(row.zone_commission_discount_pct) : 0,
    estimated_rider_earning_kobo: estimatedRiderEarningKobo,
    // Portal 0081/0082, last two columns of rider_available_orders(). The
    // extra is already inside estimated_rider_earning_kobo — badge only.
    price_boost_kobo: Number(row.price_boost_kobo) || 0,
    matching_mode: row.matching_mode === 'manual' ? 'manual' : 'auto',
    // Portal 0089: an open order whose offer to this rider expired. Still
    // listed and claimable by hand; auto-match won't offer it to them again.
    missed_offer: row.missed_offer === true,
  };
}

/**
 * The trip line on a job card (portal 0111): "3.4 km · 12 min", or
 * "About 3.4 km · about 12 min" when the server estimated it from the
 * straight line. Null when the order has no trip numbers: show nothing.
 *
 * @param {{ trip_km?: number|null, trip_mins?: number|null, trip_estimated?: boolean }} order
 * @returns {string|null}
 */
export function formatTripLine(order) {
  const km = order?.trip_km;
  const mins = order?.trip_mins;
  if (km == null || mins == null || !Number.isFinite(km) || !Number.isFinite(mins)) return null;
  const wholeMins = Math.max(0, Math.round(mins));
  const time =
    wholeMins >= 60
      ? `${Math.floor(wholeMins / 60)} h ${String(wholeMins % 60).padStart(2, '0')} min`
      : `${wholeMins} min`;
  const distance = `${km.toFixed(1)} km`;
  return order.trip_estimated ? `About ${distance} · about ${time}` : `${distance} · ${time}`;
}

/**
 * Fetches available orders for the rider via the portal RPC 'rider_available_orders'.
 * Returns orders assigned to this rider (offers & active jobs) plus unassigned 'created'
 * orders at the rider's checked-in node that the rider has not rejected.
 *
 * @param {string} [nodeId] - Optional fallback node ID for legacy query
 * @returns {Promise<Array>}
 */
export async function fetchAvailableOrders(nodeId) {
  await ensureRiderSession().catch(() => {});
  try {
    const { data, error } = await supabase.rpc('rider_available_orders');
    if (!error && Array.isArray(data)) {
      return data.map(normalizeOrder).filter(Boolean);
    }
  } catch (rpcErr) {
    console.warn('[Orders] rider_available_orders RPC error, falling back:', rpcErr.message);
  }

  // Fallback to legacy node query if RPC is not yet deployed on DB
  if (nodeId) {
    return fetchOpenOrdersForNode(nodeId);
  }
  return [];
}

/**
 * Jobs waiting 10+ minutes at other nodes within 5 km that this rider could
 * do (portal 0142). Read-only: the rider takes one by riding there and
 * checking in, which auto-offers the oldest waiting job. [] when not checked
 * in, null when the call failed.
 *
 * @returns {Promise<Array|null>}
 */
export async function fetchNearbyWaitingJobs() {
  try {
    const { data, error } = await supabase.rpc('rider_nearby_waiting_jobs');
    if (error || !Array.isArray(data)) return null;
    return data.map((row) => ({
      ...row,
      node_lat: Number(row.node_lat),
      node_lng: Number(row.node_lng),
      distance_m: row.distance_m != null ? Number(row.distance_m) : null,
      waiting_mins: Number(row.waiting_mins) || 0,
      delivery_option: (row.delivery_option || 'INSTANT').toUpperCase(),
      package_weight_kg: row.package_weight_kg != null ? Number(row.package_weight_kg) : null,
      estimated_rider_earning_kobo: Number(row.estimated_rider_earning_kobo) || 0,
      price_boost_kobo: Number(row.price_boost_kobo) || 0,
      trip_km: row.trip_km != null ? Number(row.trip_km) : null,
      trip_mins: row.trip_mins != null ? Number(row.trip_mins) : null,
    }));
  } catch (_) {
    return null;
  }
}

/**
 * Fetches trip history with outcome states via RPC 'rider_order_history'.
 * Outcomes: 'completed' | 'returned' | 'declined' | 'ignored', plus 'declined_customer_pick'
 * / 'ignored_customer_pick' — a customer's own pick the rider declined or let
 * expire (portal, 2026-09-26). Those carry no penalty.
 *
 * @param {Object} [params]
 * @param {string} [params.from] - YYYY-MM-DD
 * @param {string} [params.to] - YYYY-MM-DD
 * @returns {Promise<Array<{
 *   order_id: string,
 *   reference: string,
 *   dropoff_label: string,
 *   dropoff_zone: string|null,
 *   delivery_option: string,
 *   price_kobo: number,
 *   outcome: 'completed'|'returned'|'declined'|'ignored'|'declined_customer_pick'|'ignored_customer_pick',
 *   occurred_at: string
 * }>>}
 */
export async function fetchRiderOrderHistory({ from, to } = {}) {
  await ensureRiderSession().catch(() => {});
  try {
    const rpcParams = {};
    if (from) rpcParams.p_from = from;
    if (to) rpcParams.p_to = to;

    const { data, error } = await supabase.rpc('rider_order_history', rpcParams);
    if (!error && Array.isArray(data)) {
      return data.map((row) => {
        const outcome = (row.outcome || 'completed').toLowerCase();
        const isCompleted = outcome === 'completed';
        // 'returned' (portal 0094): the package went back to the sender.
        const closedStatus = isCompleted ? 'delivered' : outcome === 'returned' ? 'returned' : 'cancelled';
        return {
          order_id: row.order_id,
          reference: row.reference || formatOrderRef(row.order_id),
          dropoff_label: row.dropoff_label || 'Delivery Destination',
          dropoff_zone: row.dropoff_zone || null,
          delivery_option: (row.delivery_option || 'INSTANT').toUpperCase(),
          price_kobo: Number(row.price_kobo) || 0,
          outcome,
          order_status: closedStatus,
          status: closedStatus,
          delivered_at: row.occurred_at || row.created_at || new Date().toISOString(),
          occurred_at: row.occurred_at || row.created_at || new Date().toISOString(),
        };
      });
    }
    if (error) {
      console.warn('[Orders] rider_order_history RPC error:', error.message);
    }
  } catch (err) {
    console.warn('[Orders] rider_order_history exception:', err?.message);
  }
  return [];
}

/**
 * Fetches all unassigned open orders for a given service node (legacy fallback).
 * Filter: status = 'created' AND assigned_rider_id IS NULL AND pickup_node_id = nodeId
 *
 * @param {string} nodeId - UUID of the service node
 * @returns {Promise<Array>}
 */
export async function fetchOpenOrdersForNode(nodeId) {
  if (!nodeId) return [];

  const { data, error } = await supabase
    .from('orders')
    .select(ORDER_COLUMNS)
    .eq('pickup_node_id', nodeId)
    .eq('status', 'created')
    .is('assigned_rider_id', null)
    .order('created_at', { ascending: false });

  if (error) {
    const msg = (error.message || '').toLowerCase();
    if (msg.includes('permission denied for table riders') || error.code === '42501') {
      return [];
    }
    throw new Error(error.message || 'Could not load open orders for this node.');
  }

  return (data || []).map(normalizeOrder).filter(Boolean);
}

const ACTIVE_ORDER_CACHE_KEY = 'nodelink_active_order_cache_v1';

const ACTIVE_ORDERS_CACHE_KEY = 'nodelink_active_orders_cache_v1';

/**
 * Fetches ALL jobs this rider currently holds (accepted+assigned, picked_up,
 * in_transit) — up to pricing_config.max_rider_batch_jobs (3), migration 0062.
 * Oldest-accepted first, so job order is stable across syncs.
 *
 * Source of truth is `rider_available_orders()` (rows with assigned_rider_id
 * = me). The old `get_active_order` server action only returns ONE order, so
 * it's deliberately not used here.
 *
 * @param {string} riderId
 * @returns {Promise<Array>} [] when the rider holds nothing (confirmed by the
 *   server). Falls back to a direct query, then a local cache, when offline.
 */
// rider_available_orders returns a fixed column list that predates returns
// (portal 0094), card payments (0096) and the cash record (0108), so the
// return state, pickup-arrival stamp, whether the customer has paid and who
// the rider says paid them in cash are read from `orders` and merged in. Best-effort: on failure the rows go through as-is.
async function withReturnState(rows) {
  const ids = (rows || []).map((o) => o.order_id || o.id).filter(Boolean);
  if (ids.length === 0) return rows;
  try {
    const { data, error } = await supabase
      .from('orders')
      .select(
        'id, return_status, status_reason, rider_arrived_at, payment_method, customer_paid_at, cash_received_from, ' +
          // Portal 0177: rider_available_orders doesn't carry these.
          'interstate, booking_photo_path, size_extra_status, size_extra_kobo, verified_weight_kg'
      )
      .in('id', ids);
    if (error || !Array.isArray(data)) return rows;
    const byId = new Map(data.map((r) => [r.id, r]));
    return rows.map((o) => {
      const extra = byId.get(o.order_id || o.id);
      return extra
        ? {
            ...o,
            return_status: extra.return_status ?? null,
            status_reason: extra.status_reason ?? o.status_reason ?? null,
            rider_arrived_at: extra.rider_arrived_at ?? null,
            payment_method: extra.payment_method ?? o.payment_method,
            payment_known: extra.payment_method ? true : o.payment_known,
            // Normalised rows carry payment_mode too; keep it in step.
            ...(extra.payment_method && o.payment_mode
              ? { payment_mode: extra.payment_method === 'cash' ? 'cod' : 'prepay' }
              : null),
            customer_paid_at: extra.customer_paid_at ?? null,
            cash_received_from: extra.cash_received_from ?? null,
            interstate: extra.interstate === true,
            booking_photo_path: extra.booking_photo_path ?? null,
            size_extra_status: extra.size_extra_status ?? null,
            size_extra_kobo: extra.size_extra_kobo ?? null,
            verified_weight_kg: extra.verified_weight_kg ?? null,
          }
        : o;
    });
  } catch (_) {
    return rows;
  }
}

export async function fetchActiveOrdersForRider(riderId) {
  if (!riderId) return [];

  const byAccepted = (a, b) =>
    new Date(a.accepted_by_rider_at || a.created_at || 0) -
    new Date(b.accepted_by_rider_at || b.created_at || 0);

  const cacheList = async (list) => {
    try {
      if (list.length === 0) {
        await chunkedStore.removeItem(ACTIVE_ORDERS_CACHE_KEY);
      } else {
        await chunkedStore.setItem(
          ACTIVE_ORDERS_CACHE_KEY,
          JSON.stringify(list.map(compactOrderForCache))
        );
      }
    } catch (_) {}
  };

  // 1. rider_available_orders — includes every order assigned to this rider.
  try {
    const { data, error } = await supabase.rpc('rider_available_orders');
    if (!error && Array.isArray(data)) {
      const held = data.filter((o) => o.assigned_rider_id === riderId && isActiveJobStatus(o));
      const list = (await withReturnState(held))
        .map(normalizeOrder)
        .filter(Boolean)
        .sort(byAccepted);
      await cacheList(list);
      return list;
    }
  } catch (_) {}

  // 2. Direct query fallback (no limit — a batch is several rows).
  try {
    const { data, error } = await supabase
      .from('orders')
      .select(`${ORDER_COLUMNS}, service_nodes:pickup_node_id(id, name)`)
      .eq('assigned_rider_id', riderId)
      .or('status.in.(picked_up,in_transit),and(status.eq.assigned,accepted_by_rider_at.not.is.null)')
      .order('accepted_by_rider_at', { ascending: true });
    if (!error && Array.isArray(data)) {
      const list = data.map(normalizeOrder).filter(Boolean).sort(byAccepted);
      await cacheList(list);
      return list;
    }
  } catch (netErr) {
    console.warn('[Orders] Network error checking active orders, checking local cache:', netErr?.message);
  }

  // 3. Offline: cached list.
  try {
    const cached = await chunkedStore.getItem(ACTIVE_ORDERS_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed)) return parsed.filter(isActiveJobStatus);
    }
  } catch (_) {}

  return [];
}

/**
 * One `rider_available_orders()` call split into what the rider HOLDS
 * (accepted jobs) and what they've merely been OFFERED (assigned to them,
 * not yet accepted — these expire server-side after ~2–3 min, migration
 * 0067, and several can arrive at once, 0066).
 *
 * @param {string} riderId
 * @returns {Promise<{ jobs: Array, offers: Array }|null>} null when the call
 *   failed (offline etc.) — callers should keep what they have, NOT treat it
 *   as "everything was withdrawn".
 */
export async function fetchRiderJobsAndOffers(riderId) {
  if (!riderId) return null;
  try {
    const { data, error } = await supabase.rpc('rider_available_orders');
    if (error || !Array.isArray(data)) return null;
    // Offers are enriched too: the offer alert shows whether the job is cash,
    // and the RPC alone can't say.
    const mine = await withReturnState(
      data.filter((o) => o.assigned_rider_id === riderId).map(normalizeOrder).filter(Boolean)
    );
    return {
      jobs: mine.filter(isActiveJobStatus),
      offers: mine
        .filter((o) => o.status === 'assigned' && !o.accepted_by_rider_at)
        .sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0)),
    };
  } catch (_) {
    return null;
  }
}

/**
 * Accepts an order via the portal RPC 'rider_accept_order(p_order_id)'.
 * Validates the rider is checked in, marks accepted_by_rider_at = now(),
 * and releases other competing offers.
 *
 * @param {string} orderId
 * @param {string} [riderId] - Fallback rider ID if RPC is not available
 * @returns {Promise<Object>}
 */
/**
 * Maps the two batching refusals from rider_accept_order (migration 0062) to
 * rider-friendly text + a `code`, so screens can react without re-matching
 * strings. Anything else keeps the server's message.
 */
export function toAcceptError(error) {
  const raw = error?.message || 'Could not accept order.';
  let err;
  if (typeof error?.hint === 'string' && error.hint.startsWith('rider_blocked:')) {
    // Suspended / on hold / under review / deactivated (portal 0088). Keep the
    // hint so screens open the discipline card instead of a generic alert.
    err = new Error(raw.replace(/^rider_accept_order:\s*/i, ''));
    err.code = 'RIDER_BLOCKED';
    err.hint = error.hint;
  } else if (error?.hint === 'night_closed') {
    // Closed hours (portal 0106): not a decline, the job can be accepted
    // again when NodeLink reopens. The server's message gives the times.
    err = new Error(raw.replace(/^rider_accept_order:\s*/i, ''));
    err.code = 'NIGHT_CLOSED';
  } else if (raw.includes('maximum number of jobs in progress')) {
    err = new Error('You already have the maximum of 3 jobs. Finish one before accepting another.');
    err.code = 'BATCH_FULL';
  } else if (raw.includes('already taken') || raw.includes('no longer available')) {
    // Offer lapsed (migration 0067 withdraws unanswered offers after ~2 min)
    // and another rider now holds it.
    err = new Error('This job is no longer available — another rider took it.');
    err.code = 'TAKEN';
  } else if (raw.includes('not in the same zone or on the same route')) {
    err = new Error(
      "This order isn't in the same zone or on the same route as the jobs you're carrying."
    );
    err.code = 'BATCH_INCOMPATIBLE';
  } else if (raw.includes('customer is choosing their own rider')) {
    // Manual-matching order (portal 0082) offered to someone else.
    err = new Error('The customer is choosing their own rider for this order.');
    err.code = 'CUSTOMER_CHOOSING';
  } else {
    // Any other refusal is written for the rider; drop the function-name prefix.
    err = new Error(raw.replace(/^rider_accept_order:\s*/i, ''));
  }
  return err;
}

export async function acceptOrder(orderId) {
  if (!orderId) throw new Error('Order ID is required.');

  // Find any existing pre-fetched details from openOrders state
  const { getState } = await import('./riderState');
  const existingOrder = (getState().openOrders || []).find((o) => o.id === orderId) || getState().activeOrder;

  // Call portal RPC (validated against rider session and node check-in)
  const { data, error } = await supabase.rpc('rider_accept_order', {
    p_order_id: orderId,
  });

  if (error) {
    throw toAcceptError(error);
  }

  const merged = {
    ...(existingOrder || {}),
    ...(data && typeof data === 'object' ? data : {}),
    id: orderId,
    status: 'assigned',
  };
  // The RPC response usually carries the real `accepted_by_rider_at` it just
  // set — only fall back to an optimistic local stamp if it didn't come back.
  if (!merged.accepted_by_rider_at) {
    merged.accepted_by_rider_at = new Date().toISOString();
  }

  return normalizeOrder(merged);
}

/**
 * Rejects an assigned order via portal RPC 'rider_reject_order(p_order_id, p_reason)'.
 * Records the rejection into order_rider_rejections, resets status to 'created',
 * clears assigned_rider_id, and triggers portal re-match without touching rider presence.
 *
 * @param {string} orderId
 * @returns {Promise<boolean>}
 */
export const CUSTOMER_PICK_NO_PENALTY = "Customer's pick, no penalty";

export function isCustomerPickOutcome(outcome) {
  return outcome === 'declined_customer_pick' || outcome === 'ignored_customer_pick';
}

export async function rejectOrder(orderId, reason = 'Declined delivery offer') {
  if (!orderId) throw new Error('Order ID is required.');

  // 1. Call portal RPC. The reason is optional for an offer (portal 0094).
  try {
    const { error } = await supabase.rpc('rider_reject_order', {
      p_order_id: orderId,
      p_reason: reason || null,
    });
    if (error) console.warn('[Orders] rejectOrder RPC:', error.message);
  } catch (err) {
    console.warn('[Orders] rejectOrder RPC fallback:', err?.message);
  }

  // 2. Record locally for Trips History under Declined / Cancelled
  await recordDeclinedOrCancelledTrip({
    order_id: orderId,
    type: 'declined',
    reason,
  });

  return true;
}

/**
 * Starts the delivery trip:
 * Transitions order to 'in_transit' (marking dispatched if required).
 * In UI, this corresponds to the streamlined "Start trip" action.
 *
 * @param {string} orderId
 * @returns {Promise<Object>}
 */
export async function startTrip(orderId) {
  if (!orderId) throw new Error('Order ID is required.');

  await ensureRiderSession().catch(() => {});

  // Sole path: the validated RPC checks the caller is this order's
  // assigned_rider_id and that it's currently 'picked_up' before flipping it
  // to 'in_transit'. Do not fall back to an unvalidated raw table update on
  // error — that would silently override a legitimate rejection (wrong
  // status, not your order) instead of surfacing it.
  const { data, error } = await supabase.rpc('rider_start_transit', {
    p_order_id: orderId,
  });

  if (error) {
    throw new Error(error.message || 'Could not start trip.');
  }

  let updatedRow = data && typeof data === 'object' ? data : null;

  // If the RPC's row wasn't usable for some reason, fetch or construct
  if (!updatedRow) {
    const { data: fetched } = await supabase
      .from('orders')
      .select(ORDER_COLUMNS)
      .eq('id', orderId)
      .maybeSingle();
    updatedRow = fetched || { id: orderId, status: 'in_transit' };
  }

  const norm = normalizeOrder({ ...withHeldCopy(orderId, updatedRow), status: 'in_transit' });
  setActiveOrder(norm);

  try {
    await chunkedStore.setItem(ACTIVE_ORDER_CACHE_KEY, JSON.stringify(compactOrderForCache(norm)));
  } catch (_) {}

  return norm;
}

// rider_mark_picked_up / rider_start_transit return the bare `orders` row,
// which has no pickup_node_name (portal 0143), customer or receiver names.
// Lay it over the copy already held so the job card keeps them.
function withHeldCopy(orderId, row) {
  const held = getState().activeJobs.find((j) => j.id === orderId);
  return held ? { ...held, ...row } : row;
}

/**
 * Hands an accepted order back before pickup via 'rider_reject_order'
 * (portal 0094). Only works while the order is still `assigned`:
 *  - before the rider has arrived at the pickup it is recorded as a strike;
 *  - after arriving it is a release with no strike, and the reason is required.
 * Once picked up an order can't be cancelled, only returned (lib/returns.js).
 *
 * @param {string} orderId
 * @param {string} reason
 * @returns {Promise<boolean>}
 */
export async function cancelAcceptedOrder(orderId, reason = 'Cancelled by rider') {
  if (!orderId) throw new Error('Order ID is required.');

  await ensureRiderSession().catch(() => {});

  const { error } = await supabase.rpc('rider_reject_order', {
    p_order_id: orderId,
    p_reason: reason,
  });
  if (error) {
    if (error.hint === 'reason_required') {
      throw new Error('Say why you are cancelling at the pickup.');
    }
    if (/not currently offered to you/i.test(error.message || '')) {
      throw new Error('This order can no longer be cancelled. Once the package is picked up it can only be returned to the sender.');
    }
    throw new Error(error.message || 'Could not cancel order.');
  }

  // Record to local cancelled list for Trips history
  await recordDeclinedOrCancelledTrip({
    order_id: orderId,
    type: 'cancelled',
    reason,
  });

  // Immediately drop just this job from rider state (others in the batch stay)
  removeJob(orderId);
  try {
    await chunkedStore.removeItem(ACTIVE_ORDER_CACHE_KEY);
  } catch (_) {}

  return true;
}

/**
 * Confirms pickup via portal RPC 'rider_mark_picked_up(p_order_id, p_pickup_photo_path)'.
 * Requires a photo path under the order's folder ('<order_id>/<uuid>.<ext>').
 * Sets orders.status = 'picked_up' and checks rider out of node presence.
 *
 * @param {string} orderId
 * @param {string} pickupPhotoPath
 * @returns {Promise<Object>}
 */
export async function markPickedUp(orderId, pickupPhotoPath) {
  if (!orderId) throw new Error('Order ID is required.');
  if (!pickupPhotoPath) {
    throw new Error('A photo of the parcel is required before marking as picked up.');
  }

  await ensureRiderSession().catch(() => {});

  let updatedRow = null;

  // 1. Primary: Direct RPC with p_pickup_photo_path
  const { data, error } = await supabase.rpc('rider_mark_picked_up', {
    p_order_id: orderId,
    p_pickup_photo_path: pickupPhotoPath,
  });

  if (error) {
    // A card trip must be paid before pickup (portal 0096).
    if (error.hint === 'payment_required') {
      throw new Error("The customer hasn't paid yet. Ask them to pay in the app or switch to cash.");
    }
    // In-state Standard (portal 0177): weigh before pickup, and wait while
    // the sender owes an extra for a heavier parcel.
    if (error.hint === 'recheck_required') {
      throw new Error('Weigh the parcel first. Open the job and enter its weight under "Check the parcel".');
    }
    if (error.hint === 'size_extra_owed') {
      throw new Error('Waiting for the sender to accept the extra charge. You can pick up once they do.');
    }
    console.error('[Orders] rider_mark_picked_up RPC error:', error);
    throw new Error(error.message || 'Could not mark order as picked up.');
  }

  if (data) {
    updatedRow = data;
  }

  // 2. Fallback if server returned no row but succeeded
  if (!updatedRow) {
    const { data: fetchRow } = await supabase
      .from('orders')
      .select(ORDER_COLUMNS)
      .eq('id', orderId)
      .maybeSingle();
    updatedRow = fetchRow || { id: orderId, status: 'picked_up', package_pickup_photo_path: pickupPhotoPath };
  }

  const norm = normalizeOrder({ ...withHeldCopy(orderId, updatedRow), status: 'picked_up' });
  setActiveOrder(norm);

  try {
    await chunkedStore.setItem(ACTIVE_ORDER_CACHE_KEY, JSON.stringify(compactOrderForCache(norm)));
  } catch (_) {}

  return norm;
}

/**
 * Updates an active order status ('picked_up', 'in_transit', 'delivered').
 * Note: Database trigger automatically calculates earnings and writes ledger on 'delivered'.
 *
 * @param {string} orderId
 * @param {'picked_up'|'in_transit'|'delivered'} nextStatus
 * @returns {Promise<Object>}
 */
export async function updateOrderStatus(orderId, nextStatus, meta) {
  if (!orderId) throw new Error('Order ID is required.');

  if (nextStatus === 'picked_up') {
    const photoPath = typeof meta === 'string' ? meta : meta?.pickupPhotoPath;
    return markPickedUp(orderId, photoPath);
  }

  if (nextStatus === 'in_transit') {
    return startTrip(orderId);
  }

  await ensureRiderSession().catch(() => {});

  let updatedRow = null;

  if (nextStatus === 'delivered') {
    const serverRes = await callOrderServerAction({
      action: 'complete_delivery',
      order_id: orderId,
    });
    if (serverRes?.ok && serverRes.order) {
      updatedRow = serverRes.order;
    }
  }

  // No direct `orders` update here: RLS has no UPDATE policy (portal 0035), so
  // it matched no rows. Status changes go through the RPCs / rider-auth actions.
  if (!updatedRow) {
    updatedRow = { id: orderId, status: nextStatus };
  }

  const norm = normalizeOrder({ ...updatedRow, status: nextStatus });

  if (nextStatus === 'delivered') {
    removeJob(orderId);
    try {
      await chunkedStore.removeItem(ACTIVE_ORDER_CACHE_KEY);
    } catch (_) {}
  } else {
    setActiveOrder(norm);
  }

  return norm;
}

/**
 * Subscribes to real-time order changes for a service node.
 *
 * @param {string} nodeId
 * @param {Function} onUpdate
 * @returns {Function} unsubscribe cleanup callback
 */
export function subscribeToNodeOrders(nodeId, onUpdate) {
  if (!nodeId) return () => {};

  const channel = supabase
    .channel(`realtime-orders-node-${nodeId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'orders',
        filter: `pickup_node_id=eq.${nodeId}`,
      },
      () => {
        if (typeof onUpdate === 'function') onUpdate();
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

// One broadcast channel per held order — each client listens on its own
// 'order-tracking-<orderId>'. The DB ping below is a single call: the
// server updates every picked_up/in_transit order this rider holds (0062).
const trackingChannels = new Map(); // orderId -> realtime channel
let lastOrderDbPingTime = 0;
// Orders the server refused a ping for (not picked up yet), so the next ping
// goes to another held order. Retried after a while: the portal may start
// accepting pings from acceptance, and an order moves on to picked_up.
const pingRefusedAt = new Map(); // orderId -> ms
const PING_REFUSED_RETRY_MS = 5 * 60 * 1000;

/**
 * Pings the delivery coordinates to the database via rider_delivery_location_ping RPC.
 * Updates public.orders (rider_last_lat, rider_last_lng, rider_last_ping_at).
 *
 * @param {string} orderId
 * @param {number} lat
 * @param {number} lng
 * @returns {Promise<any>}
 */
export async function pingOrderDeliveryLocation(orderId, lat, lng) {
  if (!orderId || lat == null || lng == null) return null;
  try {
    const { data, error } = await supabase.rpc('rider_delivery_location_ping', {
      p_order_id: orderId,
      p_lat: Number(lat),
      p_lng: Number(lng),
    });
    if (!error) return data;
  } catch (_) {}
  return null;
}

/**
 * One location ping for all held orders, at most every `minGapMs`. The server
 * fans it out to every order of this rider it accepts, but refuses the call
 * outright when the order named isn't one of them (not picked up yet), so
 * try the held orders in turn until one is accepted.
 *
 * Called from the foreground GPS watchers (via broadcastOrderLocation) and
 * from the background location tasks (lib/arrivalWatch.js), so the
 * customer's map keeps moving with the phone locked or Google Maps open.
 *
 * @param {string[]} orderIds
 * @param {{ latitude: number, longitude: number }} coords
 * @param {number} [minGapMs]
 */
export async function pingHeldDeliveryLocation(orderIds, coords, minGapMs = 3000) {
  const ids = (orderIds || []).filter(Boolean);
  if (!ids.length || coords?.latitude == null || coords?.longitude == null) return false;
  const now = Date.now();
  if (now - lastOrderDbPingTime < minGapMs) return false;
  lastOrderDbPingTime = now;

  const fresh = (id) => now - (pingRefusedAt.get(id) || 0) >= PING_REFUSED_RETRY_MS;
  // Orders not refused lately first; the rest are skipped this round.
  for (const id of ids.filter(fresh)) {
    try {
      const { error } = await supabase.rpc('rider_delivery_location_ping', {
        p_order_id: id,
        p_lat: Number(coords.latitude),
        p_lng: Number(coords.longitude),
      });
      if (!error) {
        pingRefusedAt.delete(id);
        return true;
      }
      if (/not an active delivery|not assigned|not found/i.test(error.message || '')) {
        pingRefusedAt.set(id, now);
        continue;
      }
      return false; // offline, auth: try again next fix
    } catch (_) {
      return false;
    }
  }
  return false;
}

/**
 * Broadcasts the rider's live coordinates to the portal and customer tracking screens
 * over the Supabase Realtime broadcast channel 'order-tracking-<orderId>', and persists
 * them to public.orders table via rider_delivery_location_ping RPC.
 *
 * @param {string|string[]} orderIds - one held order id, or all held ids (batch)
 * @param {{ latitude: number, longitude: number, heading?: number, speed?: number, timestamp?: number }} coords
 */
export async function broadcastOrderLocation(orderIds, coords) {
  const ids = (Array.isArray(orderIds) ? orderIds : [orderIds]).filter(Boolean);
  if (ids.length === 0 || !coords?.latitude || !coords?.longitude) return;

  // 1. Persist coordinates once — the server fans it out to every order the
  //    rider holds that it accepts pings for.
  pingHeldDeliveryLocation(ids, coords).catch(() => {});

  // 2. Drop channels for orders no longer held.
  for (const [id, channel] of trackingChannels) {
    if (!ids.includes(id)) {
      supabase.removeChannel(channel);
      trackingChannels.delete(id);
    }
  }

  // 3. Realtime broadcast to each order's channel for sub-second marker tracking.
  await Promise.all(
    ids.map(async (orderId) => {
      try {
        let channel = trackingChannels.get(orderId);
        if (!channel) {
          channel = supabase.channel(`order-tracking-${orderId}`);
          channel.subscribe();
          trackingChannels.set(orderId, channel);
        }
        await channel.send({
          type: 'broadcast',
          event: 'location',
          payload: {
            orderId,
            latitude: coords.latitude,
            longitude: coords.longitude,
            heading: coords.heading || 0,
            speed: coords.speed || 0,
            timestamp: coords.timestamp || Date.now(),
          },
        });
      } catch (err) {
        // Non-blocking broadcast
      }
    })
  );
}

/**
 * Cleanly unmounts and removes all live tracking channels.
 */
export function stopOrderTracking() {
  for (const channel of trackingChannels.values()) {
    supabase.removeChannel(channel);
  }
  trackingChannels.clear();
}
