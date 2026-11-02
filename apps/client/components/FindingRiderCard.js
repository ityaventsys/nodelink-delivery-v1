import { memo, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Animated, Easing, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import {
  EXTRA_QUICK_PICKS_KOBO,
  maxExtraKobo,
  canRaiseExtra,
  setPriceBoost,
  switchToManualMatching,
} from '../lib/riderChoice';
import { useOpeningHours, formatOpeningTime } from '../lib/openingHours';

const naira = (kobo) => '₦' + Math.round((Number(kobo) || 0) / 100).toLocaleString('en-NG');

const RING_COUNT = 3;
const RING_DURATION_MS = 2400;
const RADAR_SIZE = 96;

// Ring `i` runs a fixed fraction of a cycle ahead of the driver, so the
// rings stay evenly spaced however long the card is up.
function ringStyle(driver, i) {
  const offset = i / RING_COUNT;
  const progress =
    offset === 0
      ? driver
      : driver.interpolate({
          inputRange: [0, 1 - offset, 1 - offset + 0.0001, 1],
          outputRange: [offset, 1, 0, offset],
        });
  // Steady expansion; a quick fade-in so a new ring doesn't pop in at the
  // bike, then a slow fade-out as it reaches the edge.
  return {
    opacity: progress.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.55, 0] }),
    transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) }],
  };
}

