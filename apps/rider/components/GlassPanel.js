import React from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { BlurView } from 'expo-blur';
import { colors, radius, blur as blurTokens } from '../lib/theme';

/**
 * Glass morphism panel — use over maps / chrome, not form bodies.
 * Falls back to translucent white on Android when blur is weak.
 * No drop shadow (avoids grey halo on light UI).
 */
export function GlassPanel({
  children,
  style,
  contentStyle,
  intensity = blurTokens.medium,
  tint = 'light',
  strong = false,
}) {
  const fill = strong ? colors.glassStrong : colors.glass;

  const flatStyle = StyleSheet.flatten(style) || {};
  const customRadius = flatStyle.borderRadius !== undefined ? { borderRadius: flatStyle.borderRadius } : null;

  return (
    <View style={[styles.wrap, style]}>
      {Platform.OS === 'ios' ? (
        <BlurView intensity={intensity} tint={tint} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: fill }]} />
      )}
      {Platform.OS === 'ios' ? (
        <View style={[StyleSheet.absoluteFill, styles.iosWash, { backgroundColor: fill }]} />
      ) : null}
      <View style={[styles.border, customRadius, { flex: style?.flex === 1 ? 1 : undefined }, contentStyle]}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.glass,
  },
  iosWash: {
    opacity: 0.55,
  },
  border: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
    borderRadius: radius.lg,
  },
});
