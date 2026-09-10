import * as Location from 'expo-location';

export async function requestForegroundLocation() {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== 'granted') {
    return { granted: false, position: null };
  }

  try {
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
    });
    return { granted: true, position };
  } catch {
    return { granted: true, position: null };
  }
}

export function watchForegroundLocation(onUpdate) {
  return Location.watchPositionAsync(
    {
      accuracy: Location.Accuracy.High,
      timeInterval: 3000,
      distanceInterval: 10,
    },
    onUpdate,
  );
}

export async function openLocationSettings() {
  await Location.openSettings();
}
