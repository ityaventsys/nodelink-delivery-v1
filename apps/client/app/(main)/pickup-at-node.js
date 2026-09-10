import { View, Text, StyleSheet } from 'react-native';
import { Stack } from 'expo-router';
import { colors } from '@nodelink/shared';

export default function PickupAtNodeScreen() {
  return (
    <View style={styles.safe}>
      <Stack.Screen options={{ title: 'Pick up at a node' }} />
      <Text style={styles.title}>Pick up at a node</Text>
      <Text style={styles.sub}>Drop a parcel at the nearest node</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas, padding: 24 },
  title: { color: colors.charcoal, fontSize: 24, fontWeight: '700', marginTop: 12 },
  sub: { color: colors.muted, fontSize: 15, marginTop: 8 },
});
