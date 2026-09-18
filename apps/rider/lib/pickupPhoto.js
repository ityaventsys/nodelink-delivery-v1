import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { supabase } from './supabaseClient';

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024; // 8 MB bucket limit

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
const BASE64_LOOKUP = (() => {
  const table = new Uint8Array(256);
  for (let i = 0; i < BASE64_ALPHABET.length; i++) {
    table[BASE64_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

// React Native's fetch()/Blob implementation does not reliably serialize
// Blob request bodies for Supabase Storage uploads — on Android this fails
// every single time with "Network request failed" regardless of actual
// connectivity. Reading the file as base64 and uploading a raw ArrayBuffer
// sidesteps RN's Blob handling entirely and is the fix Supabase recommends
// for React Native clients.
function base64ToArrayBuffer(base64) {
  const len = base64.length;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  const outLength = (len / 4) * 3 - padding;
  const bytes = new Uint8Array(outLength);

  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const enc1 = BASE64_LOOKUP[base64.charCodeAt(i)];
    const enc2 = BASE64_LOOKUP[base64.charCodeAt(i + 1)];
    const enc3 = BASE64_LOOKUP[base64.charCodeAt(i + 2)];
    const enc4 = BASE64_LOOKUP[base64.charCodeAt(i + 3)];

    bytes[p++] = (enc1 << 2) | (enc2 >> 4);
    if (p < outLength) bytes[p++] = ((enc2 & 15) << 4) | (enc3 >> 2);
    if (p < outLength) bytes[p++] = ((enc3 & 3) << 6) | enc4;
  }

  return bytes.buffer;
}

function getFileExtension(uri) {
  if (!uri) return 'jpg';
  const cleanUri = uri.split('?')[0];
  const parts = cleanUri.split('.');
  const ext = parts.length > 1 ? parts.pop().toLowerCase() : 'jpg';
  const allowed = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'];
  return allowed.includes(ext) ? ext : 'jpg';
}

function getMimeType(ext) {
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'heic':
      return 'image/heic';
    case 'heif':
      return 'image/heif';
    case 'jpg':
    case 'jpeg':
    default:
      return 'image/jpeg';
  }
}

/**
 * Launches the device camera directly to photograph the parcel at pickup —
 * no file-picker/gallery fallback. This is a mandatory verification photo
 * (see the "Photo Required to Confirm Pickup" gate in active-job.js /
 * (main)/index.js); letting a rider pick an existing image instead of
 * taking a live one would defeat the entire point of proving the parcel's
 * actual condition at pickup time. An earlier version of this function
 * silently substituted expo-document-picker's file browser whenever the
 * native camera module wasn't linked into the installed build — which is
 * exactly why "the rider takes a picture" could never actually be tested
 * without anyone noticing: every capture attempt was quietly a file pick.
 *
 * Still checks for the native module first via requireOptionalNativeModule
 * (calling into expo-image-picker when its native module genuinely isn't
 * linked can crash Hermes outright, not just throw a catchable JS error) —
 * but now throws a clear, visible error instead of downgrading to a
 * different feature. PickupPhotoModal already surfaces whatever this
 * throws as an inline validation message.
 *
 * @returns {Promise<{ uri: string, width?: number, height?: number, mimeType: string } | null>}
 */
export async function capturePickupPhoto() {
  const nativePicker = typeof requireOptionalNativeModule === 'function'
    ? requireOptionalNativeModule('ExponentImagePicker')
    : null;

  if (!nativePicker) {
    throw new Error(
      'Camera isn’t available in this build yet — reinstall the latest app build and try again.'
    );
  }

  const ImagePicker = await import('expo-image-picker');
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    throw new Error('Camera permission is required to photograph items at pickup. Please allow camera access in Settings.');
  }

  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    allowsEditing: false,
    quality: 0.8,
  });

  if (result.canceled || !result.assets?.length) {
    return null;
  }

  const file = result.assets[0];
  const ext = getFileExtension(file.uri);
  const mimeType = file.mimeType || getMimeType(ext);

  return {
    uri: file.uri,
    width: file.width,
    height: file.height,
    mimeType,
  };
}

/**
 * Uploads the captured pickup photo to the private 'pickup-photos' bucket.
 * Relayed through the `rider-auth` edge function (service role) rather than
 * posting a raw Blob straight from the client to Storage — React Native's
 * fetch is well known to fail large Blob-body uploads with a generic
 * "Network request failed" even when the rest of the app's calls succeed
 * fine (the same issue chat voice/file uploads hit and were fixed the same
 * way — see `upload_chat_attachment`). The server generates the
 * `<orderId>/<uuid>.<ext>` path, per the bucket's RLS policy.
 *
 * @param {string} orderId
 * @param {string} localUri
 * @param {string} [customMime]
 * @returns {Promise<string>} The storage path to pass to `rider_mark_picked_up`
 */
export async function uploadPickupPhoto(orderId, localUri, customMime) {
  if (!orderId) {
    throw new Error('Order ID is required to upload pickup photo.');
  }
  if (!localUri) {
    throw new Error('A photo of the item is required before marking as picked up.');
  }

  // 1. Read file content as base64, then convert to an ArrayBuffer.
  // (Do NOT use fetch(localUri).blob() here — RN's Blob body isn't
  // serialized correctly by Supabase Storage's upload and fails every
  // time on Android with "Network request failed".)
  const fileInfo = await FileSystem.getInfoAsync(localUri, { size: true });
  if (fileInfo.exists && fileInfo.size > MAX_PHOTO_BYTES) {
    throw new Error('Photo exceeds maximum allowed size (8 MB). Please select a standard photo.');
  }

  const base64 = await FileSystem.readAsStringAsync(localUri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const arrayBuffer = base64ToArrayBuffer(base64);

  if (arrayBuffer.byteLength > MAX_PHOTO_BYTES) {
    throw new Error('Photo exceeds maximum allowed size (8 MB). Please select a standard photo.');
  }

  const ext = getFileExtension(localUri);
  const mimeType = customMime || getMimeType(ext);
  const fileUuid = Crypto.randomUUID ? Crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
  const storagePath = `${orderId}/${fileUuid}.${ext}`;

  // 2. Upload to Supabase Storage private bucket 'pickup-photos'
  const { error: uploadError } = await supabase.storage
    .from('pickup-photos')
    .upload(storagePath, arrayBuffer, {
      contentType: mimeType,
      upsert: false,
    });

  const base64 = await FileSystem.readAsStringAsync(localUri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const { data, error } = await supabase.functions.invoke('rider-auth', {
    body: {
      action: 'upload_pickup_photo',
      order_id: orderId,
      base64,
      content_type: mimeType,
    },
  });

  if (error || !data?.ok) {
    const message = data?.error || error?.message || 'Storage error';
    console.error('[PickupPhoto] Storage upload failed:', message);
    throw new Error(`Could not upload pickup photo: ${message}`);
  }

  return data.path;
}

/**
 * Generates a signed URL to preview a pickup photo from the private bucket.
 * @param {string} path
 * @param {number} [expiresIn=3600]
 * @returns {Promise<string|null>}
 */
export async function getPickupPhotoSignedUrl(path, expiresIn = 3600) {
  if (!path) return null;
  try {
    const { data, error } = await supabase.storage
      .from('pickup-photos')
      .createSignedUrl(path, expiresIn);
    if (error) throw error;
    return data?.signedUrl || null;
  } catch (err) {
    console.warn('[PickupPhoto] Error creating signed URL:', err?.message || err);
    return null;
  }
}