// One looping value drives every ring. JS-driven on purpose: with the
// native driver the rings ran one pass and stopped on a real device
// (Galaxy A13, 2026-10-15). Three rings on one card are cheap in JS.
function useRadarDriver(driver) {
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(driver, {
        toValue: 1,
        duration: RING_DURATION_MS,
        easing: Easing.linear,
        useNativeDriver: false,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [driver]);
}

// Its own memoised component, so the once-a-second clock in the card doesn't
// re-render the animated views.
const Radar = memo(function Radar({ icon }) {
  const driver = useRef(new Animated.Value(0)).current;
  const ringStyles = useRef(
    Array.from({ length: RING_COUNT }, (_, i) => ringStyle(driver, i))
  ).current;
  useRadarDriver(driver);

  return (
    <View style={styles.radar}>
      {ringStyles.map((ring, i) => (
        <Animated.View key={i} style={[styles.ring, ring]} />
      ))}
      <View style={styles.core}>
        <Ionicons name={icon} size={22} color="#FFFFFF" />
      </View>
    </View>
  );
});

function attemptLabel(lastAttemptAt, now) {
  if (!lastAttemptAt) return 'Searching…';
  const secs = Math.max(0, Math.floor((now - lastAttemptAt) / 1000));
  if (secs < 2) return 'Checked for riders just now';
  if (secs < 60) return `Checked for riders ${secs}s ago`;
  return `Checked for riders ${Math.floor(secs / 60)}m ago`;
}

/**
 * Shown on Track while an automatically-matched order has no rider. The radar
 * runs for as long as the screen keeps retrying the match; the status line is
 * the real time of the last attempt, and "Search again now" forces one.
 * `riderLapsed` = a rider was offered this order and didn't take it.
 *
 * Two ways to speed things up (portal 0091), both until a rider accepts:
 * raise the extra for the rider, or switch to choosing a rider yourself.
 * `onOrderPatch(row)` hands the server's updated order back to the screen.
 *
 * In the closed hours (portal 0106/0107) nobody can accept the order, so the
 * card says when it will be offered again instead of looking busy.
 */
export default function FindingRiderCard({
  order,
  riderLapsed = false,
  searching = false,
  lastAttemptAt,
  onRetry,
  onOrderPatch,
}) {
  const [now, setNow] = useState(Date.now());
  const [extraOpen, setExtraOpen] = useState(false);
  const [busy, setBusy] = useState(null); // 'extra' | 'manual'
  const [actionError, setActionError] = useState(null);

  const boostKobo = Number(order?.price_boost_kobo) || 0;
  const quoteKobo = (Number(order?.price_kobo) || 0) - boostKobo;
  const capKobo = maxExtraKobo(quoteKobo);
  const isCash = order?.payment_method === 'cash';
  const showExtra = canRaiseExtra(order);
  // Standard is never closed.
  const hours = useOpeningHours(order?.delivery_option !== 'STANDARD');
  const closed = hours?.closedNow === true;
  const reopensAt = formatOpeningTime(hours?.reopensAt);

  async function raiseExtra(nextKobo) {
    setBusy('extra');
    setActionError(null);
    const { data, error } = await setPriceBoost(order.id, nextKobo);
    setBusy(null);
    if (error) {
      setActionError(error);
      return;
    }
    setExtraOpen(false);
    // The row may already be `assigned` — a raise re-offers the order at once.
    onOrderPatch?.(
      data?.id === order.id
        ? data
        : { price_boost_kobo: nextKobo, price_kobo: quoteKobo + nextKobo }
    );
  }

  function confirmRaise(nextKobo) {
    Alert.alert(
      `Raise the extra to ${naira(nextKobo)}?`,
      `The delivery will cost ${naira(quoteKobo + nextKobo)} in total` +
        (isCash ? ', paid in cash by the receiver' : '') +
        ". All of the extra goes to the rider, and we'll offer your order again to riders who passed on it. The extra can't be lowered afterwards.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Raise extra', onPress: () => raiseExtra(nextKobo) },
      ]
    );
  }

  async function chooseYourself() {
    setBusy('manual');
    setActionError(null);
    const { data, error } = await switchToManualMatching(order.id);
    setBusy(null);
    if (error) {
      setActionError(error);
      return;
    }
    onOrderPatch?.({
      matching_mode: 'manual',
      ...(data?.id === order.id ? data : { status: 'created', assigned_rider_id: null }),
    });
  }


  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <View style={styles.card}>
      <Radar icon={closed ? 'moon' : 'bicycle'} />

      <Text style={styles.title}>
        {closed
          ? 'We’re closed for the night'
          : riderLapsed
            ? 'Finding you another rider'
            : 'Finding you a rider'}
      </Text>
      <Text style={styles.body}>
        {closed
          ? `No rider accepted your order before we closed. ${
              reopensAt
                ? `It will be offered to riders again at ${reopensAt}.`
                : 'It will be offered to riders again when we reopen.'
            } You can cancel it before then if you no longer need it.`
          : riderLapsed
          ? "The rider we offered your order to didn't take it. We're offering it to the next available rider — you don't need to do anything."
          : "We're offering your order to riders at the pickup point. You'll be notified as soon as one accepts."}
      </Text>

      {closed ? null : (
      <View style={styles.statusRow}>
        {searching ? (
          <ActivityIndicator size="small" color={colors.green} />
        ) : (
          <Ionicons name="sync-outline" size={14} color={colors.muted} />
        )}
        <Text style={styles.statusText}>
          {searching ? 'Searching…' : attemptLabel(lastAttemptAt, now)}
        </Text>
      </View>
      )}

      {onRetry && !closed ? (
        <Pressable
          style={({ pressed }) => [styles.retryBtn, pressed && styles.retryBtnPressed]}
          onPress={onRetry}
          disabled={searching}
          accessibilityRole="button"
          accessibilityLabel="Search for a rider again now"
        >
          <Ionicons name="refresh" size={15} color="#16A34A" />
          <Text style={styles.retryBtnText}>Search again now</Text>
        </Pressable>
      ) : null}

      {order && onOrderPatch && !closed ? (
        <View style={styles.options}>
          <Text style={styles.optionsTitle}>Want it picked up sooner?</Text>

          {showExtra ? (
            <Pressable
              style={({ pressed }) => [styles.optionRow, pressed && styles.retryBtnPressed]}
              onPress={() => setExtraOpen((open) => !open)}
              disabled={busy != null}
              accessibilityRole="button"
            >
              <View style={[styles.optionIcon, { backgroundColor: '#DCFCE7' }]}>
                <Ionicons name="gift-outline" size={17} color="#15803D" />
              </View>
              <View style={styles.optionCopy}>
                <Text style={styles.optionLabel}>
                  {boostKobo > 0 ? 'Raise the extra for the rider' : 'Add an extra for the rider'}
                </Text>
                <Text style={styles.optionSub}>
                  {boostKobo > 0
                    ? `${naira(boostKobo)} extra now · riders who passed are offered it again`
                    : 'Riders who passed on your order are offered it again'}
                </Text>
              </View>
              <Ionicons name={extraOpen ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />
            </Pressable>
          ) : null}

          {showExtra && extraOpen ? (
            <View style={styles.extraPicks}>
              {EXTRA_QUICK_PICKS_KOBO.map((addKobo) => {
                const nextKobo = boostKobo + addKobo;
                const overCap = nextKobo > capKobo;
                return (
                  <Pressable
                    key={addKobo}
                    style={[styles.extraPick, overCap && styles.extraPickDisabled]}
                    onPress={() => confirmRaise(nextKobo)}
                    disabled={overCap || busy != null}
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${naira(addKobo)} extra`}
                  >
                    {busy === 'extra' ? (
                      <ActivityIndicator size="small" color="#15803D" />
                    ) : (
                      <Text style={[styles.extraPickText, overCap && styles.extraPickTextDisabled]}>
                        +{naira(addKobo)}
                      </Text>
                    )}
                  </Pressable>
                );
              })}
              <Text style={styles.extraCapText}>Up to {naira(capKobo)} extra on this order</Text>
            </View>
          ) : null}

          <Pressable
            style={({ pressed }) => [styles.optionRow, pressed && styles.retryBtnPressed]}
            onPress={chooseYourself}
            disabled={busy != null}
            accessibilityRole="button"
          >
            <View style={[styles.optionIcon, { backgroundColor: '#DBEAFE' }]}>
              <Ionicons name="people-outline" size={17} color="#1D4ED8" />
            </View>
            <View style={styles.optionCopy}>
              <Text style={styles.optionLabel}>Choose a rider yourself</Text>
              <Text style={styles.optionSub}>
                See the riders at the pickup point and pick one. You can switch back.
              </Text>
            </View>
            {busy === 'manual' ? (
              <ActivityIndicator size="small" color="#1D4ED8" />
            ) : (
              <Ionicons name="chevron-forward" size={16} color={colors.muted} />
            )}
          </Pressable>

          {actionError ? <Text style={styles.actionError}>{actionError}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 16,
    marginBottom: 14,
  },
  radar: {
    width: RADAR_SIZE,
    height: RADAR_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  ring: {
    position: 'absolute',
    width: RADAR_SIZE,
    height: RADAR_SIZE,
    borderRadius: RADAR_SIZE / 2,
    borderWidth: 2,
    borderColor: colors.green,
  },
  core: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 16, fontWeight: '800', color: colors.charcoal, textAlign: 'center' },
  body: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 18,
    marginTop: 4,
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  statusText: { fontSize: 12, fontWeight: '600', color: colors.muted },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: radius.full,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  retryBtnPressed: { opacity: 0.7 },
  options: {
    alignSelf: 'stretch',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#BBF7D0',
    gap: 8,
  },
  optionsTitle: { fontSize: 12, fontWeight: '800', color: colors.charcoal },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  optionIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionCopy: { flex: 1 },
  optionLabel: { fontSize: 13, fontWeight: '700', color: colors.charcoal },
  optionSub: { fontSize: 11.5, fontWeight: '500', color: colors.muted, marginTop: 1, lineHeight: 15 },
  extraPicks: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  extraPick: {
    minWidth: 76,
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.full,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  extraPickDisabled: { backgroundColor: '#F1F5F9', borderColor: '#E2E8F0' },
  extraPickText: { fontSize: 13, fontWeight: '800', color: '#15803D' },
  extraPickTextDisabled: { color: '#94A3B8' },
  extraCapText: { flexBasis: '100%', fontSize: 11, fontWeight: '500', color: colors.muted },
  actionError: { fontSize: 12, fontWeight: '600', color: '#DC2626' },
  retryBtnText: { color: '#16A34A', fontSize: 13, fontWeight: '700' },
});
