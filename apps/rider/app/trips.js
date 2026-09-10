import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Pressable,
  Alert,
  Modal,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ORDER_STATUS_LABELS } from '@nodelink/shared';
import { colors, spacing, radius, typography, icons, elevation } from '../lib/theme';
import { Button } from '../components/Button';
import { StatusPill } from '../components/StatusPill';
import { EmptyState } from '../components/EmptyState';
import { JobCardSkeleton } from '../components/Skeleton';
import {
  fetchTripHistory,
  confirmOrderPayment,
  reportPaymentDelay,
  formatKobo,
  formatTripDate,
  formatTripTime,
} from '../lib/payments';

const FILTER_TABS = [
  { key: 'all', label: 'All Trips' },
  { key: 'unpaid', label: 'Unpaid' },
  { key: 'paid', label: 'Paid' },
  { key: 'confirmed', label: 'Confirmed' },
];

export default function TripsScreen() {
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [selectedFilter, setSelectedFilter] = useState('all');

  // Confirmation button loading map: { [orderId]: boolean }
  const [confirmingMap, setConfirmingMap] = useState({});

  // Report delay modal state
  const [delayModalOrder, setDelayModalOrder] = useState(null);
  const [delayNote, setDelayNote] = useState('');
  const [delaySubmitting, setDelaySubmitting] = useState(false);
  const [delayError, setDelayError] = useState('');

  const loadTrips = useCallback(async () => {
    setFetchError('');
    try {
      const data = await fetchTripHistory();
      setTrips(data);
    } catch (err) {
      setFetchError(err?.message || 'Could not load trip history');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadTrips();
  }, [loadTrips]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadTrips();
  }, [loadTrips]);

  const handleConfirmPayment = (trip) => {
    Alert.alert(
      'Confirm payment received',
      `Have you received your payout of ${formatKobo(
        trip.rider_earning_kobo
      )} for this delivery? Once confirmed, this cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Yes, I received it',
          style: 'default',
          onPress: async () => {
            setConfirmingMap((prev) => ({ ...prev, [trip.order_id]: true }));
            try {
              await confirmOrderPayment(trip.order_id);
              // Optimistically update local trip row
              setTrips((prev) =>
                prev.map((t) =>
                  t.order_id === trip.order_id
                    ? { ...t, confirmed_by_rider_at: new Date().toISOString() }
                    : t
                )
              );
              Alert.alert('Payment confirmed', 'Thank you for confirming receipt of payment.');
            } catch (err) {
              Alert.alert('Could not confirm payment', err?.message || 'Please try again later.');
            } finally {
              setConfirmingMap((prev) => ({ ...prev, [trip.order_id]: false }));
            }
          },
        },
      ]
    );
  };

  const handleOpenDelayModal = (trip) => {
    setDelayModalOrder(trip);
    setDelayNote('');
    setDelayError('');
  };

  const handleCloseDelayModal = () => {
    if (delaySubmitting) return;
    setDelayModalOrder(null);
    setDelayNote('');
    setDelayError('');
  };

  const handleSubmitDelayReport = async () => {
    if (!delayModalOrder) return;
    if (!delayNote.trim() || delayNote.trim().length < 5) {
      setDelayError('Please explain the payment delay (at least 5 characters).');
      return;
    }

    setDelaySubmitting(true);
    setDelayError('');
    try {
      const res = await reportPaymentDelay(delayModalOrder.order_id, delayNote.trim());
      handleCloseDelayModal();
      Alert.alert(
        'Payment Dispute Ticket Opened',
        'An urgent support ticket has been opened with NodeLink operations and your service node agent.',
        [
          { text: 'Done', style: 'cancel' },
          {
            text: 'Open Ticket Chat',
            onPress: () => {
              if (res?.ticket_id) {
                router.push({
                  pathname: '/ticket-detail',
                  params: { ticketId: res.ticket_id },
                });
              } else {
                router.push('/support');
              }
            },
          },
        ]
      );
    } catch (err) {
      setDelayError(err?.message || 'Could not submit report. Please try again.');
    } finally {
      setDelaySubmitting(false);
    }
  };

  const filteredTrips = useMemo(() => {
    if (selectedFilter === 'unpaid') {
      return trips.filter((t) => t.payment_status === 'unpaid');
    }
    if (selectedFilter === 'paid') {
      return trips.filter((t) => t.payment_status === 'paid' && !t.confirmed_by_rider_at);
    }
    if (selectedFilter === 'confirmed') {
      return trips.filter((t) => Boolean(t.confirmed_by_rider_at));
    }
    return trips;
  }, [trips, selectedFilter]);

  const earningsStats = useMemo(() => {
    let totalKobo = 0;
    let pendingKobo = 0;
    let confirmedCount = 0;

    trips.forEach((t) => {
      const earning = t.rider_earning_kobo || (t.price_kobo ? Math.round(t.price_kobo * 0.8) : 0);
      totalKobo += earning;
      if (t.payment_status === 'unpaid' || !t.confirmed_by_rider_at) {
        pendingKobo += earning;
      }
      if (t.confirmed_by_rider_at) {
        confirmedCount += 1;
      }
    });

    return {
      totalFormatted: formatKobo(totalKobo),
      pendingFormatted: formatKobo(pendingKobo),
      totalTrips: trips.length,
      confirmedCount,
    };
  }, [trips]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Top Header */}
      <View style={styles.topHeader}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={22} color={colors.charcoal} />
        </Pressable>
        <View style={styles.topTitles}>
          <Text style={styles.screenTitle}>Payments & Trips</Text>
          <Text style={styles.screenSubtitle}>Your delivery history & payouts</Text>
        </View>
      </View>

      {/* Filter Tabs */}
      <View style={styles.tabBar}>
        {FILTER_TABS.map((tab) => {
          const active = selectedFilter === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => setSelectedFilter(tab.key)}
              style={[styles.tabItem, active && styles.tabItemActive]}
            >
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Content Body */}
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.green} />
        }
      >
        {/* Liquid Glass Hero Earnings Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroAtmosphere} />
          <View style={styles.heroTop}>
            <View>
              <Text style={styles.heroLabel}>LIFETIME PAYOUT</Text>
              <Text style={styles.heroAmount}>{earningsStats.totalFormatted}</Text>
            </View>
            <View style={styles.heroBadge}>
              <Ionicons name="bicycle" size={13} color={colors.green} />
              <Text style={styles.heroBadgeText}>{earningsStats.totalTrips} runs</Text>
            </View>
          </View>
          <View style={styles.heroDivider} />
          <View style={styles.heroBottomRow}>
            <View style={styles.heroStatItem}>
              <Text style={styles.heroStatLabel}>Unconfirmed / Pending</Text>
              <Text style={styles.heroStatValue}>{earningsStats.pendingFormatted}</Text>
            </View>
            <View style={styles.heroStatItem}>
              <Text style={styles.heroStatLabel}>Confirmed Received</Text>
              <Text style={[styles.heroStatValue, { color: colors.green }]}>
                {earningsStats.confirmedCount} completed
              </Text>
            </View>
          </View>
        </View>

        {fetchError ? (
          <View style={styles.errorBanner}>
            <View style={styles.errorRow}>
              <Ionicons name={icons.alert} size={20} color={colors.danger} />
              <View style={styles.errorCopy}>
                <Text style={styles.errorTitle}>Unable to load trips</Text>
                <Text style={styles.errorDetail}>{fetchError}</Text>
              </View>
            </View>
            <Button
              onPress={loadTrips}
              size="sm"
              variant="ghost"
              style={styles.retryBtn}
            >
              Try again
            </Button>
          </View>
        ) : null}

        {loading ? (
          <View>
            <JobCardSkeleton />
            <JobCardSkeleton />
            <JobCardSkeleton />
          </View>
        ) : !fetchError && filteredTrips.length === 0 ? (
          <EmptyState
            icon="receipt-outline"
            iconColor={colors.muted}
            title={
              selectedFilter === 'all'
                ? 'No trip history yet'
                : `No ${selectedFilter} trips found`
            }
            body={
              selectedFilter === 'all'
                ? 'Completed and assigned orders will appear here along with their payout status.'
                : `You do not have any orders matching the "${selectedFilter}" filter right now.`
            }
          />
        ) : (
          filteredTrips.map((trip) => {
            const isDelivered = trip.order_status === 'delivered';
            const isPaid = trip.payment_status === 'paid';
            const isConfirmed = Boolean(trip.confirmed_by_rider_at);
            const isConfirming = Boolean(confirmingMap[trip.order_id]);

            const orderStatusLabel =
              ORDER_STATUS_LABELS[trip.order_status] ||
              trip.order_status.replace(/_/g, ' ');

            return (
              <View key={trip.order_id} style={styles.card}>
                {/* Card Header: Dropoff label & date */}
                <View style={styles.cardHeader}>
                  <View style={styles.cardTitleWrap}>
                    <View style={styles.destRow}>
                      <Ionicons name={icons.dropoff} size={15} color={colors.orange} />
                      <Text style={styles.destLabel} numberOfLines={2}>
                        {trip.dropoff_label || 'Delivery destination'}
                      </Text>
                    </View>
                    <Text style={styles.tripDate}>
                      {formatTripDate(trip.created_at)} · {formatTripTime(trip.created_at)}
                    </Text>
                  </View>

                  <StatusPill
                    label={orderStatusLabel}
                    variant={
                      isDelivered ? 'green' : trip.order_status === 'cancelled' ? 'muted' : 'orange'
                    }
                  />
                </View>

                {/* Financial breakdown */}
                <View style={styles.pricingBox}>
                  <View style={styles.priceRow}>
                    <Text style={styles.priceMetaLabel}>Order Total</Text>
                    <Text style={styles.priceFull}>{formatKobo(trip.price_kobo)}</Text>
                  </View>
                  <View style={styles.divider} />
                  <View style={styles.priceRow}>
                    <View>
                      <Text style={styles.earningLabel}>Rider Earning</Text>
                      {!isDelivered ? (
                        <Text style={styles.earningNote}>Calculated upon delivery</Text>
                      ) : null}
                    </View>
                    <Text style={styles.earningValue}>
                      {isDelivered ? formatKobo(trip.rider_earning_kobo) : 'Pending delivery'}
                    </Text>
                  </View>
                </View>

                {/* Payment Status / Confirmation Section */}
                <View style={styles.paymentSection}>
                  {isConfirmed ? (
                    <View style={styles.confirmedRow}>
                      <Ionicons name={icons.check} size={16} color={colors.green} />
                      <Text style={styles.confirmedText}>
                        Payment confirmed received
                        {trip.confirmed_by_rider_at
                          ? ` · ${formatTripDate(trip.confirmed_by_rider_at)}`
                          : ''}
                      </Text>
                    </View>
                  ) : isPaid ? (
                    <View style={styles.paidActions}>
                      <View style={styles.paidNotice}>
                        <Ionicons name="cash-outline" size={16} color={colors.blue} />
                        <Text style={styles.paidNoticeText}>
                          Paid by NodeLink Billing
                          {trip.paid_at ? ` (${formatTripDate(trip.paid_at)})` : ''}
                        </Text>
                      </View>
                      <Button
                        onPress={() => handleConfirmPayment(trip)}
                        loading={isConfirming}
                        disabled={isConfirming}
                        size="md"
                        variant="primary"
                        block
                        style={styles.confirmBtn}
                      >
                        I received this payment
                      </Button>
                    </View>
                  ) : (
                    <View style={styles.unpaidBox}>
                      <View style={styles.unpaidNotice}>
                        <Ionicons name="time-outline" size={15} color={colors.muted} />
                        <Text style={styles.unpaidNoticeText}>
                          Payout pending from Admin / Billing
                        </Text>
                      </View>
                      {isDelivered ? (
                        <Pressable
                          onPress={() => handleOpenDelayModal(trip)}
                          hitSlop={8}
                          style={styles.delayLink}
                        >
                          <Ionicons name="flag-outline" size={14} color={colors.orange} />
                          <Text style={styles.delayLinkText}>Report payment delay</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  )}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Report Payment Delay Modal */}
      <Modal
        visible={Boolean(delayModalOrder)}
        transparent
        animationType="fade"
        onRequestClose={handleCloseDelayModal}
      >
        <Pressable style={styles.modalBackdrop} onPress={handleCloseDelayModal}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalAvoid}
          >
            <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
              <View style={styles.modalHandle} />
              <View style={styles.modalHeader}>
                <Ionicons name="alert-circle-outline" size={24} color={colors.orange} />
                <View style={styles.modalTitleWrap}>
                  <Text style={styles.modalTitle}>Report Payment Delay</Text>
                  <Text style={styles.modalSub} numberOfLines={1}>
                    Destination: {delayModalOrder?.dropoff_label || 'Order'}
                  </Text>
                </View>
              </View>

              <Text style={styles.modalExplain}>
                Let the Node Agent and support team know about your overdue payment. A ticket will
                be created for review.
              </Text>

              <View style={styles.textAreaWrap}>
                <TextInput
                  style={styles.textArea}
                  placeholder="Describe the issue (e.g. delivered 2 days ago, payout not credited to bank)..."
                  placeholderTextColor={colors.muted}
                  multiline
                  numberOfLines={4}
                  value={delayNote}
                  onChangeText={(t) => {
                    setDelayNote(t);
                    setDelayError('');
                  }}
                  autoFocus
                />
              </View>

              {delayError ? <Text style={styles.modalError}>{delayError}</Text> : null}

              <View style={styles.modalActions}>
                <Button
                  onPress={handleSubmitDelayReport}
                  loading={delaySubmitting}
                  disabled={delaySubmitting}
                  variant="orange"
                  size="md"
                  block
                >
                  Submit report
                </Button>
                <Button
                  onPress={handleCloseDelayModal}
                  disabled={delaySubmitting}
                  variant="ghost"
                  size="md"
                  block
                  style={styles.modalCancel}
                >
                  Cancel
                </Button>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.white,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    marginRight: spacing.sm,
  },
  topTitles: { flex: 1 },
  screenTitle: { ...typography.titleSm, color: colors.charcoal },
  screenSubtitle: { ...typography.caption, color: colors.muted, marginTop: 1 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: spacing.xs,
  },
  tabItem: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: radius.md,
  },
  tabItemActive: {
    backgroundColor: colors.softGreen,
  },
  tabLabel: {
    ...typography.caption,
    color: colors.muted,
    fontWeight: '600',
  },
  tabLabelActive: {
    color: colors.green,
    fontWeight: '700',
  },
  container: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
  heroCard: {
    backgroundColor: '#0F172A',
    borderRadius: radius.xl,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    overflow: 'hidden',
    position: 'relative',
    ...elevation.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  heroAtmosphere: {
    position: 'absolute',
    right: -40,
    top: -40,
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: 'rgba(16, 185, 129, 0.22)',
  },
  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  heroLabel: {
    ...typography.micro,
    color: 'rgba(255, 255, 255, 0.65)',
    letterSpacing: 0.8,
    fontWeight: '700',
    marginBottom: 4,
  },
  heroAmount: {
    ...typography.title,
    fontSize: 28,
    color: colors.white,
    fontWeight: '800',
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(16, 185, 129, 0.18)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  heroBadgeText: {
    ...typography.micro,
    color: '#34D399',
    fontWeight: '700',
  },
  heroDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    marginVertical: spacing.md,
  },
  heroBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  heroStatItem: {
    flex: 1,
  },
  heroStatLabel: {
    ...typography.caption,
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.55)',
    marginBottom: 2,
  },
  heroStatValue: {
    ...typography.bodyStrong,
    fontSize: 13.5,
    color: colors.white,
  },
  errorBanner: {
    backgroundColor: colors.softDanger,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: `${colors.danger}33`,
  },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  errorCopy: { flex: 1 },
  errorTitle: { ...typography.bodyStrong, color: colors.danger },
  errorDetail: { ...typography.caption, color: colors.danger, marginTop: 2, lineHeight: 18 },
  retryBtn: { marginTop: spacing.sm, alignSelf: 'flex-start' },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
    ...elevation.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  cardTitleWrap: { flex: 1 },
  destRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  destLabel: { ...typography.bodyStrong, color: colors.charcoal, flex: 1 },
  tripDate: { ...typography.micro, color: colors.muted, marginTop: 4 },
  pricingBox: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.sm + 2,
    marginBottom: spacing.md,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  priceMetaLabel: { ...typography.caption, color: colors.muted },
  priceFull: { ...typography.bodyStrong, color: colors.charcoal },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 4,
  },
  earningLabel: { ...typography.bodyStrong, color: colors.charcoal },
  earningNote: { ...typography.micro, color: colors.muted, marginTop: 1 },
  earningValue: { ...typography.subtitle, color: colors.green, fontWeight: '700' },
  paymentSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  confirmedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.softGreen,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  confirmedText: { ...typography.caption, color: colors.green, fontWeight: '600', flex: 1 },
  paidActions: { gap: spacing.sm },
  paidNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.softBlue,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
  paidNoticeText: { ...typography.caption, color: colors.blue, fontWeight: '600' },
  confirmBtn: { marginTop: 2 },
  unpaidBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  unpaidNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  unpaidNoticeText: { ...typography.micro, color: colors.muted },
  delayLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.softOrange,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  delayLinkText: { ...typography.micro, color: colors.orange, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.scrim,
    justifyContent: 'flex-end',
  },
  modalAvoid: { width: '100%' },
  modalSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl + 12,
    paddingTop: spacing.sm,
  },
  modalHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  modalTitleWrap: { flex: 1 },
  modalTitle: { ...typography.titleSm, color: colors.charcoal },
  modalSub: { ...typography.micro, color: colors.muted, marginTop: 1 },
  modalExplain: { ...typography.caption, color: colors.muted, lineHeight: 18, marginBottom: spacing.md },
  textAreaWrap: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    padding: spacing.sm,
    minHeight: 96,
  },
  textArea: {
    fontSize: 15,
    color: colors.charcoal,
    textAlignVertical: 'top',
    minHeight: 80,
  },
  modalError: { ...typography.caption, color: colors.danger, marginTop: spacing.xs },
  modalActions: { marginTop: spacing.lg, gap: spacing.xs },
  modalCancel: { marginTop: 2 },
});
