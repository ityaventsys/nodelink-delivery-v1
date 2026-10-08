import { supabase } from './supabaseClient';
import { ensureRiderSession } from './authSession';

// Rider account deletion is a request an admin approves on the portal
// (migration 0099): approval is refused while the rider has a job in
// progress, owes commission or has a remittance under review. All three RPCs
// resolve the rider from the session and return the rider's latest request:
// { request_id, status, requested_at, decided_at, decision_note }
// with status 'requested' | 'cancelled' | 'declined' | 'completed'.

async function call(fn, args) {
  await ensureRiderSession();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message || 'Request failed. Please try again.');
  return (Array.isArray(data) ? data[0] : data) || null;
}

/** The latest request, or null if the rider never asked. */
export function fetchAccountDeletionStatus() {
  return call('rider_account_deletion_status');
}

export function requestAccountDeletion(reason) {
  return call('rider_request_account_deletion', reason ? { p_reason: reason } : {});
}

/** Only while the request is still 'requested'. */
export function cancelAccountDeletion() {
  return call('rider_cancel_account_deletion');
}
