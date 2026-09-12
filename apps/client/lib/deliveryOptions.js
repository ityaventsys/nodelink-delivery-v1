// Delivery options — see supabase/docs (portal) "Client app — delivery
// options, Scheduled/RBT pricing, dropoff zones" (2026-09-12). Only INSTANT
// and SCHEDULED are priced today; SAME_DAY/STANDARD exist as a column value
// but create_order() rejects them server-side, so they're shown disabled
// here until the portal prices them.
export const DELIVERY_OPTIONS = [
  { value: 'INSTANT', label: 'Instant', hint: 'Fastest — matched now', enabled: true },
  { value: 'SCHEDULED', label: 'Scheduled', hint: 'Promised arrival window', enabled: true },
  { value: 'SAME_DAY', label: 'Same-day', hint: 'Coming soon', enabled: false },
  { value: 'STANDARD', label: 'Standard', hint: 'Coming soon', enabled: false },
];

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
