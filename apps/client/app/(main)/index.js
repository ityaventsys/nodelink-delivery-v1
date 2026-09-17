import { useEffect } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius } from '@nodelink/shared';
import LogoMark from '../../components/LogoMark';
import ProfileIcon from '../../components/ProfileIcon';
import { requestAppPermissions } from '../../lib/permissions';
import { initPush } from '../../lib/push';
import { useOrderDraft } from '../../lib/orderDraft';

export default function HomeScreen() {
  const router = useRouter();
  const { patch } = useOrderDraft();

  // Ask for every runtime permission the app ever needs right here, once,
  // rather than letting each screen prompt for its own the first time it's
  // needed — see lib/permissions.js. initPush() (real FCM token
  // registration, Android only for now) runs after — it's harmless either
  // order, but the notification permission it depends on is requested in
  // the same batch just above.
  useEffect(() => {
    requestAppPermissions().then(() => initPush());
  }, []);

  return (
    <SafeAreaView style={styles.safe}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.topBar}>
          <LogoMark />
          <Pressable
            style={styles.profileButton}
            onPress={() => router.push('/(main)/profile')}
            hitSlop={8}
          >
            <ProfileIcon size={20} color={colors.charcoal} />
          </Pressable>
        </View>
        <Text style={styles.hello}>Where should it go?</Text>
        <Text style={styles.lead}>Pickup from a service node. Track like a receipt.</Text>

        <Pressable
          style={styles.primary}
          onPress={() => {
            patch({ orderMode: 'send' });
            router.push('/(main)/pickup');
          }}
        >
          <View style={styles.primaryRow}>
            <View style={styles.flex}>
              <Text style={styles.primaryKicker}>NEW ORDER</Text>
              <Text style={styles.primaryTitle}>Send a package</Text>
              <Text style={styles.primarySub}>Use your location or drop a pin on the map</Text>
            </View>
            <View style={styles.primaryArrow}>
              <Text style={styles.primaryArrowText}>→</Text>
            </View>
          </View>
        </Pressable>

        <Pressable
          style={styles.secondary}
          onPress={() => {
            patch({ orderMode: 'receive' });
            router.push('/(main)/send-elsewhere');
          }}
        >
          <View style={styles.flex}>
            <Text style={styles.secondaryTitle}>Receive a package</Text>
            <Text style={styles.secondarySub}>Have a rider bring it to you from a service node</Text>
          </View>
          <Text style={styles.chev}>›</Text>
        </Pressable>

        <Pressable style={styles.secondary} onPress={() => router.push('/(main)/track-order')}>
          <View style={styles.liveDot} />
          <View style={styles.flex}>
            <Text style={styles.secondaryTitle}>Track an order</Text>
            <Text style={styles.secondarySub}>Live status over Realtime</Text>
          </View>
          <Text style={styles.chev}>›</Text>
        </Pressable>

        <Pressable style={styles.secondary} onPress={() => router.push('/(main)/contact-agent')}>
          <View style={styles.flex}>
            <Text style={styles.secondaryTitle}>Contact Node Agent</Text>
            <Text style={styles.secondarySub}>Contact an agent in your service node</Text>
          </View>
          <Text style={styles.chev}>›</Text>
        </Pressable>

        <Pressable style={styles.secondary} onPress={() => router.push('/(main)/order-history')}>
          <View style={styles.flex}>
            <Text style={styles.secondaryTitle}>View Order History</Text>
            <Text style={styles.secondarySub}>View all previous orders</Text>
          </View>
          <Text style={styles.chev}>›</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  scroll: { padding: 24, paddingBottom: 48 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  profileButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  primaryRow: { flexDirection: 'row', alignItems: 'center' },
  primaryArrow: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  primaryArrowText: { color: colors.white, fontSize: 18, fontWeight: '700' },
  secondary: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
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
