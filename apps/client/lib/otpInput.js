import { useEffect } from 'react';
import { Platform } from 'react-native';

// Pulls an OTP out of arbitrary text — a pasted SMS ("Your NodeLink code is
// 123456. Don't share it") or plain digits. Prefers a standalone run of
// exactly `length` digits, then falls back to the (last) `length` digits.
export function extractOtp(text, length = 6) {
  const raw = String(text ?? '');
  const run = raw.match(new RegExp(`(?<!\\d)\\d{${length}}(?!\\d)`));
  if (run) return run[0];
  const digits = raw.replace(/\D/g, '');
  return digits.length > length ? digits.slice(-length) : digits;
}

/**
 * Android: asks Google's SMS User Consent API for the incoming OTP text
 * message. The OS shows a one-tap "Allow NodeLink to read this message?"
 * sheet for the next SMS (no READ_SMS permission, no app hash needed, works
 * with any sender), then `onCode` gets the parsed code. iOS has no such API —
 * the keyboard's one-time-code suggestion (textContentType on PinField) covers it.
 *
 * The native listener handles ONE message and times out after 5 minutes, so
 * change `restartKey` (e.g. bump a counter on Resend) to listen again.
 */
export function useSmsOtp(onCode, { length = 6, enabled = true, restartKey = 0 } = {}) {
  useEffect(() => {
    if (Platform.OS !== 'android' || !enabled) return undefined;
    let stop = () => {};
    try {
      // Required lazily so a missing native module (e.g. a dev client built
      // before this package was added) degrades to manual entry, not a crash.
      const { startSmsHandling, retrieveVerificationCode } = require('@eabdullazyanov/react-native-sms-user-consent');
      stop = startSmsHandling((event) => {
        const code = retrieveVerificationCode(event?.sms, length);
        if (code) onCode(code);
      });
    } catch (e) {
      console.warn('[otp] SMS auto-read unavailable:', e?.message || e);
    }
    return stop;
    // onCode intentionally omitted: it only calls a state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, length, restartKey]);
}
