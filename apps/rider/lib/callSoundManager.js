import { Audio } from 'expo-av';

class CallSoundManager {
  constructor() {
    this.dialingSound = null;
    this.ringtoneSound = null;
    this.isConfigured = false;
  }

  async _configureAudio() {
    if (this.isConfigured) return;
    try {
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
        shouldDuckAndroid: true,
        playThroughEarpieceAndroid: false,
      });
      this.isConfigured = true;
    } catch (err) {
      console.warn('[CallSoundManager] Audio mode config error:', err.message);
    }
  }

  /**
   * Plays the outbound dialing ("du-du-du...") tone in a loop while ringing.
   */
  async playDialing() {
    await this.stopAll();
    await this._configureAudio();

    try {
      const { sound } = await Audio.Sound.createAsync(
        require('../assets/sounds/phone_dialing.wav'),
        { isLooping: true, volume: 0.8 }
      );
      this.dialingSound = sound;
      await sound.playAsync();
    } catch (err) {
      console.warn('[CallSoundManager] playDialing error:', err.message);
    }
  }

  /**
   * Plays the incoming ringtone in a loop until answered or declined.
   */
  async playRingtone() {
    await this.stopAll();
    await this._configureAudio();

    try {
      const { sound } = await Audio.Sound.createAsync(
        require('../assets/sounds/phone_ringing.wav'),
        { isLooping: true, volume: 1.0 }
      );
      this.ringtoneSound = sound;
      await sound.playAsync();
    } catch (err) {
      console.warn('[CallSoundManager] playRingtone error:', err.message);
    }
  }

  /**
   * Stops and unloads any active sound.
   */
  async stopAll() {
    if (this.dialingSound) {
      try {
        await this.dialingSound.stopAsync();
        await this.dialingSound.unloadAsync();
      } catch (_) {}
      this.dialingSound = null;
    }

    if (this.ringtoneSound) {
      try {
        await this.ringtoneSound.stopAsync();
        await this.ringtoneSound.unloadAsync();
      } catch (_) {}
      this.ringtoneSound = null;
    }
  }
}

export const callSoundManager = new CallSoundManager();
