import { Platform } from 'react-native';
import { AudioModule, RecordingPresets, createAudioPlayer, setAudioModeAsync } from 'expo-audio';

// The one place the rider app talks to expo-audio's session, players and
// recorders.
//
// expo-audio's audio mode is a single app-wide setting, and every call replaces
// it whole: a flag left out goes back to its default. A chime that set its own
// mode would therefore switch off background audio and the microphone under an
// SOS recording that is running at the same time. So nothing else calls
// setAudioModeAsync; everything goes through setRiderAudioMode, which always
// re-applies what the microphone's current holders need.

// What is recording right now, by name ('sos', 'voice-note').
const micHolders = new Set();
const SOS_MIC = 'sos';
// Which holder each live recorder belongs to.
const recorderHolders = new WeakMap();

/**
 * Applies the app's audio mode.
 * @param {{ duck?: boolean }} [options] `duck` lowers other apps' audio instead
 *   of pausing it.
 */
export function setRiderAudioMode({ duck = false } = {}) {
  return setAudioModeAsync({
    playsInSilentMode: true,
    // Order alerts and call tones ring with the app in the background, and on
    // Android this is also what keeps a recorder running once the app is no
    // longer on screen.
    shouldPlayInBackground: true,
    allowsRecording: micHolders.size > 0,
    // iOS pauses a recorder in the background without this. Android is left
    // off on purpose: there it starts a foreground service with a visible
    // "Recording audio" notification and a Stop button, which an SOS recording
    // must not show.
    allowsBackgroundRecording: Platform.OS === 'ios' && micHolders.has(SOS_MIC),
    shouldRouteThroughEarpiece: false,
    interruptionMode: duck ? 'duckOthers' : 'doNotMix',
  });
}

// ---------- playback ----------

/**
 * Starts a player. Call disposePlayer() when done with it.
 * @param {number|{uri: string}} source a require()'d asset or a remote file
 * @param {{ volume?: number, loop?: boolean, onStatus?: (status: object) => void }} [options]
 */
export function startPlayer(source, { volume = 1.0, loop = false, onStatus } = {}) {
  const player = createAudioPlayer(source, { updateInterval: 250 });
  player.volume = volume;
  player.loop = loop;
  if (onStatus) player.addListener('playbackStatusUpdate', onStatus);
  player.play();
  return player;
}

export function disposePlayer(player) {
  if (!player) return;
  try {
    player.pause();
    player.remove();
  } catch (_) {}
}

/** Plays a sound once and frees it when it finishes. */
export function playOnce(source, { volume = 1.0 } = {}) {
  const player = startPlayer(source, {
    volume,
    onStatus: (status) => {
      if (status.didJustFinish) disposePlayer(player);
    },
  });
  return player;
}

// ---------- recording ----------

export const VOICE_NOTE_PRESET = RecordingPresets.HIGH_QUALITY;

/** Mono speech settings on top of a preset, to keep long recordings small. */
export function speechPreset(preset, { sampleRate, bitRate }) {
  return { ...preset, numberOfChannels: 1, sampleRate, bitRate };
}

// A preset carries per-platform sections; the native recorder wants them
// merged flat (the useAudioRecorder hook does the same internally).
function platformRecordingOptions(preset) {
  const { android, ios, web, ...common } = preset;
  const platform = Platform.OS === 'ios' ? ios : Platform.OS === 'android' ? android : web;
  return { isMeteringEnabled: false, ...common, ...platform };
}

/**
 * Starts recording and returns the recorder to hand back to stopRecorder().
 * Does not ask for the microphone permission.
 * @param {object} preset
 * @param {string} holder who is recording: 'sos' or 'voice-note'
 */
export async function startRecorder(preset, holder) {
  micHolders.add(holder);
  let recorder = null;
  try {
    await setRiderAudioMode();
    recorder = new AudioModule.AudioRecorder(platformRecordingOptions(preset));
    await recorder.prepareToRecordAsync();
    recorder.record();
    recorderHolders.set(recorder, holder);
    return recorder;
  } catch (err) {
    micHolders.delete(holder);
    try {
      recorder?.release();
    } catch (_) {}
    setRiderAudioMode().catch(() => {});
    throw err;
  }
}

/**
 * Stops a recorder from startRecorder() and frees it.
 * @returns {Promise<{ uri: string|null, durationMs: number }>}
 */
export async function stopRecorder(recorder) {
  let uri = null;
  let durationMs = 0;
  try {
    // Read the length first: stopping resets the recorder's clock.
    durationMs = Math.round(
      recorder.getStatus()?.durationMillis || (recorder.currentTime || 0) * 1000
    );
    await recorder.stop();
    uri = recorder.uri || null;
  } finally {
    micHolders.delete(recorderHolders.get(recorder));
    try {
      recorder.release();
    } catch (_) {}
    setRiderAudioMode().catch(() => {});
  }
  return { uri, durationMs };
}
