import React from 'react';
import { View, StyleSheet } from 'react-native';
import { colors, radius } from '../lib/theme';

/**
 * Glassmorphic surface for overlay panels, floating headers, and floating action bars.
 * Uses translucent white surface with crisp hairline border.
 * Designed to avoid Android grey box drop-shadow artifacts.
 */
export function GlassPanel({
  children,
  style,
  contentStyle,
  strong = false,
}) {
  const fill = strong ? colors.glassStrong : colors.glass;

  return (
    <View style={[styles.wrap, { backgroundColor: fill }, style]}>
      <View style={[styles.content, contentStyle]}>
        {children}
      </View>
    </View>
  );
}

export default GlassPanel;

const styles = StyleSheet.create({
  wrap: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.75)',
    overflow: 'hidden',
  },
  content: {
    padding: 14,
  },
});
