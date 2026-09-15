import RNCallKeep from 'react-native-callkeep';

// Android only, by product decision (2026-09-14) — iOS isn't a priority
// right now, but `setup()` is harmless to call on iOS too (it just wires
// CallKit instead), so this file doesn't branch on platform.
//
// "Self Managed" mode (android.selfManaged: true) is the only realistic
// option for a non-telephony app — checked directly against
// react-native-callkeep's own Android source (VoiceConnectionService.java):
// self-managed mode draws NO system UI at all. It fires a `showIncomingCallUi`
// event and expects the app to show its own — that's what
// lib/incomingCallNotification.js (notifee, full-screen-intent) is for.
// CallKeep itself is responsible for the Telecom/ConnectionService
// bookkeeping (Bluetooth answer/decline, audio focus, call log, volume-key
// mute) — not for drawing anything.
const OPTIONS = {
  ios: {
    appName: 'NodeLink',
  },
  android: {
    alertTitle: 'Phone account permission',
    alertDescription: 'NodeLink needs phone account access to show incoming call screens.',
    cancelButton: 'Cancel',
    okButton: 'OK',
    selfManaged: true,
    // Deliberately no `foregroundService` here — react-native-callkeep's own
    // README warns this can flood the user with a second sticky
    // notification on top of the incoming-call one; notifee's own
    // full-screen notification is the one the user actually sees.
  },
};

let setupPromise = null;

/**
 * Idempotent — safe to call from multiple mount points (CallProvider,
 * the FCM background handler's own JS context). Only the first call does
 * anything; later calls reuse the same promise.
 */
export function setupCallKeep() {
  if (!setupPromise) {
    setupPromise = RNCallKeep.setup(OPTIONS)
      .then(() => {
        RNCallKeep.registerPhoneAccount(OPTIONS);
        RNCallKeep.setAvailable?.(true);
      })
      .catch((e) => {
        console.warn('[callKeep] setup failed:', e?.message || e);
        setupPromise = null; // allow a retry on the next call
      });
  }
  return setupPromise;
}

export default RNCallKeep;
