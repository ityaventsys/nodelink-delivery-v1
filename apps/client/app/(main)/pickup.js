import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, radius } from '@nodelink/shared';
import Button from '../../components/Button';
import { useOrderDraft } from '../../lib/orderDraft';

export default function PickupScreen() {
  const router = useRouter();
  const { draft, patch } = useOrderDraft();

  function useLocationStub() {
    patch({
      pickupLabel: 'Current location',
      pickupLat: 4.8156,
      pickupLng: 7.0498,
      nodeId: 'stub-gra',
      nodeName: 'GRA Node',
      riderCount: 3,
    });
  }

  const ready = Boolean(draft.nodeId);

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Pickup' }} />
      <View style={styles.map}>
        <View style={styles.geofence}>
          <Text style={styles.geoLabel}>{draft.nodeName || 'Drop a pin inside a node'}</Text>
        </View>
        <Text style={styles.mapHint}>MapView hooks in here · find_service_node RPC</Text>
      </View>
      <View style={styles.sheet}>
        <Text style={styles.title}>Pickup</Text>
        <Pressable style={styles.chip} onPress={useLocationStub}>
          <Text style={styles.chipText}>Use my location</Text>
        </Pressable>
        <Text style={styles.addr}>{draft.pickupLabel || 'No point selected yet'}</Text>
        {ready ? (
          <Text style={styles.riders}>
            {draft.nodeName} · {draft.riderCount} riders online
          </Text>
        ) : (
          <Text style={styles.warn}>Must be inside a service node to continue</Text>
        )}
        <Button
          label="Confirm pickup"
          disabled={!ready}
          onPress={() => router.push('/(main)/dropoff')}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.charcoal },
  map: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  geofence: {
    width: 160,
    height: 160,
    borderRadius: 80,
    borderWidth: 2,
    borderColor: colors.green,
    backgroundColor: 'rgba(0,135,81,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  geoLabel: { color: colors.white, fontWeight: '700', textAlign: 'center', paddingHorizontal: 12 },
  mapHint: { color: colors.white, opacity: 0.55, fontSize: 12 },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: 24,
    gap: 12,
  },
  title: { fontSize: 24, fontWeight: '700', color: colors.charcoal },
  chip: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipText: { color: colors.blue, fontWeight: '600' },
  addr: { color: colors.charcoal, fontSize: 16 },
  riders: { color: colors.green, fontWeight: '600', marginBottom: 8 },
  warn: { color: colors.orange, marginBottom: 8 },
});
