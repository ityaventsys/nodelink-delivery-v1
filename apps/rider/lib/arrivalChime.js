import { disposePlayer, setRiderAudioMode, startPlayer } from './audio';
import * as Haptics from 'expo-haptics';

let arrivalSound = null;

/**
 * Plays the arrival chime (distinct from the new-order alert) with success
 * haptics. Once-per-arrival is arrivalWatch's job, not this function's.
 */
export async function playArrivalChime() {
  try {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch (_) {}

  try {
    await setRiderAudioMode({ duck: true });

    disposePlayer(arrivalSound);
    arrivalSound = startPlayer(require('../assets/sounds/arrival_chime.wav'));
  } catch (err) {
    console.warn('[ArrivalChime] Arrival alert audio error:', err?.message);
  }
}
