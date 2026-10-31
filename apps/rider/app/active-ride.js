import React, { useState, useRef, useEffect } from 'react';
import { setActivePassengerRide, clearActivePassengerRide } from '../lib/riderState';
import { View, Text, StyleSheet, Pressable, Image, Alert, Linking, ScrollView } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, elevation } from '../lib/theme';
import PassengerWaitTimer from '../components/ride/PassengerWaitTimer';
import RatePassengerModal from '../components/ride/RatePassengerModal';

export default function ActiveRideScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const mapRef = useRef(null);

  // States: 'going_to_pickup' | 'driver_arrived' | 'trip_started' | 'arrived_destination'
  const [step, setStep] = useState('going_to_pickup');
  const [rateModalVisible, setRateModalVisible] = useState(false);
  const [noShowEligible, setNoShowEligible] = useState(false);

  useEffect(() => {
    setActivePassengerRide(passenger);
    return () => {
      // cleanup if unmounted
    };
  }, []);

  const passenger = {
    name: 'Aminat S.',
    phone: '0802 345 6789',
    rating: 4.95,
    pickupAddress: 'Plot 104, Aminu Kano Crescent, Wuse 2, Abuja',
    dropoffAddress: 'Transcorp Hilton Hotel, Maitama, Abuja',
    fareNaira: '₦1,850',
    earningsNaira: '₦1,480',
    distanceKm: 6.4,
  };

  const driverCoord = { latitude: 9.0778, longitude: 7.4802 };
  const pickupCoord = { latitude: 9.0765, longitude: 7.4764 };
  const dropoffCoord = { latitude: 9.0833, longitude: 7.4983 };

  function handleCallPassenger() {
    Linking.openURL(`tel:${passenger.phone.replace(/\s+/g, '')}`).catch(() => {
      Alert.alert('Call', `Dial ${passenger.phone}`);
    });
  }

  function handleArrivedAtPickup() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setStep('driver_arrived');
  }

  function handleStartTrip() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setStep('trip_started');
  }

  function handleEndTrip() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setStep('arrived_destination');
  }

  function handleCollectCashAndFinish() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setRateModalVisible(true);
  }

  function handleCancelOrNoShow() {
    Alert.alert(
      noShowEligible ? 'Cancel as Passenger No-Show?' : 'Cancel Trip?',
      noShowEligible
        ? '5-minute wait time has elapsed. You will receive a no-show cancellation fee.'
        : 'Are you sure you want to cancel? Frequent cancellations may affect your acceptance rate.',
      [
        { text: 'Keep Trip', style: 'cancel' },
        {
          text: 'Confirm Cancel',
          style: 'destructive',
          onPress: () => {
            clearActivePassengerRide();
            router.replace('/(main)');
          },
        },
      ]
    );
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
          latitude: pickupCoord.latitude,
          longitude: pickupCoord.longitude,
          latitudeDelta: 0.025,
          longitudeDelta: 0.025,
        }}
      >
        {/* Driver marker */}
        <Marker coordinate={driverCoord}>
          <View style={styles.driverPinBox}>
            <Ionicons name="car-sport" size={18} color={colors.white} />
          </View>
        </Marker>

        {/* Pickup marker */}
        <Marker coordinate={pickupCoord}>
          <View style={styles.pickupPinBox}>
            <View style={styles.innerDot} />
          </View>
        </Marker>

        {/* Dropoff marker */}
        <Marker coordinate={dropoffCoord}>
          <View style={styles.dropoffPinBox}>
            <View style={styles.innerSquare} />
          </View>
        </Marker>

        {/* Route Polyline */}
        <Polyline
          coordinates={
            step === 'trip_started'
              ? [pickupCoord, dropoffCoord]
              : [driverCoord, pickupCoord]
          }
          strokeColor={colors.green}
          strokeWidth={4}
        />
      </MapView>

      {/* Top Floating Navigation HUD */}
      <View style={[styles.topHUD, { top: insets.top + 8 }]}>
        <View style={styles.turnBox}>
          <Ionicons
            name={step === 'trip_started' ? 'arrow-up' : 'arrow-forward'}
            size={24}
            color={colors.white}
          />
        </View>
        <View style={styles.turnDetails}>
          <Text style={styles.turnDistance}>
            {step === 'trip_started' ? 'In 350m' : 'In 120m'}
          </Text>
          <Text style={styles.turnInstruction} numberOfLines={1}>
            {step === 'trip_started'
              ? 'Turn right onto Shehu Shagari Way'
              : 'Arrive at Aminu Kano Crescent'}
          </Text>
        </View>
        <Pressable
          style={styles.sosButton}
          onPress={() => Alert.alert('Emergency Assistance', 'Connecting to 24/7 Security Hotline...')}
        >
          <Ionicons name="shield" size={16} color="#DC2626" />
          <Text style={styles.sosText}>SOS</Text>
        </Pressable>
      </View>

      {/* Interactive Step Switcher for Prototype Testing */}
      <View style={[styles.stepBar, { top: insets.top + 76 }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stepScroll}>
          <Pressable
            style={[styles.stepChip, step === 'going_to_pickup' && styles.stepChipActive]}
            onPress={() => setStep('going_to_pickup')}
          >
            <Text style={styles.stepChipText}>1. To Pickup</Text>
          </Pressable>
          <Pressable
            style={[styles.stepChip, step === 'driver_arrived' && styles.stepChipActive]}
            onPress={() => setStep('driver_arrived')}
          >
            <Text style={styles.stepChipText}>2. Arrived</Text>
          </Pressable>
          <Pressable
            style={[styles.stepChip, step === 'trip_started' && styles.stepChipActive]}
            onPress={() => setStep('trip_started')}
          >
            <Text style={styles.stepChipText}>3. In Transit</Text>
          </Pressable>
          <Pressable
            style={[styles.stepChip, step === 'arrived_destination' && styles.stepChipActive]}
            onPress={() => setStep('arrived_destination')}
          >
            <Text style={styles.stepChipText}>4. At Dropoff</Text>
          </Pressable>
        </ScrollView>
      </View>

      {/* Bottom Passenger Action Card */}
      <View style={[styles.bottomSheet, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.dragBar} />

        {/* Step-specific Guidance */}
        {step === 'driver_arrived' && (
          <PassengerWaitTimer
            onNoShowUnlocked={() => setNoShowEligible(true)}
            style={{ marginBottom: 12 }}
          />
        )}

        {/* Passenger Information Row */}
        <View style={styles.passengerRow}>
          <View style={styles.avatarCircle}>
            <Ionicons name="person" size={20} color={colors.charcoal} />
          </View>
          <View style={styles.passengerMeta}>
            <View style={styles.nameRow}>
              <Text style={styles.passengerName}>{passenger.name}</Text>
              <View style={styles.ratingBadge}>
                <Ionicons name="star" size={11} color="#D97706" />
                <Text style={styles.ratingText}>{passenger.rating}</Text>
              </View>
            </View>
            <Text style={styles.earningsHighlight}>
              Earn: {passenger.earningsNaira} • Collect: {passenger.fareNaira} (Cash)
            </Text>
          </View>

          {/* Quick Call & Chat */}
          <View style={styles.actionButtonsRow}>
            <Pressable style={styles.callBtn} onPress={handleCallPassenger}>
              <Ionicons name="call" size={18} color={colors.green} />
            </Pressable>
            <Pressable
              style={styles.chatBtn}
              onPress={() => router.push('/order-chat')}
            >
              <Ionicons name="chatbubble-ellipses" size={18} color={colors.charcoal} />
            </Pressable>
          </View>
        </View>

        {/* Destination / Address Display */}
        <View style={styles.addressBox}>
          <Ionicons
            name={step === 'trip_started' ? 'flag' : 'location'}
            size={16}
            color={step === 'trip_started' ? '#0F172A' : colors.green}
          />
          <Text style={styles.addressLabel} numberOfLines={1}>
            {step === 'trip_started'
              ? `Dropoff: ${passenger.dropoffAddress}`
              : `Pickup: ${passenger.pickupAddress}`}
          </Text>
        </View>

        {/* Primary Action Button by Step */}
        {step === 'going_to_pickup' && (
          <Pressable style={styles.primaryActionBtn} onPress={handleArrivedAtPickup}>
            <Ionicons name="location" size={20} color={colors.white} />
            <Text style={styles.primaryActionText}>I Have Arrived at Pickup</Text>
          </Pressable>
        )}

        {step === 'driver_arrived' && (
          <Pressable
            style={[styles.primaryActionBtn, { backgroundColor: '#008751' }]}
            onPress={handleStartTrip}
          >
            <Ionicons name="play" size={20} color={colors.white} />
            <Text style={styles.primaryActionText}>Start Trip with Passenger</Text>
          </Pressable>
        )}

        {step === 'trip_started' && (
          <Pressable
            style={[styles.primaryActionBtn, { backgroundColor: '#0066FF' }]}
            onPress={handleEndTrip}
          >
            <Ionicons name="checkmark-done" size={20} color={colors.white} />
            <Text style={styles.primaryActionText}>Arrived at Destination</Text>
          </Pressable>
        )}

        {step === 'arrived_destination' && (
          <Pressable
            style={[styles.primaryActionBtn, { backgroundColor: colors.green }]}
            onPress={handleCollectCashAndFinish}
          >
            <Ionicons name="cash" size={20} color={colors.white} />
            <Text style={styles.primaryActionText}>
              Collect {passenger.fareNaira} Cash & Complete
            </Text>
          </Pressable>
        )}

        {/* Cancel Trip Option */}
        {step !== 'arrived_destination' && (
          <Pressable style={styles.cancelBtn} onPress={handleCancelOrNoShow}>
            <Text style={styles.cancelBtnText}>
              {noShowEligible ? 'Passenger Did Not Show Up (Claim Fee)' : 'Cancel Trip'}
            </Text>
          </Pressable>
        )}
      </View>

      {/* Rate Passenger Modal */}
      <RatePassengerModal
        visible={rateModalVisible}
        passengerName={passenger.name}
        earningsNaira={passenger.earningsNaira}
        fareNaira={passenger.fareNaira}
        onSubmit={() => {
          setRateModalVisible(false);
          router.replace('/(main)');
        }}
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
  driverPinBox: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    elevation: 4,
  },
  pickupPinBox: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  innerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  dropoffPinBox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  innerSquare: {
    width: 6,
    height: 6,
    backgroundColor: '#FFFFFF',
  },
  topHUD: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.charcoal,
    borderRadius: radius.xl,
    padding: 12,
    ...elevation.high,
  },
  turnBox: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  turnDetails: {
    flex: 1,
  },
  turnDistance: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.white,
  },
  turnInstruction: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 1,
  },
  sosButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEE2E2',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.full,
    gap: 4,
  },
  sosText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#DC2626',
  },
  stepBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 38,
  },
  stepScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  stepChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  stepChipActive: {
    backgroundColor: colors.green,
    borderColor: colors.green,
  },
  stepChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.text,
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
    paddingTop: 10,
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
  passengerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  passengerMeta: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  passengerName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radius.sm,
    gap: 2,
  },
  ratingText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#D97706',
  },
  earningsHighlight: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.green,
    marginTop: 2,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  callBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#E8F5E9',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#C8E6C9',
  },
  chatBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  addressBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: radius.md,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 14,
    gap: 8,
  },
  addressLabel: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.text,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.green,
    paddingVertical: 14,
    borderRadius: radius.lg,
    gap: 8,
    ...elevation.medium,
  },
  primaryActionText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.white,
  },
  cancelBtn: {
    alignItems: 'center',
    paddingVertical: 10,
    marginTop: 6,
  },
  cancelBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.muted,
  },
});
