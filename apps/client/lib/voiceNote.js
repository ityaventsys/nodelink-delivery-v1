import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import {
  useAudioRecorder,
  useAudioRecorderState,
  useAudioPlayer,
  useAudioPlayerStatus,
  RecordingPresets,
  setAudioModeAsync,
  getRecordingPermissionsAsync,
} from 'expo-audio';
import { MAX_VOICE_MS, MIN_VOICE_MS } from './chat';

// Client-side media for chat voice notes — recording (mic capture) and
// playback (signed-URL audio) — built on `expo-audio` (expo-av is deprecated,
// removed in SDK 54). expo-audio ships native + web implementations, so this
// file has no per-platform recorder/player of its own; it only normalises a
// finished clip to { data, mime, ext, durationMs, sizeBytes } for upload
// (see lib/chat.js — it owns the Supabase side).
//
// Recording format: RecordingPresets.HIGH_QUALITY is AAC/MPEG-4 (.m4a,
// audio/mp4) on iOS and Android — the codec iOS can always decode. On web
// expo-audio records Opus/WebM; a WebM note played back on an iOS device may
// not decode (spec §5) — VoiceBubble offers an "open in browser" fallback.

// Thrown by start() when the mic permission is denied, so the composer can
// show the "turn on microphone access" copy instead of a generic failure.
export class MicPermissionError extends Error {
  constructor(canAskAgain = false) {
    super('Microphone access is off');
    this.name = 'MicPermissionError';
    this.canAskAgain = canAskAgain;
  }
}

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------

/**
 * @returns {{
 *   status: 'idle'|'preparing'|'recording'|'finalizing',
 *   elapsedMs: number,
 *   start: () => Promise<void>,           // throws MicPermissionError if denied
 *   stopAndGet: () => Promise<clip|null>, // null if shorter than MIN_VOICE_MS
 *   cancel: () => Promise<void>,
 * }}
 */
export function useVoiceRecorder() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 200);

  const [phase, setPhase] = useState('idle');
  const phaseRef = useRef('idle');
  const setPhaseSafe = (next) => {
    phaseRef.current = next;
    setPhase(next);
  };

  const resetAudioMode = useCallback(
    () => setAudioModeAsync({ allowsRecording: false }).catch(() => {}),
    []
  );

  // Stop the mic if the screen unmounts mid-recording.
  useEffect(
    () => () => {
      if (phaseRef.current === 'recording') {
        recorder.stop?.();
        resetAudioMode();
      }
    },
    [recorder, resetAudioMode]
  );

  const start = useCallback(async () => {
    if (phaseRef.current !== 'idle') return;
    setPhaseSafe('preparing');
    try {
      // Requested once up front on Home (lib/permissions.js) — just check
      // the current status here, never re-prompt mid-flow.
      const perm = await getRecordingPermissionsAsync();
      if (!perm.granted) {
        setPhaseSafe('idle');
        throw new MicPermissionError(perm.canAskAgain);
      }

      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setPhaseSafe('recording');
    } catch (e) {
      setPhaseSafe('idle');
      resetAudioMode();
      throw e;
    }
  }, [recorder, resetAudioMode]);

  const finish = useCallback(
    async (discard) => {
      if (phaseRef.current !== 'recording') return null;
      setPhaseSafe('finalizing');

      // Capture duration before stop() tears the recorder status down.
      // `recorder.currentTime` is live on native but not on web, where the
      // polled recorderState fills in.
      const durationMs = recorder.currentTime
        ? Math.round(recorder.currentTime * 1000)
        : recorderState.durationMillis || 0;

      try {
        await recorder.stop();
      } catch {
        /* already stopped / never fully started */
      }
      resetAudioMode();
      setPhaseSafe('idle');

      if (discard) return null;
      const uri = recorder.uri;
      if (!uri || durationMs < MIN_VOICE_MS) return null;

      // fetch() reads a file:// URI (native) or a blob: URL (web); arrayBuffer
      // is what supabase-js uploads on both — the documented Expo pattern.
      const response = await fetch(uri);
      const data = await response.arrayBuffer();
      const web = Platform.OS === 'web';
      return {
        data,
        mime: web ? 'audio/webm' : 'audio/mp4',
        ext: web ? 'webm' : 'm4a',
        durationMs: Math.min(durationMs, MAX_VOICE_MS),
        sizeBytes: data.byteLength,
      };
    },
    [recorder, recorderState.durationMillis, resetAudioMode]
  );

  const stopAndGet = useCallback(() => finish(false), [finish]);
  const cancel = useCallback(() => finish(true), [finish]);

  const elapsedMs =
    phase === 'recording' ? Math.min(recorderState.durationMillis || 0, MAX_VOICE_MS) : 0;

  return { status: phase, elapsedMs, start, stopAndGet, cancel };
}

// ---------------------------------------------------------------------------
// Playback — lazy load + play/pause for one voice bubble
// ---------------------------------------------------------------------------

/**
 * @param {() => Promise<string|null>} getUrl  mints (and caches) a signed URL
 * @returns {{
 *   status: 'idle'|'loading'|'playing'|'paused'|'error',
 *   positionMs: number,
 *   durationMs: number,
 *   toggle: () => Promise<void>,
 * }}
 */
export function useVoicePlayer(getUrl) {
  const player = useAudioPlayer(null, 300);
  const playbackStatus = useAudioPlayerStatus(player);
  const [phase, setPhase] = useState('idle'); // idle | loading | ready | error
  const loadedRef = useRef(false);
  const startedRef = useRef(false);

  // Loop back to the start once a note finishes so the next tap replays it.
  useEffect(() => {
    if (playbackStatus?.didJustFinish) {
      startedRef.current = false;
      player.seekTo(0).catch(() => {});
    }
  }, [playbackStatus?.didJustFinish, player]);

  const playing = Boolean(playbackStatus?.playing);
  let status = 'idle';
  if (phase === 'error') status = 'error';
  else if (phase === 'loading') status = 'loading';
  else if (playing) status = 'playing';
  else if (startedRef.current) status = 'paused';

  const toSeconds = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  const positionMs = Math.round(toSeconds(playbackStatus?.currentTime) * 1000);
  const durationMs = Math.round(toSeconds(playbackStatus?.duration) * 1000);

  const toggle = useCallback(async () => {
    try {
      if (playing) {
        player.pause();
        return;
      }
      if (!loadedRef.current) {
        setPhase('loading');
        const url = await getUrl();
        if (!url) {
          setPhase('error');
          return;
        }
        player.replace({ uri: url });
        loadedRef.current = true;
      }
      setPhase('ready');
      startedRef.current = true;
      player.play();
    } catch {
      loadedRef.current = false;
      setPhase('error');
    }
  }, [getUrl, player, playing]);

  return { status, positionMs, durationMs, toggle };
}
