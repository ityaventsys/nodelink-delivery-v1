// Where a held job sends the rider next: the customer's exact pickup pin
// while `assigned`, the dropoff after that. Shared by the job screen, Home and
// the arrival watcher so all three agree on the point.
//
// A return (portal 0094) turns the rider round: while `return_status` is
// `in_progress` the target is the sender's pickup pin again; once the sender
// has `rejected` the package it goes to the pickup node's agent instead.
//
// A job never silently falls back to the *other* end — routing a rider to the
// dropoff before they have the parcel is worse than no route. If the pickup
// pin is missing we use the pickup node's centre and flag it (`approximate`)
// so the UI can say so.

function num(...values) {
  for (const v of values) {
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function pointOf(order, prefix) {
  const nested = order?.[prefix];
  const lat = num(order?.[`${prefix}_lat`], order?.[`${prefix}_latitude`], nested?.lat, nested?.latitude);
  const lng = num(order?.[`${prefix}_lng`], order?.[`${prefix}_lon`], order?.[`${prefix}_longitude`], nested?.lng, nested?.lon, nested?.longitude);
  return lat !== null && lng !== null ? { latitude: lat, longitude: lng } : null;
}

/**
 * @param {object} order
 * @param {Array<{id, lat, lng, name}>} [nodes] active service nodes, for the pickup-node fallback
 * @returns {{ stage: 'pickup'|'dropoff'|'return', latitude: number, longitude: number, approximate: boolean, nodeName?: string } | { stage: 'pickup'|'dropoff'|'return', missing: true } | null}
 */
export function getJobTarget(order, nodes = []) {
  if (!order?.status) return null;
  if (order.return_status === 'in_progress' || order.return_status === 'rejected') {
    const node = (nodes || []).find((n) => n.id === order.pickup_node_id);
    const nodePoint =
      node && node.lat != null && node.lng != null
        ? { latitude: node.lat, longitude: node.lng, nodeName: node.name }
        : null;
    const pin = pointOf(order, 'pickup');
    if (order.return_status === 'rejected' && nodePoint) {
      return { stage: 'return', ...nodePoint, approximate: false, toNode: true };
    }
    if (pin) return { stage: 'return', ...pin, approximate: false };
    if (nodePoint) return { stage: 'return', ...nodePoint, approximate: true };
    return { stage: 'return', missing: true };
  }
  if (order.status === 'assigned') {
    const pin = pointOf(order, 'pickup');
    if (pin) return { stage: 'pickup', ...pin, approximate: false };
    const node = (nodes || []).find((n) => n.id === order.pickup_node_id);
    if (node && node.lat != null && node.lng != null) {
      return { stage: 'pickup', latitude: node.lat, longitude: node.lng, approximate: true, nodeName: node.name };
    }
    return { stage: 'pickup', missing: true };
  }
  if (order.status === 'picked_up' || order.status === 'in_transit') {
    const pin = pointOf(order, 'dropoff');
    return pin ? { stage: 'dropoff', ...pin, approximate: false } : { stage: 'dropoff', missing: true };
  }
  return null;
}

/** The target as a plain map point, or null when there isn't a usable one. */
export function targetPoint(target) {
  return target && !target.missing ? { latitude: target.latitude, longitude: target.longitude } : null;
}
