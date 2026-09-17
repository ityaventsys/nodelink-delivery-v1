import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  interpolate,
  Easing,
} from 'react-native-reanimated';
import { colors, spacing, radius, motion } from '../lib/theme';

function Bone({ width = '100%', height = 14, radius: r = radius.sm, style }) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withRepeat(
      withTiming(1, { duration: motion.slow * 3.2, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );
  }, [progress]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 1], [0.45, 1]),
  }));

  return (
    <Animated.View
      style={[
        styles.bone,
        { width, height, borderRadius: r, backgroundColor: colors.skeleton },
        animatedStyle,
        style,
      ]}
    />
  );
}

export function Skeleton({ width, height, radius: r, style }) {
  return <Bone width={width} height={height} radius={r} style={style} />;
}

export function JobCardSkeleton() {
  return (
    <View style={styles.card}>
      <View style={styles.rowBetween}>
        <Bone width={96} height={16} />
        <Bone width={52} height={12} />
      </View>
      <View style={styles.block}>
        <Bone width={64} height={10} />
        <Bone width="88%" height={14} style={styles.mt} />
      </View>
      <View style={styles.block}>
        <Bone width={64} height={10} />
        <Bone width="72%" height={14} style={styles.mt} />
      </View>
      <Bone width="100%" height={48} radius={radius.md} style={styles.cta} />
    </View>
  );
}

export function MapSkeleton({ height = 220 }) {
  return (
    <View style={[styles.map, { height }]}>
      <Bone width="100%" height="100%" radius={radius.lg} />
      <View style={styles.mapLegend}>
        <Bone width={120} height={24} radius={radius.sm} />
      </View>
    </View>
  );
}

export function PresenceCardSkeleton() {
  return (
    <View style={styles.card}>
      <Bone width={88} height={12} />
      <Bone width="60%" height={22} style={styles.mt} />
      <Bone width="80%" height={14} style={styles.mt} />
      <Bone width="100%" height={52} radius={radius.md} style={styles.cta} />
    </View>
  );
}

export function AccountSkeleton() {
  return (
    <View style={styles.account}>
      <Bone width={84} height={84} radius={42} />
      <Bone width={160} height={22} style={styles.mt} />
      <Bone width={120} height={14} style={styles.mt} />
    </View>
  );
}

const styles = StyleSheet.create({
  bone: { overflow: 'hidden' },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.md },
  block: { marginBottom: spacing.md },
  mt: { marginTop: spacing.sm },
  cta: { marginTop: spacing.md },
  map: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginBottom: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  mapLegend: { position: 'absolute', left: spacing.sm, bottom: spacing.sm },
  account: { alignItems: 'center', paddingVertical: spacing.xl },
});
