import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { colors, radius, ORDER_STATUSES, ORDER_STATUS_LABELS, isValidOrderStatus } from '@nodelink/shared';
import { supabase } from '../../lib/supabaseClient';

export default function TrackOrderScreen() {
  const { orderId, status: initialStatus } = useLocalSearchParams();
  const [status, setStatus] = useState(isValidOrderStatus(initialStatus) ? initialStatus : null);
  const [loading, setLoading] = useState(Boolean(orderId) && !initialStatus);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!orderId) return;

    let cancelled = false;
    setLoading(true);

    supabase
      .from('orders')
      .select('status')
      .eq('id', orderId)
      .single()
      .then(({ data, error: fetchError }) => {
        if (cancelled) return;
        setLoading(false);
        if (fetchError) {
          setError('Could not load this order.');
          return;
        }
        if (isValidOrderStatus(data?.status)) setStatus(data.status);
      });

    return () => {
      cancelled = true;
    };
    // Realtime subscription not implemented yet — see DEVELOPMENT.md.
    // This is a one-time fetch; reopen the screen to refresh.
  }, [orderId]);

  const currentIndex = status ? ORDER_STATUSES.indexOf(status) : -1;

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Track' }} />
      <View style={styles.banner}>
        <View style={styles.live} />
        <Text style={styles.liveText}>
          {orderId ? `Order ${String(orderId).slice(0, 8)}… · Realtime not wired yet` : 'No order yet'}
        </Text>
      </View>
      {loading ? <ActivityIndicator style={{ marginBottom: 16 }} /> : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {ORDER_STATUSES.map((s, i) => {
        const done = currentIndex >= 0 && i <= currentIndex;
        const on = s === status;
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
  wrap: { flex: 1, backgroundColor: colors.white, padding: 24 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.lightGray,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 20,
  },
  live: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.blue },
  liveText: { color: colors.blue, fontWeight: '600', flexShrink: 1 },
  errorText: { color: colors.orange, marginBottom: 16 },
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
