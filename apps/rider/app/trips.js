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
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as DocumentPicker from 'expo-document-picker';
import { colors, spacing, radius, typography, icons, elevation } from '../lib/theme';
import { Button } from '../components/Button';
import { StatusPill } from '../components/StatusPill';
import { EmptyState } from '../components/EmptyState';
import { JobCardSkeleton } from '../components/Skeleton';
import {
  fetchRiderEarningsSummary,
  fetchTripHistory,
  confirmOrderPayment,
  reportPaymentDelay,
  submitRemittanceProof,
  fetchRemittances,
  fetchCreditHistory,
  creditLineLabel,
  activeWelcomeCreditExpiry,
  formatNaira,
  formatTripDate,
  formatTripTime,
  calculateOrderSplit,
  debtLimitKobo,
  debtWarningKobo,
  fetchRemittanceAccount,
  REMIT_ACCOUNT_NOT_READY,
  isCashOrder,
} from '../lib/payments';
import {
  getDeclinedAndCancelledTrips,
  formatOrderRef,
  fetchRiderOrderHistory,
  isCustomerPickOutcome,
  CUSTOMER_PICK_NO_PENALTY,
} from '../lib/orders';
import { findActiveTicketForOrder, resolveTicketsForOrder } from '../lib/tickets';
import { ReturnClaimCard } from '../components/ReturnClaimCard';
import { CashShortfallCard } from '../components/CashShortfallCard';
import { fetchCashShortfalls } from '../lib/cashShortfall';
import KeyboardAvoider from '../components/KeyboardAvoider';
import { SupportLines } from '../components/SupportLines';
import { ReportCustomerSheet } from '../components/ReportCustomerSheet';

// Claims stay visible a while after the 48h filing window so the rider can
// still read the decision.
const isRecentReturn = (iso) => Date.now() - new Date(iso || 0).getTime() < 14 * 24 * 60 * 60 * 1000;

// Shortfall reports are filed within 24h of delivery; they are looked up for a
// while longer so the rider can still read the decision.
const SHORTFALL_LOOKBACK_MS = 14 * 24 * 60 * 60 * 1000;
// Rows drawn per list before "Show more".
const LIST_PAGE = 30;
const LIST_PAGE_INIT = { completed: LIST_PAGE, declined: LIST_PAGE, ignored: LIST_PAGE };

function ShowMoreButton({ total, shown, onPress }) {
  if (total <= shown) return null;
  const next = Math.min(LIST_PAGE, total - shown);
  return (
    <Pressable onPress={onPress} style={showMoreStyles.button} accessibilityRole="button" hitSlop={6}>
      <Text style={showMoreStyles.text}>
        Show {next} more · {shown} of {total.toLocaleString('en-NG')}
      </Text>
    </Pressable>
  );
}

const showMoreStyles = StyleSheet.create({
  button: {
    alignSelf: 'center',
    marginTop: 4,
    marginBottom: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
  },
  text: { color: colors.blue, fontSize: 13, fontWeight: '700' },
});

const MAIN_TABS = [
  { key: 'completed', label: 'Completed' },
  { key: 'declined', label: 'Declined' },
  { key: 'ignored', label: 'Ignored' },
  { key: 'remittances', label: 'Remittances' },
];

const REMITTANCE_STATUS = {
  pending: { label: 'UNDER REVIEW', icon: 'time', bg: '#FEF3C7', text: '#92400E', iconColor: '#D97706' },
  cleared: { label: 'CONFIRMED', icon: 'checkmark-circle', bg: '#DCFCE7', text: '#065F46', iconColor: '#059669' },
  rejected: { label: 'REJECTED', icon: 'close-circle', bg: '#FEE2E2', text: '#991B1B', iconColor: '#DC2626' },
};

const COMPLETED_FILTERS = [
  { key: 'all', label: 'All Completed' },
  { key: 'cod', label: 'Cash (COD)' },
  { key: 'online', label: 'Online Paid' },
];

