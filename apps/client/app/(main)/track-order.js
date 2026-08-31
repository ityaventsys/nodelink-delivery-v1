import { View, Text, StyleSheet } from 'react-native';
import { Stack } from 'expo-router';
import { colors, radius, ORDER_STATUSES, ORDER_STATUS_LABELS } from '@nodelink/shared';

export default function TrackOrderScreen() {
  const current = 'created';

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Track order' }} />
      <Text style={styles.id}>Subscribe with Supabase Realtime on the order row</Text>
      {ORDER_STATUSES.map((status) => (
        <View key={status} style={styles.step}>
          <View style={[styles.dot, status === current && styles.dotOn]} />
          <Text style={[styles.label, status === current && styles.labelOn]}>
            {ORDER_STATUS_LABELS[status]}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.surface, padding: 24 },
  id: { color: colors.muted, marginBottom: 24 },
  step: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#D1D5DB',
    marginRight: 12,
  },
  dotOn: { backgroundColor: colors.teal },
  label: { color: colors.muted, fontSize: 16 },
  labelOn: { color: colors.navy, fontWeight: '700' },
});
