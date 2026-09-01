import { supabase } from './supabaseClient';

/**
 * Requests an OTP for the given E.164 phone number.
 * Supabase generates the code and hands it to the Send SMS Hook, which
 * delivers it via Termii (see supabase/functions/send-sms-hook).
 *
 * @param {string} phone E.164 phone number, e.g. "+2348030000000"
 * @returns {Promise<{ error: string | null }>}
 */
export async function sendOtp(phone) {
  const { error } = await supabase.auth.signInWithOtp({ phone });
  if (error) {
    return { error: friendlyError(error) };
  }
  return { error: null };
}

/**
 * Verifies a 6-digit code the user typed in against the pending OTP.
 * On success, Supabase establishes a real session (persisted via the
 * SecureStore adapter configured in lib/supabaseClient.js) — no separate
 * "sign in" step needed.
 *
 * @param {string} phone Same E.164 number used in sendOtp
 * @param {string} token 6-digit code
 * @returns {Promise<{ error: string | null }>}
 */
export async function verifyOtp(phone, token) {
  const { error } = await supabase.auth.verifyOtp({ phone, token, type: 'sms' });
  if (error) {
    return { error: friendlyError(error) };
  }
  return { error: null };
}

function friendlyError(error) {
  const msg = error?.message ?? '';
  if (/token has expired|invalid.*otp|invalid.*token/i.test(msg)) {
    return 'That code is wrong or has expired. Check it and try again, or resend.';
  }
  if (/rate limit|too many/i.test(msg)) {
    return 'Too many attempts. Wait a moment before trying again.';
  }
  if (/network/i.test(msg)) {
    return 'No connection. Check your internet and try again.';
  }
  return msg || 'Something went wrong. Please try again.';
}
