// Delivery options — see supabase/docs (portal):
// - "Client app — delivery options, Scheduled/RBT pricing, dropoff zones" (2026-09-12)
// - "Client app — Same-day/Standard pricing, cargo weight on every option" (2026-09-13)
// Migration 0046 is drafted, not yet confirmed applied — check with the
// portal before relying on this against production.
//
// STANDARD is priced per the second doc (flat ₦6,000 base + cargo), but by
// product decision (2026-09-13) it's treated as a cargo/large-vehicle trip
// in this app regardless of weight — Instant/Scheduled/Same-day are the
// three 2-wheeler-eligible options, Standard implies a vehicle bigger than
// a bike. So it's still selectable here (the customer needs to be able to
// say "I need that"), but selecting it always routes straight to the (stub)
// /cargo screen instead of Dropoff's automated quote — see pickup.js and
// dropoff.js. quote_standard_price() is unused for now as a result; wire it
// back in if/when Standard gets a real priced flow instead of the stub.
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
    hint: 'Fastest — matched now',
    detail: 'Up to 25kg',
    enabled: true,
  },
  {
    value: 'SCHEDULED',
    label: 'Scheduled',
    hint: 'Promised arrival in 3–6 hours',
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
    detail: 'Any weight — needs a larger vehicle, cargo quote',
    enabled: true,
  },
];

// "Chargeable weight over 25kg is not eligible for automated retail
// pricing" (all four options, per the 2026-09-13 doc §4) — the backend cap
// is technically ">25kg" (25.0 exactly still prices fine per its worked
// fixtures), but chargeable weight can only ever be pushed *up* from actual
// entered weight (never down — it's max(actual, volumetric), and this app
// doesn't collect dimensions), so gating client-side on the entered weight
// alone is a complete, accurate proxy. Deliberately >= 25, not > 25 — a
// round, predictable line for the customer, at the cost of technically
// sending a 25.0kg package to the (stub) cargo flow when the backend would
// have priced it fine; an acceptable simplification per product decision.
export const CARGO_WEIGHT_THRESHOLD_KG = 25;

/**
 * A router.push() target if picking `option` should bypass Dropoff's
 * automated quote entirely and go straight to the cargo stub — currently
 * just STANDARD (see DELIVERY_OPTIONS' comment). `reason` lets cargo.js
 * show why the customer landed there, distinct from the weight-based
 * redirect (`reason: 'weight'`, set directly in dropoff.js).
 * @param {string} option
 * @returns {{pathname: string, params: {reason: string}}|null}
 */
export function cargoRedirectFor(option) {
  if (option === 'STANDARD') {
    return { pathname: '/(main)/cargo', params: { reason: 'standard' } };
  }
  return null;
}

/**
 * Static promise text for Same-day — doesn't return an ETA field (no
 * per-order timestamp like Scheduled's latest_arrival_at). Standard has no
 * entry here: it never reaches an automated quote in this app (see
 * DELIVERY_OPTIONS' comment above), so it has no promise text to show yet.
 * @param {string} deliveryOption
 * @returns {string|null}
 */
export function promiseTextFor(deliveryOption) {
  if (deliveryOption === 'SAME_DAY') return 'Arrives today';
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
