import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, Image, Alert, Linking, ScrollView } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, elevation } from '../../lib/theme';
import { useRideDraft } from '../../lib/rideDraft';
import ShareTripModal from '../../components/ride/ShareTripModal';
import EmergencySosModal from '../../components/ride/EmergencySosModal';
import RideRatingSheet from '../../components/ride/RideRatingSheet';

function formatNaira(kobo) {
  if (kobo == null) return '—';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

export default function TrackRideScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    draft,
    simulateDriverArrived,
    startTrip,
    arriveDestination,
    cancelRide,
    resetRide,
  } = useRideDraft();
  const mapRef = useRef(null);

  const [shareModalVisible, setShareModalVisible] = useState(false);
  const [sosModalVisible, setSosModalVisible] = useState(false);
  const [waitTimerSecs, setWaitTimerSecs] = useState(285); // 4 min 45 sec left

  // Wait timer countdown when driver has arrived
  useEffect(() => {
    let interval;
    if (draft.rideStatus === 'driver_arrived' && waitTimerSecs > 0) {
      interval = setInterval(() => {
        setWaitTimerSecs((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [draft.rideStatus, waitTimerSecs]);

  const driver = draft.driver || {
    name: 'Ibrahim Danladi',
    photo: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
    phone: '0803 456 7890',
    rating: 4.92,
    tripsCount: 1420,
    vehicleModel: 'Toyota Corolla (2020)',
    vehicleColor: 'Silver Grey',
    licensePlate: 'RSH-842-AB',
    etaMins: 3,
  };

  const pickupCoord = {
    latitude: draft.pickupLat || 9.0765,
    longitude: draft.pickupLng || 7.4764,
  };

  const dropoffCoord = {
    latitude: draft.dropoffLat || 9.0833,
    longitude: draft.dropoffLng || 7.4983,
  };

  const driverCoord = {
    latitude: 9.0778,
    longitude: 7.4802,
  };

  function handleCallDriver() {
    Linking.openURL(`tel:${driver.phone.replace(/\s+/g, '')}`).catch(() => {
      Alert.alert('Call', `Dial ${driver.phone}`);
    });
  }

  function handleCancelRide() {
    Alert.alert(
      'Cancel this ride?',
      'Your driver is already en route. Are you sure you want to cancel?',
      [
        { text: 'Keep Ride', style: 'cancel' },
        {
          text: 'Cancel Ride',
          style: 'destructive',
          onPress: () => {
            cancelRide('Customer cancelled');
            router.replace('/(main)');
          },
        },
      ]
    );
  }

  // Format wait timer MM:SS
  const mins = Math.floor(waitTimerSecs / 60);
  const secs = waitTimerSecs % 60;
  const timerDisplay = `${mins}:${secs < 10 ? '0' : ''}${secs}`;

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Map View with route and car pin */}
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={styles.map}
        initialRegion={{
          latitude: pickupCoord.latitude,
          longitude: pickupCoord.longitude,
          latitudeDelta: 0.02,
          longitudeDelta: 0.02,
        }}
      >
        {/* Pickup Pin with ETA bubble */}
        <Marker coordinate={pickupCoord}>
          <View style={styles.etaMarkerContainer}>
            <View style={styles.etaBubble}>
              <Text style={styles.etaBubbleText}>
                {draft.rideStatus === 'in_transit'
                  ? 'Pickup'
                  : draft.rideStatus === 'driver_arrived'
                  ? 'Driver Here'
                  : `Driver ~${driver.etaMins}m`}
              </Text>
            </View>
            <View style={styles.pickupDot} />
          </View>
        </Marker>

        {/* Dropoff Pin */}
        <Marker coordinate={dropoffCoord}>
          <View style={styles.dropoffMarker}>
            <View style={styles.innerSquare} />
          </View>
        </Marker>

        {/* Driver Vehicle Live Marker */}
        {draft.rideStatus !== 'arrived_destination' && draft.rideStatus !== 'completed' && (
          <Marker coordinate={driverCoord}>
            <View style={styles.carMarkerBox}>
              <Ionicons name="car-sport" size={20} color={colors.white} />
            </View>
          </Marker>
        )}

        {/* Active Route Polyline */}
        <Polyline
          coordinates={[driverCoord, pickupCoord, dropoffCoord]}
          strokeColor={colors.green}
          strokeWidth={4}
        />
      </MapView>

      {/* Floating Header Actions (Back & Safety SOS) */}
      <View style={[styles.floatingHeader, { top: insets.top + 10 }]}>
        <Pressable
          style={styles.headerCircleBtn}
          onPress={() => router.push('/(main)')}
          hitSlop={8}
        >
          <Ionicons name="arrow-back" size={20} color={colors.text} />
        </Pressable>

        <View style={styles.headerRightActions}>
          {/* Share Trip Button */}
          <Pressable
            style={styles.headerPillBtn}
            onPress={() => setShareModalVisible(true)}
          >
            <Ionicons name="share-social-outline" size={16} color={colors.text} />
            <Text style={styles.headerBtnText}>Share</Text>
          </Pressable>

          {/* Emergency SOS Button */}
          <Pressable
            style={styles.sosHeaderBtn}
            onPress={() => setSosModalVisible(true)}
          >
            <Ionicons name="shield" size={16} color="#DC2626" />
            <Text style={styles.sosHeaderText}>SOS</Text>
          </Pressable>
        </View>
      </View>

      {/* Interactive Demo State Controller (For Testing / Prototype Walkthrough) */}
      <View style={[styles.demoToolbar, { top: insets.top + 60 }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.demoScroll}>
          <Pressable
            style={[styles.demoChip, draft.rideStatus === 'driver_assigned' && styles.demoChipActive]}
            onPress={() => {}}
          >
            <Text style={styles.demoChipText}>1. On Way</Text>
          </Pressable>
          <Pressable
            style={[styles.demoChip, draft.rideStatus === 'driver_arrived' && styles.demoChipActive]}
            onPress={simulateDriverArrived}
          >
            <Text style={styles.demoChipText}>2. Arrived</Text>
          </Pressable>
          <Pressable
            style={[styles.demoChip, draft.rideStatus === 'in_transit' && styles.demoChipActive]}
            onPress={startTrip}
          >
            <Text style={styles.demoChipText}>3. Trip Started</Text>
          </Pressable>
          <Pressable
            style={[styles.demoChip, draft.rideStatus === 'arrived_destination' && styles.demoChipActive]}
            onPress={arriveDestination}
          >
            <Text style={styles.demoChipText}>4. Destination</Text>
          </Pressable>
        </ScrollView>
      </View>

      {/* Dynamic Bottom Sheet Based on Trip State */}
      <View style={styles.bottomSheetWrapper}>
        {draft.rideStatus === 'arrived_destination' ? (
          <RideRatingSheet
            onFinish={() => {
              resetRide();
              router.replace('/(main)');
            }}
          />
        ) : (
          <View style={styles.statusCard}>
            <View style={styles.dragBar} />

            {/* Status Heading & Large Vehicle Plate Notice */}
            {draft.rideStatus === 'driver_arrived' ? (
              <View style={styles.arrivedAlertBanner}>
                <View style={styles.arrivedPulseDot} />
                <View style={styles.arrivedTextWrap}>
                  <Text style={styles.arrivedTitle}>YOUR DRIVER HAS ARRIVED!</Text>
                  <Text style={styles.arrivedSub}>
                    Meet driver outside. Free wait time remaining: {timerDisplay}
                  </Text>
                </View>
              </View>
            ) : draft.rideStatus === 'in_transit' ? (
              <View style={styles.inTransitBanner}>
                <Ionicons name="navigate-circle" size={24} color={colors.green} />
                <View style={styles.inTransitTextWrap}>
                  <Text style={styles.inTransitTitle}>En Route to Destination</Text>
                  <Text style={styles.inTransitSub} numberOfLines={1}>
                    To: {draft.dropoffAddress || 'Transcorp Hilton, Maitama'}
                  </Text>
                </View>
              </View>
            ) : (
              <View style={styles.statusHeaderRow}>
                <View style={styles.statusPill}>
                  <View style={styles.liveGreenDot} />
                  <Text style={styles.statusPillText}>Driver is on the way</Text>
                </View>
                <Text style={styles.etaLarge}>~{driver.etaMins} mins</Text>
              </View>
            )}

            {/* Large Arm's Length Plate Badge */}
            <View style={styles.plateContainer}>
              <View style={styles.plateCard}>
                <Text style={styles.plateLabel}>LICENSE PLATE</Text>
                <Text style={styles.plateValue}>{driver.licensePlate}</Text>
              </View>
              <View style={styles.vehicleColorCard}>
                <Text style={styles.vehicleColorLabel}>VEHICLE</Text>
                <Text style={styles.vehicleColorValue} numberOfLines={1}>
                  {driver.vehicleColor} • {driver.vehicleModel.split(' ')[0]}
                </Text>
              </View>
            </View>

            {/* Driver Profile Card */}
            <View style={styles.driverRow}>
              <Image source={{ uri: driver.photo }} style={styles.driverAvatar} />
              <View style={styles.driverDetails}>
                <View style={styles.nameRatingRow}>
                  <Text style={styles.driverName}>{driver.name}</Text>
                  <View style={styles.ratingBadge}>
                    <Ionicons name="star" size={12} color="#F59E0B" />
                    <Text style={styles.ratingText}>{driver.rating}</Text>
                  </View>
                </View>
                <Text style={styles.tripsCount}>{driver.tripsCount} completed trips</Text>
                <Text style={styles.carModelText}>{driver.vehicleModel}</Text>
              </View>

              {/* Call and Chat Quick Actions */}
              <View style={styles.contactButtonsRow}>
                <Pressable
                  style={styles.contactBtn}
                  onPress={handleCallDriver}
                  hitSlop={6}
                >
                  <Ionicons name="call" size={18} color={colors.green} />
                </Pressable>
                <Pressable
                  style={[styles.contactBtn, { backgroundColor: '#F1F5F9' }]}
                  onPress={() => router.push('/(main)/rider-chat')}
                  hitSlop={6}
                >
                  <Ionicons name="chatbubble-ellipses" size={18} color={colors.charcoal} />
                </Pressable>
              </View>
            </View>

            {/* Footer Summary with Fare & Cancel */}
            <View style={styles.sheetFooter}>
              <View style={styles.fareInfoCol}>
                <Text style={styles.fareLabel}>UPFRONT FARE</Text>
                <Text style={styles.fareValue}>{formatNaira(draft.fareKobo)}</Text>
                <Text style={styles.paymentMethodLabel}>
                  {draft.paymentMethod === 'cash' ? 'Cash on arrival' : 'Card payment'}
                </Text>
              </View>

              {draft.rideStatus !== 'in_transit' && (
                <Pressable style={styles.cancelTripBtn} onPress={handleCancelRide}>
                  <Text style={styles.cancelTripText}>Cancel Ride</Text>
                </Pressable>
              )}
            </View>
          </View>
        )}
      </View>

      {/* Share Trip Modal */}
      <ShareTripModal
        visible={shareModalVisible}
        onClose={() => setShareModalVisible(false)}
      />

      {/* Emergency SOS Modal */}
      <EmergencySosModal
        visible={sosModalVisible}
        onClose={() => setSosModalVisible(false)}
      />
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
  etaMarkerContainer: {
    alignItems: 'center',
  },
  etaBubble: {
    backgroundColor: colors.charcoal,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: radius.md,
    marginBottom: 4,
    ...elevation.small,
  },
  etaBubbleText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.white,
  },
  pickupDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.green,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  dropoffMarker: {
    width: 20,
    height: 20,
    borderRadius: 5,
    backgroundColor: '#0F172A',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  innerSquare: {
    width: 6,
    height: 6,
    backgroundColor: '#FFFFFF',
  },
  carMarkerBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    ...elevation.medium,
  },
  floatingHeader: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerCircleBtn: {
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
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
    ...elevation.medium,
  },
  headerBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  sosHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEE2E2',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: '#FCA5A5',
    gap: 4,
    ...elevation.medium,
  },
  sosHeaderText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#DC2626',
  },
  demoToolbar: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 40,
  },
  demoScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  demoChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  demoChipActive: {
    backgroundColor: colors.green,
    borderColor: colors.green,
  },
  demoChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.text,
  },
  bottomSheetWrapper: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
  statusCard: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xxl || 24,
    borderTopRightRadius: radius.xxl || 24,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 28,
    borderWidth: 1,
    borderColor: colors.border,
    ...elevation.high,
  },
  dragBar: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 12,
  },
  statusHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: '#DCFCE7',
    gap: 6,
  },
  liveGreenDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: colors.green,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.green,
  },
  etaLarge: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  arrivedAlertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: '#FCD34D',
    marginBottom: 12,
    gap: 10,
  },
  arrivedPulseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#D97706',
  },
  arrivedTextWrap: {
    flex: 1,
  },
  arrivedTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#92400E',
    letterSpacing: 0.5,
  },
  arrivedSub: {
    fontSize: 11,
    color: '#78350F',
    marginTop: 1,
  },
  inTransitBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: '#86EFAC',
    marginBottom: 12,
    gap: 10,
  },
  inTransitTextWrap: {
    flex: 1,
  },
  inTransitTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.green,
  },
  inTransitSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 1,
  },
  plateContainer: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  plateCard: {
    flex: 1.2,
    backgroundColor: '#F8FAFC',
    borderRadius: radius.lg,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 1.5,
    borderColor: '#0F172A',
  },
  plateLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.muted,
    letterSpacing: 0.5,
  },
  plateValue: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: 1.2,
    marginTop: 1,
  },
  vehicleColorCard: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: radius.lg,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  vehicleColorLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.5,
  },
  vehicleColorValue: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    marginTop: 3,
  },
  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  driverAvatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    marginRight: 12,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
  },
  driverDetails: {
    flex: 1,
  },
  nameRatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  driverName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFBEB',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    gap: 3,
  },
  ratingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#D97706',
  },
  tripsCount: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 1,
  },
  carModelText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.charcoal,
    marginTop: 1,
  },
  contactButtonsRow: {
    flexDirection: 'row',
    gap: 8,
    marginLeft: 10,
  },
  contactBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#E8F5E9',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#C8E6C9',
  },
  sheetFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 14,
  },
  fareInfoCol: {},
  fareLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.6,
  },
  fareValue: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    marginTop: 2,
  },
  paymentMethodLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.green,
    marginTop: 1,
  },
  cancelTripBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  cancelTripText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
  },
});
