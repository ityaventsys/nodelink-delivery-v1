// Who is checked in at a service node, for the pickup screen pill and the
// node list badges. nearby_service_node / search_service_nodes return
// rider_count (everyone checked in: bikes and NodeSend together) plus
// bike_count and nodesend_count (portal 0180). If the split is ever missing
// the text falls back to the total as "couriers".

const cap = (n) => (n >= 10 ? '10+' : String(n));
const num = (v) => (v == null || Number.isNaN(Number(v)) ? null : Math.max(0, Number(v)));

/** @returns {{ total: number|null, bikes: number|null, nodesend: number|null }} */
export function courierCounts(node) {
  if (!node) return { total: null, bikes: null, nodesend: null };
  const bikes = num(node.bike_count);
  const nodesend = num(node.nodesend_count);
  const split = bikes != null && nodesend != null;
  const total = split ? bikes + nodesend : num(node.rider_count);
  return { total, bikes: split ? bikes : null, nodesend: split ? nodesend : null };
}

function splitText({ bikes, nodesend }) {
  const parts = [];
  if (bikes > 0) parts.push(`${cap(bikes)} bike${bikes === 1 ? '' : 's'}`);
  if (nodesend > 0) parts.push(`${cap(nodesend)} NodeSend`);
  return parts.join(' · ');
}

/** Pickup screen pill: "2 bikes · 1 NodeSend waiting for packages". */
export function courierPillLabel(node) {
  const c = courierCounts(node);
  if (c.total == null) return null;
  if (c.total <= 0) return 'No couriers at this node right now';
  if (c.bikes != null) return `${splitText(c)} waiting for packages`;
  return `${cap(c.total)} courier${c.total === 1 ? '' : 's'} waiting for packages`;
}

/** Short badge for the node list: "2 bikes · 1 NodeSend" / "3 couriers on duty". */
export function courierBadgeLabel(node) {
  const c = courierCounts(node);
  if (c.total == null) return null;
  if (c.total <= 0) return 'No couriers on duty';
  if (c.bikes != null) return `${splitText(c)} on duty`;
  return `${cap(c.total)} courier${c.total === 1 ? '' : 's'} on duty`;
}

/** Ionicons name: a bike or a car when only one kind is there, else a group. */
export function courierIcon(node) {
  const c = courierCounts(node);
  if (c.bikes != null) {
    if (c.bikes > 0 && c.nodesend === 0) return 'bicycle';
    if (c.nodesend > 0 && c.bikes === 0) return 'car';
  }
  return 'people';
}
