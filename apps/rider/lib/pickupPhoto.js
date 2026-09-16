import * as ImagePicker from 'expo-image-picker';
import * as Crypto from 'expo-crypto';
import { supabase } from './supabaseClient';
import { ensureCameraPermission } from './permissions';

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
 * Launches the device camera to take a photo of the parcel condition.
 * @returns {Promise<{ uri: string, width: number, height: number, mimeType: string } | null>}
 */
export async function capturePickupPhoto() {
  const hasPerm = await ensureCameraPermission({ showDialog: true });
  if (!hasPerm) return null;

  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    quality: 0.85,
    allowsEditing: false,
    exif: false,
  });

  if (result.canceled || !result.assets?.length) {
    return null;
  }

  const asset = result.assets[0];
  const ext = getFileExtension(asset.uri);
  const mimeType = asset.mimeType || getMimeType(ext);

  return {
    uri: asset.uri,
    width: asset.width,
    height: asset.height,
    mimeType,
  };
}

/**
 * Launches the image library so rider can select an already-taken photo of the parcel.
 * @returns {Promise<{ uri: string, width: number, height: number, mimeType: string } | null>}
 */
export async function selectPickupPhotoFromLibrary() {
  const { status, canAskAgain } = await ImagePicker.getMediaLibraryPermissionsAsync();
  if (status !== 'granted' && canAskAgain) {
    const res = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (res.status !== 'granted') return null;
  } else if (status !== 'granted') {
    return null;
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.85,
    allowsEditing: false,
    exif: false,
  });

  if (result.canceled || !result.assets?.length) {
    return null;
  }

  const asset = result.assets[0];
  const ext = getFileExtension(asset.uri);
  const mimeType = asset.mimeType || getMimeType(ext);

  return {
    uri: asset.uri,
    width: asset.width,
    height: asset.height,
    mimeType,
  };
}

/**
 * Uploads the captured pickup photo to the private 'pickup-photos' bucket.
 * The path is strictly prefixed with `<orderId>/<uuid>.<ext>` per RLS policy.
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

  // 1. Fetch file content as blob
  const response = await fetch(localUri);
  const blob = await response.blob();

  if (blob.size > MAX_PHOTO_BYTES) {
    throw new Error('Photo exceeds maximum allowed size (8 MB). Please snap a standard photo.');
  }

  const ext = getFileExtension(localUri);
  const mimeType = customMime || getMimeType(ext);
  const fileUuid = Crypto.randomUUID();
  const storagePath = `${orderId}/${fileUuid}.${ext}`;

  // 2. Upload to Supabase Storage private bucket 'pickup-photos'
  const { error: uploadError } = await supabase.storage
    .from('pickup-photos')
    .upload(storagePath, blob, {
      contentType: mimeType,
      upsert: false,
    });

  if (uploadError) {
    console.error('[PickupPhoto] Storage upload failed:', uploadError);
    throw new Error(`Could not upload pickup photo: ${uploadError.message || 'Storage error'}`);
  }

  return storagePath;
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
