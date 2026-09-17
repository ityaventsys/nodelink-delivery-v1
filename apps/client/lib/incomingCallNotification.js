import notifee, { AndroidCategory, AndroidImportance, AndroidVisibility } from '@notifee/react-native';

// Android only (2026-09-14 product decision — iOS isn't a priority right
// now). This is the piece that actually gets the app "onto the device
// header like WhatsApp": react-native-callkeep's self-managed mode draws
// no UI of its own (confirmed directly in its Android source) — it fires
// `showIncomingCallUi` and expects the app to show a real notification.
// A high-importance, `AndroidCategory.CALL` notification with a
// `fullScreenAction` is what Android will actually launch full-screen over
// the lock screen / on top of another app for, same mechanism an alarm
// clock uses — not a "sound" trick, an OS-level notification category.
//
// The Answer/Decline actions call INTO CallKeep (`answerIncomingCall`/
// `rejectCall`), not around it — that way there's exactly one place
// (callContext.js's `answerCall`/`endCall` CallKeep listeners) that drives
// the actual accept/decline logic, regardless of whether the user tapped
// this notification, a Bluetooth headset button, or Android Auto.

const CHANNEL_ID = 'incoming_calls';
const MISSED_CHANNEL_ID = 'missed_calls';

let channelReady = null;
let missedChannelReady = null;

function ensureCallChannel() {
  if (!channelReady) {
    channelReady = notifee.createChannel({
      id: CHANNEL_ID,
      name: 'Incoming calls',
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PUBLIC,
      // The device's default ringtone — product decision (2026-09-14):
      // "any default sound is okay", no custom NodeLink jingle needed.
      sound: 'default',
      vibration: true,
    });
  }
  return channelReady;
}

function ensureMissedCallChannel() {
  if (!missedChannelReady) {
    // Deliberately its own, lower-importance channel — a missed call is
    // informational, not something that should full-screen-interrupt like
    // a ringing one.
    missedChannelReady = notifee.createChannel({
      id: MISSED_CHANNEL_ID,
      name: 'Missed calls',
      importance: AndroidImportance.DEFAULT,
      visibility: AndroidVisibility.PUBLIC,
    });
  }
  return missedChannelReady;
}

/**
 * @param {{ call_id: string, order_id: string, caller_name: string, caller_phone: string }} payload
 * Matches call-notify's settled shape exactly (portal reply, 2026-09-14) —
 * see supabase/PORTAL_REQUEST_call_push_notifications.md §4.
 */
export async function showIncomingCallNotification(payload) {
  await ensureCallChannel();
  await notifee.displayNotification({
    id: `call-${payload.call_id}`,
    title: payload.caller_name || 'NodeLink',
    body: 'Incoming call',
    data: payload,
    android: {
      channelId: CHANNEL_ID,
      category: AndroidCategory.CALL,
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PUBLIC,
      ongoing: true,
      autoCancel: false,
      timeoutAfter: 45_000, // matches RING_TIMEOUT_MS (@nodelink/shared)
      fullScreenAction: { id: 'default' }, // launches the app full-screen, lock screen included
      pressAction: { id: 'default' },
      actions: [
        { title: 'Decline', pressAction: { id: 'decline' } },
        { title: 'Answer', pressAction: { id: 'answer', launchActivity: 'default' } },
      ],
    },
  });
}

export async function dismissIncomingCallNotification(callId) {
  try {
    await notifee.cancelNotification(`call-${callId}`);
  } catch {
    // best-effort — nothing to clean up if it's already gone
  }
}

/**
 * @param {{ call_id: string, order_id: string, caller_name: string, caller_phone: string }} payload
 */
export async function showMissedCallNotification(payload) {
  await ensureMissedCallChannel();
  await notifee.displayNotification({
    id: `missed-${payload.call_id}`,
    title: 'Missed call',
    body: `${payload.caller_name || 'Someone'} tried to reach you`,
    data: payload,
    android: {
      channelId: MISSED_CHANNEL_ID,
      pressAction: { id: 'default' },
    },
  });
}
