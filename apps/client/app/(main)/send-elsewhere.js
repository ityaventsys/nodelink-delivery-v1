import { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { NIGERIA_STATES, looksLikePhoneNumber } from '@nodelink/shared';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Field from '../../components/Field';
import Button from '../../components/Button';
import KeyboardAvoider from '../../components/KeyboardAvoider';
import StatusPill from '../../components/StatusPill';
import DotLoader from '../../components/DotLoader';
import DeliveryOptionSheet from '../../components/DeliveryOptionSheet';
import NodeRequestButton from '../../components/NodeRequestButton';
import { useOrderDraft } from '../../lib/orderDraft';
import { searchServiceNodes } from '../../lib/serviceNodeSearch';
import { autocompletePlaces, getPlaceDetails, newSessionToken } from '../../lib/placesProxy';
import { supabase } from '../../lib/supabaseClient';

const DEBOUNCE_MS = 350;

// States NodeLink has service nodes in (search_service_nodes matches these names exactly).
const SERVED_STATE_NAMES = ['FCT (Abuja)', 'Lagos'];
const AVAILABLE_STATES = NIGERIA_STATES.filter((s) => SERVED_STATE_NAMES.includes(s.name));
const LOCATE_TIMEOUT_MS = 4000;

/**
 * The served state closest to where the customer is now, or null when location
 * is off or no fix comes back in time. Permission is requested once on Home
 * (lib/permissions.js), so this only checks it and never prompts.
 */
async function nearestServedState() {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const position =
      (await Location.getLastKnownPositionAsync()) ||
      (await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }),
        new Promise((resolve) => setTimeout(() => resolve(null), LOCATE_TIMEOUT_MS)),
      ]));
    if (!position) return null;
    const { latitude, longitude } = position.coords;
    // States are hundreds of km apart, so a flat lat/lng comparison is enough.
    const gap = (state) => (state.lat - latitude) ** 2 + (state.lng - longitude) ** 2;
    return AVAILABLE_STATES.reduce((best, state) => (gap(state) < gap(best) ? state : best));
  } catch {
    return null;
  }
}

function ridersBadgeText(count) {
  if (count == null) return null;
  if (count <= 0) return 'No active riders';
  return `${count} rider${count === 1 ? '' : 's'} on duty`;
}

const COPY = {
  send: {
    title: 'Send from elsewhere',
    hint: 'Pick the service node where the package is located, and who the rider should meet.',
    contactHint: 'Who should the rider ask for at the pickup node?',
  },
  receive: {
    title: 'Receive a package',
    hint: 'Pick the service node where your package is waiting, and who is handing it over.',
    contactHint: "Who is handing over the package at the node?",
  },
};

