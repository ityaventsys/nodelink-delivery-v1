import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Alert,
  Linking,
  Modal,
  TextInput,
  Switch,
  AppState,
  Platform,
} from 'react-native';
import Constants from 'expo-constants';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { colors, spacing, radius, typography, icons, elevation } from '../../lib/theme';
import { Button } from '../../components/Button';
import { Avatar } from '../../components/Avatar';
import { StatusPill } from '../../components/StatusPill';
import { AccountSkeleton } from '../../components/Skeleton';
import { useTabBarClearance } from '../../components/FloatingTabBar';
import { getState, subscribe, checkOut as clearLocalCheckOut, setActiveOrder } from '../../lib/riderState';
import { session } from '../../lib/session';
import { presenceStore } from '../../lib/presenceStore';
import { checkOut as checkOutPresence } from '../../lib/presence';
import { supabase } from '../../lib/supabaseClient';
import { fetchRiderLiveProfile } from '../../lib/riderProfile';
import {
  DOCUMENTS_REMINDER_DAYS,
  daysUntilDocumentsExpire,
  formatDocumentsDate,
  scheduleDocumentsReminder,
} from '../../lib/documentsExpiry';
import { ensureRiderSession } from '../../lib/authSession';
import { unregisterDeviceToken } from '../../lib/deviceToken';
import { setSosVisibility, useSosVisibility } from '../../lib/sos/visibility';
import {
  isOverlaySupported,
  hasOverlayPermission,
  openOverlayPermissionSettings,
  getOverlayPreference,
  enableOverlay,
  disableOverlay,
} from '../../lib/overlayBubble';
import { openLegalPage } from '../../lib/legal';
import {
  fetchAccountDeletionStatus,
  requestAccountDeletion,
  cancelAccountDeletion,
} from '../../lib/accountDeletion';

