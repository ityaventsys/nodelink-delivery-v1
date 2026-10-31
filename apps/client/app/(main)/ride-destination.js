import React, { useState } from 'react';
import { View, Text, StyleSheet, TextInput, Pressable, ScrollView, FlatList } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation } from '../../lib/theme';
import { useRideDraft } from '../../lib/rideDraft';

const POPULAR_DESTINATIONS = [
  {
    id: 'p1',
    name: 'Transcorp Hilton Hotel',
    address: '1 Aguiyi Ironsi St, Maitama, Abuja',
    lat: 9.0833,
    lng: 7.4983,
    distanceKm: 4.8,
  },
  {
    id: 'p2',
    name: 'Jabi Lake Mall',
    address: 'Bala Sokoto Way, Jabi, Abuja',
    lat: 9.0621,
    lng: 7.4245,
    distanceKm: 7.2,
  },
  {
    id: 'p3',
    name: 'Banex Plaza',
    address: 'Aminu Kano Crescent, Wuse 2, Abuja',
    lat: 9.0792,
    lng: 7.4682,
    distanceKm: 2.1,
  },
  {
    id: 'p4',
    name: 'Central Business District (CBD)',
    address: 'Central Area, Abuja',
    lat: 9.0579,
    lng: 7.4898,
    distanceKm: 5.4,
  },
  {
    id: 'p5',
    name: 'Nnamdi Azikiwe International Airport',
    address: 'Airport Road, Abuja',
    lat: 9.0065,
    lng: 7.2631,
    distanceKm: 28.5,
  },
  {
    id: 'p6',
    name: 'Ceddi Plaza',
    address: 'Central Business District, Abuja',
    lat: 9.0532,
    lng: 7.4912,
    distanceKm: 5.9,
  },
  {
    id: 'p7',
    name: 'Next Cash and Carry',
    address: 'Ahmadu Bello Way, Jahi, Abuja',
    lat: 9.0911,
    lng: 7.4398,
    distanceKm: 6.8,
  },
];

export default function RideDestinationScreen() {
  const router = useRouter();
  const { draft, patchRide } = useRideDraft();
  const [query, setQuery] = useState('');

  const filteredPlaces = query.trim()
    ? POPULAR_DESTINATIONS.filter(
        (p) =>
          p.name.toLowerCase().includes(query.toLowerCase()) ||
          p.address.toLowerCase().includes(query.toLowerCase())
      )
    : POPULAR_DESTINATIONS;

  function handleSelectPlace(place) {
    patchRide({
      dropoffAddress: place.address,
      dropoffLat: place.lat,
      dropoffLng: place.lng,
      distanceKm: place.distanceKm || 5.0,
    });
    router.push('/(main)/choose-ride');
  }

  function handlePickOnMap() {
    router.push('/(main)/ride-pickup');
  }

  return (
    <SafeAreaView style={styles.safe}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Header Bar */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Plan your ride</Text>
      </View>

      {/* Origin & Destination Inputs Box */}
      <View style={styles.inputBox}>
        {/* Pickup Row */}
        <Pressable
          style={styles.inputRow}
          onPress={() => router.push('/(main)/ride-pickup')}
        >
          <View style={styles.pickupDot} />
          <View style={styles.inputTextContainer}>
            <Text style={styles.inputLabel}>PICKUP</Text>
            <Text style={styles.inputValue} numberOfLines={1}>
              {draft.pickupAddress || 'Current location'}
            </Text>
          </View>
          <Ionicons name="create-outline" size={18} color={colors.green} />
        </Pressable>

        {/* Route Line Indicator */}
        <View style={styles.connectingLine} />

        {/* Destination Row */}
        <View style={styles.inputRow}>
          <View style={styles.dropoffSquare} />
          <View style={styles.inputTextContainer}>
            <Text style={styles.inputLabel}>WHERE TO?</Text>
            <TextInput
              style={styles.textInput}
              placeholder="Search address, mall, or landmark..."
              placeholderTextColor={colors.subtle}
              value={query}
              onChangeText={setQuery}
              autoFocus
              returnKeyType="search"
            />
          </View>
          {query.length > 0 && (
            <Pressable onPress={() => setQuery('')} hitSlop={10}>
              <Ionicons name="close-circle" size={18} color={colors.muted} />
            </Pressable>
          )}
        </View>
      </View>

      {/* Set on Map Action */}
      <Pressable style={styles.mapActionRow} onPress={handlePickOnMap}>
        <View style={styles.mapIconCircle}>
          <Ionicons name="map" size={18} color={colors.green} />
        </View>
        <Text style={styles.mapActionText}>Set destination on map</Text>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>

      {/* Search Suggestions List */}
      <Text style={styles.sectionHeading}>
        {query.trim() ? 'SEARCH RESULTS' : 'POPULAR DESTINATIONS'}
      </Text>

      <FlatList
        data={filteredPlaces}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index }) => (
          <Pressable
            style={({ pressed }) => [
              styles.placeItem,
              index < filteredPlaces.length - 1 && styles.placeItemBorder,
              pressed && styles.itemPressed,
            ]}
            onPress={() => handleSelectPlace(item)}
          >
            <View style={styles.placeIconBox}>
              <Ionicons name="location" size={18} color={colors.green} />
            </View>
            <View style={styles.placeInfo}>
              <Text style={styles.placeName}>{item.name}</Text>
              <Text style={styles.placeAddress} numberOfLines={1}>
                {item.address}
              </Text>
            </View>
            <Text style={styles.placeDistance}>{item.distanceKm} km</Text>
          </Pressable>
        )}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  backButton: {
    padding: 6,
    marginRight: 10,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  inputBox: {
    backgroundColor: '#F8FAFC',
    margin: 16,
    borderRadius: radius.xl,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    position: 'relative',
    ...elevation.small,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  connectingLine: {
    width: 2,
    height: 20,
    backgroundColor: '#CBD5E1',
    marginLeft: 6,
    marginVertical: 4,
  },
  pickupDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.green,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    marginRight: 14,
  },
  dropoffSquare: {
    width: 14,
    height: 14,
    borderRadius: 3,
    backgroundColor: '#0F172A',
    marginRight: 14,
  },
  inputTextContainer: {
    flex: 1,
    marginRight: 8,
  },
  inputLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.8,
  },
  inputValue: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
    marginTop: 2,
  },
  textInput: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
    padding: 0,
    marginTop: 2,
  },
  mapActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  mapIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  mapActionText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: colors.green,
  },
  sectionHeading: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.8,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 8,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 30,
  },
  placeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  placeItemBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  itemPressed: {
    backgroundColor: '#F8FAFC',
  },
  placeIconBox: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  placeInfo: {
    flex: 1,
  },
  placeName: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  placeAddress: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 1,
  },
  placeDistance: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
    marginLeft: 8,
  },
});
