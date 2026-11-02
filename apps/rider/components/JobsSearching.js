import React, { memo, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Animated, Easing } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, radius, typography } from '../lib/theme';

const RING_COUNT = 3;
const RING_DURATION_MS = 2400;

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

// Its own memoised component, so the once-a-second clock in JobsSearching
// doesn't re-render the animated views.
const Radar = memo(function Radar({ color }) {
  const driver = useRef(new Animated.Value(0)).current;
  const ringStyles = useRef(
    Array.from({ length: RING_COUNT }, (_, i) => ringStyle(driver, i))
  ).current;
  useRadarDriver(driver);

  return (
    <View style={styles.radar}>
      {ringStyles.map((ring, i) => (
        <Animated.View key={i} style={[styles.ring, { borderColor: color }, ring]} />
      ))}
      <View style={[styles.core, { backgroundColor: color }]}>
        <Ionicons name="bicycle" size={24} color={colors.white} />
      </View>
    </View>
  );
});

function checkedLabel(lastCheckedAt, now) {
  if (!lastCheckedAt) return 'Checking for jobs…';
  const secs = Math.max(0, Math.floor((now - lastCheckedAt) / 1000));
  if (secs < 2) return 'Checked just now';
  if (secs < 60) return `Checked ${secs}s ago`;
  return `Checked ${Math.floor(secs / 60)}m ago`;
}

/**
 * Empty state for the Jobs tab while checked in: a radar pulse plus a status
 * line driven by the REAL poll (`lastCheckedAt`, `checking`), so the rider can
 * see the app is still looking rather than sitting idle.
 */
export function JobsSearching({ nodeName, lastCheckedAt, checking = false, stale = false }) {
  const [now, setNow] = useState(Date.now());


  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const accent = stale ? colors.orange : colors.green;

  return (
    <View style={styles.wrap}>
      <Radar color={accent} />

      <View style={[styles.livePill, stale && styles.livePillStale]}>
        <View style={[styles.liveDot, { backgroundColor: accent }]} />
        <Text style={[styles.liveText, { color: accent }]}>
          {stale ? 'RECONNECTING' : "YOU'RE ONLINE"}
        </Text>
      </View>

      <Text style={styles.title}>
        {nodeName ? `Looking for jobs at ${nodeName}` : 'Looking for jobs'}
      </Text>
      <Text style={styles.body}>
        {stale
          ? "We couldn't reach the server just now. We'll keep trying — your place at the node is kept."
          : 'No deliveries right now. New jobs appear here automatically, and we will ring you the moment one is offered to you.'}
      </Text>

      <View style={styles.statusRow}>
        <Ionicons name={checking ? 'sync' : 'checkmark-circle'} size={14} color={colors.muted} />
        <Text style={styles.statusText}>
          {checking ? 'Checking for jobs…' : checkedLabel(lastCheckedAt, now)}
        </Text>
      </View>
    </View>
  );
}

const RADAR_SIZE = 132;

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  radar: {
    width: RADAR_SIZE,
    height: RADAR_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  ring: {
    position: 'absolute',
    width: RADAR_SIZE,
    height: RADAR_SIZE,
    borderRadius: RADAR_SIZE / 2,
    borderWidth: 2,
  },
  core: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.softGreen,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radius.full,
    marginBottom: spacing.md,
  },
  livePillStale: {
    backgroundColor: colors.softOrange,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  liveText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  title: {
    ...typography.titleSm,
    color: colors.charcoal,
    textAlign: 'center',
  },
  body: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: spacing.md,
  },
  statusText: {
    ...typography.caption,
    color: colors.muted,
  },
});
