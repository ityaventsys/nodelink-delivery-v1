import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import { colors, radius, typography } from '../lib/theme';

const VARIANTS = {
  green: { bg: '#F0FDF4', fg: '#16A34A', border: '#86EFAC', dot: '#16A34A' },
  blue: { bg: '#EFF6FF', fg: '#2563EB', border: '#93C5FD', dot: '#2563EB' },
  orange: { bg: '#FFF7ED', fg: '#EA580C', border: '#FDBA74', dot: '#EA580C' },
  muted: { bg: '#F8FAFC', fg: '#64748B', border: '#CBD5E1', dot: '#94A3B8' },
  charcoal: { bg: '#F1F5F9', fg: '#0F172A', border: '#CBD5E1', dot: '#0F172A' },
};

export default function StatusPill({
  label,
  variant = 'muted',
  pulse = false,
  size = 'md',
  icon,
  style,
}) {
  const v = VARIANTS[variant] || VARIANTS.muted;
  const isSm = size === 'sm';
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!pulse) {
      pulseAnim.setValue(1);
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.45,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();

    return () => loop.stop();
  }, [pulse, pulseAnim]);

  return (
    <View
      style={[
        styles.pill,
        isSm && styles.pillSm,
        { backgroundColor: v.bg, borderColor: v.border },
        style,
      ]}
    >
      {pulse ? (
        <Animated.View
          style={[
            styles.dot,
            isSm && styles.dotSm,
            { backgroundColor: v.dot, transform: [{ scale: pulseAnim }] },
          ]}
        />
      ) : (
        <View
          style={[
            styles.dot,
            isSm && styles.dotSm,
            { backgroundColor: v.dot },
          ]}
        />
      )}
      {icon ? <View style={styles.iconWrap}>{icon}</View> : null}
      <Text style={[styles.text, isSm && styles.textSm, { color: v.fg }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
    gap: 6,
  },
  pillSm: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    gap: 5,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  dotSm: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  iconWrap: {
    marginRight: -2,
  },
  text: {
    ...typography.label,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  textSm: {
    fontSize: 10,
    letterSpacing: 0.2,
  },
});
