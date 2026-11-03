import { useEffect, useRef, useState } from 'react';
import { AnimatedRegion } from 'react-native-maps';

// Ride-hailing style courier marker: glides between position updates instead
// of jumping, and points the way it is actually moving. The heading comes
// from the last two positions; the phone's own heading is used only while
// the courier is moving (a parked phone reports 0 = north, or nonsense).

const GLIDE_MIN_MS = 500;
const GLIDE_MAX_MS = 2500;
// Further than this between two updates (a long gap, a GPS jump): place it.
const TELEPORT_METERS = 1000;
// Moves shorter than this are GPS jitter: don't turn the vehicle.
const TURN_MIN_METERS = 4;

const toRad = (d) => (d * Math.PI) / 180;

function metersBetween(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Compass bearing from a to b, 0–360 (0 = north). */
function bearingDeg(a, b) {
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * @param {{ lat: number, lng: number, heading?: number, speed?: number } | null} position
 * @returns {{ coordinate: AnimatedRegion | null, rotation: number }}
 *   coordinate: pass to <MarkerAnimated coordinate>; null while there's no position.
 */
export function useGlidingMarker(position) {
  const [coordinate, setCoordinate] = useState(null);
  const [rotation, setRotation] = useState(0);
  const last = useRef(null); // { lat, lng, at }
  const lat = position?.lat ?? null;
  const lng = position?.lng ?? null;
  const reportedHeading = Number(position?.heading) || 0;
  const moving = (Number(position?.speed) || 0) > 1; // m/s

  useEffect(() => {
    if (lat == null || lng == null) {
      last.current = null;
      setCoordinate(null);
      return;
    }
    const now = Date.now();
    const cur = { lat, lng };
    const prev = last.current;
    last.current = { lat, lng, at: now };

    if (!prev) {
      setCoordinate(new AnimatedRegion({ latitude: lat, longitude: lng, latitudeDelta: 0, longitudeDelta: 0 }));
      if (reportedHeading > 0) setRotation(reportedHeading);
      return;
    }

    const d = metersBetween(prev, cur);
    setCoordinate((region) => {
      if (!region) {
        return new AnimatedRegion({ latitude: lat, longitude: lng, latitudeDelta: 0, longitudeDelta: 0 });
      }
      const target = { latitude: lat, longitude: lng, latitudeDelta: 0, longitudeDelta: 0 };
      if (d > TELEPORT_METERS) {
        region.stopAnimation?.();
        region.setValue(target);
      } else if (d > 0.5) {
        region.stopAnimation?.();
        const duration = Math.min(GLIDE_MAX_MS, Math.max(GLIDE_MIN_MS, now - prev.at));
        region.timing({ ...target, duration, useNativeDriver: false }).start();
      }
      return region;
    });

    if (d >= TURN_MIN_METERS && d <= TELEPORT_METERS) {
      setRotation(bearingDeg(prev, cur));
    } else if (moving && reportedHeading > 0) {
      setRotation(reportedHeading);
    }
    // Only a new position should move the marker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng]);

  return { coordinate, rotation };
}
