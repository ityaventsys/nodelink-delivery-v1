import { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { NIGERIA_STATES, looksLikePhoneNumber } from '@nodelink/shared';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Field from '../../components/Field';
import Button from '../../components/Button';
import DeliveryOptionSheet from '../../components/DeliveryOptionSheet';
import { useOrderDraft } from '../../lib/orderDraft';
import { searchServiceNodes } from '../../lib/serviceNodeSearch';
import { cargoRedirectFor } from '../../lib/deliveryOptions';

const DEBOUNCE_MS = 350;

const AVAILABLE_STATES = NIGERIA_STATES.filter((s) => s.name === 'FCT (Abuja)');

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

  useEffect(() => {
    if (AVAILABLE_STATES.length === 1) {
      handleStateSelect(AVAILABLE_STATES[0]);
    }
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
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: copy.title }} />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.hint}>{copy.hint}</Text>
        </View>

        {/* State Selector */}
        <Text style={styles.sectionLabel}>STATE</Text>
        <View style={styles.stateRow}>
          {AVAILABLE_STATES.map((state) => {
            const isSelected = selectedState?.name === state.name;
            return (
              <Pressable
                key={state.name}
                style={[styles.statePill, isSelected && styles.statePillActive]}
                onPress={() => handleStateSelect(state)}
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
              <ActivityIndicator style={{ marginTop: 12 }} size="small" color={colors.green} />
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
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.nodeName, isSelected && styles.nodeNameActive]}>
                            {node.name}
                          </Text>
                          {node.address ? (
                            <Text style={styles.nodeAddress} numberOfLines={1}>
                              {node.address}
                            </Text>
                          ) : null}
                          <View style={styles.badgeRow}>
                            <View style={[styles.riderBadge, hasRiders ? styles.riderBadgeOn : styles.riderBadgeOff]}>
                              <View style={[styles.dot, hasRiders ? styles.dotOn : styles.dotOff]} />
                              <Text style={[styles.riderText, hasRiders ? styles.riderTextOn : styles.riderTextOff]}>
                                {ridersBadgeText(node.rider_count)}
                              </Text>
                            </View>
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
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 20, paddingBottom: 48, gap: 10 },
  header: { marginBottom: 6 },
  title: { fontSize: 24, fontWeight: '800', color: colors.charcoal, letterSpacing: -0.3 },
  hint: { color: colors.muted, fontSize: 13, marginTop: 4, lineHeight: 18 },
  sectionLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  spacingTop: { marginTop: 16 },
  stateRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  statePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  statePillActive: {
    borderColor: colors.green,
    backgroundColor: colors.softGreen,
  },
  statePillText: { color: colors.charcoal, fontSize: 13, fontWeight: '600' },
  statePillTextActive: { color: colors.green, fontWeight: '700' },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  emptyText: { color: colors.muted, fontSize: 13 },
  nodeList: { gap: 10, marginTop: 8 },
  nodeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1.5,
    borderColor: colors.borderLight,
    ...elevation.sm,
  },
  nodeCardActive: {
    borderColor: colors.green,
    backgroundColor: colors.softGreen,
  },
  nodeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  nodeIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeIconWrapActive: {
    backgroundColor: colors.surface,
  },
  nodeName: { color: colors.charcoal, fontSize: 15, fontWeight: '700' },
  nodeNameActive: { color: colors.charcoal },
  nodeAddress: { color: colors.muted, fontSize: 12, marginTop: 2 },
  badgeRow: { flexDirection: 'row', marginTop: 6 },
  riderBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  riderBadgeOn: { backgroundColor: colors.softGreen },
  riderBadgeOff: { backgroundColor: colors.bg },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotOn: { backgroundColor: colors.green },
  dotOff: { backgroundColor: colors.muted },
  riderText: { fontSize: 11, fontWeight: '700' },
  riderTextOn: { color: colors.green },
  riderTextOff: { color: colors.muted },
  radioEmpty: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  contactSection: {
    marginTop: 10,
    gap: 8,
  },
  error: { color: colors.orange, fontSize: 13, marginTop: 4 },
});
