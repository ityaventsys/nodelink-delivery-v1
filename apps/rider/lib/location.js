import * as Location from 'expo-location';

let memoryCachedCoords = null;

export function getCachedLocation() {
  return memoryCachedCoords;
}

export async function requestForegroundLocation() {
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (perm.status !== 'granted' && perm.canAskAgain) {
      perm = await Location.requestForegroundPermissionsAsync();
    }
    if (perm.status !== 'granted') {
      return { granted: false, position: null, servicesEnabled: false };
    }

    let servicesEnabled = true;
    try {
      const provider = await Location.getProviderStatusAsync();
      servicesEnabled = Boolean(provider.locationServicesEnabled);
    } catch (_) {}

    // 1. Try OS cached position first (immediate, instant response)
    let lastKnown = null;
    try {
      lastKnown = await Location.getLastKnownPositionAsync({});
      if (lastKnown?.coords) {
        memoryCachedCoords = lastKnown.coords;
      }
    } catch (_) {}

    // 2. Race high-accuracy GPS fix with a 7s timeout
    try {
      const positionPromise = Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      const timeoutPromise = new Promise((resolve) =>
        setTimeout(() => resolve(null), 7000)
      );

      const position = await Promise.race([positionPromise, timeoutPromise]);
      if (position?.coords) {
        memoryCachedCoords = position.coords;
        return { granted: true, position, servicesEnabled };
      }
      return {
        granted: true,
        position: lastKnown || (memoryCachedCoords ? { coords: memoryCachedCoords } : null),
        servicesEnabled,
      };
    } catch {
      // Fallback: try balanced accuracy if high accuracy hardware GPS threw
      try {
        const fallback = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (fallback?.coords) {
          memoryCachedCoords = fallback.coords;
          return { granted: true, position: fallback, servicesEnabled };
        }
      } catch (_) {}

      return {
        granted: true,
        position: lastKnown || (memoryCachedCoords ? { coords: memoryCachedCoords } : null),
        servicesEnabled,
      };
    }
  } catch {
    return {
      granted: false,
      position: memoryCachedCoords ? { coords: memoryCachedCoords } : null,
      servicesEnabled: true,
    };
  }
}

export function watchForegroundLocation(onUpdate) {
  return Location.watchPositionAsync(
    {
      accuracy: Location.Accuracy.High,
      timeInterval: 2000,
      distanceInterval: 1, // Fires with subtle movements or while driving
    },
    (pos) => {
      if (pos?.coords) {
        memoryCachedCoords = pos.coords;
      }
      if (onUpdate) onUpdate(pos);
    }
  );
}

export async function openLocationSettings() {
  try {
    await Location.openSettings();
  } catch (_) {}
}
