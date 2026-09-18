import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { supabase } from './supabaseClient';

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024; // 8 MB bucket limit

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
 * Launches the device camera directly to photograph the parcel at pickup.
 * Requests camera permission if not granted.
 * Dynamically checks for native ExponentImagePicker via requireOptionalNativeModule
 * so development binaries lacking native ExponentImagePicker fallback silently
 * to DocumentPicker without logging errors or crashing Hermes.
 *
 * @returns {Promise<{ uri: string, width?: number, height?: number, mimeType: string } | null>}
 */
export async function capturePickupPhoto() {
  const nativePicker = typeof requireOptionalNativeModule === 'function'
    ? requireOptionalNativeModule('ExponentImagePicker')
    : null;

  if (nativePicker) {
    try {
      const ImagePicker = await import('expo-image-picker');
      if (ImagePicker && typeof ImagePicker.requestCameraPermissionsAsync === 'function') {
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
    } catch (err) {
      if (err?.message?.includes('permission')) {
        throw err;
      }
      return selectPickupPhotoFromLibrary();
    }
  }

  return selectPickupPhotoFromLibrary();
}


/**
 * Launches the system picker so rider can select or capture a photo of the parcel.
 * @returns {Promise<{ uri: string, width?: number, height?: number, mimeType: string } | null>}
 */
export async function selectPickupPhotoFromLibrary() {
  try {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['image/*'],
      copyToCacheDirectory: true,
    });

    if (res.canceled || !res.assets?.length) {
      return null;
    }

    const file = res.assets[0];
    const ext = getFileExtension(file.name || file.uri);
    const mimeType = file.mimeType || getMimeType(ext);

    return {
      uri: file.uri,
      mimeType,
    };
  } catch (err) {
    console.warn('[PickupPhoto] DocumentPicker error:', err);
    return null;
  }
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

  const info = await FileSystem.getInfoAsync(localUri, { size: true });
  if (info.exists && info.size > MAX_PHOTO_BYTES) {
    throw new Error('Photo exceeds maximum allowed size (8 MB). Please select a standard photo.');
  }

  const ext = getFileExtension(localUri);
  const mimeType = customMime || getMimeType(ext);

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
