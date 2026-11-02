import { supabase } from './supabaseClient';
import { ensureRiderSession } from './authSession';

// Rider rewards (portal 0160, PORTAL_NOTE_release_b.md §2).
//
// Invite: a rider's code is their registered phone number, for inviting
// RIDERS through portal.nodelink.ng/apply (it does nothing in the customer
// app). The inviter earns `reward_kobo` as commission credit once the new
// rider is approved and makes `deliveries_needed` deliveries within
// `window_days` of approval.

async function rpcRows(name, params) {
  await ensureRiderSession().catch(() => {});
  const { data, error } = await supabase.rpc(name, params);
  if (error) {
    console.warn(`[rewards] ${name} failed:`, error.message);
    return null;
  }
  return Array.isArray(data) ? data : data ? [data] : [];
}

/** rider_my_referral(): code, share_link, reward_kobo, deliveries_needed, window_days, enabled, invited, rewarded, earned_kobo. */
export async function fetchRiderReferral() {
  const rows = await rpcRows('rider_my_referral');
  return rows?.[0] ?? null;
}

/** rider_my_referrals(): first_name, status, deliveries, deliveries_needed, deadline, reward_kobo, invited_at, rewarded_at. */
export async function fetchRiderReferrals() {
  return (await rpcRows('rider_my_referrals')) ?? [];
}

/** Share-sheet text, as the portal suggests. */
export function riderInviteMessage(referral) {
  if (!referral?.code) return '';
  const link = referral.share_link || `https://portal.nodelink.ng/apply?ref=${referral.code}`;
  return `Join NodeLink as a rider: ${link} (or enter my number ${referral.code} when you apply)`;
}

// Target bonus (portal 0160): "50 rides this week → ₦20,000", paid as
// commission credit within 10 minutes of reaching it, once per period. A ride
// is an order delivered in the period (by when it was marked delivered);
// cancelled, failed and returned trips don't count. Weekly periods run
// Monday 00:00 to Monday 00:00 Lagos time, so `period_end` is exclusive.

/** rider_my_targets(): the targets running now that apply to this rider. */
export async function fetchRiderTargets() {
  return (await rpcRows('rider_my_targets')) ?? [];
}

/** rider_target_history(): bonuses paid, newest first. */
export async function fetchRiderTargetHistory(limit = 20) {
  return (await rpcRows('rider_target_history', { p_limit: limit })) ?? [];
}

/** Last day a period counts, for "ends Sun 2 Nov": the exclusive end minus a moment. */
export function targetLastDay(periodEnd) {
  const end = Date.parse(periodEnd);
  return Number.isFinite(end) ? new Date(end - 1).toISOString() : null;
}

// Badges (portal 0160): one level each, from the last `window_days` days,
// refreshed every 10 minutes and lost automatically when the numbers drop.
// rider_my_badges() always returns both rows. `value` is the on-time % (0–100)
// or the average stars; 0 when there's no data yet.
export const BADGES = {
  early_delivery: { name: 'Early delivery', icon: 'flash', color: '#059669' },
  customer_relationship: { name: 'Customer relationship', icon: 'star', color: '#D97706' },
};

// The portal's wording — don't promise more than the server does.
export const BADGE_PRIORITY_TEXT =
  'Badges can put you first when you and another rider are the same distance from a pickup.';

/** rider_my_badges(): badge, earned, earned_at, value, sample, needed_value, needed_sample, window_days. */
export async function fetchRiderBadges() {
  return (await rpcRows('rider_my_badges')) ?? [];
}

/** "92% on time over 24 deliveries (need 90% over 20)" / "4.8 stars over 17 ratings (need 4.7 over 15)". */
export function badgeProgressText(b) {
  const value = Number(b.value) || 0;
  const needed = Number(b.needed_value) || 0;
  if (b.badge === 'early_delivery') {
    return `${Math.round(value)}% on time over ${b.sample} deliveries (need ${Math.round(needed)}% over ${b.needed_sample})`;
  }
  return `${value.toFixed(1)} stars over ${b.sample} ratings (need ${needed.toFixed(1)} over ${b.needed_sample})`;
}
