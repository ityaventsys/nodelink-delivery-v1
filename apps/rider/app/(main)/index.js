import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Stack } from 'expo-router';
import { colors, radius } from '@nodelink/shared';

export default function RiderHome() {
  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Rider' }} />
      <Text style={styles.title}>Clock into a node</Text>
      <Text style={styles.body}>
        Presence writes must go through an RPC. The client app only sees a count, never raw
        rider_node_presence rows.
      </Text>
      <Pressable style={styles.cta}>
        <Text style={styles.ctaText}>Go online</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.surface, padding: 24 },
  title: { color: colors.navy, fontSize: 24, fontWeight: '700', marginBottom: 12 },
  body: { color: colors.muted, lineHeight: 22, marginBottom: 24 },
  cta: { backgroundColor: colors.teal, borderRadius: radius.md, padding: 16, alignItems: 'center' },
  ctaText: { color: colors.white, fontWeight: '600' },
});
