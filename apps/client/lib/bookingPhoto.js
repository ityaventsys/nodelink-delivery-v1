import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { supabase } from './supabaseClient';

// Standard booking photo (portal 0177): optional, Standard only. Uploaded to
// the private `package-photos` bucket under <auth.uid>/<uuid>.jpg and sent as
// p_package_photo_url. Only staff, hosts and node agents (and, for an
// in-state Standard, the van driver) can open it; the customer never reads it
// back, so the local file is what this app shows.

const MAX_EDGE = 1600;
// The server refuses an upload older than 23 h; re-upload well before that.
const REUSE_UPLOAD_MS = 20 * 3600 * 1000;

export class BookingPhotoError extends Error {}

/**
 * Take a photo (camera) or choose one (gallery), downscaled to a JPEG.
 * @returns {Promise<{ uri: string } | null>} null when cancelled
 */
export async function chooseBookingPhoto({ camera }) {
  const perm = camera
    ? await ImagePicker.requestCameraPermissionsAsync()
    : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    throw new BookingPhotoError(
      camera ? 'Allow camera access to take a photo of the item.' : 'Allow photo access to choose a picture.'
    );
  }
  const launch = camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
  const result = await launch({ mediaTypes: ['images'], quality: 1, exif: false });
  if (result.canceled) return null;
  const asset = result.assets?.[0];
  if (!asset?.uri) throw new BookingPhotoError('Could not read that photo.');

  const longEdge = Math.max(asset.width || 0, asset.height || 0);
  const ops =
    longEdge > MAX_EDGE
      ? [(asset.width || 0) >= (asset.height || 0) ? { resize: { width: MAX_EDGE } } : { resize: { height: MAX_EDGE } }]
      : [];
  // Always re-encode: JPEG for HEIC, and no EXIF/GPS.
  const out = await ImageManipulator.manipulateAsync(asset.uri, ops, {
    compress: 0.8,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  return { uri: out.uri };
}

function uuid() {
  // RFC 4122 v4 shape; only needs to be unique within the user's folder.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * Upload the chosen photo, or reuse the upload already made for it.
 * @param {{ bookingPhotoUri: string, bookingPhotoPath?: string, bookingPhotoUploadedAt?: number }} draft
 * @returns {Promise<{ path: string, uploadedAt: number }>}
 */
export async function uploadBookingPhoto(draft) {
  if (
    draft.bookingPhotoPath &&
    draft.bookingPhotoUploadedAt &&
    Date.now() - draft.bookingPhotoUploadedAt < REUSE_UPLOAD_MS
  ) {
    return { path: draft.bookingPhotoPath, uploadedAt: draft.bookingPhotoUploadedAt };
  }
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth?.user?.id;
  if (!uid) throw new BookingPhotoError('Sign in again to add the photo.');

  const res = await fetch(draft.bookingPhotoUri);
  const data = await res.arrayBuffer();
  const path = `${uid}/${uuid()}.jpg`;
  const { error } = await supabase.storage
    .from('package-photos')
    .upload(path, data, { contentType: 'image/jpeg', upsert: false });
  if (error) {
    console.warn('[BookingPhoto] upload failed:', error.message);
    throw new BookingPhotoError('Could not upload the photo. Check your connection, or remove the photo and try again.');
  }
  return { path, uploadedAt: Date.now() };
}

/** create_order / create_interstate_order photo refusals. Null if not one. */
export function bookingPhotoErrorText(error) {
  switch (error?.hint) {
    case 'photo_invalid':
      return 'The item photo couldn’t be used. Please take it again on the previous screen.';
    case 'photo_not_allowed':
      return 'A photo can only be added to Standard delivery. Remove it on the previous screen.';
    default:
      return null;
  }
}
