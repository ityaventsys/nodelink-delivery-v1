import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { useRouter, useLocalSearchParams, Stack } from 'expo-router';
import { colors, radius, NIGERIA_STATES } from '@nodelink/shared';
import Button from '../../components/Button';
import { useOrderDraft } from '../../lib/orderDraft';

// Stub — reached two ways: Dropoff's weight field going >= 25kg
// (CARGO_WEIGHT_THRESHOLD_KG, lib/deliveryOptions.js; reason=weight), or
// picking STANDARD in the delivery-option sheet, which is always treated as
// a larger-than-2-wheeler trip regardless of weight (product decision,
// 2026-09-13; reason=standard — see DELIVERY_OPTIONS' comment). No cargo
// pricing RPC or order-creation path exists yet on the portal side, so per
// product decision this screen does not create an order; it just explains
// the situation and hands off to the existing node-agent contact flow.
// Replace with a real cargo quote/booking flow once the portal defines one.
const COPY = {
  standard: {
    body:
      "Standard deliveries need a vehicle larger than a bike, and that isn't priced " +
      "automatically yet. Cargo booking is coming soon — for now, contact your nearest " +
      "service node and they'll help you arrange this delivery directly.",
    backLabel: 'Choose a different delivery option',
  },
  weight: {
    body:
      "Packages of 25kg and over aren't priced automatically yet. Cargo booking is " +
      "coming soon — for now, contact your nearest service node and they'll help you " +
      "arrange this delivery directly.",
    backLabel: 'Change package weight',
  },
};

export default function CargoScreen() {
  const router = useRouter();
  const { draft, patch } = useOrderDraft();
  const { reason } = useLocalSearchParams();
  const copy = COPY[reason] ?? COPY.weight;

  // Picking STANDARD skips Dropoff entirely (see pickup.js), so there's no
  // exact address on the draft yet. Per product decision, state-level
  // selection (approximate, no exact pin — the same fallback dropoff.js's
  // address search used to offer for every option) now lives here instead,
  // exclusive to the cargo/Standard path — a human arranges the exact
  // specifics from here anyway, so a state is enough context to start with.
  // The weight-escalation path (reason=weight) already has an exact address
  // from Dropoff and skips this.
  const needsDropoffState = reason === 'standard';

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
        <Text style={styles.body}>{copy.body}</Text>

        <View style={styles.summary}>
          <Row k="Pickup" v={draft.pickupLabel || draft.nodeName || '—'} />
          <Row k="Dropoff" v={draft.dropoffAddress || '—'} />
          <Row
            k="Weight"
            v={draft.packageWeightKg ? `${draft.packageWeightKg} kg` : '—'}
          />
        </View>
      </View>

      {needsDropoffState ? (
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
      ) : null}

      <Button
        label="Contact node agent"
        variant="accent"
        disabled={needsDropoffState && !draft.dropoffCity}
        onPress={() => router.push('/(main)/contact-agent')}
      />
      <View style={{ height: 12 }} />
      <Button label={copy.backLabel} variant="ghost" onPress={() => router.back()} />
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
