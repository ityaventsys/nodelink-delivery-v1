import React, { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, Modal, Pressable, Animated, Easing } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, elevation } from '../../lib/theme';

const TOTAL_COUNTDOWN_SECS = 15;

export default function RideOfferModal({
  visible,
  offer = null,
  onAccept,
  onDecline,
}) {
  const [secondsLeft, setSecondsLeft] = useState(TOTAL_COUNTDOWN_SECS);
  const countdownAnim = useRef(new Animated.Value(1)).current;

  const defaultOffer = {
    id: 'rd_offer_101',
    passengerName: 'Aminat S.',
    passengerRating: 4.95,
    passengerTrips: 42,
    pickupAddress: 'Plot 104, Aminu Kano Crescent, Wuse 2',
    pickupDistanceKm: 1.2,
    pickupEtaMins: 4,
    dropoffAddress: 'Transcorp Hilton Hotel, Maitama, Abuja',
    tripDistanceKm: 6.4,
    fareNaira: '₦1,850',
    earningsNaira: '₦1,480',
    tierName: 'Standard Ride',
  };

  const activeOffer = offer || defaultOffer;

  useEffect(() => {
    let timer;
    if (visible) {
      setSecondsLeft(TOTAL_COUNTDOWN_SECS);
      countdownAnim.setValue(1);

      Animated.timing(countdownAnim, {
        toValue: 0,
        duration: TOTAL_COUNTDOWN_SECS * 1000,
        easing: Easing.linear,
        useNativeDriver: false,
      }).start();

      timer = setInterval(() => {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            clearInterval(timer);
            if (onDecline) onDecline();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      clearInterval(timer);
      countdownAnim.stopAnimation();
    };
  }, [visible, countdownAnim, onDecline]);

  if (!visible) return null;

  function handleAccept() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (onAccept) {
      onAccept(activeOffer);
    }
  }

  function handleDecline() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    if (onDecline) {
      onDecline();
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide">
      <View style={styles.overlay}>
        <View style={styles.alertCard}>
          {/* Header Banner: Passenger Ride indicator */}
          <View style={styles.badgeBanner}>
            <Ionicons name="car-sport" size={18} color={colors.white} />
            <Text style={styles.badgeBannerText}>PASSENGER RIDE OFFER</Text>
          </View>

          {/* Circular Countdown Progress */}
          <View style={styles.countdownContainer}>
            <View style={styles.countdownCircle}>
              <Text style={styles.countdownNum}>{secondsLeft}</Text>
              <Text style={styles.countdownSec}>sec</Text>
            </View>
          </View>

          {/* Earnings & Fare Headline */}
          <View style={styles.earningsBlock}>
            <Text style={styles.earningsKicker}>YOUR NET EARNINGS</Text>
            <Text style={styles.earningsValue}>{activeOffer.earningsNaira}</Text>
            <Text style={styles.fareSubText}>Total Fare: {activeOffer.fareNaira} (Cash payment)</Text>
          </View>

          {/* Passenger Info Card */}
          <View style={styles.passengerRow}>
            <View style={styles.avatarBox}>
              <Ionicons name="person" size={20} color={colors.charcoal} />
            </View>
            <View style={styles.passengerDetails}>
              <Text style={styles.passengerName}>{activeOffer.passengerName}</Text>
              <View style={styles.passengerRatingRow}>
                <Ionicons name="star" size={12} color="#F59E0B" />
                <Text style={styles.ratingText}>
                  {activeOffer.passengerRating} ({activeOffer.passengerTrips} trips)
                </Text>
              </View>
            </View>
            <View style={styles.tierPill}>
              <Text style={styles.tierPillText}>{activeOffer.tierName}</Text>
            </View>
          </View>

          {/* Trip Route Details */}
          <View style={styles.routeBox}>
            {/* Pickup */}
            <View style={styles.routeItem}>
              <View style={styles.pickupDot} />
              <View style={styles.routeTexts}>
                <View style={styles.pointHeaderRow}>
                  <Text style={styles.pointLabel}>PICKUP</Text>
                  <Text style={styles.pointMetric}>
                    {activeOffer.pickupDistanceKm} km • ~{activeOffer.pickupEtaMins} mins away
                  </Text>
                </View>
                <Text style={styles.addressText} numberOfLines={1}>
                  {activeOffer.pickupAddress}
                </Text>
              </View>
            </View>

            <View style={styles.connector} />

            {/* Dropoff */}
            <View style={styles.routeItem}>
              <View style={styles.dropoffSquare} />
              <View style={styles.routeTexts}>
                <View style={styles.pointHeaderRow}>
                  <Text style={styles.pointLabel}>DESTINATION</Text>
                  <Text style={styles.pointMetric}>{activeOffer.tripDistanceKm} km trip</Text>
                </View>
                <Text style={styles.addressText} numberOfLines={1}>
                  {activeOffer.dropoffAddress}
                </Text>
              </View>
            </View>
          </View>

          {/* Actions: Accept & Decline */}
          <View style={styles.actions}>
            <Pressable
              style={({ pressed }) => [styles.declineBtn, pressed && styles.btnPressed]}
              onPress={handleDecline}
            >
              <Text style={styles.declineBtnText}>Decline</Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [styles.acceptBtn, pressed && styles.btnPressed]}
              onPress={handleAccept}
            >
              <Ionicons name="checkmark-circle" size={20} color={colors.white} />
              <Text style={styles.acceptBtnText}>Accept Ride</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    justifyContent: 'center',
    padding: 16,
  },
  alertCard: {
    backgroundColor: colors.white,
    borderRadius: radius.xxl || 24,
    overflow: 'hidden',
    ...elevation.high,
  },
  badgeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.green,
    paddingVertical: 10,
    gap: 8,
  },
  badgeBannerText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: 1,
  },
  countdownContainer: {
    alignItems: 'center',
    marginTop: 14,
  },
  countdownCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#FEF3C7',
    borderWidth: 3,
    borderColor: '#F59E0B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countdownNum: {
    fontSize: 20,
    fontWeight: '800',
    color: '#92400E',
    lineHeight: 22,
  },
  countdownSec: {
    fontSize: 9,
    fontWeight: '700',
    color: '#B45309',
    textTransform: 'uppercase',
  },
  earningsBlock: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  earningsKicker: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.8,
  },
  earningsValue: {
    fontSize: 32,
    fontWeight: '900',
    color: colors.text,
    letterSpacing: -0.5,
    marginTop: 2,
  },
  fareSubText: {
    fontSize: 12,
    color: colors.green,
    fontWeight: '600',
    marginTop: 2,
  },
  passengerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    marginHorizontal: 16,
    padding: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  avatarBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  passengerDetails: {
    flex: 1,
  },
  passengerName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  passengerRatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 1,
  },
  ratingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#D97706',
  },
  tierPill: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  tierPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.blue,
  },
  routeBox: {
    margin: 16,
    backgroundColor: '#F8FAFC',
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  routeItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  pickupDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.green,
    marginTop: 4,
    marginRight: 12,
  },
  dropoffSquare: {
    width: 12,
    height: 12,
    borderRadius: 2,
    backgroundColor: '#0F172A',
    marginTop: 4,
    marginRight: 12,
  },
  connector: {
    width: 2,
    height: 18,
    backgroundColor: '#CBD5E1',
    marginLeft: 5,
    marginVertical: 4,
  },
  routeTexts: {
    flex: 1,
  },
  pointHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  pointLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.muted,
    letterSpacing: 0.6,
  },
  pointMetric: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.green,
  },
  addressText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    paddingTop: 0,
  },
  declineBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
  },
  declineBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.muted,
  },
  acceptBtn: {
    flex: 1.8,
    flexDirection: 'row',
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    ...elevation.medium,
  },
  btnPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  acceptBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.white,
  },
});
