import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, Pressable } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, elevation } from '../../lib/theme';
import StatusPill from '../../components/StatusPill';
import { supabase } from '../../lib/supabaseClient';
import { orderLabel, formatCreated } from '../../lib/orderFormatting';
import { formatRbtDuration } from '../../lib/deliveryOptions';

const HISTORY_STATUSES = ['delivered', 'cancelled', 'failed', 'returned'];
const ORDER_COLUMNS = 'id, reference, status, dropoff_label, created_at, updated_at';

const STATUS_VARIANT = {
  delivered: 'green',
  completed: 'green',
  failed: 'orange',
  cancelled: 'orange',
  returned: 'orange',
};

const SAMPLE_RIDES = [
  {
    id: 'rd_sample_1',
    serviceType: 'ride',
    reference: 'RIDE-8421',
    status: 'completed',
    pickup_label: 'Aminu Kano Crescent, Wuse 2',
    dropoff_label: 'Transcorp Hilton, Maitama, Abuja',
    driver_name: 'Ibrahim Danladi',
    vehicle_info: 'Silver Toyota Corolla (RSH-842-AB)',
    fare_naira: '₦1,850',
    created_at: new Date(Date.now() - 3600000 * 4).toISOString(),
    updated_at: new Date(Date.now() - 3600000 * 3.7).toISOString(),
  },
  {
    id: 'rd_sample_2',
    serviceType: 'ride',
    reference: 'RIDE-7910',
    status: 'completed',
    pickup_label: 'Churchgate Plaza, CBD, Abuja',
    dropoff_label: 'Jabi Lake Mall, Jabi',
    driver_name: 'Emeka Okafor',
    vehicle_info: 'NodeLink Moto (KJA-120-QK)',
    fare_naira: '₦850',
    created_at: new Date(Date.now() - 86400000 * 2).toISOString(),
    updated_at: new Date(Date.now() - 86400000 * 2 + 1800000).toISOString(),
  },
];

