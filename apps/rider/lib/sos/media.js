import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { Audio } from 'expo-av';
import { supabase } from '../supabaseClient';
import { ensureRiderSession } from '../authSession';
import { base64ToArrayBuffer } from '../pickupPhoto';
import { classifySosError, postSosMedia } from './api';
import { SOS_DIR, readMediaQueue, readState, updateMediaQueue } from './storage';

// Evidence pipeline: record short segments, queue each one on disk, upload to
// the private `sos-media` bucket, then register it as a report on the ticket.
// A segment is only deleted from the phone after the server has both the file
// and the report, so a bad-signal period never loses anything.

const BUCKET = 'sos-media';
const MEDIA_DIR = `${SOS_DIR}media/`;
const MAX_BYTES = 50 * 1024 * 1024;
const SEGMENT_MS = 45_000;
const MIN_SEGMENT_MS = 1_500;
const MAX_FORBIDDEN_ATTEMPTS = 5;

const MIME_BY_EXT = {
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
};

// ---------- upload queue ----------

/**
 * Persists a finished recording/photo and starts uploading it.
 * @param {{ ticketId: string, uri: string, kind: 'audio'|'video'|'image', durationMs?: number }} item
 */
export async function enqueueSosMedia({ ticketId, uri, kind, durationMs = null }) {
  const ext = (uri.split('?')[0].split('.').pop() || 'm4a').toLowerCase();
  const id = Crypto.randomUUID();
  await FileSystem.makeDirectoryAsync(MEDIA_DIR, { intermediates: true }).catch(() => {});
  const localUri = `${MEDIA_DIR}${id}.${ext}`;
  await FileSystem.moveAsync({ from: uri, to: localUri });

  await updateMediaQueue((queue) => [
    ...queue,
    {
      id,
      ticketId,
      uri: localUri,
      kind,
      // Path is fixed now so every retry hits the same object, and
      // rider_sos_post_media dedupes on it.
      path: `${ticketId}/${id}.${ext}`,
      mime: MIME_BY_EXT[ext] || null,
      durationMs,
      uploaded: false,
      forbidden: 0,
    },
  ]);
  processMediaQueue();
}

