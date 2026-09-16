import { Alert, Linking } from 'react-native';
import * as Location from 'expo-location';
import { Audio } from 'expo-av';
import * as Notifications from 'expo-notifications';

async function getImagePickerSafe() {
  try {
    const mod = await import('expo-image-picker');
    return mod;
  } catch (_) {
    return null;
  }
}

/**
 * Opens system settings for NodeLink Rider so the user can toggle permissions.
 */
export async function openAppSettings() {
  try {
    await Linking.openSettings();
  } catch (_) {}
}

/**
 * Strictly verifies and requests foreground location permission.
 * If permission is denied or GPS is turned off, displays an actionable prompt
 * directing the user to system settings.
 *
 * @param {Object} [options]
 * @param {boolean} [options.showDialog=true]
 * @returns {Promise<{ granted: boolean, servicesEnabled: boolean }>}
 */
export async function ensureLocationPermission({ showDialog = true } = {}) {
  try {
    const { status: existingStatus, canAskAgain } = await Location.getForegroundPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted' && canAskAgain) {
      const { status } = await Location.requestForegroundPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      if (showDialog) {
        Alert.alert(
          'Location Access Required',
          'NodeLink Rider strictly requires precise location access to detect your service node, calculate delivery routes, and receive order assignments.\n\nPlease enable Location permission in Settings.',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Open Settings',
              onPress: openAppSettings,
            },
          ]
        );
      }
      return { granted: false, servicesEnabled: false };
    }

    // Verify hardware GPS / device location toggle is turned on
    let servicesEnabled = true;
    try {
      const provider = await Location.getProviderStatusAsync();
      servicesEnabled = Boolean(provider?.locationServicesEnabled);
    } catch (_) {}

    if (!servicesEnabled && showDialog) {
      Alert.alert(
        'GPS Location Turned Off',
        'Device location is switched off on your phone. Please turn on GPS location services in your phone quick settings to check into service nodes.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Open Settings',
            onPress: openAppSettings,
          },
        ]
      );
    }

    return { granted: true, servicesEnabled };
  } catch (err) {
    console.warn('[Permissions] ensureLocationPermission error:', err.message);
    return { granted: false, servicesEnabled: false };
  }
}

/**
 * Strictly verifies and requests microphone permission for WebRTC calls and voice notes.
 * If permission is denied, displays an alert directing user to system settings.
 *
 * @param {Object} [options]
 * @param {boolean} [options.showDialog=true]
 * @param {string} [options.purpose='in-app voice calls']
 * @returns {Promise<boolean>}
 */
export async function ensureMicrophonePermission({
  showDialog = true,
  purpose = 'in-app voice calls',
} = {}) {
  try {
    const { status: existingStatus, canAskAgain } = await Audio.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted' && canAskAgain) {
      const { status } = await Audio.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      if (showDialog) {
        Alert.alert(
          'Microphone Access Required',
          `NodeLink Rider requires microphone permission for ${purpose}.\n\nPlease allow microphone access in your phone Settings to continue.`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Open Settings',
              onPress: openAppSettings,
            },
          ]
        );
      }
      return false;
    }

    return true;
  } catch (err) {
    console.warn('[Permissions] ensureMicrophonePermission error:', err.message);
    return false;
  }
}

/**
 * Checks and requests notification permissions.
 *
 * @param {Object} [options]
 * @param {boolean} [options.showDialog=false]
 * @returns {Promise<boolean>}
 */
export async function ensureNotificationPermission({ showDialog = false } = {}) {
  try {
    const { status: existingStatus, canAskAgain } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted' && canAskAgain) {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      if (showDialog) {
        Alert.alert(
          'Notification Permission Required',
          'NodeLink Rider uses notifications for incoming customer calls, delivery alerts, and order dispatches.\n\nPlease enable notifications in Settings.',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Open Settings',
              onPress: openAppSettings,
            },
          ]
        );
      }
      return false;
    }

    return true;
  } catch (err) {
    console.warn('[Permissions] ensureNotificationPermission error:', err.message);
    return false;
  }
}

/**
 * Checks and requests camera permissions for photographing parcels at pickup.
 *
 * @param {Object} [options]
 * @param {boolean} [options.showDialog=true]
 * @returns {Promise<boolean>}
 */
export async function ensureCameraPermission({ showDialog = true } = {}) {
  try {
    const ImagePicker = await getImagePickerSafe();
    if (!ImagePicker?.getCameraPermissionsAsync) {
      // ImagePicker native module not bundled in current dev client — continue safely
      return true;
    }
    const { status: existingStatus, canAskAgain } = await ImagePicker.getCameraPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted' && canAskAgain) {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      if (showDialog) {
        Alert.alert(
          'Camera Access Required',
          'NodeLink Rider requires camera access to photograph the initial state of parcels at pickup.\n\nPlease enable Camera permission in Settings.',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Open Settings',
              onPress: openAppSettings,
            },
          ]
        );
      }
      return false;
    }

    return true;
  } catch (err) {
    console.warn('[Permissions] ensureCameraPermission error:', err?.message || err);
    return true;
  }
}

/**
 * Requests all core rider permissions (Location, Notifications, Microphone, Camera)
 * sequentially at root launch so the user can accept all permissions at once
 * upfront without encountering fragmented permission prompts later.
 *
 * @returns {Promise<{ location: boolean, notifications: boolean, microphone: boolean, camera: boolean }>}
 */
export async function requestAllAppPermissions() {
  const results = {
    location: false,
    notifications: false,
    microphone: false,
    camera: false,
  };

  // 1. Foreground Location (for GPS dispatch, service node detection, navigation)
  try {
    const { status: locExisting, canAskAgain: locCanAsk } = await Location.getForegroundPermissionsAsync();
    if (locExisting === 'granted') {
      results.location = true;
    } else if (locCanAsk) {
      const { status } = await Location.requestForegroundPermissionsAsync();
      results.location = status === 'granted';
    }
  } catch (err) {
    console.warn('[Permissions] Foreground location request error:', err?.message || err);
  }

  // 2. Notifications (for dispatches, incoming call alerts, critical delivery updates)
  try {
    const { status: notifExisting, canAskAgain: notifCanAsk } = await Notifications.getPermissionsAsync();
    if (notifExisting === 'granted') {
      results.notifications = true;
    } else if (notifCanAsk) {
      const { status } = await Notifications.requestPermissionsAsync();
      results.notifications = status === 'granted';
    }
  } catch (err) {
    console.warn('[Permissions] Notifications request error:', err?.message || err);
  }

  // 3. Audio / Microphone (for in-app VoIP WebRTC customer calls and voice notes)
  try {
    const { status: micExisting, canAskAgain: micCanAsk } = await Audio.getPermissionsAsync();
    if (micExisting === 'granted') {
      results.microphone = true;
    } else if (micCanAsk) {
      const { status } = await Audio.requestPermissionsAsync();
      results.microphone = status === 'granted';
    }
  } catch (err) {
    console.warn('[Permissions] Microphone request error:', err?.message || err);
  }

  // 4. Camera (for parcel pickup photo verification)
  try {
    const ImagePicker = await getImagePickerSafe();
    if (ImagePicker?.getCameraPermissionsAsync) {
      const { status: camExisting, canAskAgain: camCanAsk } = await ImagePicker.getCameraPermissionsAsync();
      if (camExisting === 'granted') {
        results.camera = true;
      } else if (camCanAsk) {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        results.camera = status === 'granted';
      }
    } else {
      results.camera = true;
    }
  } catch (err) {
    console.warn('[Permissions] Camera request error:', err?.message || err);
  }

  return results;
}

