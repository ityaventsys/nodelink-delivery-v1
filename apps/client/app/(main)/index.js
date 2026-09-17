import { useEffect } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation, typography } from '../../lib/theme';
import LogoMark from '../../components/LogoMark';
import ProfileIcon from '../../components/ProfileIcon';
import { requestAppPermissions } from '../../lib/permissions';
import { initPush } from '../../lib/push';
import { useOrderDraft } from '../../lib/orderDraft';

export default function HomeScreen() {
  const router = useRouter();
  const { patch } = useOrderDraft();

  useEffect(() => {
    requestAppPermissions().then(() => initPush());
  }, []);

  return (
    <SafeAreaView style={styles.safe}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <LogoMark />
          <Pressable
            style={({ pressed }) => [styles.profileButton, pressed && styles.profileButtonPressed]}
            onPress={() => router.push('/(main)/profile')}
            hitSlop={10}
          >
            <ProfileIcon size={20} color={colors.charcoal} />
          </Pressable>
        </View>

        <View style={styles.headerBlock}>
          <Text style={styles.hello}>Where should it go?</Text>
          <Text style={styles.lead}>Reliable delivery from NodeLink service nodes.</Text>
        </View>

        {/* Primary Hero Card */}
        <Pressable
          style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed]}
          onPress={() => {
            patch({ orderMode: 'send' });
            router.push('/(main)/pickup');
          }}
        >
          <View style={styles.primaryRow}>
            <View style={styles.flex}>
              <View style={styles.kickerPill}>
                <Text style={styles.primaryKicker}>SEND PACKAGE</Text>
              </View>
              <Text style={styles.primaryTitle}>Send a package</Text>
              <Text style={styles.primarySub}>Dispatch bike or van from your nearest service node</Text>
            </View>
            <View style={styles.primaryArrow}>
              <Ionicons name="arrow-forward" size={20} color={colors.green} />
            </View>
          </View>
        </Pressable>

        <Text style={styles.sectionHeader}>QUICK ACTIONS</Text>

        {/* Secondary Action Cards */}
        <View style={styles.actionsList}>
          <Pressable
            style={({ pressed }) => [styles.secondary, pressed && styles.cardPressed]}
            onPress={() => {
              patch({ orderMode: 'receive' });
              router.push('/(main)/send-elsewhere');
            }}
          >
            <View style={[styles.iconBadge, { backgroundColor: colors.softOrange }]}>
              <Ionicons name="cube-outline" size={22} color={colors.orange} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.secondaryTitle}>Receive a package</Text>
              <Text style={styles.secondarySub}>Have a rider bring it from a service node</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.secondary, pressed && styles.cardPressed]}
            onPress={() => router.push('/(main)/track-order')}
          >
            <View style={[styles.iconBadge, { backgroundColor: colors.softBlue }]}>
              <Ionicons name="navigate-outline" size={22} color={colors.blue} />
              <View style={styles.liveDotBadge} />
            </View>
            <View style={styles.flex}>
              <View style={styles.titleWithTag}>
                <Text style={styles.secondaryTitle}>Track an order</Text>
                <View style={styles.liveTag}>
                  <Text style={styles.liveTagText}>LIVE</Text>
                </View>
              </View>
              <Text style={styles.secondarySub}>Real-time GPS status and rider location</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.secondary, pressed && styles.cardPressed]}
            onPress={() => router.push('/(main)/contact-agent')}
          >
            <View style={[styles.iconBadge, { backgroundColor: colors.softGreen }]}>
              <Ionicons name="chatbubbles-outline" size={22} color={colors.green} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.secondaryTitle}>Contact Node Agent</Text>
              <Text style={styles.secondarySub}>Call or chat with your local node agent</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.secondary, pressed && styles.cardPressed]}
            onPress={() => router.push('/(main)/order-history')}
          >
            <View style={[styles.iconBadge, { backgroundColor: colors.softGray }]}>
              <Ionicons name="receipt-outline" size={22} color={colors.charcoal} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.secondaryTitle}>Order History</Text>
              <Text style={styles.secondarySub}>Receipts, past trips, and records</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 20, paddingBottom: 48 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  profileButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    ...elevation.sm,
  },
  profileButtonPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.96 }],
  },
  headerBlock: {
    marginTop: 22,
    marginBottom: 20,
  },
  hello: {
    color: colors.charcoal,
    ...typography.title,
    fontSize: 26,
  },
  lead: {
    color: colors.muted,
    ...typography.body,
    marginTop: 6,
  },
  primary: {
    backgroundColor: colors.green,
    borderRadius: radius.xl,
    padding: 22,
    marginBottom: 24,
    ...elevation.md,
  },
  primaryPressed: {
    opacity: 0.92,
    transform: [{ scale: 0.985 }],
  },
  primaryRow: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  kickerPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.22)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.xs,
    marginBottom: 8,
  },
  primaryKicker: {
    color: colors.white,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  primaryTitle: {
    color: colors.white,
    fontSize: 22,
    fontWeight: '700',
  },
  primarySub: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 13,
    marginTop: 6,
    lineHeight: 18,
  },
  primaryArrow: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 14,
    ...elevation.sm,
  },
  sectionHeader: {
    ...typography.label,
    color: colors.muted,
    fontSize: 11,
    letterSpacing: 0.6,
    marginBottom: 12,
  },
  actionsList: {
    gap: 12,
  },
  secondary: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderLight,
    gap: 14,
    ...elevation.sm,
  },
  cardPressed: {
    backgroundColor: '#F8FAFC',
    transform: [{ scale: 0.985 }],
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  liveDotBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.blue,
    borderWidth: 1.5,
    borderColor: colors.surface,
  },
  secondaryTitle: {
    color: colors.charcoal,
    fontSize: 15,
    fontWeight: '700',
  },
  secondarySub: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 3,
    lineHeight: 16,
  },
  titleWithTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  liveTag: {
    backgroundColor: colors.softBlue,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  liveTagText: {
    color: colors.blue,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
});
