import { useEffect, useState, useRef } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, Modal } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation, typography } from '../../lib/theme';
import LogoMark from '../../components/LogoMark';
import ProfileIcon from '../../components/ProfileIcon';
import StatusPill from '../../components/StatusPill';
import { requestAppPermissions } from '../../lib/permissions';
import { initPush } from '../../lib/push';
import { useOrderDraft } from '../../lib/orderDraft';
import { useRideDraft } from '../../lib/rideDraft';
import PendingOrderCard from '../../components/PendingOrderCard';
import ActiveRideBanner from '../../components/ride/ActiveRideBanner';
import ModeSwitchPill from '../../components/ride/ModeSwitchPill';
import WhereToCard from '../../components/ride/WhereToCard';

const INITIAL_REGION = {
  latitude: 9.0765,
  longitude: 7.4764,
  latitudeDelta: 0.04,
  longitudeDelta: 0.04,
};

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { patch } = useOrderDraft();
  const { draft: rideDraft, setMode } = useRideDraft();
  const [fleetModalVisible, setFleetModalVisible] = useState(false);
  const mapRef = useRef(null);

  const activeMode = rideDraft.activeMode || 'ride';

  function handleSelectFleet(vehicleType) {
    setFleetModalVisible(false);
    patch({ orderMode: 'send', vehicleType });
    router.push('/(main)/pickup');
  }

  useEffect(() => {
    requestAppPermissions().then(() => initPush());
  }, []);

  return (
    <View style={styles.rootContainer}>
      <Stack.Screen options={{ headerShown: false }} />

      {activeMode === 'ride' ? (
        /* ==================== RIDE-HAILING MODE ==================== */
        <View style={styles.rideContainer}>
          {/* Background Map View */}
          <MapView
            ref={mapRef}
            provider={PROVIDER_GOOGLE}
            style={styles.map}
            initialRegion={INITIAL_REGION}
            showsUserLocation
            showsCompass={false}
          >
            {/* Live Pickup Indicator */}
            <Marker
              coordinate={{
                latitude: rideDraft.pickupLat || INITIAL_REGION.latitude,
                longitude: rideDraft.pickupLng || INITIAL_REGION.longitude,
              }}
              title="Pickup Point"
            >
              <View style={styles.mapPickupDot}>
                <View style={styles.innerDot} />
              </View>
            </Marker>
          </MapView>

          {/* Floating Top Bar with Mode Switcher & Profile */}
          <SafeAreaView style={styles.floatingTopArea} edges={['top']}>
            <View style={styles.topRow}>
              <LogoMark />

              <ModeSwitchPill
                mode={activeMode}
                onSelectMode={(m) => setMode(m)}
              />

              <Pressable
                style={({ pressed }) => [styles.profileButton, pressed && styles.profileButtonPressed]}
                onPress={() => router.push('/(main)/profile')}
                hitSlop={10}
              >
                <ProfileIcon size={20} color={colors.charcoal} />
              </Pressable>
            </View>

            {/* Banners for Active Ride or Pending Delivery */}
            <View style={styles.bannersWrap}>
              <ActiveRideBanner style={{ marginBottom: 8 }} />
              <PendingOrderCard style={{ marginBottom: 8 }} />
            </View>
          </SafeAreaView>

          {/* Bottom "Where to?" Sheet */}
          <View style={[styles.bottomCardWrap, { paddingBottom: insets.bottom + 10 }]}>
            <WhereToCard />
          </View>
        </View>
      ) : (
        /* ==================== SEND PACKAGE MODE ==================== */
        <SafeAreaView style={styles.safe}>
          <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
            {/* Top Bar with Mode Switcher */}
            <View style={styles.topBar}>
              <LogoMark />

              <ModeSwitchPill
                mode={activeMode}
                onSelectMode={(m) => setMode(m)}
              />

              <Pressable
                style={({ pressed }) => [styles.profileButton, pressed && styles.profileButtonPressed]}
                onPress={() => router.push('/(main)/profile')}
                hitSlop={10}
              >
                <ProfileIcon size={20} color={colors.charcoal} />
              </Pressable>
            </View>

            {/* Banners */}
            <ActiveRideBanner style={{ marginTop: 14, marginBottom: 0 }} />
            <PendingOrderCard style={{ marginTop: 10, marginBottom: 0 }} />

            <View style={styles.headerBlock}>
              <Text style={styles.hello}>Where should it go?</Text>
              <Text style={styles.lead}>Fast, tracked delivery from NodeLink service nodes.</Text>
            </View>

            {/* Primary Hero Card */}
            <Pressable
              style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed]}
              onPress={() => setFleetModalVisible(true)}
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
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  rideContainer: {
    flex: 1,
  },
  map: {
    ...StyleSheet.absoluteFillObject,
  },
  mapPickupDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    elevation: 3,
  },
  innerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  floatingTopArea: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  bannersWrap: {
    marginTop: 6,
  },
  bottomCardWrap: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 20, paddingBottom: 48 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  profileButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.small,
  },
  profileButtonPressed: {
    backgroundColor: colors.canvas,
    transform: [{ scale: 0.96 }],
  },
  headerBlock: {
    marginTop: 20,
    marginBottom: 16,
  },
  hello: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.charcoal,
    letterSpacing: -0.5,
  },
  lead: {
    fontSize: 14,
    color: colors.muted,
    marginTop: 4,
    lineHeight: 20,
  },
  primary: {
    backgroundColor: colors.green,
    borderRadius: radius.xxl,
    padding: 20,
    ...elevation.medium,
  },
  primaryPressed: {
    opacity: 0.95,
    transform: [{ scale: 0.99 }],
  },
  primaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  flex: { flex: 1 },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  kickerPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  primaryKicker: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: 0.8,
  },
  fleetTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  fleetTagText: {
    fontSize: 11,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.9)',
  },
  fleetTagDot: {
    fontSize: 10,
    color: 'rgba(255, 255, 255, 0.6)',
  },
  primaryTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: -0.3,
  },
  primarySub: {
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.85)',
    marginTop: 4,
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
    ...elevation.small,
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.subtle,
    letterSpacing: 1,
    marginTop: 28,
    marginBottom: 12,
  },
  actionsList: {
    gap: 12,
  },
  secondary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    padding: 16,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 14,
    ...elevation.small,
  },
  cardPressed: {
    backgroundColor: colors.canvas,
    transform: [{ scale: 0.99 }],
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWithTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  secondaryTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.charcoal,
  },
  secondarySub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
    lineHeight: 16,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    padding: 20,
    ...elevation.high,
  },
  modalDragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    alignSelf: 'center',
    marginBottom: 16,
  },
  modalHeader: {
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.charcoal,
    letterSpacing: -0.3,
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
