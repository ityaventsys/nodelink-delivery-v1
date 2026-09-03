// SIMPLE V1 RATE TABLE — client-side estimate only, not portal-driven.
// Interstate isn't a different fulfillment model here (a NodeLink rider
// does the whole trip either way, per product decision), so this is one
// distance-based curve, not separate intra/inter-state tariffs. Tiered so
// a 400km trip doesn't scale linearly off a per-km rate meant for city
// trips. Replace with a real quote_price()-style RPC once the portal
// owns rates (see DEVELOPMENT.md) — this exists so Dropoff/Confirm have
// a real number to show instead of a flat stub, nothing more.

const BASE_FARE_KOBO = 100000; // ₦1,000 — covers the first BASE_INCLUDED_KM
const BASE_INCLUDED_KM = 5;

// Marginal tiers, evaluated in order — each tier's rate applies only to
// the km within that band, like a tax bracket.
const TIERS = [
  { uptoKm: 20, perKmKobo: 15000 }, // ₦150/km, km 5-20
  { uptoKm: 100, perKmKobo: 10000 }, // ₦100/km, km 20-100
  { uptoKm: Infinity, perKmKobo: 6000 }, // ₦60/km, beyond 100km
];

/**
 * @param {number} distanceKm
 * @returns {number} price in kobo
 */
export function estimatePriceKobo(distanceKm) {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return BASE_FARE_KOBO;

  let remaining = Math.max(0, distanceKm - BASE_INCLUDED_KM);
  let lastBoundary = BASE_INCLUDED_KM;
  let total = BASE_FARE_KOBO;

  for (const tier of TIERS) {
    if (remaining <= 0) break;
    const bandKm = Math.min(remaining, tier.uptoKm - lastBoundary);
    total += bandKm * tier.perKmKobo;
    remaining -= bandKm;
    lastBoundary = tier.uptoKm;
  }

  return Math.round(total);
}
