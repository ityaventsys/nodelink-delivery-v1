import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors, typography } from '../lib/theme';

function initials(name) {
  return (name || 'Rider')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

/**
 * @param {'xs'|'sm'|'md'|'lg'} [size]
 * @param {string} [tone] - green | blue | orange
 */
export function Avatar({ name, size = 'md', tone = 'green', style }) {
  const dim = { xs: 32, sm: 40, md: 46, lg: 84 }[size] || 46;
  const fontSize = { xs: 12, sm: 14, md: 16, lg: 28 }[size] || 16;
  const bg = { green: colors.green, blue: colors.blue, orange: colors.orange }[tone] || colors.green;

  return (
    <View style={[styles.base, { width: dim, height: dim, borderRadius: dim / 2, backgroundColor: bg }, style]}>
      <Text style={[styles.text, { fontSize }]}>{initials(name)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    ...typography.bodyStrong,
    color: colors.white,
  },
});
