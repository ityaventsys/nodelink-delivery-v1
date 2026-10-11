import * as Location from 'expo-location';
import { reverseGeocodePlace } from './placesProxy';

// The pickup label is what the sender reads back and what the rider is given
// (create_order's p_pickup_label). A reverse geocoder names the nearest place
// it knows, not necessarily the place the pin is in — a sender in one estate
// was shown the name of the next estate, a few hundred metres off. So a name
// is only stated outright when it is a building/landmark right at the pin;
// anything else is worded as "Near …", which stays true either way.

// A named building this close to the pin is taken to be the pin's own place.
export const EXACT_MATCH_METERS = 40;

/**
 * @param {{ name: string, area: string|null, kind: 'point'|'street'|'area', distanceMeters: number|null }|null} place
 * @param {number|null|undefined} accuracyMeters  GPS accuracy of the pin; null for a pin dropped by hand
 * @returns {string|null}
 */
export function formatPickupLabel(place, accuracyMeters) {
  if (!place?.name) return null;
  const text = [place.name, place.area].filter(Boolean).join(', ');
  const fixIsTight = accuracyMeters == null || accuracyMeters <= EXACT_MATCH_METERS;
  const exact =
    place.kind === 'point' &&
    place.distanceMeters != null &&
    place.distanceMeters <= EXACT_MATCH_METERS &&
    fixIsTight;
  return exact ? text : `Near ${text}`;
}

/**
 * Best-effort label for a pickup pin. Returns null when nothing could be
 * resolved, so the caller keeps its coordinate label.
 */
export async function resolvePickupLabel(latitude, longitude, accuracyMeters) {
  const { place } = await reverseGeocodePlace(latitude, longitude).catch(() => ({ place: null }));
  const label = formatPickupLabel(place, accuracyMeters);
  if (label) return label;

  // The device geocoder gives a name but no way to tell how far off it is,
  // so its answer is never stated as the exact place.
  try {
    const [native] = await Location.reverseGeocodeAsync({ latitude, longitude });
    const text = native ? [native.street, native.district || native.city].filter(Boolean).join(', ') : '';
    return text ? `Near ${text}` : null;
  } catch {
    return null;
  }
}
