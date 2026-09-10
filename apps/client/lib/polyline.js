/**
 * Decodes a Google "encoded polyline" string into the `{ latitude, longitude }`
 * point list that react-native-maps' <Polyline> wants.
 *
 * Inlined rather than pulling in @mapbox/polyline — it's ~20 lines of a
 * fully-specified, never-changing algorithm, same call as placesProxy.js's
 * hand-rolled session token: not worth a dependency.
 *
 * Algorithm: https://developers.google.com/maps/documentation/utilities/polylinealgorithm
 *
 * @param {string|null|undefined} encoded
 * @returns {{ latitude: number, longitude: number }[]}
 */
export function decodePolyline(encoded) {
  if (!encoded || typeof encoded !== 'string') return [];

  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte;

    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
  }

  return points;
}
