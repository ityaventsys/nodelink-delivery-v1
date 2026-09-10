import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Alert, Linking } from 'react-native';
import Constants from 'expo-constants';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { colors, spacing, radius, typography, icons } from '../../lib/theme';
import { Button } from '../../components/Button';
import { Avatar } from '../../components/Avatar';
import { StatusPill } from '../../components/StatusPill';
import { AccountSkeleton } from '../../components/Skeleton';
import { TAB_BAR_CLEARANCE } from '../../components/FloatingTabBar';
import { getState, subscribe, checkOut as clearLocalCheckOut } from '../../lib/riderState';
import { session } from '../../lib/session';
import { presenceStore } from '../../lib/presenceStore';
import { checkOut as checkOutPresence } from '../../lib/presence';
import { supabase } from '../../lib/supabaseClient';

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

export default function AccountScreen() {
  const [sessionData, setSessionData] = useState(null);
  const [state, setState] = useState(getState());
  const [signOutLoading, setSignOutLoading] = useState(false);

  useEffect(() => {
    session.get().then(setSessionData);
    return subscribe(setState);
  }, []);

  const handleSignOut = () => {
    if (state.activeOrder) {
      Alert.alert(
        'Active job in progress',
        'Finish your active delivery before signing out. You can close the app and continue later.',
        [{ text: 'OK' }]
      );
      return;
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

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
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

        {/* Hero Card: Premium Obsidian Rider Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={styles.avatarWrap}>
              <Avatar name={sessionData.name} size="lg" tone="green" />
              <View style={[styles.onlineBadge, { backgroundColor: presence.color }]} />
            </View>
            <View style={styles.heroCopy}>
              <View style={styles.badgeRow}>
                <View style={styles.verifiedBadge}>
                  <Ionicons name="shield-checkmark" size={12} color="#10B981" />
                  <Text style={styles.verifiedLabel}>VERIFIED RIDER</Text>
                </View>
              </View>
              <Text style={styles.heroName} numberOfLines={1}>
                {sessionData.name || 'Rider Partner'}
              </Text>
              <View style={styles.phoneRow}>
                <Ionicons name="call-outline" size={13} color="#94A3B8" />
                <Text style={styles.heroPhone}>{sessionData.phone || 'Phone unavailable'}</Text>
              </View>
            </View>
          </View>

          {/* Operational Tiles: Service Node & Status */}
          <View style={styles.operationalRow}>
            <Pressable
              onPress={() => router.push('/(main)')}
              style={styles.operationalTile}
            >
              <View style={styles.tileHeader}>
                <View style={[styles.tileIconWrap, { backgroundColor: 'rgba(16, 185, 129, 0.14)' }]}>
                  <Ionicons name="business" size={14} color="#10B981" />
                </View>
                <Text style={styles.tileLabel}>SERVICE NODE</Text>
              </View>
              <Text style={styles.tileValue} numberOfLines={1}>
                {state.currentNode?.name || 'Not checked in'}
              </Text>
              <Text style={styles.tileSub} numberOfLines={1}>
                {state.currentNode ? 'Active dispatch node' : 'Tap to clock in'}
              </Text>
            </Pressable>

            <View style={styles.operationalTile}>
              <View style={styles.tileHeader}>
                <View style={[styles.tileIconWrap, { backgroundColor: `${presence.color}22` }]}>
                  <Ionicons
                    name={state.activeOrder ? 'flash' : state.currentNode ? 'radio' : 'moon'}
                    size={14}
                    color={presence.color}
                  />
                </View>
                <Text style={styles.tileLabel}>STATUS</Text>
              </View>
              <View style={styles.statusValueRow}>
                <View style={[styles.statusDotSmall, { backgroundColor: presence.color }]} />
                <Text style={[styles.tileValue, { color: presence.color }]} numberOfLines={1}>
                  {presence.label}
                </Text>
              </View>
              <Text style={styles.tileSub} numberOfLines={1}>
                {state.activeOrder ? 'Delivering order' : state.currentNode ? 'Ready for dispatch' : 'Offline'}
              </Text>
            </View>
          </View>
        </View>

        {/* Section: Finances & History */}
        <Text style={styles.sectionHeader}>FINANCES & TRIPS</Text>
        <View style={styles.cardGroup}>
          <SettingsRow
            icon="wallet-outline"
            iconColor="#10B981"
            label="Earnings & Trip Records"
            subtitle="Payout logs, balances & payment confirmations"
            onPress={() => router.push('/trips')}
            isLast
          />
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
            icon="shield-checkmark-outline"
            iconColor="#6366F1"
            label="Safety Guidelines"
            subtitle="Transit protocols and rider standards"
            onPress={() => {
              Alert.alert(
                'Rider Safety & Transit Rules',
                '1. Always verify package condition before slide-confirming pickup.\n2. Ensure safe transit with helmet/protective gear.\n3. Verify delivery recipient in person.\n4. Call receiver directly using cellular phone dialer if destination is unclear.',
                [{ text: 'Understood' }]
              );
            }}
          />
          <SettingsRow
            icon="document-text-outline"
            iconColor="#8B5CF6"
            label="Privacy Policy"
            subtitle="nodelink.ng/privacy"
            onPress={() => Linking.openURL('https://nodelink.ng/privacy')}
            isLast
          />
        </View>

        {/* Section: Account Actions */}
        <View style={styles.signOutWrap}>
          <Button
            onPress={handleSignOut}
            loading={signOutLoading}
            disabled={signOutLoading}
            variant="danger"
            size="md"
            style={styles.signOutBtn}
            icon={<Ionicons name={icons.signOut} size={18} color={colors.danger} />}
          >
            Sign out
          </Button>
          <Text style={styles.versionText}>
            NodeLink Rider • v{Constants.expoConfig?.version || '0.1.0'}
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { flex: 1 },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: TAB_BAR_CLEARANCE + spacing.xl,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  pageTitle: {
    ...typography.display,
    fontSize: 28,
    color: colors.charcoal,
  },
  activeTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
  },
  activeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  activeTagText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.charcoal,
  },
  heroCard: {
    backgroundColor: '#0F172A',
    borderRadius: 24,
    padding: 18,
    marginBottom: spacing.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 14,
    elevation: 6,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarWrap: {
    position: 'relative',
  },
  onlineBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#0F172A',
  },
  heroCopy: {
    flex: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 8,
  },
  verifiedLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.5,
    color: '#10B981',
  },
  heroName: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.white,
    letterSpacing: -0.2,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  heroPhone: {
    fontSize: 12.5,
    color: '#94A3B8',
  },
  operationalRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
    marginTop: 16,
  },
  operationalTile: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  tileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  tileIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.5,
  },
  tileValue: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.white,
    letterSpacing: -0.1,
  },
  statusValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statusDotSmall: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  tileSub: {
    fontSize: 10.5,
    color: '#64748B',
    marginTop: 2,
    fontWeight: '500',
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.6,
    marginBottom: 8,
    marginTop: spacing.md,
    marginLeft: 4,
  },
  cardGroup: {
    backgroundColor: colors.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    gap: 12,
  },
  rowPressed: {
    backgroundColor: '#F8FAFC',
  },
  rowIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: {
    flex: 1,
  },
  rowLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.charcoal,
  },
  rowSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  rowValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
    marginRight: 4,
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginLeft: 62,
  },
  signOutWrap: {
    marginTop: spacing.xl,
    alignItems: 'center',
  },
  signOutBtn: {
    alignSelf: 'stretch',
    borderRadius: 14,
  },
  versionText: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: spacing.md,
    letterSpacing: 0.2,
  },
});
