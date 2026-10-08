import { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter, Stack } from 'expo-router';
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
import { useOrderDraft } from '../../lib/orderDraft';
import { searchServiceNodes } from '../../lib/serviceNodeSearch';
import { cargoRedirectFor } from '../../lib/deliveryOptions';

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
    runSearch(state.name, '');
  }

  function handleQueryChange(text) {
    setQuery(text);
    if (!selectedState) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => runSearch(selectedState.name, text), DEBOUNCE_MS);
  }

  function handleNodeSelect(node) {
    setSelectedNodeId(node.id);
    patch({
      nodeId: node.id,
      nodeName: node.name,
      nodeLat: node.lat,
      nodeLng: node.lng,
      pickupLat: node.lat,
      pickupLng: node.lng,
      pickupLabel: node.address || node.name,
    });
  }

  const ready =
    !!selectedNodeId &&
    !!draft.senderName?.trim() &&
    looksLikePhoneNumber(draft.senderPhone);

  return (
    <KeyboardAvoider style={styles.wrap} scrollRef={scrollRef}>
      <Stack.Screen options={{ title: copy.title }} />
      <ScrollView ref={scrollRef} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.hint}>{copy.hint}</Text>
        </View>

        {/* State Selector */}
        <Text style={styles.sectionLabel}>STATE</Text>
        <View style={styles.stateRow}>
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
        </View>

        {selectedState ? (
          <>
            <Text style={[styles.sectionLabel, styles.spacingTop]}>SELECT SERVICE NODE</Text>
            <Field
              placeholder="Search by node name or address"
              value={query}
              onChangeText={handleQueryChange}
            />

            {searching ? (
              <DotLoader color={colors.green} size={8} style={{ marginTop: 16, marginBottom: 8 }} />
            ) : searchError ? (
              <Text style={styles.error}>{searchError}</Text>
            ) : nodes.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons name="business-outline" size={24} color={colors.muted} />
                <Text style={styles.emptyText}>No service nodes found in {selectedState.name}.</Text>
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
          router.push(cargoRedirectFor(option) || '/(main)/dropoff');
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
  stateRow: { flexDirection: 'row', gap: 6, marginTop: 2 },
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
});
