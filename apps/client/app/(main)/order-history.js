import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, Pressable } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation, typography } from '../../lib/theme';
import { supabase } from '../../lib/supabaseClient';
import { orderLabel, formatCreated } from '../../lib/orderFormatting';
import { formatRbtDuration } from '../../lib/deliveryOptions';

const HISTORY_STATUSES = ['delivered', 'cancelled', 'failed'];
const ORDER_COLUMNS = 'id, reference, status, dropoff_label, created_at, updated_at';

const STATUS_CONFIG = {
  delivered: {
    label: 'Delivered',
    color: colors.green,
    bg: colors.softGreen,
    icon: 'checkmark-circle',
  },
  failed: {
    label: 'Failed',
    color: colors.orange,
    bg: colors.softOrange,
    icon: 'alert-circle',
  },
  cancelled: {
    label: 'Cancelled',
    color: colors.orange,
    bg: colors.softOrange,
    icon: 'close-circle',
  },
};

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
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.green} />
          <Text style={styles.loadingText}>Loading history…</Text>
        </View>
      ) : error ? (
        <View style={styles.centerContainer}>
          <Ionicons name="alert-circle-outline" size={48} color={colors.orange} />
          <Text style={styles.emptyTitle}>Something went wrong</Text>
          <Text style={styles.emptyText}>{error}</Text>
        </View>
      ) : orders.length === 0 ? (
        <View style={styles.centerContainer}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="receipt-outline" size={40} color={colors.muted} />
          </View>
          <Text style={styles.emptyTitle}>No past orders</Text>
          <Text style={styles.emptyText}>
            Completed, failed, and cancelled orders will show up here.
          </Text>
        </View>
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const config = STATUS_CONFIG[item.status] || {
              label: item.status,
              color: colors.muted,
              bg: colors.softGray,
              icon: 'time-outline',
            };
            const duration = durationBetween(item.created_at, item.updated_at);

            return (
              <Pressable
                style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
                onPress={() =>
                  router.push({ pathname: '/(main)/track-order', params: { orderId: item.id } })
                }
              >
                <View style={styles.cardHeader}>
                  <View style={styles.headerLeft}>
                    <Text style={styles.orderRef} numberOfLines={1}>
                      {orderLabel(item)}
                    </Text>
                    <Text style={styles.orderDate}>
                      {formatCreated(item.created_at)}
                    </Text>
                  </View>
                  <View style={[styles.statusBadge, { backgroundColor: config.bg }]}>
                    <Ionicons name={config.icon} size={14} color={config.color} />
                    <Text style={[styles.statusText, { color: config.color }]}>
                      {config.label}
                    </Text>
                  </View>
                </View>

                {item.dropoff_label ? (
                  <View style={styles.routeRow}>
                    <Ionicons name="location-outline" size={16} color={colors.subtle} style={{ marginTop: 2 }} />
                    <Text style={styles.dropoffText} numberOfLines={2}>
                      {item.dropoff_label}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.cardFooter}>
                  {duration ? (
                    <View style={styles.durationPill}>
                      <Ionicons name="timer-outline" size={13} color={colors.muted} />
                      <Text style={styles.durationText}>{duration}</Text>
                    </View>
                  ) : <View />}

                  <View style={styles.viewDetailRow}>
                    <Text style={styles.viewDetailText}>View details</Text>
                    <Ionicons name="chevron-forward" size={14} color={colors.blue} />
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 12,
  },
  loadingText: {
    color: colors.muted,
    fontSize: 14,
    marginTop: 4,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.softGray,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  emptyTitle: {
    color: colors.charcoal,
    fontSize: 18,
    fontWeight: '700',
  },
  emptyText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  list: {
    padding: 16,
    gap: 12,
    paddingBottom: 32,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...elevation.sm,
  },
  cardPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerLeft: {
    flex: 1,
  },
  orderRef: {
    color: colors.charcoal,
    fontSize: 16,
    fontWeight: '700',
  },
  orderDate: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 3,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  dropoffText: {
    color: colors.charcoal,
    fontSize: 13,
    lineHeight: 18,
    flex: 1,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
  },
  durationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.softGray,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.xs,
  },
  durationText: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '600',
  },
  viewDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  viewDetailText: {
    color: colors.blue,
    fontSize: 13,
    fontWeight: '700',
  },
});
