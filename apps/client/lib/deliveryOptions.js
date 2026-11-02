// Delivery options — see supabase/docs (portal):
// - "Client app — delivery options, Scheduled/RBT pricing, dropoff zones" (2026-09-12)
// - "Client app — Same-day/Standard pricing, cargo weight on every option" (2026-09-13)
// Migration 0046 is drafted, not yet confirmed applied — check with the
// portal before relying on this against production.
//
// STANDARD is NodeSend-only (portal 0157): create_order refuses it on a
// Bike, and quote_delivery_options() always returns required_vehicle_type
// 'NODESEND' for it. So it has no fleet choice in this app — Dropoff forces
// NODESEND while it's selected. Inside a state it's priced by
// quote_standard_price() and booked with create_order like the others, and
// the server marks it unavailable (with its own `reason`) while no NodeSend
// driver is active. A drop-off in another state (`interstate` on its
// quote_delivery_options() row, portal 0158) can't go through create_order.
//
// `hint` is the timing promise, `detail` is the weight/vehicle constraint —
// shown as two separate lines on the bottom sheet (components/DeliveryOptionSheet.js)
// so both are stated explicitly on every row, not just implied. The hour/day
// ranges are ballpark expectation-setting text for the picker, shown before
// any specific trip is quoted — Scheduled's *actual* promise for a given
// trip is still the real computed `rbt_mins`/`latest_arrival_at` shown later
// on Dropoff/Confirm (formatRbtDuration()/formatLagosClockTime()), which can
// fall outside this range; this text is not a hard SLA.
export const DELIVERY_OPTIONS = [
  {
    value: 'INSTANT',
    label: 'Instant',
    hint: 'Arrives in minutes',
    detail: 'Up to 25kg',
    enabled: true,
  },
  {
    value: 'SCHEDULED',
    label: 'Scheduled',
    hint: 'Promised arrival in 2–6 hours',
    detail: 'Up to 25kg',
    enabled: true,
  },
  {
    value: 'SAME_DAY',
    label: 'Same-day',
    hint: 'Arrives in 3–9 hours',
    detail: 'Up to 25kg',
    enabled: true,
  },
  {
    value: 'STANDARD',
    label: 'Standard',
    hint: 'Arrives in 1–2 days',
    detail: 'By van / truck — any weight',
    enabled: true,
  },
];

// "Chargeable weight over 25kg is not eligible for automated retail
// pricing" (all four options, per the 2026-09-13 doc §4) — the backend cap
// is genuinely ">25kg" (25.0kg exactly still prices fine per its worked
// fixtures), and chargeable weight can only ever be pushed *up* from actual
// entered weight (never down — it's max(actual, volumetric), and this app
// doesn't collect dimensions), so gating client-side on the entered weight
// alone, with a strict `>` comparison, is a complete, accurate proxy for the
// real backend cap. (An earlier version of this comparison used `>= 25` as a
// deliberate simplification — reversed 2026-09-17 once it was flagged that
// it blocked a customer typing exactly 25kg from pricing the backend would
// have given them fine.)
export const CARGO_WEIGHT_THRESHOLD_KG = 25;

/**
 * Static promise text for Same-day and Standard — neither quote returns an
 * ETA field (no per-order timestamp like Scheduled's latest_arrival_at).
 * @param {string} deliveryOption
 * @returns {string|null}
 */
export function promiseTextFor(deliveryOption) {
  if (deliveryOption === 'SAME_DAY') return 'Arrives today';
  if (deliveryOption === 'STANDARD') return 'Arrives in 1–2 days, by van / truck';
  return null;
}

/**
 * "2 hrs 36 mins" / "45 mins" — for quote_scheduled_price()'s rbt_mins.
 * @param {number} totalMins
 */
export function formatRbtDuration(totalMins) {
  if (!Number.isFinite(totalMins)) return '—';
  const mins = Math.round(totalMins);
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hrs <= 0) return `${rem} min${rem === 1 ? '' : 's'}`;
  if (rem === 0) return `${hrs} hr${hrs === 1 ? '' : 's'}`;
  return `${hrs} hr${hrs === 1 ? '' : 's'} ${rem} min${rem === 1 ? '' : 's'}`;
}

/**
 * Clock time for quote_scheduled_price()'s latest_arrival_at, always shown
 * in Africa/Lagos regardless of device timezone (per the portal spec).
 * @param {string} isoString
 */
export function formatLagosClockTime(isoString) {
  if (!isoString) return '—';
  try {
    return new Date(isoString).toLocaleTimeString('en-NG', {
      timeZone: 'Africa/Lagos',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}
