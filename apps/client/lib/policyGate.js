import * as SecureStore from 'expo-secure-store';
import { supabase } from './supabaseClient';

// Bump this whenever NodeLink_Customer_Risk_Policy.pdf changes — re-prompts
// every customer, even ones who already accepted an earlier version.
// Matches the PDF's own version header.
// 1.1 (2026-09-19): delivery OTP corrected from "4-digit" to "6-digit" (§ receiver
// OTP wording) to match the implemented 6-digit code — bumped so every customer,
// including ones who accepted 1.0, is re-prompted with the corrected text.
export const POLICY_VERSION = '1.1';

// Same storage mechanism supabaseClient.js already uses for the session
// (expo-secure-store) — no new dependency, and it's the fast, always-
// available check (works even before a clients row exists at all, which a
// fresh signup won't have until their first order — see create_order()).
const STORE_KEY = 'nodelink-policy-accepted-version';

/**
 * True if POLICY_VERSION has been accepted — checked locally first (fast,
 * survives no clients row existing yet), falling back to the clients row
 * (in case it was accepted from a different device/reinstall) and
 * backfilling local storage if so.
 */
export async function hasAcceptedPolicy() {
  try {
    const local = await SecureStore.getItemAsync(STORE_KEY);
    if (local === POLICY_VERSION) return true;
  } catch {
    // best-effort only — falls through to the server check
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;

  const { data: client } = await supabase
    .from('clients')
    .select('policy_version')
    .eq('id', user.id)
    .maybeSingle();

  if (client?.policy_version !== POLICY_VERSION) return false;

  try {
    await SecureStore.setItemAsync(STORE_KEY, POLICY_VERSION);
  } catch {
    // best-effort — already accepted per the server, just couldn't cache it
  }
  return true;
}

/**
 * Records acceptance — local storage first (the actual gate for
 * navigation, so this always "sticks" even with no network), then a
 * best-effort `clients` row update.
 *
 * Deliberately `.update()`, not `.upsert()`: `clients.phone` is NOT NULL
 * with no default (see 20260902100000_core_tables.sql), so inserting a
 * bare row here would fail for a customer whose first-ever order hasn't
 * happened yet — only create_order() has a real phone to create that row
 * with. An update against a missing row just affects zero rows, silently
 * — the policy_version/policy_accepted_at columns get backfilled the next
 * time hasAcceptedPolicy() runs after that row exists.
 */
export async function acceptPolicy() {
  try {
    await SecureStore.setItemAsync(STORE_KEY, POLICY_VERSION);
  } catch (e) {
    console.warn('[policyGate] could not persist local acceptance:', e?.message || e);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const { error } = await supabase
    .from('clients')
    .update({ policy_version: POLICY_VERSION, policy_accepted_at: new Date().toISOString() })
    .eq('id', user.id);
  if (error) {
    console.warn('[policyGate] clients row update failed (non-fatal):', error.message);
  }
}

/**
 * Drops the device's record of acceptance. Used when the account is deleted:
 * the same phone number can register again and that new account has to be
 * shown the policy.
 */
export async function forgetPolicyAcceptance() {
  try {
    await SecureStore.deleteItemAsync(STORE_KEY);
  } catch {
    // best-effort
  }
}

/**
 * Where an authenticated user should land next — the policy screen if
 * they haven't accepted POLICY_VERSION yet, else Home. Shared by
 * app/index.js (app reopen with an existing session) and
 * app/(auth)/verify-otp.js (fresh sign-in) so both paths agree.
 */
export async function resolvePostAuthRoute() {
  const accepted = await hasAcceptedPolicy();
  return accepted ? '/(main)' : '/(auth)/policy';
}
