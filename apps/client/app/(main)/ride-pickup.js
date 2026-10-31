import React, { useState, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { PROVIDER_GOOGLE } from 'react-native-maps';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, elevation } from '../../lib/theme';
import { useRideDraft } from '../../lib/rideDraft';

const INITIAL_REGION = {
  latitude: 9.0765,
  longitude: 7.4764,
  latitudeDelta: 0.012,
  longitudeDelta: 0.012,
};

export default function RidePickupScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { draft, patchRide } = useRideDraft();
  const mapRef = useRef(null);

  const [currentAddress, setCurrentAddress] = useState(draft.pickupAddress || 'Aminu Kano Crescent, Wuse 2');
  const [currentCoords, setCurrentCoords] = useState({
    latitude: draft.pickupLat || INITIAL_REGION.latitude,
    longitude: draft.pickupLng || INITIAL_REGION.longitude,
  });
  const [isLocating, setIsLocating] = useState(false);
  const [isGeocoding, setIsGeocoding] = useState(false);

  useEffect(() => {
    handleLocateMe();
  }, []);

  async function handleLocateMe() {
    setIsLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setIsLocating(false);
        return;
      }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (loc && loc.coords) {
        const coords = {
          latitude: loc.coords.latitude,
          longitude: loc.coords.longitude,
        };
        setCurrentCoords(coords);
        if (mapRef.current) {
          mapRef.current.animateToRegion({
            ...coords,
            latitudeDelta: 0.008,
            longitudeDelta: 0.008,
          });
        }
        reverseGeocode(coords.latitude, coords.longitude);
      }
    } catch {
      // fallback smoothly to initial region
    } finally {
      setIsLocating(false);
    }
  }

  async function reverseGeocode(lat, lng) {
    setIsGeocoding(true);
    try {
      const results = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
      if (results && results.length > 0) {
        const r = results[0];
        const street = r.street || r.name || 'Unnamed Road';
        const district = r.district || r.subregion || r.city || 'Abuja';
        setCurrentAddress(`${street}, ${district}`);
      }
    } catch {
      setCurrentAddress(`Point: ${lat.toFixed(4)}, ${lng.toFixed(4)}`);
    } finally {
      setIsGeocoding(false);
    }
  }

  function handleRegionChangeComplete(region) {
    setCurrentCoords({ latitude: region.latitude, longitude: region.longitude });
    reverseGeocode(region.latitude, region.longitude);
  }

  function handleConfirmPickup() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    patchRide({
      pickupAddress: currentAddress,
      pickupLat: currentCoords.latitude,
      pickupLng: currentCoords.longitude,
    });
    // If destination already chosen, go directly to choose-ride, otherwise go to destination picker
    if (draft.dropoffAddress) {
      router.push('/(main)/choose-ride');
    } else {
      router.push('/(main)/ride-destination');
    }
  }

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Map View */}
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={styles.map}
        initialRegion={{
          ...currentCoords,
          latitudeDelta: 0.012,
          longitudeDelta: 0.012,
        }}
        onRegionChangeComplete={handleRegionChangeComplete}
        showsUserLocation
        showsCompass={false}
      />

      {/* Center Pin Overlay (Draggable map style) */}
      <View style={styles.centerPinMarker} pointerEvents="none">
        <View style={styles.pinBubble}>
          <Text style={styles.pinBubbleText}>Pickup here</Text>
        </View>
        <View style={styles.pinHead}>
          <View style={styles.pinInnerDot} />
        </View>
        <View style={styles.pinPole} />
        <View style={styles.pinShadow} />
      </View>

      {/* Top Floating Header */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <Pressable
          style={styles.circleButton}
          onPress={() => router.back()}
          hitSlop={8}
        >
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </Pressable>

        <View style={styles.titleCard}>
          <Text style={styles.titleCardHeading}>SET PICKUP SPOT</Text>
          <Text style={styles.titleCardAddress} numberOfLines={1}>
            {isGeocoding ? 'Detecting street...' : currentAddress}
          </Text>
        </View>
      </View>

      {/* Floating GPS Recenter Button */}
      <Pressable
        style={[styles.recenterButton, { bottom: insets.bottom + 160 }]}
        onPress={handleLocateMe}
      >
        {isLocating ? (
          <ActivityIndicator size="small" color={colors.green} />
        ) : (
          <Ionicons name="locate" size={22} color={colors.green} />
        )}
      </Pressable>

      {/* Bottom Floating Card */}
      <View style={[styles.bottomSheet, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.safeSpotNote}>
          <Ionicons name="information-circle" size={16} color={colors.green} />
          <Text style={styles.safeSpotText}>
            Drag map so the pin is in a safe spot for your driver to pull over.
          </Text>
        </View>

        <Pressable
          style={({ pressed }) => [styles.confirmButton, pressed && styles.btnPressed]}
          onPress={handleConfirmPickup}
        >
          <Text style={styles.confirmButtonText}>Confirm Pickup Location</Text>
          <Ionicons name="checkmark" size={18} color={colors.white} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  map: {
    ...StyleSheet.absoluteFillObject,
  },
  centerPinMarker: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -40,
    marginTop: -68,
    width: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinBubble: {
    backgroundColor: colors.charcoal,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: radius.full,
    marginBottom: 4,
    ...elevation.small,
  },
  pinBubbleText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.white,
    letterSpacing: 0.2,
  },
  pinHead: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.green,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.medium,
  },
  pinInnerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.white,
  },
  pinPole: {
    width: 3,
    height: 14,
    backgroundColor: colors.green,
  },
  pinShadow: {
    width: 14,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(0, 0, 0, 0.25)',
    marginTop: 2,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  circleButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    ...elevation.medium,
  },
  titleCard: {
    flex: 1,
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.border,
    ...elevation.medium,
  },
  titleCardHeading: {
    fontSize: 9.5,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.8,
  },
  titleCardAddress: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    marginTop: 1,
  },
  recenterButton: {
    position: 'absolute',
    right: 16,
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    ...elevation.medium,
  },
  bottomSheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xxl || 24,
    borderTopRightRadius: radius.xxl || 24,
    paddingHorizontal: 20,
    paddingTop: 16,
    borderWidth: 1,
    borderColor: colors.border,
    ...elevation.high,
  },
  safeSpotNote: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#DCFCE7',
    marginBottom: 14,
    gap: 8,
  },
  safeSpotText: {
    flex: 1,
    fontSize: 12,
    color: colors.green,
    fontWeight: '600',
    lineHeight: 16,
  },
  confirmButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.green,
    paddingVertical: 14,
    borderRadius: radius.lg,
    gap: 8,
    ...elevation.medium,
  },
  btnPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  confirmButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.white,
  },
});
