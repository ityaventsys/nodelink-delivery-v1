/** Port of webhook looksLikePhoneNumber — NG-friendly E.164-ish check. */

export function looksLikePhoneNumber(value) {
  if (!value || typeof value !== 'string') return false;
  const digits = value.replace(/[^\d]/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

/**
 * Normalizes any Nigerian phone number to canonical digits without '+' (e.g. 2348114219349).
 * - Strips leading '+' and non-digit characters.
 * - Strips leading '00' (00234... -> 234...).
 * - Fixes country code + local leading zero: 2340801... -> 234801...
 * - Converts local 11-digit format: 08012345678 -> 2348012345678
 * - Converts bare 10-digit subscriber number: 8012345678 -> 2348012345678
 */
export function toNgPhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  if (digits.startsWith('2340') && digits.length === 14) {
    digits = '234' + digits.slice(4);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = '234' + digits.slice(1);
  } else if (digits.length === 10 && !digits.startsWith('234')) {
    digits = '234' + digits;
  }

  return digits;
}

export function toE164Ng(value) {
  const digits = toNgPhone(value);
  return digits ? `+${digits}` : '';
}

