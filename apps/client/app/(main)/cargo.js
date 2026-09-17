import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, radius, NIGERIA_STATES } from '@nodelink/shared';
import Button from '../../components/Button';
import { useOrderDraft } from '../../lib/orderDraft';

// Stub — reached by picking STANDARD in the delivery-option sheet, which is
// always treated as a larger-than-2-wheeler trip regardless of weight
// (product decision, 2026-09-13 — see DELIVERY_OPTIONS' comment). The
// weight-based cap (over 25kg) is handled entirely on Dropoff itself now
// (cargoModalVisible, an in-place modal) rather than a redirect through
// here — reversed 2026-09-17 so typing a heavy weight doesn't yank the
// customer off Dropoff. No cargo pricing RPC or order-creation path exists
// yet on the portal side, so per product decision this screen does not
// create an order; it just explains the situation and hands off to the
// existing node-agent contact flow. Replace with a real cargo quote/booking
// flow once the portal defines one.
const COPY = {
  body:
    "Standard deliveries need a vehicle larger than a bike, and that isn't priced " +
    "automatically yet. Cargo booking is coming soon — for now, contact the service " +
    "node below and they'll help you arrange this delivery directly.",
  backLabel: 'Choose a different delivery option',
};

export default function CargoScreen() {
  const router = useRouter();
  const { draft, patch } = useOrderDraft();

  function handleStateSelect(state) {
    patch({
      dropoffAddress: `${state.name} (approximate — no exact address)`,
      dropoffCity: state.name,
      dropoffLat: state.lat,
      dropoffLng: state.lng,
    });
  }

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.scroll}>
      <Stack.Screen options={{ title: 'Cargo' }} />
      <View style={styles.card}>
        <Text style={styles.title}>This delivery needs a manual quote</Text>
        <Text style={styles.body}>{COPY.body}</Text>

        <View style={styles.summary}>
          <Row k="Pickup" v={draft.pickupLabel || draft.nodeName || '—'} />
          <Row k="Dropoff" v={draft.dropoffAddress || '—'} />
          <Row
            k="Weight"
            v={draft.packageWeightKg ? `${draft.packageWeightKg} kg` : '—'}
          />
        </View>
      </View>

      {/* Picking STANDARD skips Dropoff entirely (see pickup.js), so there's
          no exact address on the draft yet. Per product decision, state-
          level selection (approximate, no exact pin — the same fallback
          dropoff.js's address search used to offer for every option) lives
          here instead — a human arranges the exact specifics from here
          anyway, so a state is enough context to start with. */}
      <View style={styles.card}>
        <Text style={styles.label}>Dropoff state</Text>
        <Text style={styles.hint}>Which state is this going to?</Text>
        <View style={styles.stateList}>
          {NIGERIA_STATES.map((state) => (
            <Pressable
              key={state.name}
              style={[
                styles.stateRow,
                draft.dropoffCity === state.name && styles.stateRowActive,
              ]}
              onPress={() => handleStateSelect(state)}
            >
              <Text style={styles.stateRowText}>{state.name}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <Button
        label={draft.nodeName ? `Contact ${draft.nodeName}` : 'Contact node agent'}
        variant="accent"
        disabled={!draft.dropoffCity}
        onPress={() =>
          router.push({
            pathname: '/(main)/contact-agent',
            params: { nodeId: draft.nodeId, nodeName: draft.nodeName },
          })
        }
      />
      <View style={{ height: 12 }} />
      <Button label={COPY.backLabel} variant="ghost" onPress={() => router.back()} />
    </ScrollView>
  );
}

function Row({ k, v }) {
  return (
    <View style={styles.row}>
      <Text style={styles.k}>{k}</Text>
      <Text style={styles.v}>{v}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.canvas },
  scroll: { padding: 24, paddingBottom: 48 },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 20,
    marginBottom: 24,
  },
  title: { color: colors.charcoal, fontSize: 18, fontWeight: '700', marginBottom: 8 },
  body: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  summary: { marginTop: 16 },
  row: { paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
  k: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  v: { color: colors.charcoal, fontSize: 15, marginTop: 4 },
  label: { color: colors.charcoal, fontSize: 14, fontWeight: '600' },
  hint: { color: colors.muted, fontSize: 13, marginTop: 4, marginBottom: 12 },
  stateList: {
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  stateRow: { paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  stateRowActive: { backgroundColor: 'rgba(0,135,81,0.08)' },
  stateRowText: { color: colors.charcoal, fontSize: 15, fontWeight: '500' },
});
