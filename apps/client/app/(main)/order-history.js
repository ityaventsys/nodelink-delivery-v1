import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, Pressable } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { colors, radius } from '@nodelink/shared';
import { supabase } from '../../lib/supabaseClient';
import { orderLabel, formatCreated } from '../../lib/orderFormatting';
import { formatRbtDuration } from '../../lib/deliveryOptions';

// Finished orders only — the three statuses an order can permanently end in.
// 'created'/'assigned'/'picked_up'/'in_transit' are all still-active and
// belong on Track, not here. orders is RLS-scoped to the customer's own
// rows (customer_id = auth.uid()), same as track-order.js's query.
const HISTORY_STATUSES = ['delivered', 'cancelled', 'failed'];

// There's no dedicated delivered_at/cancelled_at/failed_at column on orders
// (checked DEVELOPMENT.md and every migration under supabase/migrations —
// only created_at/updated_at exist, see 20260904000000_orders_and_create_order.sql).
// updated_at is set by the set_orders_updated_at trigger on every write, but
// nothing touches an order once it's terminal — receiver-phone edits and
// cancellation are both already gated to before-terminal states elsewhere in
// this app, and the RPCs that reach a terminal status (rider_complete_delivery
// etc.) are the last write by construction — so updated_at is a safe stand-in
// for "when this order finished." If that assumption turns out wrong (e.g. a
// future portal-side write touches a terminal order), this'll just show a
// slightly-off finished date/duration, not break — worth a PORTAL_REQUEST for
// a real per-status timestamp if that ever matters more precisely than this.
const ORDER_COLUMNS = 'id, reference, status, dropoff_label, created_at, updated_at';

const STATUS_STYLE = {
  delivered: { label: 'Completed', color: colors.green },
  failed: { label: 'Failed', color: colors.orange },
  cancelled: { label: 'Cancelled', color: colors.orange },
};

// Minutes between two ISO timestamps, formatted via the same "X hr Y min"
// helper Scheduled delivery's promise text already uses — floored at 0 in
// case updated_at ever precedes created_at (clock skew, not expected).
function durationBetween(startIso, endIso) {
  if (!startIso || !endIso) return null;
  const mins = (new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000;
  if (!Number.isFinite(mins)) return null;
  return formatRbtDuration(Math.max(0, mins));
}

export default function OrderHistoryScreen() {
  const router = useRouter();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from('orders')
      .select(ORDER_COLUMNS)
      .in('status', HISTORY_STATUSES)
      .order('created_at', { ascending: false })
      .limit(50)
      .then(({ data, error: fetchError }) => {
        if (cancelled) return;
        setLoading(false);
        if (fetchError) {
          setError('Could not load your order history.');
          return;
        }
        setOrders(data ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Order history' }} />
      {loading ? (
        <ActivityIndicator style={styles.centerSpacing} color={colors.green} />
      ) : error ? (
        <Text style={[styles.emptyText, styles.centerSpacing]}>{error}</Text>
      ) : orders.length === 0 ? (
        <Text style={[styles.emptyText, styles.centerSpacing]}>
          Completed, failed, and cancelled orders will show up here.
        </Text>
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => {
            const statusStyle = STATUS_STYLE[item.status];
            const finishedLabel = statusStyle?.label ?? item.status;
            const duration = durationBetween(item.created_at, item.updated_at);
            return (
              <Pressable
                style={styles.row}
                onPress={() =>
                  router.push({ pathname: '/(main)/track-order', params: { orderId: item.id } })
                }
              >
                <View style={styles.rowTop}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {orderLabel(item)}
                  </Text>
                  <Text style={[styles.status, { color: statusStyle?.color ?? colors.muted }]}>
                    {finishedLabel}
                  </Text>
                </View>
                <Text style={styles.rowDate}>Created {formatCreated(item.created_at)}</Text>
                <Text style={styles.rowDate}>
                  {finishedLabel} {formatCreated(item.updated_at)}
                </Text>
                {duration ? <Text style={styles.rowDuration}>Took {duration}</Text> : null}
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.canvas },
  centerSpacing: { marginTop: 40 },
  emptyText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    paddingHorizontal: 32,
  },
  list: { padding: 24, gap: 12 },
  row: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 16,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowTitle: { flex: 1, color: colors.charcoal, fontSize: 15, fontWeight: '600' },
  status: { fontSize: 13, fontWeight: '700' },
  rowDate: { color: colors.muted, fontSize: 13, marginTop: 4 },
  rowDuration: { color: colors.charcoal, fontSize: 13, fontWeight: '600', marginTop: 6 },
});
