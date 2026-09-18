import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';

class CallSoundManager {
  constructor() {
    this.dialingPlayer = null;
    this.ringtonePlayer = null;
    this.isConfigured = false;
  }

  async _configureAudio() {
    if (this.isConfigured) return;
    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: false,
        shouldRouteThroughEarpiece: false,
      });
      this.isConfigured = true;
    } catch (err) {
      console.warn('[CallSoundManager] Audio mode config error:', err?.message || err);
    }
  }

  /**
   * Plays the outbound dialing ("tu-tu-tu...") tone in a loop while ringing.
   */
  async playDialing() {
    await this.stopAll();
    await this._configureAudio();

    try {
      const player = createAudioPlayer(require('../assets/sounds/phone_dialing.wav'));
      player.loop = true;
      player.volume = 0.85;
      player.play();
      this.dialingPlayer = player;
    } catch (err) {
      console.warn('[CallSoundManager] playDialing error:', err?.message || err);
    }
  }

  /**
   * Plays the incoming ringtone in a loop until answered or declined.
   */
  async playRingtone() {
    await this.stopAll();
    await this._configureAudio();

    try {
      const player = createAudioPlayer(require('../assets/sounds/phone_ringing.wav'));
      player.loop = true;
      player.volume = 1.0;
      player.play();
      this.ringtonePlayer = player;
    } catch (err) {
      console.warn('[CallSoundManager] playRingtone error:', err?.message || err);
    }
  }

  /**
   * Stops and unloads any active sounds.
   */
  async stopAll() {
    if (this.dialingPlayer) {
      try {
        this.dialingPlayer.pause();
        this.dialingPlayer.remove();
      } catch (_) {}
      this.dialingPlayer = null;
    }

    if (this.ringtonePlayer) {
      try {
        this.ringtonePlayer.pause();
        this.ringtonePlayer.remove();
      } catch (_) {}
      this.ringtonePlayer = null;
    }
  }
}

export const callSoundManager = new CallSoundManager();