function SettingsRow({ icon, iconColor, label, subtitle, value, onPress, isLast = false }) {
  const handlePress = () => {
    if (onPress) {
      Haptics.selectionAsync().catch(() => {});
      onPress();
    }
  };

  return (
    <>
      <Pressable
        onPress={handlePress}
        disabled={!onPress}
        style={({ pressed }) => [styles.row, pressed && onPress && styles.rowPressed]}
      >
        <View style={[styles.rowIconBox, { backgroundColor: `${iconColor}15` }]}>
          <Ionicons name={icon} size={20} color={iconColor} />
        </View>
        <View style={styles.rowCopy}>
          <Text style={styles.rowLabel}>{label}</Text>
          {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
        </View>
        {value ? <Text style={styles.rowValue}>{value}</Text> : null}
        {onPress ? <Ionicons name="chevron-forward" size={16} color="#94A3B8" /> : null}
      </Pressable>
      {!isLast && <View style={styles.divider} />}
    </>
  );
}

const SOS_OPTIONS = [
  { mode: 'auto', label: 'In transit' },
  { mode: 'always', label: 'Always' },
  { mode: 'hidden', label: 'Hidden' },
];

const SOS_HINTS = {
  auto: 'The SOS button appears only while you are carrying a parcel (picked up or in transit).',
  always: 'The SOS button stays on screen whenever you are signed in.',
  hidden: 'The SOS button is hidden. It still appears if an alert is already open.',
};

function SosVisibilityRow() {
  const mode = useSosVisibility();
  return (
    <View style={styles.sosRow}>
      <View style={styles.sosHead}>
        <View style={[styles.rowIconBox, { backgroundColor: '#DC262615' }]}>
          <Ionicons name="warning-outline" size={20} color="#DC2626" />
        </View>
        <View style={styles.rowCopy}>
          <Text style={styles.rowLabel}>Emergency SOS button</Text>
          <Text style={styles.rowSubtitle}>{SOS_HINTS[mode]}</Text>
        </View>
      </View>
      <View style={styles.sosSegments} accessibilityRole="radiogroup">
        {SOS_OPTIONS.map((opt) => {
          const selected = mode === opt.mode;
          return (
            <Pressable
              key={opt.mode}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setSosVisibility(opt.mode);
              }}
              style={[styles.sosSegment, selected && styles.sosSegmentActive]}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
            >
              <Text style={[styles.sosSegmentText, selected && styles.sosSegmentTextActive]}>{opt.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function OverlayBubbleRow() {
  const [enabled, setEnabled] = useState(false);
  // Set while the rider is away in Android settings granting the permission.
  const awaitingPermission = useRef(false);

  useEffect(() => {
    getOverlayPreference().then((pref) => setEnabled(pref && hasOverlayPermission()));
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active' || !awaitingPermission.current) return;
      awaitingPermission.current = false;
      enableOverlay().then((result) => setEnabled(result === 'enabled'));
    });
    return () => sub.remove();
  }, []);

  const handleToggle = async (next) => {
    Haptics.selectionAsync().catch(() => {});
    if (!next) {
      setEnabled(false);
      await disableOverlay();
      return;
    }
    const result = await enableOverlay();
    if (result === 'enabled') {
      setEnabled(true);
      return;
    }
    if (result === 'needs_permission') {
      Alert.alert(
        'Allow display over other apps',
        'To show the NodeLink icon on top of other apps, turn on "Allow display over other apps" for NodeLink Rider on the next screen.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Open Settings',
            onPress: () => {
              awaitingPermission.current = true;
              openOverlayPermissionSettings();
            },
          },
        ]
      );
    }
  };

  return (
    <View style={styles.row}>
      <View style={[styles.rowIconBox, { backgroundColor: '#10B98115' }]}>
        <Ionicons name="albums-outline" size={20} color="#10B981" />
      </View>
      <View style={styles.rowCopy}>
        <Text style={styles.rowLabel}>Floating NodeLink icon</Text>
        <Text style={styles.rowSubtitle}>
          Keeps a NodeLink icon on top of other apps so you can jump back in one tap. Stays on until you sign out.
        </Text>
      </View>
      <Switch
        value={enabled}
        onValueChange={handleToggle}
        trackColor={{ false: '#CBD5E1', true: '#6EE7B7' }}
        thumbColor={enabled ? '#10B981' : '#F8FAFC'}
      />
    </View>
  );
}

// A job-offer push can't reach an app the phone's battery manager has
// force-stopped (common on Tecno, Infinix, Xiaomi) — portal 2026-10-03.
function openBatterySettings() {
  Alert.alert(
    'Keep job alerts working',
    'Some phones stop NodeLink Rider in the background to save battery, and then new job offers cannot ring.\n\nOn the next screen, find NodeLink Rider and choose "Don\'t optimise" / "Unrestricted". If your phone has an "Auto-start" setting, allow it for NodeLink Rider too.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Open Settings',
        onPress: () => {
          Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS').catch(() =>
            Linking.openSettings().catch(() => {})
          );
        },
      },
    ]
  );
}

