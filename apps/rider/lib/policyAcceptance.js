import * as SecureStore from 'expo-secure-store';
import { RIDER_POLICY_VERSION } from '../constants/policy';
import { supabase } from './supabaseClient';
import { ensureRiderSession } from './authSession';

// Which policy version each rider on this device has agreed to, kept apart
// from the session blob so signing out (session.clear()) doesn't forget it
// and the policy screen only comes back when RIDER_POLICY_VERSION changes.
//
// The portal keeps the durable record (migration 0101: rider_accept_policy /
// rider_policy_status, both resolving the rider from the session), so a
// reinstall doesn't ask again. This device copy is the fast path and what
// lets a rider accept while offline; `synced` marks whether the portal has it.

const KEY = 'nodelink_rider_policy_acceptance_v1';

async function readAll() {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** True when this rider has agreed to the current policy version. */
export async function hasAcceptedCurrentPolicy(riderId) {
  if (!riderId) return false;
  const all = await readAll();
  return all[riderId]?.version === RIDER_POLICY_VERSION;
}

export async function recordPolicyAcceptance(riderId, acceptedAt = new Date().toISOString(), synced = false) {
  if (!riderId) return;
  const all = await readAll();
  all[riderId] = { version: RIDER_POLICY_VERSION, acceptedAt, synced };
  await SecureStore.setItemAsync(KEY, JSON.stringify(all));
}

/**
 * Sends a device-recorded acceptance to the portal if it hasn't got it yet.
 * Safe to call on every launch: it does nothing once synced, and a failure
 * just leaves it for the next call.
 */
export async function syncPolicyAcceptance(riderId) {
  if (!riderId) return;
  try {
    const all = await readAll();
    const local = all[riderId];
    if (local?.version !== RIDER_POLICY_VERSION || local.synced) return;
    await ensureRiderSession();
    const { error } = await supabase.rpc('rider_accept_policy', { p_version: RIDER_POLICY_VERSION });
    if (error) return;
    await recordPolicyAcceptance(riderId, local.acceptedAt, true);
  } catch (_) {}
}

/**
 * Asks the portal whether the signed-in rider already agreed to the current
 * version (on another device, or before a reinstall) and, if so, records it
 * here. Returns false on any failure — the rider is then shown the policy.
 */
export async function restorePolicyAcceptance(riderId) {
  if (!riderId) return false;
  try {
    const { data, error } = await supabase.rpc('rider_policy_status');
    if (error) return false;
    const row = Array.isArray(data) ? data[0] : data;
    if (row?.policy_agreed_version !== RIDER_POLICY_VERSION) return false;
    await recordPolicyAcceptance(riderId, row.policy_agreed_at || undefined, true);
    return true;
  } catch (_) {
    return false;
  }
}
