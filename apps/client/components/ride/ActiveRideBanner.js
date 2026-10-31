import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation } from '../../lib/theme';
import { useRideDraft } from '../../lib/rideDraft';
import { RIDE_STATUS_LABELS } from '@nodelink/shared';

export default function ActiveRideBanner({ style }) {
  const router = useRouter();
  const { draft } = useRideDraft();

  if (!draft.activeRideId || draft.rideStatus === 'idle' || draft.rideStatus === 'completed' || draft.rideStatus === 'cancelled') {
    return null;
  }

  const isSearching = draft.rideStatus === 'searching';
  const statusLabel = RIDE_STATUS_LABELS[draft.rideStatus] || 'Active Trip';

  return (
    <Pressable
      style={({ pressed }) => [styles.banner, style, pressed && styles.pressed]}
      onPress={() => router.push('/(main)/track-ride')}
    >
      <View style={styles.iconCircle}>
        <Ionicons
          name={isSearching ? 'search' : 'car-sport'}
          size={18}
          color={colors.green}
        />
      </View>

      <View style={styles.content}>
        <View style={styles.statusRow}>
          <View style={styles.liveDot} />
          <Text style={styles.statusText}>{statusLabel}</Text>
        </View>
        <Text style={styles.driverInfo} numberOfLines={1}>
          {isSearching
            ? 'Matching with nearby drivers...'
            : `${draft.driver?.name || 'Driver'} • ${draft.driver?.vehicleModel || 'Car'}`}
        </Text>
      </View>

      <View style={styles.arrowWrap}>
        <Text style={styles.viewText}>Track</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.green} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1.5,
    borderColor: colors.mintBorder || '#86EFAC',
    ...elevation.medium,
  },
  pressed: {
    opacity: 0.92,
    transform: [{ scale: 0.99 }],
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#E8F5E9',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  content: {
    flex: 1,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.green,
    marginRight: 6,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.green,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  driverInfo: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  arrowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
  },
  viewText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.green,
    marginRight: 2,
  },
});
