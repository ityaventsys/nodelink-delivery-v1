import { memo, useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import { supabase } from '../lib/supabaseClient';
import { INTERSTATE_ORDER_COLUMNS, formatLagosDayTime } from '../lib/interstate';

/**
 * An interstate Standard order (portal 0158, matching_mode 'host'): no rider
 * search, it goes host → carrier → host. Host tracking states come with the
 * portal's increment 2 — until then this says what to do and the expected
 * times (wording per portal 0159 note §3). The interstate columns are read here, not in
 * ORDER_COLUMNS (see lib/interstate.js); if that read fails the card still
 * shows without the times.
 */
function InterstateOrderCard({ order }) {
  const [details, setDetails] = useState(null);

  useEffect(() => {
    if (!order?.id) return undefined;
    let cancelled = false;
    supabase
      .from('orders')
      .select(INTERSTATE_ORDER_COLUMNS)
      .eq('id', order.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) console.warn('[InterstateOrderCard] interstate columns:', error.message);
        if (!cancelled) setDetails(data ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [order?.id]);

  // Portal 0159 note §3: nobody scans the parcel onto the bus yet, so the
  // times are "expected", never stated as fact. Without first mile the
  // order's pickup is the origin host (create_interstate_order).
  const host = !details?.first_mile && order?.pickup_label ? order.pickup_label : 'The host';
  const departs = details?.next_departure_at ?? null;
  const departed = departs != null && new Date(departs).getTime() <= Date.now();
  const toState = details?.dropoff_state;

  let title;
  let lines;
  if (details && !departs) {
    title = `${host} will call you`;
    lines = [];
  } else if (departed) {
    title = `Expected in ${toState || 'the destination state'}`;
    lines = details?.expected_arrival_at ? [`About ${formatLagosDayTime(details.expected_arrival_at)}.`] : [];
  } else {
    title = details?.first_mile ? 'The host will collect it' : `Drop at ${host} before the cut-off`;
    lines = [
      ...(departs ? [`Expected to leave ${formatLagosDayTime(departs)}.`] : []),
      details?.first_mile
        ? 'Pay the host’s driver when they collect the parcel.'
        : 'Pay the host when you hand over the parcel.',
    ];
  }

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.iconWrap}>
          <Ionicons name="bus" size={18} color={colors.green} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.sub}>
            {details?.origin_state && toState
              ? `Interstate · ${details.origin_state} → ${toState}`
              : 'Interstate delivery'}
          </Text>
        </View>
      </View>
      {lines.map((line) => (
        <Text key={line} style={styles.body}>
          {line}
        </Text>
      ))}
    </View>
  );
}

export default memo(InterstateOrderCard);

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F0FDF4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: { flex: 1 },
  title: { color: colors.charcoal, fontSize: 16, fontWeight: '800' },
  sub: { color: colors.muted, fontSize: 12, marginTop: 2 },
  body: { color: colors.charcoal, fontSize: 14, lineHeight: 20, marginTop: 10 },
});
