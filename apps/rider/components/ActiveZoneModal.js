import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography } from '../lib/theme';
import { Button } from './Button';
import {
  getActiveZone,
  setActiveZone,
  clearActiveZone,
  popularZonesForState,
  resolveRiderState,
  subscribeActiveZone,
} from '../lib/zones';
import {
  newSessionToken,
  autocompletePlaces,
  getPlaceDetails,
  reverseGeocodeZone,
} from '../lib/placesProxy';
import { requestForegroundLocation } from '../lib/location';

export function ActiveZoneModal({ visible, onClose }) {
  const [currentZone, setCurrentZone] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [resolvingStatus, setResolvingStatus] = useState('');
  const [pendingZone, setPendingZone] = useState(null); // Zone awaiting user confirmation
  const [saving, setSaving] = useState(false);
  const [riderState, setRiderState] = useState(null);
  const [stateLoading, setStateLoading] = useState(false);

  const sessionTokenRef = useRef(newSessionToken());
  const debounceTimerRef = useRef(null);

  useEffect(() => {
    getActiveZone().then(setCurrentZone);
    return subscribeActiveZone(setCurrentZone);
  }, []);

  // Reset modal state when opened/closed
  useEffect(() => {
    if (visible) {
      sessionTokenRef.current = newSessionToken();
      setSearchQuery('');
      setSuggestions([]);
      setPendingZone(null);
      setIsSearching(false);
      setIsResolving(false);
    }
  }, [visible]);

  // Only show popular zones for the state the rider is working in.
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setStateLoading(true);
    resolveRiderState()
      .then((s) => alive && setRiderState(s))
      .catch(() => {})
      .finally(() => alive && setStateLoading(false));
    return () => {
      alive = false;
    };
  }, [visible]);

  const popularZones = popularZonesForState(riderState);

  // Debounced places autocomplete (350ms)
  const handleQueryChange = (text) => {
    setSearchQuery(text);
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    if (!text || text.trim().length < 2) {
      setSuggestions([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    debounceTimerRef.current = setTimeout(async () => {
      try {
        const { suggestions: results, error } = await autocompletePlaces(text, sessionTokenRef.current);
        if (error) {
          console.warn('[ActiveZoneModal] autocomplete error:', error);
          setSuggestions([]);
        } else {
          setSuggestions(results || []);
        }
      } catch (err) {
        console.warn('[ActiveZoneModal] autocomplete failed:', err);
        setSuggestions([]);
      } finally {
        setIsSearching(false);
      }
    }, 350);
  };

  // Step 1: User selects a place suggestion -> details -> reverseGeocodeZone
  const handleSelectSuggestion = async (item) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setIsResolving(true);
    setResolvingStatus('Resolving location details...');
    try {
      const details = await getPlaceDetails(item.placeId, sessionTokenRef.current);
      // Rotate session token after place details fetch per Google Places session billing best practice
      sessionTokenRef.current = newSessionToken();

      if (!details || details.latitude == null || details.longitude == null) {
        Alert.alert('Location Error', 'Unable to retrieve coordinates for this place. Please choose another.');
        setIsResolving(false);
        return;
      }

      setResolvingStatus('Determining dropoff delivery zone...');
      const { zone, error } = await reverseGeocodeZone(details.latitude, details.longitude);

      if (!zone) {
        Alert.alert(
          'Zone Not Found',
          'Could not resolve an official dropoff zone for this location. Please try selecting a nearby neighborhood or landmark.'
        );
        setIsResolving(false);
        return;
      }

      // Show confirmation dialog for the canonical zone string
      setPendingZone(zone);
    } catch (err) {
      Alert.alert('Error', err?.message || 'Could not resolve zone.');
    } finally {
      setIsResolving(false);
    }
  };

  // Step 2: Use GPS Current Location -> reverseGeocodeZone
  const handleUseCurrentLocation = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setIsResolving(true);
    setResolvingStatus('Getting GPS position...');

    try {
      const loc = await requestForegroundLocation();
      if (!loc?.position?.coords) {
        Alert.alert('GPS Unavailable', 'Could not detect your current location. Please check location permissions.');
        setIsResolving(false);
        return;
      }

      const { latitude, longitude } = loc.position.coords;
      setResolvingStatus('Determining dropoff delivery zone...');

      const { zone, error } = await reverseGeocodeZone(latitude, longitude);

      if (!zone) {
        Alert.alert(
          'Zone Not Found',
          'Could not resolve an official dropoff zone for your current location. Please search for a known area.'
        );
        setIsResolving(false);
        return;
      }

      setPendingZone(zone);
    } catch (err) {
      Alert.alert('Error', err?.message || 'Failed to detect zone from current location.');
    } finally {
      setIsResolving(false);
    }
  };

  // Step 3: Select from Canonical Popular Zones
  const handleSelectPopularZone = (zoneName) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setPendingZone(zoneName);
  };

  // Step 4: Confirm and save the active zone
  const handleConfirmZone = async () => {
    if (!pendingZone) return;
    setSaving(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      await setActiveZone(pendingZone);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setPendingZone(null);
      onClose();
    } catch (err) {
      Alert.alert('Error', err?.message || 'Could not update active zone.');
    } finally {
      setSaving(false);
    }
  };

  // Clear active zone preference
  const handleClear = async () => {
    setSaving(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      await clearActiveZone();
      setPendingZone(null);
      setSearchQuery('');
      setSuggestions([]);
      onClose();
    } catch (err) {
      Alert.alert('Error', err?.message || 'Could not clear active zone.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.headerRow}>
            <View style={styles.headerTitleGroup}>
              <View style={styles.iconBox}>
                <Ionicons name="compass" size={20} color="#059669" />
              </View>
              <View>
                <Text style={styles.title}>Preferred Dropoff Zone</Text>
                <Text style={styles.subtitle}>Get matched first for deliveries dropping off here</Text>
              </View>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}>
              <Ionicons name="close" size={20} color={colors.charcoal} />
            </Pressable>
          </View>

          {/* Pending Zone Confirmation Screen */}
          {pendingZone ? (
            <View style={styles.confirmContainer}>
              <View style={styles.confirmIconBox}>
                <Ionicons name="navigate-circle" size={48} color="#059669" />
              </View>
              <Text style={styles.confirmTitle}>Confirm Dropoff Zone</Text>
              <Text style={styles.confirmSubtitle}>
                Set your active delivery zone preference to:
              </Text>
              <View style={styles.zoneHighlightBox}>
                <Ionicons name="location" size={18} color="#059669" />
                <Text style={styles.zoneHighlightText}>{pendingZone}</Text>
              </View>
              <Text style={styles.confirmExplainer}>
                When orders with dropoff in <Text style={{ fontWeight: '700', color: colors.charcoal }}>{pendingZone}</Text> arrive at your checked-in node, you will be offered them ahead of other riders.
              </Text>

              <View style={styles.confirmActions}>
                <Button
                  onPress={() => setPendingZone(null)}
                  variant="secondary"
                  size="md"
                  style={{ flex: 1 }}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button
                  onPress={handleConfirmZone}
                  variant="primary"
                  size="md"
                  style={{ flex: 1 }}
                  loading={saving}
                >
                  Set Active Zone
                </Button>
              </View>
            </View>
          ) : (
            <>
              {/* Current Active Zone Banner */}
              <View style={styles.currentCard}>
                <View style={styles.currentCardLeft}>
                  <Text style={styles.currentCardLabel}>CURRENT ACTIVE ZONE</Text>
                  <Text style={styles.currentCardValue}>
                    {currentZone ? `📍 ${currentZone}` : 'Any area (No preference)'}
                  </Text>
                </View>
                {currentZone ? (
                  <Pressable onPress={handleClear} style={styles.clearBadgeBtn} disabled={saving}>
                    <Text style={styles.clearBadgeText}>Stop Targeting</Text>
                  </Pressable>
                ) : null}
              </View>

              {/* Action: Use Current GPS Location */}
              <Pressable
                onPress={handleUseCurrentLocation}
                style={styles.currentLocBtn}
                disabled={isResolving}
              >
                <View style={styles.currentLocIcon}>
                  <Ionicons name="locate" size={18} color="#059669" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.currentLocTitle}>Use Current Location</Text>
                  <Text style={styles.currentLocSubtitle}>Official zone from GPS</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
              </Pressable>

              {/* Search Places Input */}
              <View style={styles.inputWrap}>
                <Ionicons name="search" size={18} color="#94A3B8" style={{ marginRight: 8 }} />
                <TextInput
                  style={styles.input}
                  placeholder="Search neighborhood, street, or landmark..."
                  placeholderTextColor="#94A3B8"
                  value={searchQuery}
                  onChangeText={handleQueryChange}
                  autoCapitalize="words"
                  autoCorrect={false}
                  clearButtonMode="while-editing"
                />
                {isSearching ? (
                  <ActivityIndicator size="small" color="#059669" style={{ marginLeft: 6 }} />
                ) : searchQuery.length > 0 ? (
                  <Pressable
                    onPress={() => {
                      setSearchQuery('');
                      setSuggestions([]);
                    }}
                    hitSlop={8}
                  >
                    <Ionicons name="close-circle" size={18} color="#94A3B8" />
                  </Pressable>
                ) : null}
              </View>

              {/* Loading / Resolving Overlay Indicator */}
              {isResolving ? (
                <View style={styles.resolvingBox}>
                  <ActivityIndicator size="small" color="#059669" />
                  <Text style={styles.resolvingText}>{resolvingStatus}</Text>
                </View>
              ) : null}

              {/* Suggestions List OR Popular Canonical Zones */}
              {searchQuery.trim().length >= 2 ? (
                <View style={styles.suggestionsContainer}>
                  <Text style={styles.sectionHeader}>MATCHING PLACES</Text>
                  {suggestions.length === 0 && !isSearching ? (
                    <View style={styles.noResultsBox}>
                      <Ionicons name="alert-circle-outline" size={24} color="#94A3B8" />
                      <Text style={styles.noResultsText}>
                        No places found. Try typing a street or neighborhood name.
                      </Text>
                    </View>
                  ) : (
                    <ScrollView style={styles.suggestionsScroll} keyboardShouldPersistTaps="handled">
                      {suggestions.map((item) => (
                        <Pressable
                          key={item.placeId}
                          style={styles.suggestionRow}
                          onPress={() => handleSelectSuggestion(item)}
                        >
                          <View style={styles.suggestionPin}>
                            <Ionicons name="location-outline" size={16} color="#059669" />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.suggestionMainText} numberOfLines={1}>
                              {item.mainText}
                            </Text>
                            {item.secondaryText ? (
                              <Text style={styles.suggestionSubText} numberOfLines={1}>
                                {item.secondaryText}
                              </Text>
                            ) : null}
                          </View>
                          <Ionicons name="chevron-forward" size={14} color="#CBD5E1" />
                        </Pressable>
                      ))}
                    </ScrollView>
                  )}
                </View>
              ) : (
                <View style={styles.popularContainer}>
                  <Text style={styles.sectionHeader}>
                    {riderState
                      ? `POPULAR ZONES IN ${riderState.toUpperCase()}`
                      : 'POPULAR ZONES'}
                  </Text>
                  {stateLoading && !riderState ? (
                    <ActivityIndicator size="small" color="#059669" style={{ paddingVertical: 20 }} />
                  ) : popularZones.length === 0 ? (
                    <View style={styles.noResultsBox}>
                      <Ionicons name="map-outline" size={24} color="#94A3B8" />
                      <Text style={styles.noResultsText}>
                        {riderState
                          ? `No quick-select zones for ${riderState} yet. Search for your area or use your current location.`
                          : 'Could not detect your state. Search for your area or use your current location.'}
                      </Text>
                    </View>
                  ) : (
                    <ScrollView style={styles.zonesScroll} showsVerticalScrollIndicator={false}>
                      <View style={styles.chipGrid}>
                        {popularZones.map((z) => {
                          const isSelected = currentZone?.toLowerCase() === z.toLowerCase();
                          return (
                            <Pressable
                              key={z}
                              onPress={() => handleSelectPopularZone(z)}
                              style={[styles.zoneChip, isSelected && styles.zoneChipSelected]}
                            >
                              <Ionicons
                                name={isSelected ? 'checkmark-circle' : 'location-outline'}
                                size={13}
                                color={isSelected ? '#FFFFFF' : '#059669'}
                              />
                              <Text style={[styles.zoneChipText, isSelected && styles.zoneChipTextSelected]}>
                                {z}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </ScrollView>
                  )}
                </View>
              )}

              {/* Footer */}
              <View style={styles.footer}>
                <Button
                  onPress={onClose}
                  variant="secondary"
                  size="md"
                  style={{ flex: 1 }}
                >
                  Done
                </Button>
              </View>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.lg,
    maxHeight: '90%',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.charcoal,
  },
  subtitle: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 1,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  currentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 10,
  },
  currentCardLeft: {
    flex: 1,
  },
  currentCardLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  currentCardValue: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.charcoal,
  },
  clearBadgeBtn: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  clearBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
  },
  currentLocBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    gap: 10,
  },
  currentLocIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  currentLocTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#065F46',
  },
  currentLocSubtitle: {
    fontSize: 11,
    color: '#047857',
    marginTop: 1,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 10,
  },
  input: {
    flex: 1,
    fontSize: 13,
    color: colors.charcoal,
  },
  resolvingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F0FDF4',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginBottom: 10,
  },
  resolvingText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#059669',
  },
  suggestionsContainer: {
    maxHeight: 220,
    marginBottom: spacing.md,
  },
  suggestionsScroll: {
    maxHeight: 200,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E2E8F0',
  },
  suggestionPin: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F0FDF4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionMainText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.charcoal,
  },
  suggestionSubText: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  noResultsBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
    gap: 6,
  },
  noResultsText: {
    fontSize: 12,
    color: '#94A3B8',
    textAlign: 'center',
    maxWidth: 240,
  },
  popularContainer: {
    marginBottom: spacing.md,
  },
  sectionHeader: {
    fontSize: 10,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  zonesScroll: {
    maxHeight: 180,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  zoneChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
  },
  zoneChipSelected: {
    backgroundColor: '#059669',
    borderColor: '#059669',
  },
  zoneChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#065F46',
  },
  zoneChipTextSelected: {
    color: '#FFFFFF',
  },
  confirmContainer: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  confirmIconBox: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  confirmTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.charcoal,
    marginBottom: 4,
  },
  confirmSubtitle: {
    fontSize: 12.5,
    color: colors.muted,
    marginBottom: 12,
  },
  zoneHighlightBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: '#059669',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginBottom: 12,
  },
  zoneHighlightText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#065F46',
  },
  confirmExplainer: {
    fontSize: 11.5,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 17,
    paddingHorizontal: 16,
    marginBottom: 20,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
});
