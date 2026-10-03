import { Audio } from 'expo-av';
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
      require('../assets/sounds/arrival_chime.wav'),
      { shouldPlay: true, volume: 1.0 }
    );
    arrivalSound = sound;
  } catch (err) {
    console.warn('[ArrivalChime] Arrival alert audio error:', err?.message);
  }
}
