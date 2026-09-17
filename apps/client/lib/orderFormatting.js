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

export function orderLabel(order) {
  const id = order.reference || maskOrderId(order.id);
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
