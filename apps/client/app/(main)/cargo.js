import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { NIGERIA_STATES } from '@nodelink/shared';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Button from '../../components/Button';
import { useOrderDraft } from '../../lib/orderDraft';

const COPY = {
  body:
    "Standard deliveries need dedicated freight vehicles or heavy cargo handling. " +
    "Contact the service node below and a node agent will arrange custom pricing and scheduling for your shipment.",
  backLabel: 'Choose a different delivery option',
};

export default function CargoScreen() {
  const router = useRouter();
  const { draft, patch } = useOrderDraft();

  function handleStateSelect(state) {
    patch({
      dropoffAddress: `${state.name} (Approximate state destination)`,
      dropoffCity: state.name,
      dropoffLat: state.lat,
      dropoffLng: state.lng,
      // A state-level pick has no street to detail; clear anything left over
      // from an earlier dropoff.js pick so it isn't prefixed to this address.
      dropoffAreaOnly: false,
      dropoffDetail: '',
    });
  }

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.scroll}>
      <Stack.Screen options={{ title: 'Cargo & Freight' }} />
      
      {/* Top Banner Card */}
      <View style={styles.card}>
        <View style={styles.iconWrap}>
          <Ionicons name="cube" size={24} color={colors.green} />
        </View>
        <Text style={styles.title}>Heavy Cargo & Freight</Text>
        <Text style={styles.body}>{COPY.body}</Text>

        <View style={styles.summary}>
          <View style={styles.summaryRow}>
            <Text style={styles.k}>Pickup Point</Text>
            <Text style={styles.v}>{draft.pickupLabel || draft.nodeName || '—'}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.summaryRow}>
            <Text style={styles.k}>Dropoff Point</Text>
            <Text style={styles.v}>{draft.dropoffAddress || '—'}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.summaryRow}>
            <Text style={styles.k}>Package Weight</Text>
            <Text style={styles.v}>
              {draft.packageWeightKg ? `${draft.packageWeightKg} kg` : '—'}
            </Text>
          </View>
        </View>
      </View>

      {/* State Selection */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>DROPOFF DESTINATION STATE</Text>
        <Text style={styles.hint}>Select the state where your shipment is heading</Text>
        
        <View style={styles.stateList}>
          {NIGERIA_STATES.map((state) => {
            const isSelected = draft.dropoffCity === state.name;
            return (
              <Pressable
                key={state.name}
                style={[styles.stateRow, isSelected && styles.stateRowActive]}
                onPress={() => handleStateSelect(state)}
              >
                <Text style={[styles.stateRowText, isSelected && styles.stateRowTextActive]}>
                  {state.name}
                </Text>
                {isSelected ? (
                  <Ionicons name="checkmark-circle" size={18} color={colors.green} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>

      <Button
        label={draft.nodeName ? `Contact ${draft.nodeName} agent` : 'Contact node agent'}
        variant="accent"
        disabled={!draft.dropoffCity}
        onPress={() =>
          router.push({
            pathname: '/(main)/contact-agent',
            params: { nodeId: draft.nodeId, nodeName: draft.nodeName },
          })
        }
      />
      <View style={{ height: 10 }} />
      <Button label={COPY.backLabel} variant="ghost" onPress={() => router.back()} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 20, paddingBottom: 48, gap: 14 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...elevation.sm,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.softGreen,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  title: { color: colors.charcoal, fontSize: 20, fontWeight: '800', marginBottom: 6 },
  body: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  summary: {
    marginTop: 16,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    padding: 14,
  },
  summaryRow: { paddingVertical: 4 },
  divider: { height: 1, backgroundColor: colors.borderLight, marginVertical: 8 },
  k: { color: colors.muted, fontSize: 11, fontWeight: '600', letterSpacing: 0.3 },
  v: { color: colors.charcoal, fontSize: 14, fontWeight: '700', marginTop: 2 },
  sectionTitle: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  hint: { color: colors.muted, fontSize: 13, marginBottom: 12 },
  stateList: {
    maxHeight: 220,
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  stateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    backgroundColor: colors.surface,
  },
  stateRowActive: { backgroundColor: colors.softGreen },
  stateRowText: { color: colors.charcoal, fontSize: 14, fontWeight: '600' },
  stateRowTextActive: { color: colors.green, fontWeight: '700' },
});
