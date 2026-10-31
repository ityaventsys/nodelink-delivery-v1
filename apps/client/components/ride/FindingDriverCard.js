import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Animated, Easing, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation } from '../../lib/theme';
import { useRideDraft } from '../../lib/rideDraft';
import { RIDE_TIER_CONFIG, RIDE_TIERS } from '@nodelink/shared';

function formatNaira(kobo) {
  if (kobo == null) return '—';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

export default function FindingDriverCard({ onCancel, onDriverAccepted, style }) {
  const { draft, simulateDriverAccepted } = useRideDraft();
  const [secondsElapsed, setSecondsElapsed] = useState(0);
  const [isTimedOut, setIsTimedOut] = useState(false);

  // Radar Pulse Animation
  const pulse1 = useRef(new Animated.Value(0)).current;
  const pulse2 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    function animatePulse(anim, delay) {
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, {
            toValue: 1,
            duration: 2000,
            easing: Easing.out(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      ).start();
    }

    animatePulse(pulse1, 0);
    animatePulse(pulse2, 1000);
  }, [pulse1, pulse2]);

  // Timer counter
  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsElapsed((prev) => {
        if (prev >= 60) {
          setIsTimedOut(true);
          clearInterval(timer);
          return prev;
        }
        return prev + 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const tierConfig = RIDE_TIER_CONFIG[draft.selectedTier] || RIDE_TIER_CONFIG[RIDE_TIERS.STANDARD];

  function handleDemoAccept() {
    simulateDriverAccepted();
    if (onDriverAccepted) {
      onDriverAccepted();
    }
  }

  function handleCancelConfirm() {
    Alert.alert(
      'Cancel ride request?',
      'Are you sure you want to stop searching for nearby drivers?',
      [
        { text: 'Keep searching', style: 'cancel' },
        {
          text: 'Yes, Cancel',
          style: 'destructive',
          onPress: onCancel,
        },
      ]
    );
  }

  return (
    <View style={[styles.card, style]}>
      {/* Top Drag Bar */}
      <View style={styles.dragBar} />

      {!isTimedOut ? (
        <>
          {/* Radar Animation Area */}
          <View style={styles.radarContainer}>
            <Animated.View
              style={[
                styles.radarWave,
                {
                  transform: [
                    {
                      scale: pulse1.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.6, 2.2],
                      }),
                    },
                  ],
                  opacity: pulse1.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.7, 0],
                  }),
                },
              ]}
            />
            <Animated.View
              style={[
                styles.radarWave,
                {
                  transform: [
                    {
                      scale: pulse2.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.6, 2.2],
                      }),
                    },
                  ],
                  opacity: pulse2.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.7, 0],
                  }),
                },
              ]}
            />

            {/* Central Vehicle Badge */}
            <View style={styles.centerBadge}>
              <Ionicons name={tierConfig.icon} size={28} color={colors.white} />
            </View>
          </View>

          {/* Status Text */}
          <Text style={styles.title}>Connecting you with a driver...</Text>
          <Text style={styles.subtitle}>
            Contacting high-rated drivers around your pickup point ({60 - secondsElapsed}s)
          </Text>

          {/* Details Pill */}
          <View style={styles.detailsPill}>
            <Text style={styles.tierName}>{tierConfig.name}</Text>
            <Text style={styles.dot}>•</Text>
            <Text style={styles.fareText}>{formatNaira(draft.fareKobo)}</Text>
            <Text style={styles.dot}>•</Text>
            <Text style={styles.paymentText}>
              {draft.paymentMethod === 'cash' ? 'Cash' : 'Card'}
            </Text>
          </View>

          {/* Demo trigger helper for testing prototype flow */}
          <Pressable style={styles.demoTrigger} onPress={handleDemoAccept}>
            <Ionicons name="flash" size={14} color="#008751" />
            <Text style={styles.demoTriggerText}>Demo: Simulate Driver Found</Text>
          </Pressable>

          {/* Cancel Search Button */}
          <Pressable
            style={({ pressed }) => [styles.cancelButton, pressed && styles.cancelPressed]}
            onPress={handleCancelConfirm}
          >
            <Text style={styles.cancelButtonText}>Cancel Search</Text>
          </Pressable>
        </>
      ) : (
        /* Timeout State */
        <View style={styles.timeoutContainer}>
          <View style={styles.timeoutIconBox}>
            <Ionicons name="alert-circle" size={32} color={colors.warning} />
          </View>
          <Text style={styles.timeoutTitle}>No drivers answered in time</Text>
          <Text style={styles.timeoutSubtitle}>
            All nearby drivers are currently on trips or out of range. You can retry or switch vehicle class.
          </Text>

          <View style={styles.timeoutActions}>
            <Pressable
              style={styles.retryButton}
              onPress={() => {
                setIsTimedOut(false);
                setSecondsElapsed(0);
              }}
            >
              <Text style={styles.retryButtonText}>Try Again</Text>
            </Pressable>

            <Pressable style={styles.backButton} onPress={onCancel}>
              <Text style={styles.backButtonText}>Change Vehicle Class</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xxl || 24,
    borderTopRightRadius: radius.xxl || 24,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 28,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    ...elevation.high,
  },
  dragBar: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    marginBottom: 16,
  },
  radarContainer: {
    width: 110,
    height: 110,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 10,
  },
  radarWave: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: '#DCFCE7',
    borderWidth: 1.5,
    borderColor: '#86EFAC',
  },
  centerBadge: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.medium,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
    marginTop: 10,
  },
  subtitle: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    marginTop: 4,
    paddingHorizontal: 20,
  },
  detailsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: radius.full,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: 16,
  },
  tierName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  dot: {
    marginHorizontal: 8,
    color: colors.muted,
  },
  fareText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.green,
  },
  paymentText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.muted,
  },
  demoTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    marginTop: 14,
    gap: 6,
  },
  demoTriggerText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#008751',
  },
  cancelButton: {
    width: '100%',
    paddingVertical: 13,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  cancelPressed: {
    backgroundColor: '#F1F5F9',
  },
  cancelButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.muted,
  },
  timeoutContainer: {
    alignItems: 'center',
    paddingVertical: 10,
    width: '100%',
  },
  timeoutIconBox: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#FFF7ED',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  timeoutTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  timeoutSubtitle: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
    paddingHorizontal: 16,
  },
  timeoutActions: {
    width: '100%',
    gap: 10,
    marginTop: 20,
  },
  retryButton: {
    backgroundColor: colors.green,
    paddingVertical: 13,
    borderRadius: radius.lg,
    alignItems: 'center',
  },
  retryButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.white,
  },
  backButton: {
    backgroundColor: '#F1F5F9',
    paddingVertical: 12,
    borderRadius: radius.lg,
    alignItems: 'center',
  },
  backButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
});
