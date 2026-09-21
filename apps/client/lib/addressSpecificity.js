// Whether a Google place pick is a whole area ("Maitama", "Wuse Zone 5") rather
// than something a rider can actually be sent to (a street, house or landmark).
// An area pick resolves to the middle of that area, so on its own it gives the
// rider nowhere to go — dropoff.js makes the customer add street/landmark
// detail before continuing.

const AREA_TYPES = new Set([
  'political',
  'geocode',
  'locality',
  'sublocality',
  'sublocality_level_1',
  'sublocality_level_2',
  'sublocality_level_3',
  'sublocality_level_4',
  'sublocality_level_5',
  'neighborhood',
  'colloquial_area',
  'administrative_area_level_1',
  'administrative_area_level_2',
  'administrative_area_level_3',
  'administrative_area_level_4',
  'administrative_area_level_5',
  'postal_code',
  'postal_code_prefix',
  'country',
]);

/**
 * @param {string[] | undefined} types  place types from the autocomplete suggestion
 * @param {boolean | undefined} hasStreetLevel  from place details' address components
 */
export function isAreaLevelPlace(types, hasStreetLevel) {
  if (Array.isArray(types) && types.length > 0) {
    return types.every((t) => AREA_TYPES.has(t));
  }
  // No types to go on — fall back to whether the address has any street-level part.
  return hasStreetLevel === false;
}

// Long enough to be a real street / house number / landmark, not a stray letter.
export const DROPOFF_DETAIL_MIN_LENGTH = 5;

export function isDropoffDetailValid(detail) {
  return (detail || '').trim().length >= DROPOFF_DETAIL_MIN_LENGTH;
}
