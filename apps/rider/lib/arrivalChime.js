import { Audio } from 'expo-av';
import * as Haptics from 'expo-haptics';

let arrivalSound = null;
let lastArrivalKey = null;

/**
 * Plays a loud, distinctive arrival chime and triggers success haptics
 * when the rider arrives at the pickup or dropoff destination.
 *
 * @param {string} destinationKey - Unique key like `${orderId}-dropoff` or `${orderId}-pickup`
 */
export async function playArrivalChime(destinationKey) {
  if (!destinationKey || lastArrivalKey === destinationKey) return;
  lastArrivalKey = destinationKey;

  // Immediate tactile notification
  try {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch (_) {}

  // Audible arrival alert
  try {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: true,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
    });

    if (arrivalSound) {
      await arrivalSound.unloadAsync().catch(() => {});
      arrivalSound = null;
    }

    const { sound } = await Audio.Sound.createAsync(
      require('../assets/sounds/order_alert.wav'),
      { shouldPlay: true, volume: 1.0 }
    );
    arrivalSound = sound;
  } catch (err) {
    console.warn('[ArrivalChime] Arrival alert audio error:', err?.message);
  }
}

/**
 * Resets arrival state when switching orders or stages.
 */
export function resetArrivalState() {
  lastArrivalKey = null;
}
