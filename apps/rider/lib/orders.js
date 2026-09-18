import { supabase } from './supabaseClient';
import { setActiveOrder } from './riderState';
import { ensureRiderSession } from './authSession';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://kkwixixyzoywomnlbijm.supabase.co';
const ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtrd2l4aXh5em95d29tbmxiaWptIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc3NTAwNjUsImV4cCI6MjEwMzMyNjA2NX0.wSdUVZgwWVN_2USvFdiuZSrlZveujeXG1QzfCaYt6Cg';

async function callOrderServerAction(payload) {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/rider-auth`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: ANON_KEY,
        Authorization: `Bearer ${ANON_KEY}`,
      },
      body: JSON.stringify(payload),
    });
    return await res.json();
  } catch (err) {
    return { ok: false, error: err?.message };
  }
}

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
 * Records a declined or cancelled trip into local storage
 * so it appears in the Rider's Trip History under Declined / Cancelled.
 */
export async function recordDeclinedOrCancelledTrip(entry) {
  try {
    const SecureStore = await import('expo-secure-store');
    const raw = await SecureStore.getItemAsync(DECLINED_TRIPS_CACHE_KEY);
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
    await SecureStore.setItemAsync(DECLINED_TRIPS_CACHE_KEY, JSON.stringify(capped));
    return capped;
  } catch (err) {
    console.warn('[Orders] Could not record declined trip:', err?.message);
    return [];
  }
}

/**
 * Compacts an order object to fit safely below Android SecureStore's 2048-byte key limit.
 */
export function compactOrderForCache(norm) {
  if (!norm) return null;
  return {
    id: norm.id,
    ref: norm.ref,
    status: norm.status,
    accepted_by_rider_at: norm.accepted_by_rider_at,
    price_kobo: norm.price_kobo,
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
  };
}


/**
 * Retrieves all locally cached declined and cancelled trips for Trip History.
 */
export async function getDeclinedAndCancelledTrips() {
  try {
    const SecureStore = await import('expo-secure-store');
    const raw = await SecureStore.getItemAsync(DECLINED_TRIPS_CACHE_KEY);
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
    payment_mode: paymentMethod === 'cash' ? 'cod' : 'prepay', // compatibility mapping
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
    rider_earning_kobo: riderEarningKobo,
    status: row.status || 'created',
    assigned_rider_id: row.assigned_rider_id || null,
    confirmed_by_rider_at: row.confirmed_by_rider_at || null,
    distance_meters: row.distance_meters != null ? Number(row.distance_meters) : null,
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
  };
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
 * Fetches trip history with outcome states via RPC 'rider_order_history'.
 * Outcomes: 'completed' | 'declined' | 'ignored'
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
 *   outcome: 'completed'|'declined'|'ignored',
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
        return {
          order_id: row.order_id,
          reference: row.reference || formatOrderRef(row.order_id),
          dropoff_label: row.dropoff_label || 'Delivery Destination',
          dropoff_zone: row.dropoff_zone || null,
          delivery_option: (row.delivery_option || 'INSTANT').toUpperCase(),
          price_kobo: Number(row.price_kobo) || 0,
          outcome,
          order_status: isCompleted ? 'delivered' : 'cancelled',
          status: isCompleted ? 'delivered' : 'cancelled',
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
    .select('*')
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

/**
 * Fetches the active delivery order assigned to a specific rider.
 * Statuses: 'picked_up', 'in_transit', or 'assigned' only once accepted
 * (accepted_by_rider_at set) — a bare offer is not an active job.
 *
 * @param {string} riderId - UUID of the rider
 * @returns {Promise<Object|null>}
 */
export async function fetchActiveOrderForRider(riderId) {
  if (!riderId) return null;

  // 1. Try server action first (bypasses RLS, gets complete order + client details)
  try {
    const serverRes = await callOrderServerAction({
      action: 'get_active_order',
      rider_id: riderId,
    });
    if (serverRes?.ok && serverRes.order) {
      const norm = normalizeOrder(serverRes.order);
      try {
        const SecureStore = await import('expo-secure-store');
        await SecureStore.setItemAsync(ACTIVE_ORDER_CACHE_KEY, JSON.stringify(compactOrderForCache(norm)));
      } catch (_) {}
      return norm;
    } else if (serverRes?.ok && serverRes.order === null) {
      // Confirmed by backend that no active delivery is in progress
      try {
        const SecureStore = await import('expo-secure-store');
        await SecureStore.deleteItemAsync(ACTIVE_ORDER_CACHE_KEY);
      } catch (_) {}
      return null;
    }
  } catch (_) {}

  // 2. Try to obtain active order from rider_available_orders()
  try {
    const { data, error } = await supabase.rpc('rider_available_orders');
    if (!error && Array.isArray(data)) {
      const active = data.find(
        (o) =>
          o.assigned_rider_id === riderId &&
          ['assigned', 'picked_up', 'in_transit'].includes(o.status) &&
          // 'assigned' covers both "offered, awaiting rider" and "accepted" —
          // only confirmed_by_rider_at tells them apart. An unconfirmed
          // offer is NOT an active job yet.
          (o.status !== 'assigned' || o.confirmed_by_rider_at)
      );
      if (active) {
        const norm = normalizeOrder(active);
        try {
          const SecureStore = await import('expo-secure-store');
          await SecureStore.setItemAsync(ACTIVE_ORDER_CACHE_KEY, JSON.stringify(compactOrderForCache(norm)));
        } catch (_) {}
        return norm;
      }
    }
  } catch (_) {}

  // 2. Direct query fallback
  try {
    const { data, error } = await supabase
      .from('orders')
      .select('*, service_nodes:pickup_node_id(id, name)')
      .eq('assigned_rider_id', riderId)
      .in('status', ['assigned', 'picked_up', 'in_transit'])
      // Exclude offers still awaiting the rider's explicit accept.
      .or('status.neq.assigned,confirmed_by_rider_at.not.is.null')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!error && data) {
      const norm = normalizeOrder(data);
      try {
        const SecureStore = await import('expo-secure-store');
        await SecureStore.setItemAsync(ACTIVE_ORDER_CACHE_KEY, JSON.stringify(compactOrderForCache(norm)));
      } catch (_) {}
      return norm;
    }
  } catch (netErr) {
    console.warn('[Orders] Network error checking active order, checking local cache:', netErr?.message);
  }

  // 3. Fallback to cached active order if network failed/timed out
  try {
    const SecureStore = await import('expo-secure-store');
    const cached = await SecureStore.getItemAsync(ACTIVE_ORDER_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (
        parsed &&
        ['assigned', 'picked_up', 'in_transit'].includes(parsed.status) &&
        (parsed.status !== 'assigned' || parsed.confirmed_by_rider_at)
      ) {
        return parsed;
      }
    }
  } catch (_) {}

  return null;
}

/**
 * Accepts an order via the portal RPC 'rider_accept_order(p_order_id)'.
 * Validates the rider is checked in, marks confirmed_by_rider_at = now(),
 * and releases other competing offers.
 *
 * @param {string} orderId
 * @param {string} [riderId] - Fallback rider ID if RPC is not available
 * @returns {Promise<Object>}
 */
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
    throw new Error(error.message || 'Could not accept order.');
  }

  const merged = {
    ...(existingOrder || {}),
    ...(data && typeof data === 'object' ? data : {}),
    id: orderId,
    status: 'assigned',
  };
  // The RPC response usually carries the real `confirmed_by_rider_at` it just
  // set — only fall back to an optimistic local stamp if it didn't come back.
  if (!merged.confirmed_by_rider_at) {
    merged.confirmed_by_rider_at = new Date().toISOString();
  }

  return normalizeOrder(merged);
}

/**
 * Rejects an assigned order via portal RPC 'rider_reject_order(p_order_id)'.
 * Records the rejection into order_rider_rejections, resets status to 'created',
 * clears assigned_rider_id, and triggers portal re-match without touching rider presence.
 *
 * @param {string} orderId
 * @returns {Promise<boolean>}
 */
export async function rejectOrder(orderId, reason = 'Declined delivery offer') {
  if (!orderId) throw new Error('Order ID is required.');

  // 1. Call portal RPC
  try {
    await supabase.rpc('rider_reject_order', {
      p_order_id: orderId,
    });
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

  let updatedRow = null;

  // 1. Call official database RPC rider_start_transit (0050)
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('rider_start_transit', {
      p_order_id: orderId,
    });
    if (!rpcErr && rpcData) {
      updatedRow = rpcData;
    }
  } catch (_) {}

  // 2. Try backend server action if RPC not yet returned
  if (!updatedRow) {
    const serverRes = await callOrderServerAction({
      action: 'start_trip',
      order_id: orderId,
    });

    if (serverRes?.ok && serverRes.order) {
      updatedRow = serverRes.order;
    }
  }

  // 2. Client-side fallback if server action was unavailable
  if (!updatedRow) {
    const { data, error } = await supabase
      .from('orders')
      .update({
        status: 'in_transit',
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId)
      .select()
      .maybeSingle();

    if (!error && data) {
      updatedRow = data;
    }
  }

  // If row still wasn't returned by select due to RLS, fetch or construct
  if (!updatedRow) {
    const { data: fetched } = await supabase
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .maybeSingle();
    updatedRow = fetched || { id: orderId, status: 'in_transit' };
  }

  const norm = normalizeOrder({ ...updatedRow, status: 'in_transit' });
  setActiveOrder(norm);

  try {
    const SecureStore = await import('expo-secure-store');
    await SecureStore.setItemAsync(ACTIVE_ORDER_CACHE_KEY, JSON.stringify(compactOrderForCache(norm)));
  } catch (_) {}

  return norm;
}

/**
 * Cancels an already accepted order if the customer is unreachable, wasting time,
 * or the package cannot be delivered. Releases the order back to the node queue.
 *
 * @param {string} orderId
 * @param {string} reason
 * @returns {Promise<boolean>}
 */
export async function cancelAcceptedOrder(orderId, reason = 'Cancelled by rider') {
  if (!orderId) throw new Error('Order ID is required.');

  const sess = await ensureRiderSession().catch(() => null);
  const riderId = sess?.riderId;

  // 1. Execute cancellation via backend server action (bypasses RLS, unassigns reliably)
  await callOrderServerAction({
    action: 'cancel_order',
    order_id: orderId,
    reason,
    rider_id: riderId,
  });

  // 2. Also run client RPC / direct update fallbacks
  try {
    await supabase.rpc('rider_reject_order', { p_order_id: orderId });
  } catch (_) {}

  try {
    await supabase
      .from('orders')
      .update({
        status: 'created',
        assigned_rider_id: null,
        confirmed_by_rider_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId);
  } catch (_) {}

  // 3. Record to local cancelled list for Trips history
  await recordDeclinedOrCancelledTrip({
    order_id: orderId,
    type: 'cancelled',
    reason,
  });

  // 4. Immediately clear active order in rider state and local cache
  setActiveOrder(null);
  try {
    const SecureStore = await import('expo-secure-store');
    await SecureStore.deleteItemAsync(ACTIVE_ORDER_CACHE_KEY);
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
      .select('*')
      .eq('id', orderId)
      .maybeSingle();
    updatedRow = fetchRow || { id: orderId, status: 'picked_up', package_pickup_photo_path: pickupPhotoPath };
  }

  const norm = normalizeOrder({ ...updatedRow, status: 'picked_up' });
  setActiveOrder(norm);

  try {
    const SecureStore = await import('expo-secure-store');
    await SecureStore.setItemAsync(ACTIVE_ORDER_CACHE_KEY, JSON.stringify(compactOrderForCache(norm)));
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

  if (!updatedRow) {
    const { data, error } = await supabase
      .from('orders')
      .update({
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId)
      .select()
      .maybeSingle();

    if (error) {
      console.warn(`[Orders] Direct update to ${nextStatus} error:`, error.message);
    }
    updatedRow = data || { id: orderId, status: nextStatus };
  }

  const norm = normalizeOrder({ ...updatedRow, status: nextStatus });

  if (nextStatus === 'delivered') {
    setActiveOrder(null);
    try {
      const SecureStore = await import('expo-secure-store');
      await SecureStore.deleteItemAsync(ACTIVE_ORDER_CACHE_KEY);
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

let activeTrackingChannel = null;
let activeTrackingOrderId = null;
let lastOrderDbPingTime = 0;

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
 * Broadcasts the rider's live coordinates to the portal and customer tracking screens
 * over the Supabase Realtime broadcast channel 'order-tracking-<orderId>', and persists
 * them to public.orders table via rider_delivery_location_ping RPC.
 *
 * @param {string} orderId
 * @param {{ latitude: number, longitude: number, heading?: number, speed?: number, timestamp?: number }} coords
 */
export async function broadcastOrderLocation(orderId, coords) {
  if (!orderId || !coords?.latitude || !coords?.longitude) return;

  // 1. Persist coordinates to database so portal and customer see fresh GPS ping timestamp
  const now = Date.now();
  if (now - lastOrderDbPingTime >= 3000) {
    lastOrderDbPingTime = now;
    pingOrderDeliveryLocation(orderId, coords.latitude, coords.longitude).catch(() => {});
  }

  // 2. Realtime broadcast for sub-second smooth marker tracking
  try {
    if (activeTrackingOrderId !== orderId || !activeTrackingChannel) {
      if (activeTrackingChannel) {
        supabase.removeChannel(activeTrackingChannel);
      }
      activeTrackingOrderId = orderId;
      activeTrackingChannel = supabase.channel(`order-tracking-${orderId}`);
      activeTrackingChannel.subscribe();
    }

    await activeTrackingChannel.send({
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
}

/**
 * Cleanly unmounts and removes the live tracking channel for an order.
 */
export function stopOrderTracking() {
  if (activeTrackingChannel) {
    supabase.removeChannel(activeTrackingChannel);
    activeTrackingChannel = null;
    activeTrackingOrderId = null;
  }
}
