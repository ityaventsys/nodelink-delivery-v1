import { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, radius, NIGERIA_STATES, looksLikePhoneNumber } from '@nodelink/shared';
import Field from '../../components/Field';
import Button from '../../components/Button';
import DeliveryOptionSheet from '../../components/DeliveryOptionSheet';
import { useOrderDraft } from '../../lib/orderDraft';
import { searchServiceNodes } from '../../lib/serviceNodeSearch';
import { cargoRedirectFor } from '../../lib/deliveryOptions';

const DEBOUNCE_MS = 350;

// NodeLink operates in Abuja only for now — restrict pickup search to FCT
// until coverage expands. Filters NIGERIA_STATES rather than trimming that
// list itself, since cargo.js also uses it (for dropoff state, unrestricted).
// Expanding coverage later is just widening/dropping this filter.
const AVAILABLE_STATES = NIGERIA_STATES.filter((s) => s.name === 'FCT (Abuja)');

function ridersBadgeText(count) {
  if (count == null) return null;
  if (count <= 0) return 'No riders';
  return `${count} rider${count === 1 ? '' : 's'}`;
}

// Third-party pickup — the customer isn't at the pickup location (someone
// else has the package at a service node), so pickup.js's GPS-based
// nearby_service_node search doesn't apply. Search by state + optional
// name/address text instead (portal migration 0051 — search_service_nodes
// — see supabase/PORTAL_REQUEST_third_party_pickup_order.md), then collect
// who the rider should ask for at the node. Everything after this screen
// (dropoff, delivery option, pricing, create_order) is unchanged — it
// already only cares about draft.pickup*/senderName/senderPhone values,
// never how they got set.
//
// Also the entry point for "Receive a package" (Home) — same screen, same
// fields, same downstream order shape. draft.orderMode only swaps the copy
// below; a receive order and a send-from-elsewhere order are structurally
// identical (pickup node + pickup contact + dropoff + receiver), the only
// difference is which flow the customer picked on Home and what dropoff.js
// pre-fills as a result.
const COPY = {
  send: {
    title: 'Send from elsewhere',
    hint: 'Pick the service node where the package already is, and who the rider should ask for when they get there.',
    contactHint: 'Who should the rider ask for at the node?',
  },
  receive: {
    title: 'Receive a package',
    hint: 'Pick the service node where your package is waiting, and who the rider should ask for when they get there.',
    contactHint: "Who's dropping off your package?",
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

  // Only one state today — pre-select it so the customer isn't forced to
  // tap a list with a single row. Still rendered below so it's visible,
  // and this still works unmodified once AVAILABLE_STATES has more than one.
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
        <Text style={styles.title}>{copy.title}</Text>
        <Text style={styles.hint}>{copy.hint}</Text>

        <Text style={styles.label}>State</Text>
        <View style={styles.stateList}>
          {AVAILABLE_STATES.map((state) => (
            <Pressable
              key={state.name}
              style={[styles.stateRow, selectedState?.name === state.name && styles.stateRowActive]}
              onPress={() => handleStateSelect(state)}
            >
              <Text style={styles.stateRowText}>{state.name}</Text>
            </Pressable>
          ))}
        </View>

        {selectedState ? (
          <>
            <Text style={[styles.label, styles.sectionSpacing]}>Service node</Text>
            <Field
              placeholder="Search by node name or address (optional)"
              value={query}
              onChangeText={handleQueryChange}
            />
            {searching ? (
              <ActivityIndicator style={{ marginTop: 8 }} size="small" color={colors.blue} />
            ) : searchError ? (
              <Text style={styles.error}>{searchError}</Text>
            ) : nodes.length === 0 ? (
              <Text style={styles.hint}>No service nodes found in {selectedState.name}.</Text>
            ) : (
              <View style={styles.nodeList}>
                {nodes.map((node) => (
                  <Pressable
                    key={node.id}
                    style={[styles.nodeRow, selectedNodeId === node.id && styles.nodeRowActive]}
                    onPress={() => handleNodeSelect(node)}
                  >
                    <View style={styles.nodeInfo}>
                      <Text style={styles.nodeName}>{node.name}</Text>
                      {node.address ? <Text style={styles.nodeAddress}>{node.address}</Text> : null}
                    </View>
                    <Text style={node.rider_count > 0 ? styles.nodeRidersOn : styles.nodeRidersOff}>
                      {ridersBadgeText(node.rider_count)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          </>
        ) : null}

        {selectedNodeId ? (
          <>
            <Text style={[styles.label, styles.sectionSpacing]}>Pickup contact</Text>
            <Text style={styles.hint}>{copy.contactHint}</Text>
            <Field
              label="Name"
              placeholder="e.g. Chidi Okafor"
              value={draft.senderName}
              onChangeText={(senderName) => patch({ senderName })}
              autoCapitalize="words"
            />
            <Field
              label="Phone"
              placeholder="0802 000 0000"
              keyboardType="phone-pad"
              value={draft.senderPhone}
              onChangeText={(senderPhone) => patch({ senderPhone })}
            />
          </>
        ) : null}

        <Button label="Continue" disabled={!ready} onPress={() => setOptionSheetOpen(true)} />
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
  wrap: { flex: 1, backgroundColor: colors.canvas },
  scroll: { padding: 24, paddingBottom: 48, gap: 8 },
  title: { fontSize: 24, fontWeight: '700', color: colors.charcoal },
  hint: { color: colors.muted, fontSize: 13, marginTop: 4, marginBottom: 12 },
  label: { color: colors.charcoal, fontSize: 14, fontWeight: '600' },
  sectionSpacing: { marginTop: 20 },
  error: { color: colors.orange, fontSize: 13, marginTop: 8 },
  stateList: {
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    maxHeight: 240,
  },
  stateRow: { paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  stateRowActive: { backgroundColor: 'rgba(0,135,81,0.08)' },
  stateRowText: { color: colors.charcoal, fontSize: 15, fontWeight: '500' },
  nodeList: {
    marginTop: 8,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.white,
  },
  nodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 10,
  },
  nodeRowActive: { backgroundColor: 'rgba(0,135,81,0.08)' },
  nodeInfo: { flex: 1 },
  nodeName: { color: colors.charcoal, fontSize: 15, fontWeight: '600' },
  nodeAddress: { color: colors.muted, fontSize: 13, marginTop: 2 },
  nodeRidersOn: { color: colors.green, fontSize: 12, fontWeight: '600' },
  nodeRidersOff: { color: colors.muted, fontSize: 12, fontWeight: '500' },
});
