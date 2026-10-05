import { supabase } from './supabaseClient';
import { forgetPolicyAcceptance } from './policyGate';

// Portal 0099 `customer_delete_account()`: immediate, cannot be undone. It is
// refused (error.hint) while something is still open on the account; the
// portal's message for each is written for the customer.
const REFUSAL_FALLBACKS = {
  active_order:
    'You have an order in progress. Cancel it or wait until it is finished, then delete your account.',
  refund_pending: 'A refund to you is still being processed. Try again once it has been paid.',
  claim_open: 'A claim on one of your returned orders is still being reviewed. Try again once it is decided.',
  payment_due: 'There is an unpaid charge on one of your returned orders. Pay it, then delete your account.',
  not_signed_in: 'Please sign in again, then delete your account.',
};

/**
 * Deletes the signed-in customer's account and ends the local session.
 *
 * @returns {Promise<{ ok: true } | { ok: false, refused: boolean, message: string }>}
 *   `refused` is true when the portal declined for a reason the customer can
 *   fix; false for a network or unexpected error.
 */
export async function deleteAccount() {
  // No unregisterPushToken() here: a refused deletion must leave pushes for
  // the order in progress working, and a successful one removes the account's
  // tokens on the portal side.
  const { error } = await supabase.rpc('customer_delete_account');
  if (error) {
    const refused = Boolean(REFUSAL_FALLBACKS[error.hint]);
    return {
      ok: false,
      refused,
      message: refused
        ? error.message || REFUSAL_FALLBACKS[error.hint]
        : 'Could not delete your account. Check your connection and try again.',
    };
  }

  // The access token stays valid for up to an hour; nothing may write to
  // `clients` with it (hint account_deleted), so sign out straight away.
  await forgetPolicyAcceptance();
  await supabase.auth.signOut().catch(() => {});
  return { ok: true };
}
