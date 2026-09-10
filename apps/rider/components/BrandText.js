import React from 'react';
import { Text, StyleSheet } from 'react-native';
import { colors } from '@nodelink/shared';

export function BrandText({ rider = false, style }) {
  return (
    <Text style={[styles.brand, style]}>
      <Text style={styles.node}>NodeLink</Text>{rider ? <Text style={styles.rider}> Rider</Text> : null}
    </Text>
  );
}

export function ProductByline({ style }) {
  return (
    <Text style={[styles.byline, style]}>
      Product by <Text style={styles.node}>NodeLink</Text> <Text style={styles.global}>Global</Text> <Text style={styles.service}>Service</Text>
    </Text>
  );
}

const styles = StyleSheet.create({
  brand: { fontSize: 15, fontWeight: '700' },
  node: { color: colors.green },
  rider: { color: colors.orange },
  byline: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  global: { color: colors.blue },
  service: { color: colors.orange },
});
