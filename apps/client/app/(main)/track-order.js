import { View, Text, StyleSheet } from 'react-native';
import { Stack } from 'expo-router';
import { colors, radius, ORDER_STATUSES, ORDER_STATUS_LABELS } from '@nodelink/shared';

// Static stub — no orders table to read from right now (see confirm-price.js
// and DEVELOPMENT.md → "orders"). Always shows "created" as current.
const CURRENT = 'created';

export default function TrackOrderScreen() {
  const currentIndex = ORDER_STATUSES.indexOf(CURRENT);

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Track' }} />
      <View style={styles.banner}>
        <View style={styles.live} />
        <Text style={styles.liveText}>Stub — no real order behind this yet</Text>
      </View>
      {ORDER_STATUSES.map((s, i) => {
        const done = i <= currentIndex;
        const on = s === CURRENT;
        return (
          <View key={s} style={styles.step}>
            <View style={[styles.rail, done && styles.railOn]} />
            <View style={[styles.dot, done && styles.dotOn, on && styles.dotCurrent]} />
            <Text style={[styles.label, on && styles.labelOn]}>{ORDER_STATUS_LABELS[s]}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.lightGray, padding: 24 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 20,
  },
  live: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.blue },
  liveText: { color: colors.blue, fontWeight: '600' },
  step: { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
  rail: {
    position: 'absolute',
    left: 6,
    top: 18,
    width: 2,
    height: 28,
    backgroundColor: colors.border,
  },
  railOn: { backgroundColor: colors.green },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.border,
    marginRight: 12,
  },
  dotOn: { backgroundColor: colors.green },
  dotCurrent: { backgroundColor: colors.orange },
  label: { color: colors.muted, fontSize: 16 },
  labelOn: { color: colors.charcoal, fontWeight: '700' },
});
