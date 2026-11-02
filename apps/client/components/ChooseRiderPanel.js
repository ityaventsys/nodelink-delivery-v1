import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import { formatRiderRating } from '../lib/ratings';
import {
  fetchAvailableRiders,
  chooseRider,
  switchToAutoMatching,
  riderDisplayName,
} from '../lib/riderChoice';
import { useOpeningHours, formatOpeningTime } from '../lib/openingHours';

// Riders check in and out of the node — keep the list fresh while it's shown.
const RIDER_LIST_POLL_MS = 15000;

// Name of the rider the customer last picked, per order. Module-level so it
// survives the Track screen re-mounting; used for "Waiting for {name}…" and
// "{name} couldn't take it" when order_assigned_rider has nothing yet.
const pickedNames = new Map();

/**
 * Choose-your-own-rider flow for a manual order that no rider has accepted
 * yet (spec "Screens by order state"):
 *   created  + no rider  → rider list + "Match automatically instead"
 *   assigned + no accept → "Waiting for {name} to accept…" + choose someone
 *                          else / match automatically
 * assigned → created means the pick declined or let the offer expire.
 * The parent hides this once accepted_by_rider_at is set.
 */
export default function ChooseRiderPanel({ order, assignedRiderName, onOrderPatch, onSwitchedToAuto }) {
  const orderId = order.id;
  const status = order.status;
  const waiting = status === 'assigned';

  const [riders, setRiders] = useState([]);
  const [loadingRiders, setLoadingRiders] = useState(false);
  const [listError, setListError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busyRiderId, setBusyRiderId] = useState(null);
  const [switching, setSwitching] = useState(false);
  const [chooseOther, setChooseOther] = useState(false);
  const [declinedName, setDeclinedName] = useState(null);

  // Detect assigned → created on the same order: the picked rider declined
  // or didn't answer within the offer window.
  const prev = useRef({ orderId, status });
  useEffect(() => {
    const p = prev.current;
    if (p.orderId !== orderId) {
      setDeclinedName(null);
      setChooseOther(false);
      setActionError(null);
    } else if (p.status === 'assigned' && status === 'created') {
      setDeclinedName(pickedNames.get(orderId) || 'Your rider');
      setChooseOther(false);
    }
    prev.current = { orderId, status };
  }, [orderId, status]);

  // Closed hours (portal 0107): customer_choose_rider refuses, so don't offer
  // the list. Standard is never closed.
  const hours = useOpeningHours(order.delivery_option !== 'STANDARD');
  const closed = hours?.closedNow === true;
  const reopensAt = formatOpeningTime(hours?.reopensAt);

  const showList = (!waiting || chooseOther) && !closed;

  const loadRiders = useCallback(async () => {
    setLoadingRiders(true);
    const { data, error } = await fetchAvailableRiders(orderId);
    setLoadingRiders(false);
    setListError(error);
    if (!error) setRiders(data);
  }, [orderId]);

  useEffect(() => {
    if (!showList) return;
    loadRiders();
    const interval = setInterval(loadRiders, RIDER_LIST_POLL_MS);
    return () => clearInterval(interval);
  }, [showList, loadRiders]);

  async function pick(rider) {
    if (busyRiderId || switching) return;
    setBusyRiderId(rider.rider_id);
    setActionError(null);
    const { data, error, code } = await chooseRider(orderId, rider.rider_id);
    setBusyRiderId(null);
    // Held web order (portal 0137): show the waiting state, not an error.
    if (code === 'awaiting_confirmation') {
      onOrderPatch?.({ awaiting_confirmation_at: order.awaiting_confirmation_at ?? new Date().toISOString() });
      return;
    }
    if (error) {
      setActionError(error);
      if (code === 'rider_unavailable') loadRiders();
      return;
    }
    pickedNames.set(orderId, riderDisplayName(rider));
    setDeclinedName(null);
    setChooseOther(false);
    // Realtime brings the real row; patch now so the waiting state shows at once.
    onOrderPatch?.({
      status: 'assigned',
      assigned_rider_id: rider.rider_id,
      accepted_by_rider_at: null,
      ...(data?.id === orderId ? data : {}),
    });
  }

  function confirmSwitchToAuto() {
    Alert.alert(
      'Match automatically?',
      waiting
        ? "We'll withdraw your pick and find a rider for you. You can switch back to choosing while we search."
        : "We'll find a rider for you. You can switch back to choosing while we search.",
      [
        { text: 'Keep choosing', style: 'cancel' },
        { text: 'Match automatically', onPress: doSwitchToAuto },
      ]
    );
  }

  async function doSwitchToAuto() {
    setSwitching(true);
    setActionError(null);
    const { data, error, code } = await switchToAutoMatching(orderId);
    setSwitching(false);
    if (code === 'awaiting_confirmation') {
      onOrderPatch?.({ awaiting_confirmation_at: order.awaiting_confirmation_at ?? new Date().toISOString() });
      return;
    }
    if (error && code !== 'auto') {
      setActionError(error);
      return;
    }
    onOrderPatch?.({
      matching_mode: 'auto',
      ...(data?.id === orderId ? data : { status: 'created', assigned_rider_id: null }),
    });
    onSwitchedToAuto?.(orderId);
  }

  const pickedName = pickedNames.get(orderId) || assignedRiderName || 'your rider';
  const visibleRiders = riders.filter((r) => r.rider_id !== order.assigned_rider_id);

  return (
    <View style={styles.card}>
      {waiting ? (
        <View style={styles.waitingRow}>
          <ActivityIndicator size="small" color={colors.green} />
          <Text style={styles.waitingText}>Waiting for {pickedName} to accept…</Text>
        </View>
      ) : (
        <>
          <Text style={styles.title}>Choose a rider</Text>
          {declinedName ? (
            <View style={styles.declinedBox}>
              <Ionicons name="information-circle-outline" size={16} color="#B45309" />
              <Text style={styles.declinedText}>
                {declinedName} couldn't take it. Choose another rider or let us match you automatically.
              </Text>
            </View>
          ) : closed ? null : (
            <Text style={styles.sub}>Riders at the pickup point right now, best rated first.</Text>
          )}
        </>
      )}

      {closed ? (
        <Text style={styles.emptyText}>
          We’re closed for the night.{' '}
          {reopensAt ? `You can choose a rider from ${reopensAt}.` : 'You can choose a rider when we reopen.'}
        </Text>
      ) : null}

      {waiting && !chooseOther && !closed ? (
        <Pressable style={styles.linkBtn} onPress={() => setChooseOther(true)} disabled={switching}>
          <Text style={styles.linkBtnText}>Choose someone else</Text>
        </Pressable>
      ) : null}

      {showList ? (
        <View style={styles.list}>
          {loadingRiders && riders.length === 0 ? (
            <ActivityIndicator size="small" color={colors.green} style={{ marginVertical: 12 }} />
          ) : listError ? (
            <Text style={styles.errorText}>{listError}</Text>
          ) : visibleRiders.length === 0 ? (
            <Text style={styles.emptyText}>
              No riders are available at the pickup point right now. This list refreshes by itself,
              or let us match you automatically.
            </Text>
          ) : (
            visibleRiders.map((rider) => {
              const rating = formatRiderRating(rider.rating);
              const busy = busyRiderId === rider.rider_id;
              return (
                <Pressable
                  key={rider.rider_id}
                  style={styles.riderRow}
                  onPress={() => pick(rider)}
                  disabled={!!busyRiderId || switching}
                  accessibilityRole="button"
                  accessibilityLabel={`Choose ${riderDisplayName(rider)}`}
                >
                  <View style={styles.riderAvatar}>
                    <Ionicons
                      name={rider.vehicle_type === 'NODESEND' ? 'car' : 'bicycle'}
                      size={18}
                      color={colors.green}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.riderName} numberOfLines={1}>
                      {riderDisplayName(rider)}
                    </Text>
                    <View style={styles.riderMetaRow}>
                      {rider.plate_number ? (
                        <View style={styles.platePill}>
                          <Text style={styles.plateText}>{rider.plate_number}</Text>
                        </View>
                      ) : null}
                      <Ionicons name="star" size={11} color="#F59E0B" />
                      <Text style={styles.riderMeta}>
                        {rating && rider.rating_count > 0 ? `${rating} (${rider.rating_count})` : 'New'}
                      </Text>
                    </View>
                  </View>
                  {busy ? (
                    <ActivityIndicator size="small" color={colors.green} />
                  ) : (
                    <Text style={styles.chooseText}>Choose</Text>
                  )}
                </Pressable>
              );
            })
          )}
        </View>
      ) : null}

      {actionError ? <Text style={styles.errorText}>{actionError}</Text> : null}

      <Pressable style={styles.autoBtn} onPress={confirmSwitchToAuto} disabled={switching || !!busyRiderId}>
        {switching ? (
          <ActivityIndicator size="small" color={colors.green} />
        ) : (
          <>
            <Ionicons name="flash-outline" size={15} color={colors.green} />
            <Text style={styles.autoBtnText}>Match automatically instead</Text>
          </>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
  },
  title: { color: colors.charcoal, fontSize: 16, fontWeight: '800' },
  sub: { color: colors.muted, fontSize: 12, marginTop: 3 },
  waitingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  waitingText: { color: colors.charcoal, fontSize: 15, fontWeight: '700', flex: 1 },
  declinedBox: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  declinedText: { color: '#92400E', fontSize: 12, fontWeight: '600', flex: 1, lineHeight: 17 },
  list: { marginTop: 10 },
  riderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  riderAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F0FDF4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  riderName: { color: colors.charcoal, fontSize: 14, fontWeight: '700' },
  riderMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  riderMeta: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  platePill: {
    backgroundColor: colors.softGray,
    borderRadius: radius.xs,
    paddingHorizontal: 6,
    paddingVertical: 1,
    marginRight: 4,
  },
  plateText: { color: colors.charcoal, fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  chooseText: { color: colors.green, fontSize: 13, fontWeight: '800' },
  emptyText: { color: colors.muted, fontSize: 12, lineHeight: 17, marginVertical: 8 },
  errorText: { color: colors.orange, fontSize: 12, fontWeight: '600', marginTop: 8 },
  linkBtn: { marginTop: 10, alignSelf: 'flex-start' },
  linkBtnText: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  autoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 12,
    paddingVertical: 10,
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: colors.mintBorder,
  },
  autoBtnText: { color: colors.green, fontSize: 13, fontWeight: '700' },
});
