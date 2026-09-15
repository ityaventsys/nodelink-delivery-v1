import React, { useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { colors, spacing, radius, typography } from '../lib/theme';

const VARIANTS = {
  green: { bg: colors.softGreen, fg: colors.green, dot: colors.green },
  blue: { bg: colors.softBlue, fg: colors.blue, dot: colors.blue },
  orange: { bg: colors.softOrange, fg: colors.orange, dot: colors.orange },
  muted: { bg: colors.surface, fg: colors.muted, dot: colors.muted },
};

export function StatusPill({ label, variant = 'muted', pulse = false, size = 'md', style }) {
  const v = VARIANTS[variant] || VARIANTS.muted;
  const scale = useSharedValue(1);
  const isSm = size === 'sm';

  useEffect(() => {
    if (!pulse) {
      scale.value = 1;
      return;
    }
    scale.value = withRepeat(
      withTiming(1.35, { duration: 900, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );
  }, [pulse, scale]);

  const dotStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: pulse ? 0.85 : 1,
  }));

  return (
    <View
      style={[
        styles.pill,
        isSm && styles.pillSm,
        { backgroundColor: v.bg, borderColor: `${v.fg}33` },
        style,
      ]}
    >
      <Animated.View
        style={[
          styles.dot,
          isSm && styles.dotSm,
          { backgroundColor: v.dot },
          dotStyle,
        ]}
      />
      <Text style={[styles.text, isSm && styles.textSm, { color: v.fg }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.full,
    borderWidth: 1,
    alignSelf: 'flex-start',
    gap: 6,
  },
  pillSm: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 12,
    gap: 4,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  dotSm: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  text: {
    ...typography.micro,
    letterSpacing: 0.3,
    fontWeight: '700',
  },
  textSm: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
});
