import { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, Modal } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation, typography } from '../../lib/theme';
import LogoMark from '../../components/LogoMark';
import ProfileIcon from '../../components/ProfileIcon';
import StatusPill from '../../components/StatusPill';
import { requestAppPermissions } from '../../lib/permissions';
import { initPush } from '../../lib/push';
import { useOrderDraft } from '../../lib/orderDraft';
import PendingOrderCard from '../../components/PendingOrderCard';

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { patch } = useOrderDraft();
  const [fleetModalVisible, setFleetModalVisible] = useState(false);

  function handleSelectFleet(vehicleType) {
    setFleetModalVisible(false);
    patch({ orderMode: 'send', vehicleType });
    router.push('/(main)/pickup');
  }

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

        {/* An order still waiting for a rider — send the customer back to tracking */}
        <PendingOrderCard style={{ marginTop: 16, marginBottom: 0 }} />

        <View style={styles.headerBlock}>
          <Text style={styles.hello}>Where should it go?</Text>
          <Text style={styles.lead}>Fast, tracked delivery from NodeLink service nodes.</Text>
        </View>

        {/* Primary Hero Card */}
        <Pressable
          style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed]}
          onPress={() => {
            setFleetModalVisible(true);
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
                  <Text style={styles.fleetTagText}>NodeSend</Text>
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
              <Text style={styles.secondarySub}>Have a courier bring it from a service node</Text>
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
              <Text style={styles.secondarySub}>Real-time GPS status and courier location</Text>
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

      {/* Fleet Selection Bottom Sheet Modal */}
      <Modal
        visible={fleetModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setFleetModalVisible(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setFleetModalVisible(false)}
        >
          <Pressable
            style={[styles.modalSheet, { paddingBottom: 36 + insets.bottom }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalDragHandle} />

            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Choose Delivery Fleet</Text>
              <Text style={styles.modalSubtitle}>
                Select vehicle capacity for your package
              </Text>
            </View>

            <View style={styles.modalFleetList}>
              {/* Bike Card */}
              <Pressable
                style={({ pressed }) => [
                  styles.modalFleetCard,
                  pressed && styles.modalFleetCardPressed,
                ]}
                onPress={() => handleSelectFleet('BIKE')}
              >
                <View style={[styles.modalFleetIconWrap, { backgroundColor: '#F0FDF4' }]}>
                  <Ionicons name="bicycle" size={24} color={colors.green} />
                </View>
                <View style={styles.flex}>
                  <View style={styles.modalFleetTitleRow}>
                    <Text style={styles.modalFleetTitle}>Bike</Text>
                    <View style={styles.modalFleetBadge}>
                      <Text style={styles.modalFleetBadgeText}>Up to 25kg</Text>
                    </View>
                  </View>
                  <Text style={styles.modalFleetDesc}>
                    Courier motorcycle for parcels, food, documents & everyday boxed items.
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
              </Pressable>

              {/* NodeSend Card */}
              <Pressable
                style={({ pressed }) => [
                  styles.modalFleetCard,
                  pressed && styles.modalFleetCardPressed,
                ]}
                onPress={() => handleSelectFleet('NODESEND')}
              >
                <View style={[styles.modalFleetIconWrap, { backgroundColor: '#EFF6FF' }]}>
                  <Ionicons name="car" size={24} color={colors.blue} />
                </View>
                <View style={styles.flex}>
                  <View style={styles.modalFleetTitleRow}>
                    <Text style={styles.modalFleetTitle}>NodeSend</Text>
                    <View style={[styles.modalFleetBadge, { backgroundColor: '#EFF6FF' }]}>
                      <Text style={[styles.modalFleetBadgeText, { color: colors.blue }]}>Above 25kg</Text>
                    </View>
                  </View>
                  <Text style={styles.modalFleetDesc}>
                    Dedicated logistics fleet for heavy cargo, bulk boxes & large shipments.
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.subtle} />
              </Pressable>
            </View>

            <Pressable
              style={styles.modalCloseBtn}
              onPress={() => setFleetModalVisible(false)}
            >
              <Text style={styles.modalCloseText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 36,
    ...elevation.lg,
  },
  modalDragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 16,
  },
  modalHeader: {
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.charcoal,
  },
  modalSubtitle: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 4,
  },
  modalFleetList: {
    gap: 12,
    marginBottom: 20,
  },
  modalFleetCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: radius.xl,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: colors.border,
    gap: 14,
  },
  modalFleetCardPressed: {
    backgroundColor: '#F1F5F9',
    transform: [{ scale: 0.985 }],
  },
  modalFleetIconWrap: {
    width: 50,
    height: 50,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalFleetTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  modalFleetTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.charcoal,
  },
  modalFleetBadge: {
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  modalFleetBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.green,
  },
  modalFleetDesc: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 16,
  },
  modalCloseBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: radius.pill,
    backgroundColor: '#F1F5F9',
  },
  modalCloseText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.charcoal,
  },
});