async function uploadFile(item) {
  const info = await FileSystem.getInfoAsync(item.uri, { size: true });
  if (!info.exists) return { dropped: true };
  if (info.size > MAX_BYTES) return { dropped: true };

  const base64 = await FileSystem.readAsStringAsync(item.uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(item.path, base64ToArrayBuffer(base64), {
      contentType: item.mime || undefined,
      upsert: false,
    });
  if (error) throw error;
  return { sizeBytes: info.size };
}

function isDuplicateUpload(err) {
  const msg = String(err?.message || '').toLowerCase();
  return String(err?.statusCode) === '409' || msg.includes('already exists') || msg.includes('duplicate');
}

function isAuthProblem(err) {
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('jwt') || msg.includes('exp claim') || msg.includes('token');
}

async function dropItem(item) {
  await updateMediaQueue((q) => q.filter((x) => x.id !== item.id));
  await FileSystem.deleteAsync(item.uri, { idempotent: true }).catch(() => {});
}

let processing = false;
let retryTimer = null;
let retryDelay = 3_000;

/** Uploads everything queued, oldest first. Re-entrant safe; retries itself with backoff. */
export async function processMediaQueue() {
  if (processing) return;
  processing = true;
  let needsRetry = false;
  try {
    const queue = await readMediaQueue();
    for (const item of queue) {
      try {
        let sizeBytes = item.sizeBytes ?? null;
        if (!item.uploaded) {
          try {
            const result = await uploadFile(item);
            if (result.dropped) {
              await dropItem(item);
              continue;
            }
            sizeBytes = result.sizeBytes;
          } catch (err) {
            if (!isDuplicateUpload(err)) throw err;
          }
          await updateMediaQueue((q) =>
            q.map((x) => (x.id === item.id ? { ...x, uploaded: true, sizeBytes } : x))
          );
        }
        await postSosMedia({
          ticketId: item.ticketId,
          path: item.path,
          kind: item.kind,
          durationMs: item.durationMs,
          mime: item.mime,
          sizeBytes,
        });
        await dropItem(item);
      } catch (err) {
        if (isAuthProblem(err) || classifySosError(err) === 'auth') {
          await ensureRiderSession(true);
          needsRetry = true;
          break;
        }
        const kind = classifySosError(err);
        if (kind === 'closed' || kind === 'inactive') {
          // Closed >6h ago, or not ours: uploading again can never succeed.
          await dropItem(item);
          continue;
        }
        if (String(err?.statusCode) === '403' || /row-level security|unauthorized/i.test(err?.message || '')) {
          const forbidden = (item.forbidden || 0) + 1;
          if (forbidden >= MAX_FORBIDDEN_ATTEMPTS) {
            await dropItem(item);
            continue;
          }
          await updateMediaQueue((q) => q.map((x) => (x.id === item.id ? { ...x, forbidden } : x)));
        }
        needsRetry = true; // offline / 5xx: keep and try again later
        break; // preserve order; a dead connection would fail the rest too
      }
    }
  } catch (err) {
    console.warn('[SOS] media queue error:', err?.message || err);
    needsRetry = true;
  } finally {
    processing = false;
  }

  clearTimeout(retryTimer);
  if (needsRetry) {
    retryTimer = setTimeout(processMediaQueue, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 60_000);
  } else {
    retryDelay = 3_000;
  }
}

// ---------- audio recording ----------

const AUDIO_PRESET = {
  ...Audio.RecordingOptionsPresets.HIGH_QUALITY,
  android: {
    ...Audio.RecordingOptionsPresets.HIGH_QUALITY.android,
    numberOfChannels: 1,
    sampleRate: 22050,
    bitRate: 48000,
  },
  ios: {
    ...Audio.RecordingOptionsPresets.HIGH_QUALITY.ios,
    numberOfChannels: 1,
    sampleRate: 22050,
    bitRate: 48000,
  },
};

let recording = null;
let segmentTimer = null;
let recordingActive = false;

async function finishSegment() {
  clearTimeout(segmentTimer);
  const rec = recording;
  recording = null;
  if (!rec) return;
  try {
    const status = await rec.getStatusAsync();
    await rec.stopAndUnloadAsync();
    const uri = rec.getURI();
    const durationMs = status?.durationMillis ?? 0;
    const { ticketId } = await readState();
    if (uri && ticketId && durationMs >= MIN_SEGMENT_MS) {
      await enqueueSosMedia({ ticketId, uri, kind: 'audio', durationMs });
    }
  } catch (err) {
    console.warn('[SOS] finishing audio segment failed:', err?.message || err);
  }
}

async function startSegment() {
  if (!recordingActive) return;
  try {
    // Never prompt: a permission dialog is exactly what we must not show.
    const perm = await Audio.getPermissionsAsync();
    if (perm.status !== 'granted') {
      recordingActive = false;
      return;
    }
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: true,
      playsInSilentModeIOS: true,
      staysActiveInBackground: true,
      shouldDuckAndroid: false,
    });
    const { recording: rec } = await Audio.Recording.createAsync(AUDIO_PRESET);
    recording = rec;
    segmentTimer = setTimeout(async () => {
      await finishSegment();
      startSegment();
    }, SEGMENT_MS);
  } catch (err) {
    // Mic busy (e.g. on a call) or OS refused. Try again shortly.
    console.warn('[SOS] audio segment start failed:', err?.message || err);
    if (recordingActive) segmentTimer = setTimeout(startSegment, 10_000);
  }
}

export function isRecordingAudio() {
  return recordingActive;
}

export function startAudioRecording() {
  if (recordingActive) return;
  recordingActive = true;
  startSegment();
}

export async function stopAudioRecording() {
  recordingActive = false;
  clearTimeout(segmentTimer);
  await finishSegment();
  Audio.setAudioModeAsync({ allowsRecordingIOS: false, staysActiveInBackground: false }).catch(() => {});
}
