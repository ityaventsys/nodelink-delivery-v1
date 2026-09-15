import { View, Text, StyleSheet } from 'react-native';
import { Stack } from 'expo-router';
import { colors } from '@nodelink/shared';

export default function OrderHistoryScreen() {
  return (
    <View style={styles.safe}>
      <Stack.Screen options={{ title: 'Order history' }} />
      <Text style={styles.title}>Order history</Text>
      <Text style={styles.sub}>View all previous orders</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas, padding: 24 },
  title: { color: colors.charcoal, fontSize: 24, fontWeight: '700', marginTop: 12 },
  sub: { color: colors.muted, fontSize: 15, marginTop: 8 },
});
