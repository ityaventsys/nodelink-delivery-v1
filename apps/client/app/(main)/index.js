import { useEffect } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation, typography } from '../../lib/theme';
import LogoMark from '../../components/LogoMark';
import ProfileIcon from '../../components/ProfileIcon';
import StatusPill from '../../components/StatusPill';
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
          <Text style={styles.lead}>Fast, tracked delivery from NodeLink service nodes.</Text>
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
              <View style={styles.kickerRow}>
                <View style={styles.kickerPill}>
                  <Text style={styles.primaryKicker}>SEND PACKAGE</Text>
                </View>
                <View style={styles.fleetTag}>
                  <Ionicons name="bicycle" size={11} color="rgba(255,255,255,0.9)" />
                  <Text style={styles.fleetTagText}>Bike</Text>
                  <Text style={styles.fleetTagDot}>•</Text>
                  <Ionicons name="car" size={11} color="rgba(255,255,255,0.9)" />
                  <Text style={styles.fleetTagText}>Nodesend</Text>
                </View>
              </View>

              <Text style={styles.primaryTitle}>Send a package</Text>
              <Text style={styles.primarySub}>Dispatch a bike or van from your nearest service node</Text>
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
            <View style={[styles.iconBadge, { backgroundColor: '#FFF7ED' }]}>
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
            <View style={[styles.iconBadge, { backgroundColor: '#EFF6FF' }]}>
              <Ionicons name="navigate-outline" size={22} color={colors.blue} />
            </View>
            <View style={styles.flex}>
              <View style={styles.titleWithTag}>
                <Text style={styles.secondaryTitle}>Track an order</Text>
                <StatusPill label="LIVE" variant="blue" pulse size="sm" />
              </View>
              <Text style={styles.secondarySub}>Real-time GPS status and rider location</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.secondary, pressed && styles.cardPressed]}
            onPress={() => router.push('/(main)/contact-agent')}
          >
            <View style={[styles.iconBadge, { backgroundColor: '#F0FDF4' }]}>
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
            <View style={[styles.iconBadge, { backgroundColor: '#F1F5F9' }]}>
              <Ionicons name="receipt-outline" size={22} color={colors.charcoal} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.secondaryTitle}>Order History</Text>
              <Text style={styles.secondarySub}>Receipts, past trips, and delivery records</Text>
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
    borderRadius: radius.xxl,
    padding: 22,
    marginBottom: 24,
    shadowColor: '#008751',
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  primaryPressed: {
    opacity: 0.94,
    transform: [{ scale: 0.985 }],
  },
  primaryRow: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  kickerPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.22)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  primaryKicker: {
    color: colors.white,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  fleetTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.15)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  fleetTagText: {
    color: 'rgba(255,255,255,0.95)',
    fontSize: 10,
    fontWeight: '700',
  },
  fleetTagDot: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 8,
  },
  primaryTitle: {
    color: colors.white,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  primarySub: {
    color: 'rgba(255,255,255,0.92)',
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
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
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
    borderRadius: radius.xl,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    gap: 14,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  cardPressed: {
    backgroundColor: '#F8FAFC',
    transform: [{ scale: 0.985 }],
  },
  iconBadge: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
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
});
