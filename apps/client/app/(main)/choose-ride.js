import React, { useState, useRef } from 'react';
import { View, StyleSheet } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { colors } from '../../lib/theme';
import { useRideDraft } from '../../lib/rideDraft';
import ChooseRideSheet from '../../components/ride/ChooseRideSheet';
import FindingDriverCard from '../../components/ride/FindingDriverCard';

const INITIAL_REGION = {
  latitude: 9.0765,
  longitude: 7.4764,
  latitudeDelta: 0.04,
  longitudeDelta: 0.04,
};

export default function ChooseRideScreen() {
  const router = useRouter();
  const { draft, startRideSearch, cancelRide } = useRideDraft();
  const mapRef = useRef(null);
  const [isSearching, setIsSearching] = useState(draft.rideStatus === 'searching');

  const pickupCoord = {
    latitude: draft.pickupLat || 9.0765,
    longitude: draft.pickupLng || 7.4764,
  };

  const dropoffCoord = {
    latitude: draft.dropoffLat || 9.0833,
    longitude: draft.dropoffLng || 7.4983,
  };

  function handleConfirmRide() {
    startRideSearch();
    setIsSearching(true);
  }

  function handleCancelSearch() {
    cancelRide();
    setIsSearching(false);
  }

  function handleDriverAccepted() {
    router.replace('/(main)/track-ride');
  }

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Map displaying the trip route */}
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={styles.map}
        initialRegion={INITIAL_REGION}
      >
        {/* Pickup Marker */}
        <Marker coordinate={pickupCoord} title="Pickup Spot">
          <View style={styles.pickupMarker}>
            <View style={styles.innerDot} />
          </View>
        </Marker>

        {/* Dropoff Marker */}
        <Marker coordinate={dropoffCoord} title="Destination">
          <View style={styles.dropoffMarker}>
            <View style={styles.innerSquare} />
          </View>
        </Marker>

        {/* Route Polyline Preview */}
        <Polyline
          coordinates={[
            pickupCoord,
            {
              latitude: (pickupCoord.latitude + dropoffCoord.latitude) / 2 + 0.002,
              longitude: (pickupCoord.longitude + dropoffCoord.longitude) / 2 - 0.003,
            },
            dropoffCoord,
          ]}
          strokeColor={colors.green}
          strokeWidth={4}
        />
      </MapView>

      {/* Bottom Sheet: Either Choose Class OR Finding Driver Radar */}
      <View style={styles.sheetWrapper}>
        {isSearching ? (
          <FindingDriverCard
            onCancel={handleCancelSearch}
            onDriverAccepted={handleDriverAccepted}
          />
        ) : (
          <ChooseRideSheet
            onConfirmRide={handleConfirmRide}
            onBack={() => router.back()}
          />
        )}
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
  pickupMarker: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    elevation: 4,
  },
  innerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  dropoffMarker: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    elevation: 4,
  },
  innerSquare: {
    width: 6,
    height: 6,
    backgroundColor: '#FFFFFF',
  },
  sheetWrapper: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
});
