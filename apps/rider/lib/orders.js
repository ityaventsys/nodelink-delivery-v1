import { supabase } from './supabaseClient';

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
export function formatOrderRef(orderId) {
  if (!orderId) return 'NL-ORDER';
  const prefix = String(orderId).split('-')[0] || '';
  return `NL-${prefix.slice(0, 8).toUpperCase()}`;
}

export function normalizeOrder(row) {
  if (!row) return null;
  const orderId = row.order_id || row.id;
  const priceKobo = Number(row.price_kobo) || 0;
  const riderEarningKobo =
    row.rider_earning_kobo != null
      ? Number(row.rider_earning_kobo)
      : Math.round(priceKobo * 0.8);

  const shortRef =
    row.ref ||
    row.order_code ||
    formatOrderRef(orderId);

  return {
    id: orderId,
    ref: shortRef,
    customer_id: row.customer_id,
    pickup_node_id: row.pickup_node_id,
    pickup_label: row.pickup_label || 'Service Node Pickup',
    pickup_lat: Number(row.pickup_lat),
    pickup_lng: Number(row.pickup_lng),
    dropoff_label: row.dropoff_label || 'Delivery Destination',
    dropoff_lat: Number(row.dropoff_lat),
    dropoff_lng: Number(row.dropoff_lng),
    receiver_phone: row.receiver_phone || '',
    price_kobo: priceKobo,
    rider_earning_kobo: riderEarningKobo,
    status: row.status || 'created',
    assigned_rider_id: row.assigned_rider_id || null,
    accepted_by_rider_at: row.accepted_by_rider_at || null,
    distance_meters: row.distance_meters != null ? Number(row.distance_meters) : null,
    package_weight_kg:
      row.package_weight_kg != null ? Number(row.package_weight_kg) : null,
    package_type: (row.package_type || 'dry').toLowerCase(), // 'wet' | 'dry'
    package_description: row.package_description || null,
    package_photo_url: row.package_photo_url || null,
    payment_status: row.payment_status || 'unpaid',
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.updated_at || new Date().toISOString(),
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

/**
 * Fetches the active delivery order assigned to a specific rider.
 * Statuses: 'assigned', 'picked_up', 'in_transit'
 *
 * @param {string} riderId - UUID of the rider
 * @returns {Promise<Object|null>}
 */
export async function fetchActiveOrderForRider(riderId) {
  if (!riderId) return null;

  // 1. Try to obtain active order from rider_available_orders()
  try {
    const { data, error } = await supabase.rpc('rider_available_orders');
    if (!error && Array.isArray(data)) {
      const active = data.find(
        (o) =>
          o.assigned_rider_id === riderId &&
          ['assigned', 'picked_up', 'in_transit'].includes(o.status)
      );
      if (active) return normalizeOrder(active);
    }
  } catch (_) {}

  // 2. Direct query fallback
  const { data, error } = await supabase
    .from('orders')
    .select('*')
    .eq('assigned_rider_id', riderId)
    .in('status', ['assigned', 'picked_up', 'in_transit'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    const msg = (error.message || '').toLowerCase();
    if (msg.includes('permission denied for table riders') || error.code === '42501') {
      return null;
    }
    console.warn('Error checking active order:', error.message);
    return null;
  }

  return data ? normalizeOrder(data) : null;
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
export async function acceptOrder(orderId, riderId) {
  if (!orderId) throw new Error('Order ID is required.');

  // 1. Call new portal RPC
  try {
    const { data, error } = await supabase.rpc('rider_accept_order', {
      p_order_id: orderId,
    });
    if (!error) {
      return data ? normalizeOrder(data) : { id: orderId, status: 'assigned', accepted_by_rider_at: new Date().toISOString() };
    }
    // If error indicates a business rule rejection, propagate it
    if (error.code !== '42883') {
      throw new Error(error.message || 'Could not accept order.');
    }
  } catch (err) {
    if (err?.message && !err.message.includes('42883')) {
      throw err;
    }
  }

  // 2. Fallback to legacy claim
  if (riderId) {
    return claimOrder(orderId, riderId);
  }
  throw new Error('Could not accept order.');
}

export const claimOrder = async (orderId, riderId) => {
  if (!orderId) throw new Error('Order ID is required.');
  if (!riderId) throw new Error('Rider ID is missing. Please sign in again.');

  const { data, error } = await supabase
    .from('orders')
    .update({
      assigned_rider_id: riderId,
      status: 'assigned',
      accepted_by_rider_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId)
    .eq('status', 'created')
    .is('assigned_rider_id', null)
    .select()
    .single();

  if (error) {
    throw new Error(
      error.message?.includes('0 rows') || error.code === 'PGRST116'
        ? 'This order has already been claimed by another rider.'
        : error.message || 'Could not claim this order.'
    );
  }

  return normalizeOrder(data);
};

/**
 * Rejects an assigned order via portal RPC 'rider_reject_order(p_order_id)'.
 * Records the rejection into order_rider_rejections, resets status to 'created',
 * clears assigned_rider_id, and triggers portal re-match without touching rider presence.
 *
 * @param {string} orderId
 * @returns {Promise<boolean>}
 */
export async function rejectOrder(orderId) {
  if (!orderId) throw new Error('Order ID is required.');

  // 1. Call new portal RPC
  try {
    const { error } = await supabase.rpc('rider_reject_order', {
      p_order_id: orderId,
    });
    if (!error) {
      return true;
    }
    if (error.code !== '42883') {
      throw new Error(error.message || 'Could not decline this order.');
    }
  } catch (err) {
    if (err?.message && !err.message.includes('42883')) {
      throw err;
    }
  }

  // 2. Fallback to legacy table update
  const { error } = await supabase
    .from('orders')
    .update({
      assigned_rider_id: null,
      status: 'created',
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId);

  if (error) {
    throw new Error(error.message || 'Could not decline this order.');
  }

  return true;
}

/**
 * Confirms pickup via portal RPC 'rider_mark_picked_up(p_order_id)'.
 * Sets orders.status = 'picked_up' and checks rider out of node presence
 * (status = 'dispatched', order_id = p_order_id, checked_out_at = now()).
 *
 * @param {string} orderId
 * @returns {Promise<Object>}
 */
export async function markPickedUp(orderId) {
  if (!orderId) throw new Error('Order ID is required.');

  // 1. Call new portal RPC
  try {
    const { data, error } = await supabase.rpc('rider_mark_picked_up', {
      p_order_id: orderId,
    });
    if (!error) {
      return data ? normalizeOrder(data) : { id: orderId, status: 'picked_up' };
    }
    if (error.code !== '42883') {
      throw new Error(error.message || 'Could not mark order as picked up.');
    }
  } catch (err) {
    if (err?.message && !err.message.includes('42883')) {
      throw err;
    }
  }

  // 2. Fallback to legacy direct update
  return updateOrderStatus(orderId, 'picked_up');
}

/**
 * Updates an active order status ('picked_up', 'in_transit', 'delivered').
 * Note: Database trigger automatically calculates earnings and writes ledger on 'delivered'.
 *
 * @param {string} orderId
 * @param {'picked_up'|'in_transit'|'delivered'} nextStatus
 * @returns {Promise<Object>}
 */
export async function updateOrderStatus(orderId, nextStatus) {
  if (!orderId) throw new Error('Order ID is required.');

  if (nextStatus === 'picked_up') {
    return markPickedUp(orderId);
  }

  const { data, error } = await supabase
    .from('orders')
    .update({
      status: nextStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId)
    .select()
    .single();

  if (error) {
    throw new Error(error.message || `Could not update order status to ${nextStatus}.`);
  }

  return normalizeOrder(data);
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

/**
 * Broadcasts the rider's live coordinates to the portal and customer tracking screens
 * over the Supabase Realtime broadcast channel 'order-tracking-<orderId>'.
 *
 * @param {string} orderId
 * @param {{ latitude: number, longitude: number, heading?: number, speed?: number, timestamp?: number }} coords
 */
export async function broadcastOrderLocation(orderId, coords) {
  if (!orderId || !coords?.latitude || !coords?.longitude) return;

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
