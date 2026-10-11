import { disposePlayer, setRiderAudioMode, startPlayer } from './audio';

class CallSoundManager {
  constructor() {
    this.dialingSound = null;
    this.ringtoneSound = null;
    this.isConfigured = false;
  }

  async _configureAudio() {
    if (this.isConfigured) return;
    try {
      await setRiderAudioMode({ duck: true });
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
      this.dialingSound = startPlayer(require('../assets/sounds/phone_dialing.wav'), {
        loop: true,
        volume: 0.8,
      });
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
      this.ringtoneSound = startPlayer(require('../assets/sounds/phone_ringing.wav'), {
        loop: true,
        volume: 1.0,
      });
    } catch (err) {
      console.warn('[CallSoundManager] playRingtone error:', err.message);
    }
  }

  /**
   * Stops and unloads any active sound.
   */
  async stopAll() {
    disposePlayer(this.dialingSound);
    this.dialingSound = null;

    disposePlayer(this.ringtoneSound);
    this.ringtoneSound = null;
  }
}

export const callSoundManager = new CallSoundManager();
