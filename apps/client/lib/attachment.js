import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { ALLOWED_FILE_MIME, EXT_BY_MIME, MAX_FILE_BYTES } from './chat';

// Client-side media for chat file attachments — pick / capture, validate,
// downscale — the picker half of the flow (lib/chat.js owns the Supabase
// upload + RPC). Mirrors lib/voiceNote.js. Only images + PDF, 20 MB cap
// (spec §2, §5); the server enforces the same, this is just so the user gets
// an immediate error instead of a rejected upload.

// Thrown for a user-facing problem (permission denied, wrong type, too big) so
// the composer can show the message as-is instead of a generic failure.
export class AttachmentError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AttachmentError';
  }
}

const MAX_EDGE = 2048; // long-edge px cap for photos (spec §5)
const JPEG_QUALITY = 0.85;

function extFromName(name) {
  const m = /\.([a-z0-9]+)$/i.exec(name || '');
  return m ? m[1].toLowerCase() : null;
}

function mimeFromExt(ext) {
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'heic':
      return 'image/heic';
    case 'heif':
      return 'image/heif';
    case 'pdf':
      return 'application/pdf';
    default:
      return null;
  }
}

// Normalise a local URI to what sendFileMessage() wants:
// { data: ArrayBuffer, mime, ext, name, sizeBytes }. fetch() reads a file://
// (native) or blob: (web) URI; arrayBuffer is what supabase-js uploads — the
// same shape lib/voiceNote.js uses for voice notes.
async function toUpload(uri, mime, name) {
  const res = await fetch(uri);
  const data = await res.arrayBuffer();
  const ext = EXT_BY_MIME[mime] ?? extFromName(name) ?? 'bin';
  return {
    data,
    mime,
    ext,
    name: name || `attachment.${ext}`,
    sizeBytes: data.byteLength,
  };
}

// Downscale + re-encode large photos to JPEG. Also the HEIC fix: iOS hands
// back HEIC, which Android and older browsers can't display — re-encoding to
// JPEG solves both (spec §5). GIFs are passed through untouched so animation
// survives; PDFs never reach here.
async function normaliseImage(uri, mime, name, width, height) {
  if (mime === 'image/gif') return toUpload(uri, mime, name);

  // Only resize when the long edge is over the cap — manipulateAsync scales to
  // the target in both directions, so an unconditional resize would upscale a
  // small photo.
  const ops = [];
  const longEdge = Math.max(width || 0, height || 0);
  if (longEdge > MAX_EDGE) {
    ops.push(
      (width || 0) >= (height || 0)
        ? { resize: { width: MAX_EDGE } }
        : { resize: { height: MAX_EDGE } }
    );
  }

  const out = await ImageManipulator.manipulateAsync(uri, ops, {
    compress: JPEG_QUALITY,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  const base = (name || 'photo').replace(/\.[^.]+$/, '');
  return toUpload(out.uri, 'image/jpeg', `${base}.jpg`);
}

/**
 * Pick a photo from the library, or capture one with the camera.
 * @returns {Promise<file|null>} null if the user cancelled
 * @throws {AttachmentError}
 */
export async function pickImage({ camera = false } = {}) {
  // Requested once up front on Home (lib/permissions.js) — just check the
  // current status here, never re-prompt mid-flow.
  const perm = camera
    ? await ImagePicker.getCameraPermissionsAsync()
    : await ImagePicker.getMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    throw new AttachmentError(
      camera
        ? 'Allow camera access to take a photo.'
        : 'Allow photo access to attach an image.'
    );
  }

  const launch = camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
  const result = await launch({
    mediaTypes: ['images'],
    quality: 1,
    exif: false, // drop EXIF (incl. GPS) — spec §5
  });
  if (result.canceled) return null;

  const asset = result.assets?.[0];
  if (!asset?.uri) throw new AttachmentError('Could not read that photo.');

  const mime =
    asset.mimeType ||
    mimeFromExt(extFromName(asset.fileName || asset.uri)) ||
    'image/jpeg';

  const file = await normaliseImage(
    asset.uri,
    mime,
    asset.fileName,
    asset.width,
    asset.height
  );
  if (file.sizeBytes > MAX_FILE_BYTES) {
    throw new AttachmentError('That image is too large to send, even after resizing.');
  }
  return file;
}

/**
 * Pick a PDF document.
 * @returns {Promise<file|null>} null if the user cancelled
 * @throws {AttachmentError}
 */
export async function pickPdf() {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled) return null;

  const asset = result.assets?.[0];
  if (!asset?.uri) throw new AttachmentError('Could not read that file.');

  const mime =
    asset.mimeType || mimeFromExt(extFromName(asset.name)) || 'application/pdf';
  if (mime !== 'application/pdf') {
    throw new AttachmentError('Only PDF documents can be attached.');
  }
  if (asset.size && asset.size > MAX_FILE_BYTES) {
    throw new AttachmentError('That PDF is larger than the 20 MB limit.');
  }

  const file = await toUpload(asset.uri, mime, asset.name);
  if (file.sizeBytes > MAX_FILE_BYTES) {
    throw new AttachmentError('That PDF is larger than the 20 MB limit.');
  }
  if (!ALLOWED_FILE_MIME.includes(file.mime)) {
    throw new AttachmentError('That file type can’t be sent here.');
  }
  return file;
}
