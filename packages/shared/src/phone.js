/** Port of webhook looksLikePhoneNumber — NG-friendly E.164-ish check. */

export function looksLikePhoneNumber(value) {
  if (!value || typeof value !== 'string') return false;
  const digits = value.replace(/[^\d]/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

export function toE164Ng(value) {
  const digits = String(value || '').replace(/[^\d]/g, '');
  if (digits.startsWith('234')) return `+${digits}`;
  if (digits.startsWith('0') && digits.length === 11) return `+234${digits.slice(1)}`;
  if (digits.length === 10) return `+234${digits}`;
  if (value && String(value).startsWith('+')) return `+${digits}`;
  return digits ? `+${digits}` : '';
}

export function toNgPhone(value) {
  let digits = String(value || '').replace(/[^\d]/g, '');
  if (digits.startsWith('0') && digits.length === 11) {
    digits = '234' + digits.slice(1);
  } else if (digits.length === 10 && !digits.startsWith('234')) {
    digits = '234' + digits;
  }
  return digits;
}

