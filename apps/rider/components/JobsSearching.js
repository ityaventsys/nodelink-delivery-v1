import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Animated, Easing } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, radius, typography } from '../lib/theme';

const RING_COUNT = 3;
const RING_DURATION_MS = 2400;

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
  const rings = useRef(
    Array.from({ length: RING_COUNT }, () => new Animated.Value(0))
  ).current;
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const loops = rings.map((value, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay((RING_DURATION_MS / RING_COUNT) * i),
          Animated.timing(value, {
            toValue: 1,
            duration: RING_DURATION_MS,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ])
      )
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [rings]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const accent = stale ? colors.orange : colors.green;

  return (
    <View style={styles.wrap}>
      <View style={styles.radar}>
        {rings.map((value, i) => (
          <Animated.View
            key={i}
            style={[
              styles.ring,
              {
                borderColor: accent,
                opacity: value.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
                transform: [
                  { scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) },
                ],
              },
            ]}
          />
        ))}
        <View style={[styles.core, { backgroundColor: accent }]}>
          <Ionicons name="bicycle" size={24} color={colors.white} />
        </View>
      </View>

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
