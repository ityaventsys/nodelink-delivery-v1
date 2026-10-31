import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation } from '../../lib/theme';
import { useRideDraft } from '../../lib/rideDraft';

const SAVED_PLACES = [
  {
    id: 'home',
    name: 'Home',
    address: 'Plot 104, 3rd Avenue, Gwarinpa, Abuja',
    lat: 9.1082,
    lng: 7.4085,
    icon: 'home',
    color: '#008751',
  },
  {
    id: 'work',
    name: 'Work',
    address: 'Churchgate Plaza, Central Business District, Abuja',
    lat: 9.0579,
    lng: 7.4898,
    icon: 'briefcase',
    color: '#0066FF',
  },
];

const RECENT_PLACES = [
  {
    id: 'rec_1',
    name: 'Maitama Farmers Market',
    address: 'IBB Way, Maitama, Abuja',
    lat: 9.0833,
    lng: 7.4983,
    distanceKm: 4.8,
  },
  {
    id: 'rec_2',
    name: 'Jabi Lake Mall',
    address: 'Bala Sokoto Way, Jabi, Abuja',
    lat: 9.0621,
    lng: 7.4245,
    distanceKm: 7.2,
  },
  {
    id: 'rec_3',
    name: 'Nnamdi Azikiwe Int. Airport (ABV)',
    address: 'Airport Road, Abuja',
    lat: 9.0065,
    lng: 7.2631,
    distanceKm: 28.5,
  },
];

export default function WhereToCard({ style }) {
  const router = useRouter();
  const { patchRide } = useRideDraft();

  function handleSelectDestination(place) {
    patchRide({
      dropoffAddress: place.address,
      dropoffLat: place.lat,
      dropoffLng: place.lng,
      distanceKm: place.distanceKm || 5.2,
    });
    router.push('/(main)/choose-ride');
  }

  return (
    <View style={[styles.card, style]}>
      {/* Search Input Trigger */}
      <Pressable
        style={({ pressed }) => [styles.searchTrigger, pressed && styles.searchTriggerPressed]}
        onPress={() => router.push('/(main)/ride-destination')}
      >
        <Ionicons name="search" size={20} color={colors.green} style={styles.searchIcon} />
        <View style={styles.searchPrompt}>
          <Text style={styles.whereToText}>Where to?</Text>
          <Text style={styles.nowText}>Now • Anyone can ride</Text>
        </View>
        <View style={styles.clockPill}>
          <Ionicons name="time-outline" size={14} color={colors.charcoal} />
          <Text style={styles.nowPillText}>Now</Text>
        </View>
      </Pressable>

      {/* Quick Saved Shortcuts: Home & Work */}
      <View style={styles.shortcutsRow}>
        {SAVED_PLACES.map((place) => (
          <Pressable
            key={place.id}
            style={({ pressed }) => [styles.shortcutChip, pressed && styles.chipPressed]}
            onPress={() => handleSelectDestination(place)}
          >
            <View style={[styles.shortcutIconWrap, { backgroundColor: place.color + '15' }]}>
              <Ionicons name={place.icon} size={15} color={place.color} />
            </View>
            <View style={styles.shortcutTextWrap}>
              <Text style={styles.shortcutName}>{place.name}</Text>
              <Text style={styles.shortcutSub} numberOfLines={1}>
                {place.address.split(',')[0]}
              </Text>
            </View>
          </Pressable>
        ))}
      </View>

      {/* Divider */}
      <View style={styles.divider} />

      {/* Recent Destinations List */}
      <Text style={styles.recentsHeading}>RECENT DESTINATIONS</Text>
      <View style={styles.recentsList}>
        {RECENT_PLACES.map((place, idx) => (
          <Pressable
            key={place.id}
            style={({ pressed }) => [
              styles.recentRow,
              idx < RECENT_PLACES.length - 1 && styles.recentRowBorder,
              pressed && styles.rowPressed,
            ]}
            onPress={() => handleSelectDestination(place)}
          >
            <View style={styles.recentIconWrap}>
              <Ionicons name="location-outline" size={18} color={colors.muted} />
            </View>
            <View style={styles.recentInfo}>
              <Text style={styles.recentTitle}>{place.name}</Text>
              <Text style={styles.recentAddress} numberOfLines={1}>
                {place.address}
              </Text>
            </View>
            <Text style={styles.recentDistance}>{place.distanceKm} km</Text>
          </Pressable>
        ))}
      </View>

      {/* Set on map button */}
      <Pressable
        style={({ pressed }) => [styles.mapPickerRow, pressed && styles.rowPressed]}
        onPress={() => router.push('/(main)/ride-pickup')}
      >
        <Ionicons name="map-outline" size={18} color={colors.green} style={{ marginRight: 10 }} />
        <Text style={styles.mapPickerText}>Set pickup & destination on map</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.green} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xxl || 24,
    borderTopRightRadius: radius.xxl || 24,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 24,
    borderWidth: 1,
    borderColor: colors.border,
    ...elevation.high,
  },
  searchTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: radius.xl || 20,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
  },
  searchTriggerPressed: {
    backgroundColor: '#E2E8F0',
  },
  searchIcon: {
    marginRight: 12,
  },
  searchPrompt: {
    flex: 1,
  },
  whereToText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  nowText: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 1,
  },
  clockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  nowPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
    marginLeft: 4,
  },
  shortcutsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  shortcutChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipPressed: {
    backgroundColor: '#F1F5F9',
  },
  shortcutIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  shortcutTextWrap: {
    flex: 1,
  },
  shortcutName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  shortcutSub: {
    fontSize: 11,
    color: colors.muted,
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 14,
  },
  recentsHeading: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  recentsList: {
    marginBottom: 10,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  recentRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  rowPressed: {
    opacity: 0.7,
  },
  recentIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  recentInfo: {
    flex: 1,
  },
  recentTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  recentAddress: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 1,
  },
  recentDistance: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
    marginLeft: 8,
  },
  mapPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: '#F0FDF4',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#DCFCE7',
    marginTop: 4,
  },
  mapPickerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: colors.green,
  },
});