export default function TripsScreen() {
  const [summary, setSummary] = useState(null);
  const [trips, setTrips] = useState([]);
  const [shortfalls, setShortfalls] = useState({}); // { [orderId]: order_cash_shortfalls row }
  const [remittances, setRemittances] = useState([]);
  // Balance lines (portal 0160): commission owed, credits, settlements.
  const [creditLines, setCreditLines] = useState([]);
  // NodeLink's account from the portal (0162); null = not ready, no transfers.
  const [remitAccount, setRemitAccount] = useState(null);
  const [remitAccountOffline, setRemitAccountOffline] = useState(false);
  const [showAllCredit, setShowAllCredit] = useState(false);
  // True when the list is the last cached copy, not a fresh server read.
  const [remittancesStale, setRemittancesStale] = useState(false);
  const [declinedTrips, setDeclinedTrips] = useState([]);
  const [ignoredTrips, setIgnoredTrips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState('');

  // Primary Tab: 'completed' | 'declined' | 'remittances'
  // `tab` lets the discipline card's "Remit now" open straight on Remittances.
  const params = useLocalSearchParams();
  const [mainTab, setMainTab] = useState(
    MAIN_TABS.some((t) => t.key === params?.tab) ? params.tab : 'completed'
  );
  // Sub-filter for completed trips: 'all' | 'cod' | 'online'
  const [completedFilter, setCompletedFilter] = useState('all');
  // Long lists are drawn a page at a time: a busy rider's history runs to
  // thousands of rows, and drawing them all at once is slow and memory-heavy
  // on low-end phones. Totals still come from the full history.
  const [shown, setShown] = useState(LIST_PAGE_INIT);
  const showMore = (key) => setShown((s) => ({ ...s, [key]: s[key] + LIST_PAGE }));
  useEffect(() => setShown((s) => ({ ...s, completed: LIST_PAGE })), [completedFilter]);

  const [confirmingMap, setConfirmingMap] = useState({});

  // Remittance Proof Modal state
  const [remitModalVisible, setRemitModalVisible] = useState(false);
  const [remitAmount, setRemitAmount] = useState('');
  const [receiptFile, setReceiptFile] = useState(null);
  const [remitNote, setRemitNote] = useState('');
  const [submittingRemit, setSubmittingRemit] = useState(false);
  const [remitError, setRemitError] = useState('');
  const [copySuccess, setCopySuccess] = useState(false);

  // Report delay modal state
  const [delayModalOrder, setDelayModalOrder] = useState(null);
  const [reportOrderId, setReportOrderId] = useState(null);
  const [delayNote, setDelayNote] = useState('');
  const [delaySubmitting, setDelaySubmitting] = useState(false);
  const [delayError, setDelayError] = useState('');

  const loadData = useCallback(async () => {
    setFetchError('');
    try {
      const [sumData, tripsData, remData, declinedData, serverHistory, credit, remitAcc] = await Promise.all([
        fetchRiderEarningsSummary().catch(() => null),
        fetchTripHistory().catch(() => []),
        fetchRemittances().catch(() => ({ rows: [], stale: true })),
        getDeclinedAndCancelledTrips().catch(() => []),
        fetchRiderOrderHistory().catch(() => []),
        fetchCreditHistory().catch(() => []),
        fetchRemittanceAccount().catch(() => ({ account: null, offline: true })),
      ]);
      if (sumData) setSummary(sumData);
      setCreditLines(credit);
      setRemitAccount(remitAcc.account);
      setRemitAccountOffline(remitAcc.offline);
      setRemittances(remData.rows);
      setRemittancesStale(remData.stale);

      const sCompleted = (serverHistory || []).filter((x) => x.outcome === 'completed');
      // A customer's own pick the rider declined / let expire lands in the
      // same tabs, tagged as penalty-free (portal, 2026-09-26).
      const markPick = (x) =>
        isCustomerPickOutcome(x.outcome)
          ? { ...x, customer_pick: true, reason: CUSTOMER_PICK_NO_PENALTY }
          : x;
      const sDeclined = (serverHistory || [])
        .filter((x) => x.outcome === 'declined' || x.outcome === 'declined_customer_pick')
        .map(markPick);
      const sIgnored = (serverHistory || [])
        .filter((x) => x.outcome === 'ignored' || x.outcome === 'ignored_customer_pick')
        .map(markPick);

      // Intelligently merge completed trips:
      // tripsData contains rich financial data (payment_method, rider_earning_kobo, commission_kobo from rider_earnings_history)
      // sCompleted contains dispatch records (dropoff_label, dropoff_zone, delivery_option, occurred_at from rider_order_history)
      const completedMap = new Map();

      // 1. Seed from tripsData
      (tripsData || []).forEach((t) => {
        if (!t?.order_id) return;
        const isCash =
          t.payment_method === 'cash' ||
          t.payment_mode === 'cod' ||
          t.payment_mode === 'cash' ||
          t.payment_mode === 'pod';
        const split = calculateOrderSplit(t.price_kobo || 0);

        completedMap.set(t.order_id, {
          ...t,
          order_status: 'delivered',
          status: 'delivered',
          outcome: 'completed',
          payment_method: isCash ? 'cash' : 'online',
          payment_mode: isCash ? 'cod' : 'prepay',
          rider_earning_kobo: t.rider_earning_kobo != null ? t.rider_earning_kobo : split.riderEarningKobo,
          commission_kobo: t.commission_kobo != null ? t.commission_kobo : split.commissionKobo,
          platform_fee_kobo: t.platform_fee_kobo != null ? t.platform_fee_kobo : split.platformFeeKobo,
        });
      });

      // 2. Merge / enrich with sCompleted
      sCompleted.forEach((sc) => {
        if (!sc?.order_id) return;
        const existing = completedMap.get(sc.order_id) || {};
        const priceKobo = Number(sc.price_kobo || existing.price_kobo) || 0;
        const split = calculateOrderSplit(priceKobo);
        const isCash =
          existing.payment_method === 'cash' ||
          existing.payment_mode === 'cod' ||
          sc.payment_method === 'cash' ||
          sc.payment_mode === 'cod';

        completedMap.set(sc.order_id, {
          ...existing,
          ...sc,
          order_id: sc.order_id,
          reference_id: existing.reference_id || sc.reference || existing.reference || formatOrderRef(sc.order_id),
          dropoff_label: sc.dropoff_label || existing.dropoff_label || 'Delivery Destination',
          dropoff_zone: sc.dropoff_zone || existing.dropoff_zone || null,
          delivery_option: sc.delivery_option || existing.delivery_option || 'INSTANT',
          order_status: 'delivered',
          status: 'delivered',
          outcome: 'completed',
          price_kobo: priceKobo,
          rider_earning_kobo: existing.rider_earning_kobo != null ? existing.rider_earning_kobo : split.riderEarningKobo,
          commission_kobo: existing.commission_kobo != null ? existing.commission_kobo : split.commissionKobo,
          platform_fee_kobo: existing.platform_fee_kobo != null ? existing.platform_fee_kobo : split.platformFeeKobo,
          payment_method: isCash ? 'cash' : 'online',
          payment_mode: isCash ? 'cod' : 'prepay',
          payment_status: existing.payment_status || 'paid',
          delivered_at: existing.delivered_at || sc.occurred_at || new Date().toISOString(),
          created_at: existing.created_at || sc.occurred_at || new Date().toISOString(),
        });
      });

      const mergedCompleted = Array.from(completedMap.values()).sort((a, b) => {
        const dateA = new Date(a.delivered_at || a.created_at || 0).getTime();
        const dateB = new Date(b.delivered_at || b.created_at || 0).getTime();
        return dateB - dateA;
      });

      setTrips(mergedCompleted);

      // Returned orders (portal 0094): the package went back to the sender.
      // Listed with the declined/cancelled jobs; a cash-settled return also
      // shows under Completed through rider_earnings_history.
      const sReturned = (serverHistory || [])
        .filter((x) => x.outcome === 'returned')
        .map((x) => ({ ...x, id: `returned_${x.order_id}`, type: 'returned', ref: x.reference, created_at: x.occurred_at }));

      // Merge local declined + server declined
      const mergedDeclined = [...sReturned, ...sDeclined];
      declinedData.forEach((ld) => {
        if (!mergedDeclined.some((sd) => sd.order_id === ld.order_id)) {
          mergedDeclined.push(ld);
        }
      });
      setDeclinedTrips(mergedDeclined);
      setIgnoredTrips(sIgnored);
    } catch (err) {
      setFetchError(err?.message || 'Could not load earnings records');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData();
  }, [loadData]);

  // Copy Bank Details
  const handleCopyAccount = () => {
    if (!remitAccount) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(remitAccount.accountNumber);
      } else {
        const { Clipboard } = require('react-native');
        if (Clipboard?.setString) {
          Clipboard.setString(remitAccount.accountNumber);
        }
      }
    } catch (_) {}
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 2500);
  };

  // Pick Receipt Document
  const handlePickReceipt = async () => {
    Haptics.selectionAsync().catch(() => {});
    setRemitError('');
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['image/*', 'application/pdf'],
        copyToCacheDirectory: true,
      });
      if (!res.canceled && res.assets && res.assets.length > 0) {
        const file = res.assets[0];
        setReceiptFile({
          uri: file.uri,
          name: file.name || 'receipt.jpg',
          mimeType: file.mimeType || 'image/jpeg',
          size: file.size,
        });
      }
    } catch (err) {
      setRemitError('Could not select receipt file. Please try again.');
    }
  };

  // Submit Remittance Proof
  const handleSubmitRemittance = async () => {
    if (!remitAccount) {
      setRemitError(REMIT_ACCOUNT_NOT_READY);
      return;
    }
    const amountVal = parseFloat(remitAmount);
    if (!amountVal || amountVal <= 0) {
      setRemitError('Please enter a valid amount to remit.');
      return;
    }
    if (!receiptFile) {
      setRemitError('Please attach a screenshot of your bank transfer.');
      return;
    }

    setSubmittingRemit(true);
    setRemitError('');
    try {
      const newRemittance = await submitRemittanceProof({
        amountNaira: amountVal,
        receiptUri: receiptFile.uri,
        receiptName: receiptFile.name,
        receiptMime: receiptFile.mimeType,
        notes: remitNote.trim(),
      });
      setRemittances((prev) => [newRemittance, ...prev]);
      setRemitModalVisible(false);
      setReceiptFile(null);
      setRemitAmount('');
      setRemitNote('');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Alert.alert(
        'Remittance Submitted',
        'Your transfer receipt has been uploaded and is under review. Your debt balance will update once verified by finance.'
      );
      loadData();
    } catch (err) {
      setRemitError(err?.message || 'Could not submit remittance. Please check your connection.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    } finally {
      setSubmittingRemit(false);
    }
  };

  // Confirm Payout Received (for Online / Prepaid Orders)
  const handleConfirmPayment = async (trip) => {
    const orderId = trip.order_id;
    if (!orderId || confirmingMap[orderId]) return;

    setConfirmingMap((prev) => ({ ...prev, [orderId]: true }));
    try {
      await confirmOrderPayment(orderId);
      // Auto-resolve any open payment dispute or delay tickets for this order
      resolveTicketsForOrder(
        orderId,
        ['payment_delay'],
        'Payout confirmed received by rider in Earnings console.'
      ).catch(() => {});

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setTrips((prev) =>
        prev.map((t) =>
          t.order_id === orderId
            ? { ...t, confirmed_by_rider_at: new Date().toISOString(), payment_status: 'paid' }
            : t
        )
      );
    } catch (err) {
      Alert.alert('Confirmation Error', err?.message || 'Could not confirm payout receipt.');
    } finally {
      setConfirmingMap((prev) => ({ ...prev, [orderId]: false }));
    }
  };

  // Open Delay Report Modal or Resume Existing Ticket
  const handleOpenDelayModal = async (trip) => {
    if (!trip?.order_id) return;
    try {
      // Check if an active ticket already exists for this order to prevent duplicates
      const existingTicket = await findActiveTicketForOrder(trip.order_id);
      if (existingTicket?.id) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        router.push({
          pathname: '/ticket-detail',
          params: { ticketId: existingTicket.id },
        });
        return;
      }
    } catch (_) {}

    setDelayModalOrder(trip);
    setDelayNote('');
    setDelayError('');
  };

  const handleCloseDelayModal = () => {
    setDelayModalOrder(null);
    setDelayNote('');
    setDelayError('');
  };

  // Submit Delay Report
  const handleSubmitDelay = async () => {
    if (!delayModalOrder?.order_id) return;
    setDelaySubmitting(true);
    setDelayError('');
    try {
      const res = await reportPaymentDelay(delayModalOrder.order_id, delayNote.trim());
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      const createdTicketId = res?.ticket_id || res?.id;
      handleCloseDelayModal();

      if (createdTicketId) {
        router.push({
          pathname: '/ticket-detail',
          params: { ticketId: createdTicketId },
        });
      } else {
        Alert.alert(
          'Dispute Logged',
          'NodeLink Finance support has been alerted to review the payout for this delivery.'
        );
      }
    } catch (err) {
      setDelayError(err?.message || 'Could not report payment issue.');
    } finally {
      setDelaySubmitting(false);
    }
  };


  // Filtered Completed Trips
  const completedTrips = useMemo(() => {
    return trips.filter(
      (t) => t.order_status === 'delivered' || t.status === 'delivered' || t.outcome === 'completed'
    );
  }, [trips]);

  // Where the rider's cash shortfall reports stand, for recent cash deliveries.
  useEffect(() => {
    const ids = completedTrips
      .filter(
        (t) =>
          isCashOrder(t) &&
          Date.now() - new Date(t.delivered_at || t.created_at || 0).getTime() < SHORTFALL_LOOKBACK_MS
      )
      .map((t) => t.order_id);
    if (ids.length === 0) return undefined;
    let cancelled = false;
    fetchCashShortfalls(ids).then((byOrder) => {
      if (!cancelled) setShortfalls(byOrder);
    });
    return () => {
      cancelled = true;
    };
  }, [completedTrips]);

  const filteredCompletedTrips = useMemo(() => {
    if (completedFilter === 'cod') {
      return completedTrips.filter(
        (t) =>
          t.payment_method === 'cash' ||
          t.payment_mode === 'cod' ||
          t.payment_mode === 'cash' ||
          t.payment_mode === 'pod'
      );
    }
    if (completedFilter === 'online') {
      return completedTrips.filter(
        (t) =>
          t.payment_method !== 'cash' &&
          t.payment_mode !== 'cod' &&
          t.payment_mode !== 'cash' &&
          t.payment_mode !== 'pod'
      );
    }
    return completedTrips;
  }, [completedTrips, completedFilter]);

  // Derived financial stats
  // 1. Pending Balance (Online orders completed where payout has NOT yet been confirmed received by rider)
  const pendingPayoutKobo = useMemo(() => {
    return completedTrips
      .filter((t) => {
        const isCash =
          t.payment_method === 'cash' ||
          t.payment_mode === 'cod' ||
          t.payment_mode === 'cash' ||
          t.payment_mode === 'pod';
        const isOnline = !isCash;
        const isConfirmed = Boolean(t.confirmed_by_rider_at);
        return isOnline && !isConfirmed;
      })
      .reduce((sum, t) => {
        const split = calculateOrderSplit(t.price_kobo || 0);
        return sum + (t.rider_earning_kobo || split.riderEarningKobo || 0);
      }, 0);
  }, [completedTrips]);

  // 2. Confirmed / Cleared Earnings Balance:
  // - All COD earnings (collected in cash directly by the rider at dropoff)
  // - Online earnings where rider confirmed receipt (admin paid rider and rider confirmed received)
  const confirmedEarningsKobo = useMemo(() => {
    const fromTrips = completedTrips
      .filter((t) => {
        const isCash =
          t.payment_method === 'cash' ||
          t.payment_mode === 'cod' ||
          t.payment_mode === 'cash' ||
          t.payment_mode === 'pod';
        const isConfirmed = Boolean(t.confirmed_by_rider_at);
        return isCash || isConfirmed;
      })
      .reduce((sum, t) => {
        const split = calculateOrderSplit(t.price_kobo || 0);
        return sum + (t.rider_earning_kobo || split.riderEarningKobo || 0);
      }, 0);

    if (completedTrips.length > 0) return fromTrips;
    const weekKobo = summary ? summary.week_earned_kobo : 0;
    return Math.max(0, weekKobo - pendingPayoutKobo);
  }, [completedTrips, summary, pendingPayoutKobo]);

  const pendingPayoutFormatted = formatNaira(pendingPayoutKobo);
  const confirmedEarningsFormatted = formatNaira(confirmedEarningsKobo);
  const weekEarnedFormatted = formatNaira(confirmedEarningsKobo);
  const lifetimeEarnedFormatted = summary ? formatNaira(summary.lifetime_earned_kobo) : formatNaira(0);
  const cashDebtKobo = summary ? summary.cash_debt_kobo : 0;
  const cashDebtFormatted = formatNaira(cashDebtKobo);
  // A debt below zero is money NodeLink owes the rider (an accepted cash
  // shortfall report). It is used up by the commission on their next cash trips.
  const cashCreditKobo = Math.max(0, -cashDebtKobo);
  const welcomeExpiry = activeWelcomeCreditExpiry(creditLines);
  const cashCreditFormatted = formatNaira(cashCreditKobo);
  const isCashSuspended = Boolean(summary?.cash_suspended_at);
  // The limit is a portal setting, sent with the summary.
  const cashDebtLimitKobo = debtLimitKobo(summary?.cash_debt_limit_kobo);
  const cashDebtLimitFormatted = formatNaira(cashDebtLimitKobo);
  const debtRoomFormatted = formatNaira(Math.max(0, cashDebtLimitKobo - cashDebtKobo));
  const isDebtWarning = !isCashSuspended && cashDebtKobo >= debtWarningKobo(cashDebtLimitKobo);
  const debtProgress = Math.min(1, Math.max(0, cashDebtKobo / cashDebtLimitKobo));

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardAvoider style={styles.keyboardAvoider}>
      {/* HEADER */}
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
          <Text style={styles.screenTitle}>Earnings & Remittance</Text>
          <Text style={styles.screenSubtitle}>Your earnings, payouts & commission remittances</Text>
        </View>
      </View>

      {/* PRIMARY SEGMENT TABS: COMPLETED | DECLINED | IGNORED | REMITTANCES */}
      <View style={styles.tabScrollContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.primaryTabContent}
        >
          {MAIN_TABS.map((tab) => {
            const active = mainTab === tab.key;
            const count =
              tab.key === 'completed'
                ? completedTrips.length
                : tab.key === 'declined'
                ? declinedTrips.length
                : tab.key === 'ignored'
                ? ignoredTrips.length
                : remittances.length;

            return (
              <Pressable
                key={tab.key}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setMainTab(tab.key);
                }}
                style={[styles.primaryTabBtn, active && styles.primaryTabBtnActive]}
                accessibilityRole="button"
                accessibilityLabel={`${tab.label} tab`}
              >
                <Text style={[styles.primaryTabText, active && styles.primaryTabTextActive]}>
                  {tab.label}
                </Text>
                {count > 0 ? (
                  <View style={[styles.primaryTabBadge, active && styles.primaryTabBadgeActive]}>
                    <Text style={[styles.primaryTabBadgeText, active && styles.primaryTabBadgeTextActive]}>
                      {count}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* MAIN SCROLL CONTAINER */}
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.green} />
        }
      >
        {fetchError ? (
          <View style={styles.errorCard}>
            <Ionicons name="alert-circle-outline" size={20} color={colors.danger} />
            <Text style={styles.errorText}>{fetchError}</Text>
            <Button onPress={loadData} size="sm" variant="ghost">Retry</Button>
          </View>
        ) : null}

        {loading ? (
          <View style={{ gap: 12 }}>
            <JobCardSkeleton />
            <JobCardSkeleton />
          </View>
        ) : mainTab === 'completed' ? (
          /* ============================================================ */
          /* TAB 1: COMPLETED TRIPS & EARNINGS (BOLT STANDARD)           */
          /* ============================================================ */
          <>
            {/* 1. THIS WEEK'S EARNINGS HERO CARD (BOLT STYLE) */}
            <View style={styles.earningsHeroCard}>
              <View style={styles.heroEarningsHeader}>
                <Text style={styles.heroEarningsLabel}>CLEARED EARNINGS</Text>
                <View style={styles.heroRunsBadge}>
                  <Ionicons name="bicycle" size={13} color="#059669" />
                  <Text style={styles.heroRunsBadgeText}>{completedTrips.length} runs completed</Text>
                </View>
              </View>
              <Text style={styles.heroEarningsAmount}>{confirmedEarningsFormatted}</Text>
              <Text style={styles.heroEarningsHint}>
                Cash collected + Received & confirmed payouts
              </Text>

              <View style={styles.heroCardDivider} />

              <View style={styles.heroGrid}>
                <View style={styles.heroGridCard}>
                  <View style={styles.heroMetricHeader}>
                    <Ionicons name="time-outline" size={14} color={pendingPayoutKobo > 0 ? '#D97706' : '#64748B'} />
                    <Text style={styles.heroSubLabel}>Pending Payout</Text>
                  </View>
                  <Text style={[styles.heroSubValue, pendingPayoutKobo > 0 ? { color: '#D97706' } : { color: '#64748B' }]}>
                    {pendingPayoutFormatted}
                  </Text>
                </View>

                <View style={styles.heroGridCard}>
                  <View style={styles.heroMetricHeader}>
                    <Ionicons name="cash-outline" size={14} color={cashDebtKobo > 0 ? '#DC2626' : '#64748B'} />
                    <Text style={styles.heroSubLabel}>{cashCreditKobo > 0 ? 'Cash Credit' : 'COD Cash Debt'}</Text>
                  </View>
                  <Text style={[styles.heroSubValue, cashDebtKobo > 0 ? { color: '#DC2626' } : { color: '#059669' }]}>
                    {cashCreditKobo > 0 ? cashCreditFormatted : cashDebtFormatted}
                  </Text>
                </View>

                <View style={[styles.heroGridCard, styles.heroGridCardFull]}>
                  <View style={styles.heroMetricHeader}>
                    <Ionicons name="wallet-outline" size={14} color="#059669" />
                    <Text style={styles.heroSubLabel}>Lifetime Total Earned</Text>
                  </View>
                  <Text style={[styles.heroSubValue, { color: '#059669', fontSize: 18 }]}>
                    {lifetimeEarnedFormatted}
                  </Text>
                </View>
              </View>
            </View>

            {/* PENDING PAYOUT ALERT BANNER */}
            {pendingPayoutKobo > 0 ? (
              <View style={styles.pendingPayoutBanner}>
                <View style={styles.pendingPayoutIconBox}>
                  <Ionicons name="time-outline" size={20} color="#D97706" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pendingPayoutTitle}>
                    {pendingPayoutFormatted} Pending Confirmation
                  </Text>
                  <Text style={styles.pendingPayoutDesc}>
                    Online deliveries awaiting payout. Once admin transfers the money to you, tap "Confirm Received" below to add it to your Cleared Earnings.
                  </Text>
                </View>
              </View>
            ) : null}

            {/* 2. CASH DEBT STATUS / SUSPENSION BANNER */}
            {isCashSuspended ? (
              <View style={styles.cashSuspendedCard}>
                <View style={styles.cashSuspendedHeader}>
                  <Ionicons name="alert-circle" size={24} color="#DC2626" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cashSuspendedTitle}>Cash Trips Paused (Limit Reached)</Text>
                    <Text style={styles.cashSuspendedBody}>
                      You have reached the {cashDebtLimitFormatted} cash debt limit ({cashDebtFormatted} owed). Remit payment in full to resume cash orders.
                    </Text>
                  </View>
                </View>
                <View style={styles.cashSuspendedNotice}>
                  <Ionicons name="checkmark-circle" size={15} color="#0284C7" />
                  <Text style={styles.cashSuspendedNoticeText}>
                    You can still accept Online / Card paid orders!
                  </Text>
                </View>
                <Button
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                    setRemitAmount(String(cashDebtKobo / 100));
                    setRemitModalVisible(true);
                  }}
                  variant="primary"
                  size="md"
                  block
                  style={styles.remitQuickBtn}
                  icon={<Ionicons name="paper-plane-outline" size={17} color="#FFF" />}
                >
                  Clear Cash Debt ({cashDebtFormatted})
                </Button>
              </View>
            ) : isDebtWarning ? (
              <View style={styles.debtWarningCard}>
                <View style={styles.debtWarningHeader}>
                  <Ionicons name="warning" size={20} color="#D97706" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.debtWarningTitle}>Approaching {cashDebtLimitFormatted} Cash Limit</Text>
                    <Text style={styles.debtWarningBody}>
                      Current cash debt is {cashDebtFormatted} ({debtRoomFormatted} remaining until cash trips pause).
                    </Text>
                  </View>
                </View>
                <View style={styles.debtProgressBarBg}>
                  <View style={[styles.debtProgressBarFill, { width: `${Math.round(debtProgress * 100)}%` }]} />
                </View>
                <Pressable
                  onPress={() => {
                    setRemitAmount(String(cashDebtKobo / 100));
                    setRemitModalVisible(true);
                  }}
                  style={styles.remitWarningLink}
                >
                  <Text style={styles.remitWarningLinkText}>Remit commission now →</Text>
                </Pressable>
              </View>
            ) : cashDebtKobo > 0 ? (
              <View style={styles.debtCleanCard}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View>
                    <Text style={styles.debtCleanLabel}>Cash Commission Due</Text>
                    <Text style={styles.debtCleanAmount}>{cashDebtFormatted}</Text>
                  </View>
                  <Button
                    onPress={() => {
                      setRemitAmount(String(cashDebtKobo / 100));
                      setRemitModalVisible(true);
                    }}
                    variant="outline"
                    size="sm"
                  >
                    Remit
                  </Button>
                </View>
              </View>
            ) : null}

            <SupportLines title="Something wrong with your earnings? Call NodeLink support" />

            {/* 3. SUB-FILTER CHIPS FOR COMPLETED TRIPS */}
            <View style={styles.subFilterRow}>
              {COMPLETED_FILTERS.map((f) => {
                const active = completedFilter === f.key;
                return (
                  <Pressable
                    key={f.key}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setCompletedFilter(f.key);
                    }}
                    style={[styles.subFilterBtn, active && styles.subFilterBtnActive]}
                  >
                    <Text style={[styles.subFilterText, active && styles.subFilterTextActive]}>
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* 4. COMPLETED DELIVERIES LIST */}
            {filteredCompletedTrips.length === 0 ? (
              <EmptyState
                icon="receipt-outline"
                iconColor={colors.muted}
                title="No completed deliveries"
                body="Deliveries you complete will appear here with exact kobo splits."
              />
            ) : (
              <>
              {filteredCompletedTrips.slice(0, shown.completed).map((trip) => {
                const isCash =
                  trip.payment_method === 'cash' ||
                  trip.payment_mode === 'cod' ||
                  trip.payment_mode === 'cash' ||
                  trip.payment_mode === 'pod';
                const isOnline = !isCash;
                const isPaid = trip.payment_status === 'paid';
                const isConfirmed = Boolean(trip.confirmed_by_rider_at);
                const isConfirming = Boolean(confirmingMap[trip.order_id]);
                const split = calculateOrderSplit(trip.price_kobo);
                const riderEarn = trip.rider_earning_kobo || split.riderEarningKobo;
                const commissionVal = trip.commission_kobo || split.commissionKobo;

                return (
                  <View key={trip.order_id} style={styles.tripCard}>
                    {/* Header: Destination & Ref */}
                    <View style={styles.tripCardHeader}>
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <View style={styles.destHeaderRow}>
                          <Ionicons name="flag" size={15} color={colors.orange} />
                          <Text style={styles.tripCardTitle} numberOfLines={1}>
                            {trip.dropoff_label || 'Delivery Destination'}
                          </Text>
                        </View>
                        <Text style={styles.tripCardDate}>
                          #{trip.reference_id || trip.order_id?.slice(0, 8)} · {formatTripDate(trip.delivered_at || trip.created_at)} · {formatTripTime(trip.delivered_at || trip.created_at)}
                        </Text>
                      </View>
                      <View style={[styles.statusTag, styles.statusTagGreen]}>
                        <Text style={[styles.statusTagText, { color: '#065F46' }]}>
                          DELIVERED
                        </Text>
                      </View>
                    </View>

                    {/* Streamlined Earning Card: Prominent Net Earning + Stacked Clean Formula */}
                    <View style={styles.earningHeroBox}>
                      <View style={styles.earningHeroTop}>
                        <Text style={styles.earningHeroSub}>YOUR NET EARNING</Text>
                        <Text style={styles.earningHeroVal}>+{formatNaira(riderEarn)}</Text>
                      </View>
                      <View style={styles.earningHeroDivider} />
                      <View style={styles.earningHeroBottom}>
                        <Text style={styles.earningHeroBreakdownText}>
                          Order Total: <Text style={styles.earningHeroBreakdownBold}>{formatNaira(trip.price_kobo)}</Text>
                          {'   '}•{'   '}
                          Fee (20%): <Text style={styles.earningHeroBreakdownBold}>-{formatNaira(commissionVal)}</Text>
                        </Text>
                      </View>
                    </View>

                    {/* Footer / Settlement Action */}
                    <View style={styles.tripCardFooter}>
                      <View
                        style={[
                          styles.paymentBadge,
                          isCash ? styles.codBadge : isConfirmed ? styles.confirmedBadge : styles.pendingBadge,
                        ]}
                      >
                        <Ionicons
                          name={isCash ? 'cash-outline' : isConfirmed ? 'checkmark-circle' : 'time-outline'}
                          size={14}
                          color={isCash ? '#B45309' : isConfirmed ? '#059669' : '#D97706'}
                        />
                        <Text
                          style={[
                            styles.paymentBadgeText,
                            isCash
                              ? { color: '#B45309' }
                              : isConfirmed
                              ? { color: '#059669' }
                              : { color: '#D97706' },
                          ]}
                        >
                          {isCash
                            ? 'COD (Cash Collected)'
                            : isConfirmed
                            ? 'Online Paid • Payout Cleared'
                            : 'Online Paid • Pending Confirmation'}
                        </Text>
                      </View>

                      {isOnline && !isConfirmed ? (
                        <View style={styles.pendingActionBox}>
                          <View style={styles.onlineActionRow}>
                            <Pressable
                              onPress={() => handleOpenDelayModal(trip)}
                              hitSlop={8}
                              style={styles.disputeBtn}
                              accessibilityRole="button"
                              accessibilityLabel="Report payment issue"
                            >
                              <Ionicons name="chatbubble-ellipses-outline" size={14} color="#EF4444" />
                              <Text style={styles.disputeBtnText}>Report Issue</Text>
                            </Pressable>

                            <Pressable
                              onPress={() => handleConfirmPayment(trip)}
                              disabled={isConfirming}
                              style={[styles.confirmPayoutBtn, isConfirming && styles.btnDisabled]}
                              accessibilityRole="button"
                              accessibilityLabel="Confirm payout received"
                            >
                              <Ionicons name="checkmark-done" size={15} color="#FFFFFF" />
                              <Text style={styles.confirmPayoutBtnText}>
                                {isConfirming ? 'Confirming...' : 'Confirm Received'}
                              </Text>
                            </Pressable>
                          </View>
                        </View>
                      ) : isOnline && isConfirmed ? (
                        <View style={styles.confirmedPill}>
                          <Ionicons name="checkmark-circle" size={14} color="#059669" />
                          <Text style={styles.confirmedPillText}>Payout Cleared</Text>
                        </View>
                      ) : null}
                    </View>

                    {/* Paid short on a cash delivery: report it (24h), then its status */}
                    {isCash ? (
                      <CashShortfallCard
                        trip={trip}
                        report={shortfalls[trip.order_id]}
                        // Reporting lowers the cash debt at once, so reload the lot.
                        onReported={loadData}
                      />
                    ) : null}

                    {/* Report the customer to NodeLink support (portal 0118) */}
                    <Pressable
                      onPress={() => setReportOrderId(trip.order_id)}
                      style={styles.reportCustomerLink}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel="Report customer"
                    >
                      <Ionicons name="flag-outline" size={12} color={colors.muted} />
                      <Text style={styles.reportCustomerText}>Report customer</Text>
                    </Pressable>
                  </View>
                );
              })}
              <ShowMoreButton total={filteredCompletedTrips.length} shown={shown.completed} onPress={() => showMore('completed')} />
              </>
            )}
          </>
        ) : mainTab === 'declined' ? (
          /* ============================================================ */
          /* TAB 2: DECLINED & CANCELLED TRIPS                           */
          /* ============================================================ */
          <>
            {/* Notice Card */}
            <View style={styles.declinedNoticeCard}>
              <View style={styles.declinedNoticeIcon}>
                <Ionicons name="information-circle" size={22} color="#64748B" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.declinedNoticeTitle}>Declined & Cancelled Orders</Text>
                <Text style={styles.declinedNoticeBody}>
                  Orders you declined or cancelled prior to starting trip. These carry ₦0.00 earning and do not affect your payout balance. Orders returned to the sender are listed here too.
                </Text>
              </View>
            </View>

            {/* Declined List */}
            {declinedTrips.length === 0 ? (
              <EmptyState
                icon="checkmark-done-circle-outline"
                iconColor="#10B981"
                title="No declined or cancelled orders"
                body="You haven't declined offers or cancelled any accepted jobs."
              />
            ) : (
              <>
              {declinedTrips.slice(0, shown.declined).map((dt, idx) => (
                <View key={dt.id || idx} style={styles.declinedCard}>
                  <View style={styles.declinedHeaderRow}>
                    <View style={styles.declinedRefCol}>
                      <Text style={styles.declinedRefText}>{dt.ref || formatOrderRef(dt.order_id)}</Text>
                      <Text style={styles.declinedDateText}>{formatTripDate(dt.created_at)}</Text>
                    </View>
                    {dt.customer_pick || dt.reason === CUSTOMER_PICK_NO_PENALTY ? (
                      <View style={[styles.declinedTag, styles.tagCustomerPick]}>
                        <Text style={[styles.declinedTagText, styles.tagTextCustomerPick]}>
                          CUSTOMER'S PICK · NO PENALTY
                        </Text>
                      </View>
                    ) : (
                      <View
                        style={[
                          styles.declinedTag,
                          dt.type === 'cancelled' || dt.type === 'returned' ? styles.tagCancelled : styles.tagDeclined,
                        ]}
                      >
                        <Text
                          style={[
                            styles.declinedTagText,
                            dt.type === 'cancelled' || dt.type === 'returned'
                              ? styles.tagTextCancelled
                              : styles.tagTextDeclined,
                          ]}
                        >
                          {dt.type === 'returned' ? 'RETURNED' : dt.type === 'cancelled' ? 'CANCELLED' : 'DECLINED'}
                        </Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.declinedBody}>
                    <View style={styles.declinedRouteRow}>
                      <Ionicons name="business" size={13} color="#64748B" />
                      <Text style={styles.declinedAddressText} numberOfLines={1}>
                        {dt.type === 'returned'
                          ? `Returned from ${dt.dropoff_label || 'the drop-off'}`
                          : dt.pickup_label || 'Service Node'}
                      </Text>
                    </View>
                    {/* Claim for a return the sender rejected — recent returns only (48h window) */}
                    {dt.type === 'returned' && isRecentReturn(dt.created_at) ? (
                      <ReturnClaimCard orderId={dt.order_id} />
                    ) : null}
                    {dt.reason ? (
                      <View style={styles.declinedReasonRow}>
                        <Text style={styles.declinedReasonLabel}>Reason:</Text>
                        <Text style={styles.declinedReasonText}>{dt.reason}</Text>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.declinedFooter}>
                    <Text style={styles.declinedNoPayout}>
                      {dt.type === 'returned' ? 'Returned to sender' : '₦0.00 · No payout'}
                    </Text>
                  </View>
                </View>
              ))}
              <ShowMoreButton total={declinedTrips.length} shown={shown.declined} onPress={() => showMore('declined')} />
              </>
            )}
          </>
        ) : mainTab === 'ignored' ? (
          /* ============================================================ */
          /* TAB 3: IGNORED / EXPIRED OFFERS                             */
          /* ============================================================ */
          <>
            <View style={styles.declinedNoticeCard}>
              <View style={styles.declinedNoticeIcon}>
                <Ionicons name="timer-outline" size={22} color="#D97706" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.declinedNoticeTitle}>Unanswered / Ignored Offers</Text>
                <Text style={styles.declinedNoticeBody}>
                  Orders that timed out without an answer and were reassigned to another available rider.
                </Text>
              </View>
            </View>

            {ignoredTrips.length === 0 ? (
              <EmptyState
                icon="checkmark-done-circle-outline"
                iconColor="#10B981"
                title="No ignored offers"
                body="You respond promptly to delivery offers. Great job!"
              />
            ) : (
              <>
              {ignoredTrips.slice(0, shown.ignored).map((it, idx) => (
                <View key={it.order_id || idx} style={styles.declinedCard}>
                  <View style={styles.declinedHeaderRow}>
                    <View style={styles.declinedRefCol}>
                      <Text style={styles.declinedRefText}>{it.reference || formatOrderRef(it.order_id)}</Text>
                      <Text style={styles.declinedDateText}>{formatTripDate(it.occurred_at)}</Text>
                    </View>
                    {it.customer_pick ? (
                      <View style={[styles.declinedTag, styles.tagCustomerPick]}>
                        <Text style={[styles.declinedTagText, styles.tagTextCustomerPick]}>
                          CUSTOMER'S PICK · NO PENALTY
                        </Text>
                      </View>
                    ) : (
                      <View style={[styles.declinedTag, { backgroundColor: '#FEF3C7' }]}>
                        <Text style={[styles.declinedTagText, { color: '#B45309' }]}>IGNORED / TIMEOUT</Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.declinedBody}>
                    <View style={styles.declinedRouteRow}>
                      <Ionicons name="flag-outline" size={13} color="#64748B" />
                      <Text style={styles.declinedAddressText} numberOfLines={1}>
                        {it.dropoff_label || 'Delivery Destination'}
                      </Text>
                    </View>
                    {it.dropoff_zone ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
                        <Ionicons name="location-sharp" size={11} color="#C2410C" />
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#C2410C' }}>
                          Zone: {it.dropoff_zone}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.declinedFooter}>
                    <Text style={styles.declinedNoPayout}>
                      {it.customer_pick ? 'Offer went back to the customer' : 'Offer reassigned to pool'}
                    </Text>
                  </View>
                </View>
              ))}
              <ShowMoreButton total={ignoredTrips.length} shown={shown.ignored} onPress={() => showMore('ignored')} />
              </>
            )}
          </>
        ) : (
          /* ============================================================ */
          /* TAB 3: COMMISSION REMITTANCES                               */
          /* ============================================================ */
          <>
            {/* 1. COMMISSION REMITTANCE STATUS CARD */}
            <View style={[styles.remittanceCard, cashDebtKobo > 0 ? styles.remittanceCardDue : styles.remittanceCardClean]}>
              <View style={styles.remittanceHeader}>
                <View style={styles.remitIconWrap}>
                  <Ionicons
                    name={cashDebtKobo > 0 ? 'alert-circle' : 'checkmark-circle'}
                    size={22}
                    color={cashDebtKobo > 0 ? '#D97706' : '#059669'}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.remitTitle, { color: cashDebtKobo > 0 ? '#92400E' : '#065F46' }]}>
                    {cashDebtKobo > 0
                      ? 'Commission Due to NodeLink'
                      : cashCreditKobo > 0
                      ? 'NodeLink Owes You'
                      : 'Commissions Fully Cleared'}
                  </Text>
                  <Text style={styles.remitSub}>
                    {cashDebtKobo > 0
                      ? 'From cash deliveries you completed' 
                      : cashCreditKobo > 0
                      ? 'Credit from a cash shortfall. It comes off the commission on your next cash trips.'
                      : 'No outstanding commission debt. Good standing.'}
                  </Text>
                </View>
                {cashDebtKobo > 0 ? (
                  <Text style={styles.remitDueAmount}>{cashDebtFormatted}</Text>
                ) : cashCreditKobo > 0 ? (
                  <Text style={[styles.remitDueAmount, { color: '#059669' }]}>{cashCreditFormatted}</Text>
                ) : null}
              </View>

              {/* Debt warning / cap banner if applicable */}
              {isCashSuspended ? (
                <View style={styles.debtBlockedBanner}>
                  <Ionicons name="alert" size={16} color="#DC2626" />
                  <Text style={styles.debtBlockedText}>
                    Cash trips paused: Debt reached maximum {cashDebtLimitFormatted} limit. Remit payment in full to unlock cash orders.
                  </Text>
                </View>
              ) : isDebtWarning ? (
                <View style={styles.debtWarningBanner}>
                  <Ionicons name="warning" size={16} color="#D97706" />
                  <Text style={styles.debtWarningText}>
                    Approaching {cashDebtLimitFormatted} limit ({debtRoomFormatted} remaining). Please remit soon.
                  </Text>
                </View>
              ) : null}

              {/* Remit Action Button: Only shown when there is an active outstanding debt */}
              {cashDebtKobo > 0 ? (
                <Button
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                    setRemitAmount(String(cashDebtKobo / 100));
                    setRemitModalVisible(true);
                    // Re-check: an Admin may have changed or switched off the account.
                    fetchRemittanceAccount()
                      .then((res) => {
                        setRemitAccount(res.account);
                        setRemitAccountOffline(res.offline);
                      })
                      .catch(() => {});
                  }}
                  disabled={!remitAccount}
                  variant="primary"
                  size="md"
                  block
                  style={styles.remitActionBtn}
                  icon={<Ionicons name="paper-plane-outline" size={18} color="#FFF" />}
                >
                  Remit Commission ({cashDebtFormatted})
                </Button>
              ) : (
                <View style={styles.allClearBadge}>
                  <Ionicons name="checkmark-circle-outline" size={16} color="#059669" />
                  <Text style={styles.allClearText}>
                    {cashCreditKobo > 0
                      ? `${cashCreditFormatted} credit · No remittance needed`
                      : 'All commissions cleared · No remittance needed'}
                  </Text>
                </View>
              )}
              {cashCreditKobo > 0 && welcomeExpiry ? (
                <Text style={styles.welcomeExpiryText}>Welcome credit, expires {formatTripDate(welcomeExpiry)}</Text>
              ) : null}
            </View>

            {/* 2. NODELINK BANK DETAILS CARD: Only display when cash debt is outstanding */}
            {cashDebtKobo > 0 && !remitAccount ? (
              <View style={styles.remitNotReadyBox}>
                <Ionicons name="time-outline" size={18} color="#B45309" />
                <Text style={styles.remitNotReadyText}>{REMIT_ACCOUNT_NOT_READY}</Text>
              </View>
            ) : null}
            {cashDebtKobo > 0 && remitAccount ? (
              <View style={styles.bankCard}>
                <View style={styles.bankTopRow}>
                  <View style={styles.bankLogoWrap}>
                    <Ionicons name="business" size={18} color="#0284C7" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.bankHeading}>NodeLink Remittance Account</Text>
                    <Text style={styles.bankSub}>Transfer commission to clear your cash debt</Text>
                  </View>
                </View>

                <View style={styles.bankInfoGrid}>
                  <View style={styles.bankInfoRow}>
                    <Text style={styles.bankInfoKey}>Bank</Text>
                    <Text style={styles.bankInfoVal}>{remitAccount.bankName}</Text>
                  </View>
                  <View style={styles.bankInfoRow}>
                    <Text style={styles.bankInfoKey}>Account Name</Text>
                    <Text style={styles.bankInfoVal}>{remitAccount.accountName}</Text>
                  </View>
                  <View style={[styles.bankInfoRow, { borderBottomWidth: 0 }]}>
                    <Text style={styles.bankInfoKey}>Account Number</Text>
                    <View style={styles.accountNumberRow}>
                      <Text style={styles.accountNumberVal}>{remitAccount.accountNumber}</Text>
                      <Pressable
                        onPress={handleCopyAccount}
                        style={[styles.copyBtn, copySuccess && styles.copyBtnSuccess]}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Copy account number"
                      >
                        <Ionicons
                          name={copySuccess ? 'checkmark' : 'copy-outline'}
                          size={14}
                          color={copySuccess ? '#059669' : colors.charcoal}
                        />
                        <Text style={[styles.copyBtnText, copySuccess && styles.copyBtnTextSuccess]}>
                          {copySuccess ? 'Copied' : 'Copy'}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                </View>
              </View>
            ) : null}

            <SupportLines title="Something wrong with a remittance? Call NodeLink support" />

            {/* 2b. BALANCE HISTORY (portal 0160): what moved the cash debt */}
            {creditLines.length > 0 ? (
              <>
                <Text style={styles.sectionHeading}>Balance history</Text>
                <View style={styles.creditCard}>
                  {(showAllCredit ? creditLines : creditLines.slice(0, 8)).map((line, idx) => {
                    const credit = line.amount_kobo < 0;
                    return (
                      <View key={line.id || idx} style={[styles.creditRow, idx > 0 && styles.creditRowDivider]}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.creditKind}>{creditLineLabel(line)}</Text>
                          <Text style={styles.creditMeta}>
                            {[line.order_reference, line.created_at ? formatTripDate(line.created_at) : null]
                              .filter(Boolean)
                              .join(' · ')}
                          </Text>
                        </View>
                        <Text style={[styles.creditAmount, credit ? styles.creditPlus : styles.creditMinus]}>
                          {credit ? `−${formatNaira(-line.amount_kobo)}` : `+${formatNaira(line.amount_kobo)}`}
                        </Text>
                      </View>
                    );
                  })}
                  {creditLines.length > 8 ? (
                    <Pressable onPress={() => setShowAllCredit((v) => !v)} hitSlop={8} style={styles.creditMore}>
                      <Text style={styles.creditMoreText}>{showAllCredit ? 'Show less' : `Show all ${creditLines.length}`}</Text>
                    </Pressable>
                  ) : null}
                  <Text style={styles.creditLegend}>
                    + adds to what you owe NodeLink · − is credit to you and lowers it
                  </Text>
                </View>
              </>
            ) : null}

            {/* 3. SUBMITTED REMITTANCE PROOFS LIST */}
            <Text style={styles.sectionHeading}>Submitted Payment Proofs</Text>
            {remittancesStale && remittances.length > 0 ? (
              <Text style={styles.remitStaleNote}>
                Couldn't reach NodeLink. Showing the last statuses we received; pull down to refresh.
              </Text>
            ) : null}
            {remittances.length === 0 ? (
              <EmptyState
                icon="receipt-outline"
                iconColor={colors.muted}
                title="No remittances recorded"
                body="Transfer receipts you submit will appear here with verification status."
              />
            ) : (
              remittances.map((rem, idx) => {
                const st = REMITTANCE_STATUS[rem.status] || REMITTANCE_STATUS.pending;
                return (
                  <View key={rem.id || idx} style={styles.tripCard}>
                    <View style={styles.tripCardHeader}>
                      <View style={[styles.remitBadgeIcon, { backgroundColor: st.bg }]}>
                        <Ionicons name={st.icon} size={16} color={st.iconColor} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.tripCardTitle}>Commission Remittance</Text>
                        <Text style={styles.tripCardDate}>
                          {rem.created_at ? formatTripDate(rem.created_at) : 'Recent'}
                        </Text>
                      </View>
                      <View style={[styles.statusTag, { backgroundColor: st.bg }]}>
                        <Text style={[styles.statusTagText, { color: st.text }]}>{st.label}</Text>
                      </View>
                    </View>
                    <View style={styles.tripCardBody}>
                      <Text style={styles.breakdownLabel}>Amount Remitted</Text>
                      <Text style={styles.remitHighlight}>{formatNaira(rem.amount_kobo)}</Text>
                    </View>
                    {rem.notes ? (
                      <Text style={styles.remitNote}>Note: {rem.notes}</Text>
                    ) : null}
                    {rem.status !== 'pending' && rem.reviewed_at ? (
                      <Text style={styles.remitReviewed}>
                        {rem.status === 'rejected' ? 'Rejected' : 'Confirmed'} {formatTripDate(rem.reviewed_at)}
                      </Text>
                    ) : null}
                    {rem.review_note ? (
                      <Text style={[styles.remitReviewNote, rem.status === 'rejected' && { color: '#B91C1C' }]}>
                        NodeLink: {rem.review_note}
                      </Text>
                    ) : null}
                  </View>
                );
              })
            )}
          </>
        )}
      </ScrollView>

      <ReportCustomerSheet
        visible={Boolean(reportOrderId)}
        orderId={reportOrderId}
        onClose={() => setReportOrderId(null)}
      />

      {/* REMITTANCE PROOF SUBMISSION MODAL */}
      <Modal
        visible={remitModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setRemitModalVisible(false)}
      >
        <SafeAreaView style={styles.modalSafe} edges={['top', 'bottom']}>
          <KeyboardAvoider style={{ flex: 1 }}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Remit Platform Commission</Text>
                <Text style={styles.modalSub}>Transfer to NodeLink bank account and attach receipt</Text>
              </View>
              <Pressable onPress={() => setRemitModalVisible(false)} hitSlop={10}>
                <Ionicons name="close" size={24} color={colors.charcoal} />
              </Pressable>
            </View>

            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: spacing.md, gap: 16 }}>
              {remitAccount ? (
                <View style={styles.modalBankBox}>
                  <Text style={styles.modalBankBoxTitle}>NodeLink Transfer Details</Text>
                  <Text style={styles.modalBankBoxText}>Bank: {remitAccount.bankName}</Text>
                  <Text style={styles.modalBankBoxText}>Account: {remitAccount.accountNumber} ({remitAccount.accountName})</Text>
                  {remitAccountOffline ? (
                    <Text style={styles.remitOfflineText}>Check you're online before transferring.</Text>
                  ) : null}
                </View>
              ) : (
                <View style={styles.remitNotReadyBox}>
                  <Ionicons name="time-outline" size={18} color="#B45309" />
                  <Text style={styles.remitNotReadyText}>{REMIT_ACCOUNT_NOT_READY}</Text>
                </View>
              )}

              <View>
                <Text style={styles.inputLabel}>Amount Remitted (₦)</Text>
                <TextInput
                  style={styles.textInput}
                  value={remitAmount}
                  onChangeText={setRemitAmount}
                  placeholder="e.g. 2000"
                  placeholderTextColor="#94A3B8"
                  keyboardType="numeric"
                />
              </View>

              <View>
                <Text style={styles.inputLabel}>Bank Transfer Receipt Screenshot</Text>
                <Pressable onPress={handlePickReceipt} style={styles.receiptPickerBox}>
                  <Ionicons name="cloud-upload-outline" size={24} color={colors.green} />
                  <Text style={styles.receiptPickerText}>
                    {receiptFile ? receiptFile.name : 'Tap to attach payment receipt (Image/PDF)'}
                  </Text>
                </Pressable>
              </View>

              <View>
                <Text style={styles.inputLabel}>Notes / Reference (Optional)</Text>
                <TextInput
                  style={[styles.textInput, { height: 60 }]}
                  value={remitNote}
                  onChangeText={setRemitNote}
                  placeholder="e.g. Commission remittance for Monday trips"
                  placeholderTextColor="#94A3B8"
                  multiline
                />
              </View>

              {remitError ? <Text style={styles.errorText}>{remitError}</Text> : null}

              <Button
                onPress={handleSubmitRemittance}
                loading={submittingRemit}
                disabled={submittingRemit || !remitAccount || !receiptFile || !remitAmount}
                variant="primary"
                size="lg"
                block
                style={{ marginTop: 10 }}
              >
                Submit Proof of Payment
              </Button>
            </ScrollView>
          </KeyboardAvoider>
        </SafeAreaView>
      </Modal>

      {/* DELAY REPORT MODAL */}
      <Modal
        visible={Boolean(delayModalOrder)}
        animationType="slide"
        transparent
        onRequestClose={handleCloseDelayModal}
      >
        <KeyboardAvoider style={styles.modalOverlay}>
          <View style={styles.delayCard}>
            <View style={styles.delayHeader}>
              <Text style={styles.delayTitle}>Report Payment Issue</Text>
              <Pressable onPress={handleCloseDelayModal} hitSlop={12}>
                <Ionicons name="close" size={22} color={colors.charcoal} />
              </Pressable>
            </View>
            <Text style={styles.delaySub}>
              Order #{delayModalOrder?.order_id?.slice(0, 8)} · Expected payout: {formatNaira(delayModalOrder?.rider_earning_kobo)}
            </Text>
            <TextInput
              style={styles.delayInput}
              value={delayNote}
              onChangeText={setDelayNote}
              placeholder="Describe the issue (e.g. customer didn't transfer, bank delayed...)"
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={3}
            />
            {delayError ? <Text style={styles.errorText}>{delayError}</Text> : null}
            <View style={styles.delayActions}>
              <Button onPress={handleCloseDelayModal} variant="ghost" size="md">
                Cancel
              </Button>
              <Button
                onPress={handleSubmitDelay}
                loading={delaySubmitting}
                disabled={delaySubmitting}
                variant="primary"
                size="md"
              >
                Submit Issue
              </Button>
            </View>
          </View>
        </KeyboardAvoider>
      </Modal>
      </KeyboardAvoider>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  keyboardAvoider: { flex: 1 },
  safe: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  backBtn: {
    marginRight: spacing.sm,
    padding: 4,
  },
  topTitles: {
    flex: 1,
  },
  screenTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.charcoal,
  },
  screenSubtitle: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 1,
  },

  /* Primary Segmented Tabs - Horizontal Scrollable Pill Bar */
  tabScrollContainer: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingVertical: 10,
  },
  primaryTabContent: {
    paddingHorizontal: spacing.md,
    gap: 8,
    alignItems: 'center',
  },
  primaryTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 6,
  },
  primaryTabBtnActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    elevation: 2,
  },
  primaryTabText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
  },
  primaryTabTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  primaryTabBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: '#E2E8F0',
  },
  primaryTabBadgeActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  primaryTabBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#475569',
  },
  primaryTabBadgeTextActive: {
    color: '#FFFFFF',
  },

  container: {
    flex: 1,
  },
  content: {
    padding: spacing.md,
    gap: 14,
    paddingBottom: 48,
  },

  /* 1. Hero Earnings Card (Refined Fintech Card) */
  earningsHeroCard: {
    backgroundColor: '#F0FDF4',
    borderRadius: 20,
    padding: spacing.md,
    borderWidth: 1.5,
    borderColor: '#BBF7D0',
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 2,
  },
  heroEarningsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroEarningsLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#065F46',
    letterSpacing: 0.8,
  },
  heroRunsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  heroRunsBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#059669',
  },
  heroEarningsAmount: {
    fontSize: 32,
    fontWeight: '900',
    color: '#064E3B',
    marginTop: 8,
    letterSpacing: -0.5,
  },
  heroEarningsHint: {
    fontSize: 12,
    color: '#047857',
    marginTop: 2,
    fontWeight: '500',
  },
  heroCardDivider: {
    height: 1,
    backgroundColor: '#DCFCE7',
    marginVertical: 12,
  },
  heroGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  heroGridCard: {
    width: '48.5%',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  heroGridCardFull: {
    width: '100%',
  },
  heroMetricHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 3,
  },
  heroSubLabel: {
    fontSize: 11.5,
    color: '#64748B',
    fontWeight: '600',
  },
  heroSubValue: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.charcoal,
  },

  /* Pending Payout Banner */
  pendingPayoutBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1.5,
    borderRadius: 16,
    padding: spacing.md,
  },
  pendingPayoutIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  pendingPayoutTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#B45309',
  },
  pendingPayoutDesc: {
    fontSize: 11.5,
    color: '#92400E',
    marginTop: 2,
    lineHeight: 16,
  },

  /* Cash Suspended Warning Card */
  cashSuspendedCard: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
    borderWidth: 1.5,
    borderRadius: 18,
    padding: spacing.md,
    gap: 10,
  },
  cashSuspendedHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  cashSuspendedTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#991B1B',
  },
  cashSuspendedBody: {
    fontSize: 12,
    color: '#B91C1C',
    lineHeight: 16,
    marginTop: 2,
  },
  cashSuspendedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  cashSuspendedNoticeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0369A1',
  },
  remitQuickBtn: {
    borderRadius: 12,
    backgroundColor: '#DC2626',
  },

  /* Debt Warning Card */
  debtWarningCard: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1.5,
    borderRadius: 18,
    padding: spacing.md,
    gap: 8,
  },
  debtWarningHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  debtWarningTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#92400E',
  },
  debtWarningBody: {
    fontSize: 11.5,
    color: '#B45309',
    lineHeight: 16,
    marginTop: 2,
  },
  debtProgressBarBg: {
    height: 6,
    backgroundColor: '#FDE68A',
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 4,
  },
  debtProgressBarFill: {
    height: '100%',
    backgroundColor: '#F59E0B',
    borderRadius: 3,
  },
  remitWarningLink: {
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  remitWarningLinkText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#D97706',
  },

  /* Debt Clean / Small Card */
  debtCleanCard: {
    backgroundColor: colors.white,
    borderColor: '#E2E8F0',
    borderWidth: 1,
    borderRadius: 16,
    padding: spacing.md,
  },
  debtCleanLabel: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: '600',
  },
  debtCleanAmount: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.charcoal,
    marginTop: 2,
  },

  /* Sub-Filter Chips */
  subFilterRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  subFilterBtn: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  subFilterBtnActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  subFilterText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  subFilterTextActive: {
    color: '#FFFFFF',
  },

  /* Trip Cards */
  tripCard: {
    backgroundColor: colors.white,
    borderRadius: 18,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...elevation.xs,
  },
  tripCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  destHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tripCardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.charcoal,
  },
  tripCardDate: {
    fontSize: 11.5,
    color: colors.muted,
    marginTop: 2,
  },
  earningHeroBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  earningHeroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  earningHeroSub: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.6,
  },
  earningHeroVal: {
    fontSize: 20,
    fontWeight: '900',
    color: '#059669',
  },
  earningHeroDivider: {
    height: 1,
    backgroundColor: '#E2E8F0',
  },
  earningHeroBottom: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  earningHeroBreakdownText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: '#64748B',
  },
  earningHeroBreakdownBold: {
    fontWeight: '700',
    color: '#334155',
  },
  tripCardFooter: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  paymentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
  codBadge: {
    backgroundColor: '#FEF3C7',
  },
  onlineBadge: {
    backgroundColor: '#EFF6FF',
  },
  pendingBadge: {
    backgroundColor: '#FEF3C7',
  },
  confirmedBadge: {
    backgroundColor: '#DCFCE7',
  },
  paymentBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  pendingActionBox: {
    marginTop: 10,
    width: '100%',
  },
  onlineActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  disputeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  disputeBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#EF4444',
  },
  confirmPayoutBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  confirmPayoutBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  confirmedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 6,
  },
  confirmedPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#059669',
  },

  /* Declined Section */
  declinedNoticeCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#F1F5F9',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  declinedNoticeIcon: {
    marginTop: 2,
  },
  declinedNoticeTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.charcoal,
  },
  declinedNoticeBody: {
    fontSize: 11.5,
    color: '#64748B',
    lineHeight: 16,
    marginTop: 2,
  },
  declinedCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...elevation.xs,
  },
  declinedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  declinedRefCol: {
    gap: 2,
  },
  declinedRefText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.charcoal,
  },
  declinedDateText: {
    fontSize: 11,
    color: colors.muted,
  },
  declinedTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  tagDeclined: {
    backgroundColor: '#FFE4E6',
  },
  tagCancelled: {
    backgroundColor: '#FEF3C7',
  },
  declinedTagText: {
    fontSize: 10,
    fontWeight: '800',
  },
  tagTextDeclined: {
    color: '#BE123C',
  },
  tagCustomerPick: {
    backgroundColor: '#DBEAFE',
  },
  tagTextCustomerPick: {
    color: '#1D4ED8',
  },
  tagTextCancelled: {
    color: '#B45309',
  },
  declinedBody: {
    gap: 6,
    paddingVertical: 6,
  },
  declinedRouteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  declinedAddressText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  declinedReasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  declinedReasonLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.muted,
  },
  declinedReasonText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },
  declinedFooter: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  declinedNoPayout: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
  },

  /* Remittances Section */
  remitNotReadyBox: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 14,
    padding: 14,
  },
  remitNotReadyText: { flex: 1, fontSize: 13, lineHeight: 19, fontWeight: '600', color: '#92400E' },
  remitOfflineText: { fontSize: 12, fontWeight: '600', color: '#B45309', marginTop: 6 },
  welcomeExpiryText: { fontSize: 12, fontWeight: '600', color: '#047857', textAlign: 'center', marginTop: 8 },
  creditCard: {
    backgroundColor: colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  creditRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  creditRowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  creditKind: { fontSize: 14, fontWeight: '700', color: colors.charcoal },
  creditMeta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  creditAmount: { fontSize: 14, fontWeight: '800' },
  creditPlus: { color: '#047857' },
  creditMinus: { color: '#B45309' },
  creditMore: { alignSelf: 'center', paddingVertical: 8 },
  creditMoreText: { fontSize: 13, fontWeight: '700', color: colors.blue },
  creditLegend: { fontSize: 11, color: colors.muted, textAlign: 'center', paddingBottom: 8 },
  sectionHeading: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.charcoal,
    marginTop: 6,
  },
  remittanceCard: {
    borderRadius: 20,
    padding: spacing.md,
    borderWidth: 1.5,
  },
  remittanceCardDue: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  remittanceCardClean: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  remittanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  remitIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0, 0, 0, 0.04)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  remitTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  remitSub: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 1,
  },
  remitDueAmount: {
    fontSize: 18,
    fontWeight: '900',
    color: '#B45309',
  },
  debtBlockedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEE2E2',
    padding: 8,
    borderRadius: 8,
    marginTop: 10,
  },
  debtBlockedText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
    flex: 1,
  },
  debtWarningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    padding: 8,
    borderRadius: 8,
    marginTop: 10,
  },
  debtWarningText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#D97706',
    flex: 1,
  },
  remitActionBtn: {
    marginTop: 12,
    borderRadius: 12,
  },
  allClearBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  allClearText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#047857',
  },

  /* Bank Card */
  bankCard: {
    backgroundColor: colors.white,
    borderRadius: 18,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...elevation.xs,
  },
  bankTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  bankLogoWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#E0F2FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bankHeading: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.charcoal,
  },
  bankSub: {
    fontSize: 11,
    color: colors.muted,
  },
  bankInfoGrid: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  bankInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  bankInfoKey: {
    fontSize: 11.5,
    color: colors.muted,
    fontWeight: '600',
  },
  bankInfoVal: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.charcoal,
  },
  accountNumberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  accountNumberVal: {
    fontSize: 14,
    fontWeight: '900',
    color: '#0284C7',
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  copyBtnSuccess: {
    backgroundColor: '#DCFCE7',
  },
  copyBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#0284C7',
  },

  /* Remit List Item */
  remitBadgeIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  tripCardBody: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  breakdownLabel: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: '600',
  },
  remitHighlight: {
    fontSize: 15,
    fontWeight: '900',
    color: '#059669',
  },
  remitNote: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 4,
    fontStyle: 'italic',
  },
  remitReviewed: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 4,
  },
  remitReviewNote: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
    marginTop: 4,
  },
  remitStaleNote: {
    fontSize: 11,
    color: '#92400E',
    marginBottom: 8,
  },
  statusTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  statusTagGreen: {
    backgroundColor: '#DCFCE7',
  },
  statusTagText: {
    fontSize: 10,
    fontWeight: '800',
  },

  reportCustomerLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 4,
    marginTop: 8,
  },
  reportCustomerText: { fontSize: 11.5, fontWeight: '600', color: colors.muted },
  /* Modals */
  modalSafe: {
    flex: 1,
    backgroundColor: colors.white,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.charcoal,
  },
  modalSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  modalBankBox: {
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
    padding: spacing.md,
    gap: 4,
  },
  modalBankBoxTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#1E40AF',
  },
  modalBankBoxText: {
    fontSize: 12,
    color: '#1E3A8A',
    fontWeight: '600',
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.charcoal,
    marginBottom: 6,
  },
  textInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.charcoal,
  },
  receiptPickerBox: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#CBD5E1',
    borderRadius: 12,
    padding: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    gap: 6,
  },
  receiptPickerText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
    textAlign: 'center',
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  delayCard: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: spacing.lg,
    gap: 12,
  },
  delayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  delayTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.charcoal,
  },
  delaySub: {
    fontSize: 12,
    color: colors.muted,
  },
  delayInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    fontSize: 13,
    color: colors.charcoal,
    height: 70,
    textAlignVertical: 'top',
  },
  delayActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 6,
  },

  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FEE2E2',
  },
  errorText: {
    fontSize: 12,
    color: colors.danger,
    flex: 1,
  },
});
