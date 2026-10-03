import * as SecureStore from 'expo-secure-store';
import { RIDER_POLICY_VERSION } from '../constants/policy';

// Which policy version each rider on this device has agreed to, kept apart
// from the session blob so signing out (session.clear()) doesn't forget it
// and the policy screen only comes back when RIDER_POLICY_VERSION changes.
//
// This is device-local: an uninstall wipes it. The portal has no working
// server-side record yet — riders.policy_agreed_version doesn't exist, and
// riders RLS (id = auth.uid()) never matches a rider session anyway. See
// supabase/PORTAL_REQUEST_rider_policy_acceptance.md.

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

export async function recordPolicyAcceptance(riderId, acceptedAt = new Date().toISOString()) {
  if (!riderId) return;
  const all = await readAll();
  all[riderId] = { version: RIDER_POLICY_VERSION, acceptedAt };
  await SecureStore.setItemAsync(KEY, JSON.stringify(all));
}
