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