function formatRequestDate(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Account → Request account deletion. An admin approves it on the portal. */
function AccountDeletionRow() {
  const [request, setRequest] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetchAccountDeletionStatus()
      .then((row) => {
        if (!cancelled) setRequest(row);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const run = async (action) => {
    try {
      setRequest(await action());
    } catch (err) {
      Alert.alert('Something went wrong', err?.message || 'Please try again.');
    }
  };

  const pending = request?.status === 'requested';
  const requestedOn = formatRequestDate(request?.requested_at);

  let subtitle = 'Ask NodeLink to close your account and remove your data';
  if (pending) {
    subtitle = requestedOn ? `Requested on ${requestedOn}. Tap to withdraw.` : 'Requested. Tap to withdraw.';
  } else if (request?.status === 'declined') {
    subtitle = request.decision_note ? `Declined: ${request.decision_note}` : 'Your last request was declined';
  }

  const handlePress = () => {
    if (pending) {
      Alert.alert(
        'Deletion requested',
        'NodeLink is reviewing your request. You can keep using the app until it is approved.',
        [
          { text: 'Keep request', style: 'cancel' },
          { text: 'Withdraw request', onPress: () => run(cancelAccountDeletion) },
        ]
      );
      return;
    }
    Alert.alert(
      'Request account deletion?',
      'NodeLink will review your request. It cannot be approved while you have a job in progress, unpaid commission or a remittance under review.\n\nOnce approved, your account is closed and you are signed out.',
      [
        { text: 'What is deleted?', onPress: () => openLegalPage('deleteAccount') },
        { text: 'Cancel', style: 'cancel' },
        { text: 'Request deletion', style: 'destructive', onPress: () => run(() => requestAccountDeletion()) },
      ]
    );
  };

  return (
    <SettingsRow
      icon="trash-outline"
      iconColor="#DC2626"
      label="Request account deletion"
      subtitle={subtitle}
      onPress={handlePress}
      isLast
    />
  );
}

const SAFETY_RULES = [
  {
    icon: 'shield-checkmark',
    color: '#10B981',
    title: 'Gear & Helmet Protection',
    desc: 'Always wear a certified safety helmet and reflective protective gear whenever riding.',
  },
  {
    icon: 'cube',
    color: '#3B82F6',
    title: 'Package Seal Verification',
    desc: 'Inspect parcel seal and condition with the merchant before hitting "Start Trip".',
  },
  {
    icon: 'cash',
    color: '#F59E0B',
    title: 'COD Cash Security',
    desc: 'Collect cash before handing over goods on COD orders and keep cash stored securely.',
  },
  {
    icon: 'navigate',
    color: '#8B5CF6',
    title: 'Live Route GPS Adherence',
    desc: 'Follow the designated in-app route. NodeLink monitors delivery corridors in real time.',
  },
  {
    icon: 'call',
    color: '#EF4444',
    title: 'Safety Dispatch & Support',
    desc: 'In case of road incident, emergency, or hostile customer, immediately report via the Support desk.',
  },
];

export default function AccountScreen() {
  const tabBarClearance = useTabBarClearance();
  const insets = useSafeAreaInsets();
  const [sessionData, setSessionData] = useState(null);
  const [state, setState] = useState(getState());
  const [signOutLoading, setSignOutLoading] = useState(false);
  const [safetyModalVisible, setSafetyModalVisible] = useState(false);
  const [stats, setStats] = useState({ completedTrips: 0, rating: null, ratingCount: null });
  const [documentsValidUntil, setDocumentsValidUntil] = useState(null);



  // Load session and fetch live authentic rider profile from production database
  useEffect(() => {
    let isMounted = true;

    async function loadProfile() {
      const sess = await session.get();
      if (!isMounted) return;
      setSessionData(sess);

      try {
        const liveProfile = await fetchRiderLiveProfile(sess?.riderId, sess?.phone);
        if (isMounted && liveProfile) {
          if (liveProfile.full_name || liveProfile.first_name) {
            const realFullName =
              liveProfile.full_name ||
              `${liveProfile.first_name || ''} ${liveProfile.last_name || ''}`.trim() ||
              liveProfile.first_name;
            setSessionData((prev) => ({
              ...prev,
              name: realFullName,
              first_name: liveProfile.first_name,
              last_name: liveProfile.last_name,
              full_name: realFullName,
              phone: liveProfile.phone || prev?.phone,
            }));
          }
          if (liveProfile.documents_valid_until) {
            setDocumentsValidUntil(liveProfile.documents_valid_until);
            scheduleDocumentsReminder(liveProfile.documents_valid_until);
          }
          setStats({
            completedTrips: liveProfile.completed_trips || 0,
            rating: liveProfile.rating != null ? Number(liveProfile.rating).toFixed(1) : null,
            ratingCount: liveProfile.rating_count ?? null,
          });
        }
      } catch (err) {
        console.warn('[Account] live profile fetch error:', err);
      }
    }

    loadProfile();
    presenceStore.get().then((storedNode) => {
      if (storedNode) {
        setState((prev) => (prev.currentNode ? prev : { ...prev, currentNode: storedNode }));
      }
    }).catch(() => {});
    return subscribe(setState);
  }, []);



  const handleSignOut = async () => {
    if (state.activeOrder) {
      const sessionValid = await ensureRiderSession().catch(() => false);
      if (sessionValid) {
        Alert.alert(
          'Active job in progress',
          'Finish your active delivery before signing out. You can close the app and continue later.',
          [{ text: 'OK' }]
        );
        return;
      }
      // Session is already invalid (e.g. failed mid-delivery), so there is no
      // way to finish the active order from here. Don't trap the rider.
      setActiveOrder(null);
    }

    if (state.currentNode) {
      Alert.alert(
        'Active node check-in',
        `You are currently checked in at "${state.currentNode.name}". You must check out from this service node before signing out of NodeLink.\n\nWould you like to check out and sign out now?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Check out & Sign out',
            style: 'destructive',
            onPress: async () => {
              setSignOutLoading(true);
              try {
                await checkOutPresence(sessionData);
              } catch (err) {
                console.warn('Presence exit error:', err);
              }
              clearLocalCheckOut();
              await presenceStore.clear().catch(() => {});
              await session.clear();
              setSignOutLoading(false);
              router.replace('/(auth)/welcome');
            },
          },
        ]
      );
      return;
    }

    Alert.alert(
      'Sign out',
      'Are you sure you want to sign out of NodeLink Rider?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: 'destructive',
          onPress: async () => {
            setSignOutLoading(true);
            await unregisterDeviceToken();
            await supabase.auth.signOut().catch(() => {});
            await presenceStore.clear().catch(() => {});
            await session.clear();
            setSignOutLoading(false);
            router.replace('/(auth)/welcome');
          },
        },
      ]
    );
  };

  if (!sessionData) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.content}>
          <AccountSkeleton />
        </View>
      </SafeAreaView>
    );
  }

  const presence = state.activeOrder
    ? { label: 'On delivery', variant: 'orange', pulse: true, detail: 'Active delivery in progress', color: colors.orange }
    : state.currentNode
      ? {
          label: 'Available',
          variant: 'green',
          pulse: true,
          detail: state.currentNode.name,
          color: colors.green,
        }
      : { label: 'Offline', variant: 'muted', pulse: false, detail: 'Not checked in', color: colors.muted };

  // Determine displayed rider name (full name, authentic profile)
  const rawFullName = sessionData.full_name || sessionData.name || '';
  const isGeneric = !rawFullName || rawFullName.toLowerCase() === 'rider' || rawFullName.startsWith('Rider(') || rawFullName.startsWith('Rider ');
  const displayName = !isGeneric && rawFullName.trim()
    ? rawFullName.trim()
    : (sessionData.first_name ? `${sessionData.first_name} ${sessionData.last_name || ''}`.trim() : (sessionData.phone ? `Partner (${sessionData.phone.slice(-4)})` : 'Verified Partner'));

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarClearance + spacing.xl }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Top Header */}
        <View style={styles.headerRow}>
          <Text style={styles.pageTitle}>Account</Text>
          <View style={styles.activeTag}>
            <View style={[styles.activeDot, { backgroundColor: presence.color }]} />
            <Text style={styles.activeTagText}>{presence.label}</Text>
          </View>
        </View>

        {/* Sleek Executive Rider Profile Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={styles.avatarWrap}>
              <Avatar name={displayName} size="md" tone="green" />
              <View style={[styles.onlineBadge, { backgroundColor: presence.color }]} />
            </View>
            <View style={styles.heroCopy}>
              <View style={styles.heroNameRow}>
                <Text style={styles.heroName} numberOfLines={1}>
                  {displayName}
                </Text>
                <View style={styles.verifiedBadge}>
                  <Ionicons name="shield-checkmark" size={11} color="#059669" />
                  <Text style={styles.verifiedLabel}>VERIFIED</Text>
                </View>
              </View>

              <View style={styles.phoneRow}>
                <Ionicons name="call-outline" size={12} color="#64748B" />
                <Text style={styles.heroPhone}>{sessionData.phone || 'Phone verified'}</Text>
              </View>
            </View>
          </View>

          {/* Integrated Quick-Metrics Row */}
          <View style={styles.statsRow}>
            <View style={styles.statCol}>
              <View style={styles.statIconRow}>
                <Ionicons name="star" size={12} color="#F59E0B" />
                <Text style={styles.statVal}>{stats.rating != null ? stats.rating : '—'}</Text>
              </View>
              <Text style={styles.statLbl}>
                {stats.ratingCount != null
                  ? `RATING · ${stats.ratingCount} ${stats.ratingCount === 1 ? 'REVIEW' : 'REVIEWS'}`
                  : 'RATING'}
              </Text>
            </View>

            <View style={styles.statDivider} />

            <View style={styles.statCol}>
              <View style={styles.statIconRow}>
                <Ionicons name="bicycle" size={13} color="#059669" />
                <Text style={styles.statVal}>{stats.completedTrips}</Text>
              </View>
              <Text style={styles.statLbl}>DELIVERIES</Text>
            </View>

            <View style={styles.statDivider} />

            <Pressable
              onPress={() => router.push('/(main)')}
              style={styles.statCol}
              accessibilityRole="button"
              accessibilityLabel="View service node map"
            >
              <View style={styles.statIconRow}>
                <Ionicons
                  name={state.currentNode ? 'business' : 'business-outline'}
                  size={12}
                  color={state.currentNode ? '#0284C7' : '#94A3B8'}
                />
                <Text
                  style={[
                    styles.statVal,
                    { color: state.currentNode ? '#0284C7' : '#64748B' },
                  ]}
                  numberOfLines={1}
                >
                  {state.currentNode?.name || 'Not checked in'}
                </Text>
              </View>
              <Text style={styles.statLbl}>SERVICE NODE</Text>
            </Pressable>
          </View>
        </View>

        {/* Section: Documents (portal 0128) */}
        {documentsValidUntil ? (
          <>
            <Text style={styles.sectionHeader}>DOCUMENTS</Text>
            <View style={styles.cardGroup}>
              {(() => {
                const days = daysUntilDocumentsExpire(documentsValidUntil);
                const soon = days != null && days <= DOCUMENTS_REMINDER_DAYS;
                return (
                  <SettingsRow
                    icon={soon ? 'alert-circle-outline' : 'document-text-outline'}
                    iconColor={soon ? '#EA580C' : '#0284C7'}
                    label={`Documents valid until ${formatDocumentsDate(documentsValidUntil)}`}
                    subtitle={
                      soon
                        ? days > 0
                          ? `${days} ${days === 1 ? 'day' : 'days'} left. Renew them with NodeLink before then, or your account is paused.`
                          : 'Renew them with NodeLink today, or your account is paused.'
                        : 'Your licence and papers on file with NodeLink'
                    }
                    isLast
                  />
                );
              })()}
            </View>
          </>
        ) : null}

        {/* Section: Finances & History */}
        <Text style={styles.sectionHeader}>FINANCES & TRIPS</Text>
        <View style={styles.cardGroup}>
          <SettingsRow
            icon="wallet-outline"
            iconColor="#10B981"
            label="Earnings & Remittance"
            subtitle="Commission remittance, payouts & delivery history"
            onPress={() => router.push('/trips')}
          />
          <SettingsRow
            icon="gift-outline"
            iconColor="#F59E0B"
            label="Rewards"
            subtitle="Badges, target bonus and rider invites"
            onPress={() => router.push('/rewards')}
            isLast
          />
        </View>

        {/* Section: App behaviour (Android only) */}
        {Platform.OS === 'android' ? (
          <>
            <Text style={styles.sectionHeader}>APP</Text>
            <View style={styles.cardGroup}>
              <SettingsRow
                icon="battery-charging-outline"
                iconColor={colors.orange}
                label="Keep job alerts working"
                subtitle="Stop your phone from closing the app in the background"
                onPress={openBatterySettings}
                isLast={!isOverlaySupported()}
              />
              {isOverlaySupported() ? <OverlayBubbleRow /> : null}
            </View>
          </>
        ) : null}

        {/* Section: Security */}
        <Text style={styles.sectionHeader}>SECURITY</Text>
        <View style={styles.cardGroup}>
          <SosVisibilityRow />
        </View>

        {/* Section: Support & Safety */}
        <Text style={styles.sectionHeader}>SUPPORT & OPERATIONS</Text>
        <View style={styles.cardGroup}>
          <SettingsRow
            icon="chatbubbles-outline"
            iconColor={colors.blue}
            label="Help & Support Desk"
            subtitle="Open tickets & chat with node operations"
            onPress={() => router.push('/support')}
          />
          <SettingsRow
            icon="ribbon-outline"
            iconColor={colors.orange}
            label="My Record"
            subtitle="Warnings, suspensions & appeals"
            onPress={() => router.push('/discipline')}
          />
          <SettingsRow
            icon="shield-checkmark-outline"
            iconColor="#6366F1"
            label="Safety & Transit Rules"
            subtitle="Road protocols, gear & safety standards"
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              setSafetyModalVisible(true);
            }}
          />
          <SettingsRow
            icon="document-text-outline"
            iconColor="#10B981"
            label="Rider Risk & Conduct Policy"
            subtitle="Version 1.0 terms, chain of custody & conduct"
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              router.push({ pathname: '/(auth)/policy', params: { returnTo: '/(main)/account' } });
            }}
            isLast
          />
        </View>

        {/* Section: Legal & account */}
        <Text style={styles.sectionHeader}>LEGAL & ACCOUNT</Text>
        <View style={styles.cardGroup}>
          <SettingsRow
            icon="lock-closed-outline"
            iconColor="#64748B"
            label="Privacy Policy"
            onPress={() => openLegalPage('privacy')}
          />
          <SettingsRow
            icon="reader-outline"
            iconColor="#64748B"
            label="Terms of Service"
            onPress={() => openLegalPage('terms')}
          />
          <AccountDeletionRow />
        </View>

        {/* Section: About & Device */}
        <View style={styles.cardGroup}>
          <SettingsRow
            icon="information-circle-outline"
            iconColor="#64748B"
            label="App Version"
            value={`v${Constants.expoConfig?.version || '1.0.0'}`}
            isLast
          />
        </View>

        {/* Sign Out CTA */}
        <View style={styles.signOutWrap}>
          <Button
            onPress={handleSignOut}
            loading={signOutLoading}
            variant="danger"
            size="md"
            block
            style={styles.signOutBtn}
            icon={<Ionicons name="log-out-outline" size={18} color="#FFF" />}
          >
            Sign Out
          </Button>
        </View>
      </ScrollView>



      {/* Modern Safety & Transit Rules Modal */}
      <Modal
        visible={safetyModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setSafetyModalVisible(false)}
      >
        <View style={styles.safetyModalOverlay}>
          <View style={[styles.safetyModalSheet, { paddingBottom: 36 + insets.bottom }]}>
            <View style={styles.safetyModalHeader}>
              <View style={styles.safetyModalIconWrap}>
                <Ionicons name="shield-checkmark" size={24} color="#10B981" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.safetyModalTitle}>Rider Safety & Transit Standards</Text>
                <Text style={styles.safetyModalSub}>Industry safety guidelines for all NodeLink riders</Text>
              </View>
              <Pressable
                onPress={() => setSafetyModalVisible(false)}
                style={styles.safetyClosePress}
                hitSlop={8}
              >
                <Ionicons name="close" size={20} color={colors.charcoal} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 380 }}>
              {SAFETY_RULES.map((rule) => (
                <View key={rule.title} style={styles.safetyItem}>
                  <View style={[styles.safetyItemIconWrap, { backgroundColor: `${rule.color}15` }]}>
                    <Ionicons name={rule.icon} size={18} color={rule.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.safetyItemTitle}>{rule.title}</Text>
                    <Text style={styles.safetyItemDesc}>{rule.desc}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>

            <Button
              onPress={() => setSafetyModalVisible(false)}
              variant="primary"
              size="md"
              block
              style={{ marginTop: 16 }}
            >
              Understood & Agree
            </Button>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F8FAFC' },
  container: { flex: 1 },
  content: { padding: spacing.lg },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  pageTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.charcoal,
    letterSpacing: -0.5,
  },
  activeTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  activeDot: { width: 8, height: 8, borderRadius: 4 },
  activeTagText: { fontSize: 12, fontWeight: '700', color: colors.charcoal },

  /* Sleek Executive Rider Profile Card */
  heroCard: {
    backgroundColor: '#F0FDF4',
    borderRadius: 20,
    padding: spacing.md,
    marginBottom: spacing.xl,
    borderWidth: 1.5,
    borderColor: '#BBF7D0',
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 2,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  avatarWrap: { position: 'relative' },
  onlineBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 13,
    height: 13,
    borderRadius: 6.5,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  heroCopy: { flex: 1 },
  heroNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  heroName: {
    fontSize: 17,
    fontWeight: '800',
    color: '#064E3B',
    letterSpacing: 0.2,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  verifiedLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#059669',
    letterSpacing: 0.5,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  heroPhone: {
    fontSize: 12.5,
    color: '#047857',
    fontWeight: '600',
  },

  /* Performance Stats Row */
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  statCol: {
    flex: 1,
    alignItems: 'center',
  },
  statIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  statVal: {
    fontSize: 14.5,
    fontWeight: '800',
    color: colors.charcoal,
  },
  statLbl: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#065F46',
    marginTop: 2,
    letterSpacing: 0.4,
  },
  statDivider: {
    width: 1,
    height: 20,
    backgroundColor: '#DCFCE7',
  },

  /* SOS visibility */
  sosRow: { paddingVertical: 14, gap: spacing.md },
  sosHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  sosSegments: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: radius.md,
    padding: 3,
  },
  sosSegment: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: radius.md - 2 },
  sosSegmentActive: { backgroundColor: colors.white, ...elevation.sm },
  sosSegmentText: { fontSize: 13, fontWeight: '600', color: '#64748B' },
  sosSegmentTextActive: { color: '#DC2626', fontWeight: '700' },

  /* Section Styles */
  sectionHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.8,
    marginBottom: spacing.xs,
    marginLeft: spacing.xs,
  },
  cardGroup: {
    backgroundColor: colors.white,
    borderRadius: 18,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...elevation.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    gap: spacing.md,
  },
  rowPressed: { opacity: 0.6 },
  rowIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: { flex: 1 },
  rowLabel: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.charcoal,
  },
  rowSubtitle: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  rowValue: {
    fontSize: 13,
    color: colors.muted,
    fontWeight: '600',
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginLeft: 50,
  },
  cleanVersionText: { textAlign: 'center', fontSize: 12, color: '#94A3B8', marginTop: 16, marginBottom: 8 },
  signOutWrap: {
    marginTop: spacing.md,
  },
  signOutBtn: {
    borderRadius: 14,
  },

  /* Edit Name Modal */
  editNameOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  editNameCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: spacing.lg,
    ...elevation.md,
  },
  editNameHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  editNameTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.charcoal,
  },
  editNameCloseBtn: {
    padding: 4,
  },
  editNameSub: {
    fontSize: 12,
    color: colors.muted,
    marginBottom: 14,
    lineHeight: 17,
  },
  editNameInput: {
    height: 48,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 15,
    fontWeight: '600',
    color: colors.charcoal,
    backgroundColor: '#F8FAFC',
    marginBottom: 16,
  },
  editNameActions: {
    flexDirection: 'row',
    gap: 10,
  },

  /* Safety Modal */
  safetyModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  safetyModalSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.lg,
    paddingBottom: 36,
  },
  safetyModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  safetyModalIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  safetyModalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.charcoal,
  },
  safetyModalSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  safetyClosePress: {
    padding: 4,
  },
  safetyItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  safetyItemIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  safetyItemTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.charcoal,
  },
  safetyItemDesc: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
    lineHeight: 16,
  },
});
