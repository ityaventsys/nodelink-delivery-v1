// Shared order display formatting — used by track-order.js and
// order-history.js, both of which list the customer's own orders and need
// the same "human label + date" treatment for a row.

// Fallback only — `reference` (NL-XXXXXXXXXX) is not-null on the live
// schema, but a row read before portal migration 0035's backfill (or a
// schema hiccup) shouldn't render blank. First UUID group, upper-cased:
// "37D91B16" out of "37d91b16-8f52-…".
function maskOrderId(id) {
  const str = String(id ?? '');
  return `Order ${(str.split('-')[0] || str.slice(0, 8)).toUpperCase()}`;
}

// The first one or two comma-separated parts of the dropoff address —
// "92 Bimbo Akintola, Utako" out of the full geocoded string — so the row
// stays one line and the recognisable bit is what shows.
function maskDropoff(label) {
  if (!label) return null;
  const parts = String(label)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.slice(0, 2).join(', ') || null;
}

// Just the id part of orderLabel() — "NL-0000123456" — for places that show
// the order number on its own (order details card) rather than alongside
// the dropoff address (picker rows, banners).
export function orderNumber(order) {
  return order.reference || maskOrderId(order.id);
}

export function orderLabel(order) {
  const id = orderNumber(order);
  const where = maskDropoff(order.dropoff_label);
  return where ? `${id} · ${where}` : id;
}

// "9 Sep 2026" — the day the order was placed.
export function formatCreated(iso) {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return null;
  }
}

// "22 Sep 2026, 10:42 AM" — date + time together, for the order details
// card's "Generated <when>" stamp on a shared snapshot.
export function formatDateTime(date) {
  if (!date) return null;
  try {
    return new Date(date).toLocaleString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return null;
  }
}

// "5m ago" / "3h ago" / "2d ago" — relative time since a timestamp, for the
// order picker rows and the selected-order banner. Falls back to the
// absolute date (formatCreated) past a week, same as most feeds.
export function formatTimeAgo(iso) {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return null;
  const diffMins = Math.floor((Date.now() - then) / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHrs = Math.floor(diffMins / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return formatCreated(iso);
}
