// Custom entry point (package.json's "main"), replacing the default
// "expo-router/entry" — needed because both Firebase and notifee require
// their background handlers registered here, at the true top level,
// *before* the app itself registers. Neither works if registered from
// inside a component (by the time anything mounts, it's too late for a
// message that arrives while the app is backgrounded/killed).
import 'expo-router/entry';
import notifee, { EventType } from '@notifee/react-native';
import RNCallKeep, { setupCallKeep } from './lib/callKeep';
import { registerBackgroundHandler } from './lib/push';
import { dismissIncomingCallNotification } from './lib/incomingCallNotification';

registerBackgroundHandler();

// The notification's own Answer/Decline actions, pressed while the app is
// backgrounded/killed (the foreground case is handled separately, in
// callContext.js's notifee.onForegroundEvent — a live component context,
// which this is not). Routes into CallKeep, not around it, same as the
// foreground handler — one funnel for both paths.
notifee.onBackgroundEvent(async ({ type, detail }) => {
  if (type !== EventType.ACTION_PRESS) return;
  const callId = detail.notification?.data?.call_id;
  if (!callId) return;
  dismissIncomingCallNotification(callId);
  await setupCallKeep();
  if (detail.pressAction?.id === 'answer') RNCallKeep.answerIncomingCall(callId);
  else if (detail.pressAction?.id === 'decline') RNCallKeep.rejectCall(callId);
});
