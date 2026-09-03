import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius } from '@nodelink/shared';
import LogoMark from '../../components/LogoMark';

export default function HomeScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safe}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <LogoMark />
        <Text style={styles.hello}>Where should it go?</Text>
        <Text style={styles.lead}>Pickup from a service node. Track like a receipt.</Text>

        <Pressable style={styles.primary} onPress={() => router.push('/(main)/pickup')}>
          <Text style={styles.primaryKicker}>NEW ORDER</Text>
          <Text style={styles.primaryTitle}>Send a package</Text>
          <Text style={styles.primarySub}>Use your location or drop a pin on the map</Text>
        </Pressable>

        <Pressable style={styles.secondary} onPress={() => router.push('/(main)/track-order')}>
          <View style={styles.liveDot} />
          <View style={styles.flex}>
            <Text style={styles.secondaryTitle}>Track an order</Text>
            <Text style={styles.secondarySub}>Live status over Realtime</Text>
          </View>
          <Text style={styles.chev}>›</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.lightGray },
  scroll: { padding: 24, paddingBottom: 48 },
  hello: {
    color: colors.charcoal,
    fontSize: 28,
    fontWeight: '700',
    marginTop: 28,
  },
  lead: { color: colors.muted, fontSize: 16, marginTop: 8, marginBottom: 28 },
  primary: {
    backgroundColor: colors.green,
    borderRadius: radius.lg,
    padding: 24,
    marginBottom: 16,
  },
  primaryKicker: {
    color: colors.white,
    opacity: 0.8,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  primaryTitle: { color: colors.white, fontSize: 24, fontWeight: '700', marginTop: 8 },
  primarySub: { color: colors.white, opacity: 0.9, marginTop: 8, lineHeight: 22 },
  secondary: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  liveDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.blue,
  },
  flex: { flex: 1 },
  secondaryTitle: { color: colors.charcoal, fontSize: 17, fontWeight: '700' },
  secondarySub: { color: colors.muted, marginTop: 4 },
  chev: { color: colors.muted, fontSize: 28, lineHeight: 28 },
});
