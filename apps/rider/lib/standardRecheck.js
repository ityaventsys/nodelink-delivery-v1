import { supabase } from './supabaseClient';

// In-state Standard re-weigh (portal 0177). The van driver sees the sender's
// booking photo and weighs the parcel at the pickup, before pickup. If the
// measured chargeable kg is >= 1.2 x what was booked, the sender owes an
// extra and pickup is refused until they settle it. Interstate Standard is
// re-weighed by the origin host; riders never see that photo.

const RECHECK_COLUMNS =
  'id, delivery_option, interstate, status, booking_photo_path, package_weight_kg, chargeable_kg, ' +
  'verified_weight_kg, verified_length_cm, verified_width_cm, verified_height_cm, ' +
  'verified_chargeable_kg, verified_at, recheck_by, size_extra_kobo, size_extra_status, ' +
  'size_extra_paid_via, price_kobo, amount_to_collect_kobo';

/** The driver re-weighs only in-state Standard. */
export function isInStateStandard(order) {
  return String(order?.delivery_option || '').toUpperCase() === 'STANDARD' && order?.interstate !== true;
}

/** The order's re-weigh facts, read fresh. Null when it can't be read. */
export async function fetchRecheckState(orderId) {
  if (!orderId) return null;
  const { data, error } = await supabase.from('orders').select(RECHECK_COLUMNS).eq('id', orderId).maybeSingle();
  if (error) {
    console.warn('[StandardRecheck] read failed:', error.message);
    return null;
  }
  return data || null;
}

const RECHECK_HINTS = {
  not_assigned: 'This job is no longer assigned to you.',
  not_accepted: 'Accept the job before you weigh the parcel.',
  not_standard: 'Only in-state Standard parcels are weighed by the driver.',
};

/**
 * Record what the driver measured. Size is optional (only for bulky items):
 * send all three sides or none. Can be called again to correct, until the
 * extra is settled.
 *
 * @returns {Promise<{ size_extra_status: string, size_extra_kobo: number, measured_kg: number, booked_kg: number }>}
 */
export async function submitRecheck(orderId, { weightKg, lengthCm, widthCm, heightCm }) {
  const hasSize = lengthCm != null && widthCm != null && heightCm != null;
  const { data, error } = await supabase.rpc('rider_standard_recheck', {
    p_order_id: orderId,
    p_weight_kg: weightKg,
    p_length_cm: hasSize ? lengthCm : null,
    p_width_cm: hasSize ? widthCm : null,
    p_height_cm: hasSize ? heightCm : null,
  });
  if (error) {
    throw new Error(RECHECK_HINTS[error.hint] || error.message || 'Could not save the weight.');
  }
  return data;
}

/** Signed URL for the booking photo (10 min), or null. */
export async function bookingPhotoUrl(path) {
  if (!path) return null;
  const { data, error } = await supabase.storage.from('package-photos').createSignedUrl(path, 600);
  if (error) {
    console.warn('[StandardRecheck] photo URL failed:', error.message);
    return null;
  }
  return data?.signedUrl || null;
}

export function formatKoboNaira(kobo) {
  return `₦${Math.round((Number(kobo) || 0) / 100).toLocaleString('en-NG')}`;
}

/**
 * Why pickup isn't allowed yet, or null. Mirrors rider_mark_picked_up's
 * `recheck_required` / `size_extra_owed` so the rider is told before the
 * pickup photo is uploaded.
 */
export function recheckBlockReason(order, recheck) {
  if (!isInStateStandard(order)) return null;
  const status = recheck ? recheck.size_extra_status : order?.size_extra_status;
  if (status == null) return 'Weigh the parcel first. Enter its weight in the "Check the parcel" card.';
  if (status === 'owed') {
    const kobo = recheck?.size_extra_kobo ?? order?.size_extra_kobo;
    return `Waiting for the sender to accept the ${formatKoboNaira(kobo)} extra charge. You can pick up once they do.`;
  }
  return null;
}

// "The sender accepted / paid the extra" push (order_size_extra_settled):
// lets an open re-weigh card refresh at once instead of on its next poll.
const settledListeners = new Set();

export function onSizeExtraSettled(listener) {
  settledListeners.add(listener);
  return () => settledListeners.delete(listener);
}

export function notifySizeExtraSettled(orderId) {
  settledListeners.forEach((fn) => {
    try {
      fn(orderId);
    } catch (_) {}
  });
}
