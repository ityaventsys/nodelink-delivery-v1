// NodeLink policy (2026-09-14, not yet backed by any portal RPC/column —
// see supabase/PORTAL_REQUEST_declared_value_and_git_cover.md): customers
// must declare the value of any package worth more than ₦50,000. Packages
// over ₦100,000 will eventually qualify for optional Goods-in-Transit (GIT)
// cover at checkout (target 1%–1.5% of declared value) — not built yet,
// dropoff.js shows an explanatory modal instead of a real checkout option.

export const DECLARED_VALUE_THRESHOLD_NAIRA = 50_000;
export const GIT_COVER_THRESHOLD_NAIRA = 100_000;

// Without GIT cover, liability for loss/damage is capped at whichever is
// HIGHER — a flat floor, or a multiple of the delivery fee (so a cheap
// delivery of an expensive item still gets a meaningful cap, not just the
// flat floor). Confirmed verbally 2026-09-14 — NodeLink_Customer_Risk_Policy.pdf
// v1.0 §5 states a plain 1× ("...₦20,000 or the delivery fee paid for
// that order, whichever is higher") instead, but per product decision
// that mismatch is disregarded in favor of this prior, already-implemented
// figure — the PDF isn't authoritative over decisions already made
// directly with product. See DEVELOPMENT.md for the full reconciliation.
export const LIABILITY_CAP_FLOOR_NAIRA = 20_000;
export const LIABILITY_CAP_FEE_MULTIPLIER = 5;

/**
 * "₦75,000" — plain naira amount (not kobo, unlike this app's usual
 * `naira(kobo)` helpers — the customer types a naira figure directly here).
 * @param {number} amount
 */
export function formatNaira(amount) {
  if (!Number.isFinite(amount)) return '₦0';
  return '₦' + Math.round(amount).toLocaleString('en-NG');
}

/**
 * max(LIABILITY_CAP_FLOOR_NAIRA, deliveryFeeNaira * LIABILITY_CAP_FEE_MULTIPLIER),
 * or null if the delivery fee isn't known yet (quote not computed) — callers
 * should fall back to describing the formula in words rather than a number.
 * @param {number|null} deliveryFeeNaira
 * @returns {number|null}
 */
export function liabilityCapNaira(deliveryFeeNaira) {
  if (!Number.isFinite(deliveryFeeNaira)) return null;
  return Math.max(LIABILITY_CAP_FLOOR_NAIRA, deliveryFeeNaira * LIABILITY_CAP_FEE_MULTIPLIER);
}