function durationBetween(startIso, endIso) {
  if (!startIso || !endIso) return null;
  const mins = (new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000;
  if (!Number.isFinite(mins)) return null;
  return formatRbtDuration(Math.max(0, mins));
}

export default function OrderHistoryScreen() {
  const router = useRouter();
  const [orders, setOrders] = useState([]);
  const [filter, setFilter] = useState('all'); // 'all' | 'rides' | 'deliveries'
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
        // Tag deliveries
        const taggedDeliveries = (data ?? []).map((o) => ({
          ...o,
          serviceType: 'delivery',
        }));
        setOrders(taggedDeliveries);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function handleFilterSelect(nextFilter) {
    Haptics.selectionAsync().catch(() => {});
    setFilter(nextFilter);
  }

  // Combine real delivery orders and sample rides
  const allItems = [...SAMPLE_RIDES, ...orders].sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at)
  );

  const filteredItems = allItems.filter((item) => {
    if (filter === 'all') return true;
    if (filter === 'rides') return item.serviceType === 'ride';
    if (filter === 'deliveries') return item.serviceType === 'delivery';
    return true;
  });

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Trip & order history' }} />

      {/* Filter Tabs Header */}
      <View style={styles.filterBar}>
        {[
          { key: 'all', label: 'All Trips' },
          { key: 'rides', label: 'Passenger Rides' },
          { key: 'deliveries', label: 'Parcel Deliveries' },
        ].map((tab) => {
          const isActive = filter === tab.key;
          return (
            <Pressable
              key={tab.key}
              style={[styles.filterChip, isActive && styles.filterChipActive]}
              onPress={() => handleFilterSelect(tab.key)}
            >
              <Text style={[styles.filterChipText, isActive && styles.filterChipTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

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
      ) : filteredItems.length === 0 ? (
        <View style={styles.centerContainer}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="receipt-outline" size={40} color={colors.muted} />
          </View>
          <Text style={styles.emptyTitle}>No trips in this view</Text>
          <Text style={styles.emptyText}>
            Completed, returned, failed, and cancelled trips will show up here.
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredItems}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const isRide = item.serviceType === 'ride';
            const variant = STATUS_VARIANT[item.status] || 'muted';
            const duration = durationBetween(item.created_at, item.updated_at);

            return (
              <Pressable
                style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
                onPress={() => {
                  if (isRide) {
                    router.push('/(main)/track-ride');
                  } else {
                    router.push({ pathname: '/(main)/track-order', params: { orderId: item.id } });
                  }
                }}
              >
                <View style={styles.cardHeader}>
                  <View style={styles.headerLeft}>
                    <View style={styles.refRow}>
                      <View
                        style={[
                          styles.serviceBadge,
                          { backgroundColor: isRide ? '#ECFDF5' : '#EFF6FF' },
                        ]}
                      >
                        <Ionicons
                          name={isRide ? 'car-sport' : 'cube'}
                          size={12}
                          color={isRide ? colors.green : colors.blue}
                        />
                        <Text
                          style={[
                            styles.serviceBadgeText,
                            { color: isRide ? colors.green : colors.blue },
                          ]}
                        >
                          {isRide ? 'RIDE' : 'PACKAGE'}
                        </Text>
                      </View>
                      <Text style={styles.orderRef} numberOfLines={1}>
                        {isRide ? item.reference : orderLabel(item)}
                      </Text>
                    </View>
                    <Text style={styles.orderDate}>{formatCreated(item.created_at)}</Text>
                  </View>

                  <StatusPill
                    label={item.status.toUpperCase()}
                    variant={variant}
                    size="sm"
                  />
                </View>

                {/* Route Info */}
                {isRide ? (
                  <View style={styles.rideRouteBlock}>
                    <View style={styles.routePoint}>
                      <View style={styles.greenMiniDot} />
                      <Text style={styles.routePointText} numberOfLines={1}>
                        {item.pickup_label}
                      </Text>
                    </View>
                    <View style={styles.routeConnector} />
                    <View style={styles.routePoint}>
                      <View style={styles.darkMiniSquare} />
                      <Text style={styles.routePointText} numberOfLines={1}>
                        {item.dropoff_label}
                      </Text>
                    </View>
                    <View style={styles.driverInfoRow}>
                      <Text style={styles.driverSubText}>
                        Driver: {item.driver_name} • {item.vehicle_info}
                      </Text>
                      <Text style={styles.fareHighlightText}>{item.fare_naira}</Text>
                    </View>
                  </View>
                ) : item.dropoff_label ? (
                  <View style={styles.routeRow}>
                    <Ionicons
                      name="location-outline"
                      size={16}
                      color={colors.subtle}
                      style={{ marginTop: 2 }}
                    />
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
                  ) : (
                    <View />
                  )}

                  <View style={styles.viewDetailRow}>
                    <Text style={styles.viewDetailText}>View details</Text>
                    <Ionicons name="chevron-forward" size={14} color={colors.green} />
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
  filterBar: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 8,
  },
  filterChip: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  filterChipActive: {
    backgroundColor: colors.green,
    borderColor: colors.green,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
  },
  filterChipTextActive: {
    color: colors.white,
    fontWeight: '700',
  },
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
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
  },
  emptyText: {
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 18,
  },
  list: {
    padding: 16,
    gap: 12,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    ...elevation.small,
  },
  cardPressed: {
    backgroundColor: colors.canvas,
    transform: [{ scale: 0.99 }],
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  headerLeft: {
    flex: 1,
    marginRight: 8,
  },
  refRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  serviceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    gap: 4,
  },
  serviceBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  orderRef: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.charcoal,
  },
  orderDate: {
    fontSize: 12,
    color: colors.muted,
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginVertical: 4,
  },
  dropoffText: {
    flex: 1,
    fontSize: 13,
    color: colors.text,
    lineHeight: 18,
  },
  rideRouteBlock: {
    backgroundColor: '#F8FAFC',
    borderRadius: radius.md,
    padding: 10,
    marginVertical: 6,
  },
  routePoint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  greenMiniDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.green,
  },
  darkMiniSquare: {
    width: 8,
    height: 8,
    borderRadius: 2,
    backgroundColor: '#0F172A',
  },
  routeConnector: {
    width: 2,
    height: 10,
    backgroundColor: '#CBD5E1',
    marginLeft: 3,
    marginVertical: 2,
  },
  routePointText: {
    fontSize: 12,
    color: colors.text,
    fontWeight: '500',
  },
  driverInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  driverSubText: {
    fontSize: 11,
    color: colors.muted,
  },
  fareHighlightText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.green,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  durationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: radius.pill,
    gap: 4,
  },
  durationText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.muted,
  },
  viewDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  viewDetailText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.green,
  },
});