export default function SendElsewhereScreen() {
  const scrollRef = useRef(null);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { draft, patch } = useOrderDraft();
  const copy = COPY[draft.orderMode] || COPY.send;
  const [selectedState, setSelectedState] = useState(null);
  const [query, setQuery] = useState('');
  const [nodes, setNodes] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [optionSheetOpen, setOptionSheetOpen] = useState(false);
  const debounceRef = useRef(null);
  // Address search, same as the drop-off screen: Google suggestions for what
  // the customer typed; picking one checks whether that point falls inside a
  // node's zone (nearby_service_node) and, if so, selects that node.
  const [addressSuggestions, setAddressSuggestions] = useState([]);
  const [addressSearching, setAddressSearching] = useState(false);
  const [checkingAddress, setCheckingAddress] = useState(false);
  // { label, found: true, nodeName } | { label, found: false } | { error }
  const [addressResult, setAddressResult] = useState(null);
  const sessionTokenRef = useRef(newSessionToken());
  const searchSeqRef = useRef(0);

  // Start on the state the customer is in, listed first; without a location fix
  // nothing is preselected and they pick the state themselves.
  const [states, setStates] = useState(AVAILABLE_STATES);
  const userPickedStateRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const here = AVAILABLE_STATES.length === 1 ? AVAILABLE_STATES[0] : await nearestServedState();
      if (cancelled || !here) return;
      setStates([here, ...AVAILABLE_STATES.filter((s) => s.name !== here.name)]);
      if (!userPickedStateRef.current) handleStateSelect(here);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function runSearch(stateName, q) {
    setSearching(true);
    setSearchError(null);
    const { nodes: results, error } = await searchServiceNodes(stateName, q);
    setSearching(false);
    if (error) {
      setSearchError(error);
      setNodes([]);
      return;
    }
    setNodes(results);
  }

  function handleStateSelect(state) {
    setSelectedState(state);
    setQuery('');
    setSelectedNodeId(null);
    searchSeqRef.current += 1;
    setAddressSuggestions([]);
    setAddressSearching(false);
    setAddressResult(null);
    runSearch(state.name, '');
  }

  async function runAddressSearch(text) {
    if (text.trim().length < 3) {
      setAddressSuggestions([]);
      return;
    }
    const seq = ++searchSeqRef.current;
    setAddressSearching(true);
    const { suggestions } = await autocompletePlaces(text, sessionTokenRef.current);
    if (seq !== searchSeqRef.current) return; // a newer keystroke has taken over
    setAddressSearching(false);
    // A failed address search just shows no suggestions; the node search above still works.
    setAddressSuggestions(suggestions);
  }

  function handleQueryChange(text) {
    setQuery(text);
    setAddressResult(null);
    if (!selectedState) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (text.trim().length < 3) {
      searchSeqRef.current += 1;
      setAddressSearching(false);
      setAddressSuggestions([]);
    }
    debounceRef.current = setTimeout(() => {
      runSearch(selectedState.name, text);
      runAddressSearch(text);
    }, DEBOUNCE_MS);
  }

  // point: the exact pickup address when the node was found from an address
  // search; otherwise the rider picks up at the node itself.
  function handleNodeSelect(node, point) {
    setSelectedNodeId(node.id);
    if (!point) setAddressResult(null);
    patch({
      nodeId: node.id,
      nodeName: node.name,
      nodeLat: node.lat,
      nodeLng: node.lng,
      pickupLat: point ? point.lat : node.lat,
      pickupLng: point ? point.lng : node.lng,
      pickupLabel: point ? point.label : node.address || node.name,
    });
  }

  // Which node covers this address, if any. Also re-run when a node request
  // comes back `covered` (a node opened since the first check, portal 0178).
  async function checkAddressPoint(latitude, longitude, label) {
    const { data, error: rpcError } = await supabase.rpc('nearby_service_node', {
      p_lat: latitude,
      p_lng: longitude,
    });
    if (rpcError) {
      setAddressResult({ error: 'Could not check service nodes. Check your connection and try again.' });
      return;
    }
    const found = Array.isArray(data) ? data[0] : data;
    const inside = found && found.latitude != null && found.longitude != null && found.within_geofence;
    if (!inside) {
      setAddressResult({ label, found: false, latitude, longitude });
      return;
    }

    const node = {
      id: found.node_id,
      name: found.node_name,
      address: found.location,
      state: found.state,
      lat: found.latitude,
      lng: found.longitude,
      rider_count: found.rider_count,
    };
    setNodes((current) => [node, ...current.filter((n) => n.id !== node.id)]);
    handleNodeSelect(node, { lat: latitude, lng: longitude, label });
    setAddressResult({ label, found: true, nodeName: node.name });
  }

  async function handleAddressSelect(suggestion) {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    searchSeqRef.current += 1;
    setAddressSuggestions([]);
    setAddressSearching(false);
    setQuery(suggestion.mainText);
    setAddressResult(null);
    setCheckingAddress(true);
    try {
      const { formattedAddress, latitude, longitude, error } = await getPlaceDetails(
        suggestion.placeId,
        sessionTokenRef.current
      );
      sessionTokenRef.current = newSessionToken(); // session ends once details are fetched
      if (error || latitude == null || longitude == null) {
        setAddressResult({ error: 'Could not find that address on the map. Try another result.' });
        return;
      }
      const label = formattedAddress || [suggestion.mainText, suggestion.secondaryText].filter(Boolean).join(', ');

      await checkAddressPoint(latitude, longitude, label);
    } catch {
      setAddressResult({ error: 'Could not check that address. Try again.' });
    } finally {
      setCheckingAddress(false);
    }
  }

  const ready =
    !!selectedNodeId &&
    !!draft.senderName?.trim() &&
    looksLikePhoneNumber(draft.senderPhone);

  return (
    <KeyboardAvoider style={styles.wrap} scrollRef={scrollRef}>
      <Stack.Screen options={{ title: copy.title }} />
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.scroll, { paddingBottom: 40 + insets.bottom }]} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.hint}>{copy.hint}</Text>
        </View>

        {/* State Selector */}
        <Text style={styles.sectionLabel}>STATE</Text>
        {/* One scrolling row, so more served states never wrap or run off screen. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.stateScroll}
          contentContainerStyle={styles.stateRow}
        >
          {states.map((state) => {
            const isSelected = selectedState?.name === state.name;
            return (
              <Pressable
                key={state.name}
                style={[styles.statePill, isSelected && styles.statePillActive]}
                onPress={() => {
                  userPickedStateRef.current = true;
                  handleStateSelect(state);
                }}
              >
                <Ionicons
                  name="location"
                  size={15}
                  color={isSelected ? colors.green : colors.muted}
                />
                <Text style={[styles.statePillText, isSelected && styles.statePillTextActive]}>
                  {state.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {selectedState ? (
          <>
            <Text style={[styles.sectionLabel, styles.spacingTop]}>SELECT SERVICE NODE</Text>
            <Field
              placeholder="Search a node name, street or landmark"
              value={query}
              onChangeText={handleQueryChange}
              editable={!checkingAddress}
            />

            {addressSuggestions.length > 0 ? (
              <View style={styles.suggestionList}>
                {addressSuggestions.map((s) => (
                  <Pressable key={s.placeId} style={styles.suggestionRow} onPress={() => handleAddressSelect(s)}>
                    <Ionicons name="location-outline" size={18} color={colors.subtle} style={{ marginTop: 2 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.suggestionMain}>{s.mainText}</Text>
                      {s.secondaryText ? <Text style={styles.suggestionSecondary}>{s.secondaryText}</Text> : null}
                    </View>
                  </Pressable>
                ))}
              </View>
            ) : addressSearching ? (
              <ActivityIndicator style={{ marginTop: 8 }} size="small" color={colors.green} />
            ) : null}

            {checkingAddress ? (
              <Text style={styles.addressNote}>Checking which service node covers this address…</Text>
            ) : addressResult?.error ? (
              <Text style={styles.error}>{addressResult.error}</Text>
            ) : addressResult?.found ? (
              <View style={styles.addressFound}>
                <Ionicons name="checkmark-circle" size={16} color={colors.green} />
                <Text style={styles.addressFoundText} numberOfLines={3}>
                  {addressResult.label} is inside {addressResult.nodeName}. A rider checked in there will pick it up.
                </Text>
              </View>
            ) : addressResult ? (
              <View style={styles.addressMissing}>
                <Ionicons name="alert-circle" size={16} color={colors.orange} />
                <Text style={styles.addressMissingText} numberOfLines={3}>
                  No service node found for {addressResult.label}. Pick a node from the list instead.
                </Text>
              </View>
            ) : null}
            {/* Portal 0178: the customer can ask for a node at that address. */}
            {!checkingAddress && addressResult && addressResult.found === false ? (
              <NodeRequestButton
                latitude={addressResult.latitude}
                longitude={addressResult.longitude}
                label={addressResult.label}
                onCovered={() => {
                  setCheckingAddress(true);
                  checkAddressPoint(addressResult.latitude, addressResult.longitude, addressResult.label)
                    .catch(() => setAddressResult({ error: 'Could not check that address. Try again.' }))
                    .finally(() => setCheckingAddress(false));
                }}
                style={{ marginTop: 8 }}
              />
            ) : null}

            {searching ? (
              <DotLoader color={colors.green} size={8} style={{ marginTop: 16, marginBottom: 8 }} />
            ) : searchError ? (
              <Text style={styles.error}>{searchError}</Text>
            ) : nodes.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons name="business-outline" size={24} color={colors.muted} />
                <Text style={styles.emptyText}>
                  {query.trim() && addressSuggestions.length > 0
                    ? 'No node name matches. Pick an address above.'
                    : `No service nodes found in ${selectedState.name}.`}
                </Text>
              </View>
            ) : (
              <View style={styles.nodeList}>
                {nodes.map((node) => {
                  const isSelected = selectedNodeId === node.id;
                  const hasRiders = node.rider_count > 0;
                  return (
                    <Pressable
                      key={node.id}
                      style={[styles.nodeCard, isSelected && styles.nodeCardActive]}
                      onPress={() => handleNodeSelect(node)}
                    >
                      <View style={styles.nodeLeft}>
                        <View style={[styles.nodeIconWrap, isSelected && styles.nodeIconWrapActive]}>
                          <Ionicons
                            name="business"
                            size={18}
                            color={isSelected ? colors.green : colors.charcoal}
                          />
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={[styles.nodeName, isSelected && styles.nodeNameActive]}>
                            {node.name}
                          </Text>
                          {node.address ? (
                            <Text style={styles.nodeAddress} numberOfLines={1}>
                              {node.address}
                            </Text>
                          ) : null}
                          <View style={styles.badgeRow}>
                            <StatusPill
                              label={ridersBadgeText(node.rider_count) || (hasRiders ? 'Riders online' : 'No riders')}
                              variant={hasRiders ? 'green' : 'muted'}
                              pulse={hasRiders}
                              size="sm"
                            />
                          </View>
                        </View>
                      </View>
                      {isSelected ? (
                        <Ionicons name="checkmark-circle" size={22} color={colors.green} />
                      ) : (
                        <View style={styles.radioEmpty} />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            )}
          </>
        ) : null}

        {selectedNodeId ? (
          <View style={styles.contactSection}>
            <Text style={styles.sectionLabel}>PICKUP CONTACT</Text>
            <Text style={styles.hint}>{copy.contactHint}</Text>

            <Field
              label="Contact Name"
              placeholder="e.g. Chidi Okafor"
              value={draft.senderName}
              onChangeText={(senderName) => patch({ senderName })}
              autoCapitalize="words"
            />
            <Field
              label="Phone Number"
              placeholder="0802 000 0000"
              keyboardType="phone-pad"
              value={draft.senderPhone}
              onChangeText={(senderPhone) => patch({ senderPhone })}
            />
          </View>
        ) : null}

        <View style={{ marginTop: 12 }}>
          <Button label="Continue to delivery options" disabled={!ready} onPress={() => setOptionSheetOpen(true)} />
        </View>
      </ScrollView>

      <DeliveryOptionSheet
        visible={optionSheetOpen}
        selected={draft.deliveryOption}
        onClose={() => setOptionSheetOpen(false)}
        onSelect={(option) => {
          patch({ deliveryOption: option });
          setOptionSheetOpen(false);
          router.push('/(main)/dropoff');
        }}
      />
    </KeyboardAvoider>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 16, paddingBottom: 40, gap: 8 },
  header: { marginBottom: 2 },
  title: { fontSize: 19, fontWeight: '800', color: colors.charcoal, letterSpacing: -0.3 },
  hint: { color: colors.muted, fontSize: 12.5, marginTop: 2, lineHeight: 17 },
  sectionLabel: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  spacingTop: { marginTop: 10 },
  // Bleeds to the screen edges so pills scroll under the side padding.
  stateScroll: { marginHorizontal: -16, flexGrow: 0 },
  stateRow: { flexDirection: 'row', gap: 6, marginTop: 2, paddingHorizontal: 16 },
  statePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statePillActive: {
    borderColor: colors.green,
    backgroundColor: '#F0FDF4',
  },
  statePillText: { color: colors.charcoal, fontSize: 12, fontWeight: '600' },
  statePillTextActive: { color: colors.green, fontWeight: '700' },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyText: { color: colors.muted, fontSize: 12 },
  nodeList: { gap: 8, marginTop: 6 },
  nodeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#0F172A',
    shadowOpacity: 0.03,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  nodeCardActive: {
    borderColor: colors.green,
    backgroundColor: '#F0FDF4',
  },
  nodeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  nodeIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeIconWrapActive: {
    backgroundColor: '#DCFCE7',
  },
  nodeName: { color: colors.charcoal, fontSize: 13.5, fontWeight: '700' },
  nodeNameActive: { color: colors.charcoal },
  nodeAddress: { color: colors.muted, fontSize: 11, marginTop: 1 },
  badgeRow: { flexDirection: 'row', marginTop: 4 },
  radioEmpty: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
  },
  contactSection: {
    marginTop: 8,
    gap: 6,
  },
  error: { color: colors.orange, fontSize: 12, marginTop: 4 },
  suggestionList: {
    marginTop: 4,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  suggestionMain: { color: colors.charcoal, fontSize: 13.5, fontWeight: '600' },
  suggestionSecondary: { color: colors.muted, fontSize: 11.5, marginTop: 1 },
  addressNote: { color: colors.muted, fontSize: 12, marginTop: 4 },
  addressFound: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: colors.green,
  },
  addressFoundText: { flex: 1, color: colors.charcoal, fontSize: 12 },
  addressMissing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: colors.orange,
  },
  addressMissingText: { flex: 1, color: colors.charcoal, fontSize: 12 },
});
