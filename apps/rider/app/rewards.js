import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Share, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography } from '../lib/theme';
import { Button } from '../components/Button';
import { formatNaira } from '../lib/payments';
import { formatLagosDate } from '../lib/discipline';
import {
  BADGES,
  BADGE_PRIORITY_TEXT,
  badgeProgressText,
  fetchRiderBadges,
  fetchRiderReferral,
  fetchRiderReferrals,
  fetchRiderTargetHistory,
  fetchRiderTargets,
  riderInviteMessage,
  targetLastDay,
} from '../lib/rewards';

// What each invite's status means to the inviter (portal 0160).
function inviteStatusText(r) {
  switch (r.status) {
    case 'applied':
      return 'Applied · waiting for approval';
    case 'approved':
      return `${r.deliveries ?? 0} of ${r.deliveries_needed} deliveries${r.deadline ? ` · by ${formatLagosDate(r.deadline)}` : ''}`;
    case 'earned':
      return `Reached ${r.deliveries_needed} · paid once you are approved`;
    case 'rewarded':
      return `You got ${formatNaira(r.reward_kobo)}`;
    case 'expired':
      return `Didn't reach ${r.deliveries_needed} deliveries in time`;
    default:
      return r.status;
  }
}

/**
 * Rider rewards (portal 0160): badges, target bonuses running now and paid,
 * then invites.
 */
export default function RewardsScreen() {
  const [referral, setReferral] = useState(null);
  const [invites, setInvites] = useState([]);
  const [targets, setTargets] = useState([]);
  const [targetHistory, setTargetHistory] = useState([]);
  const [badges, setBadges] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const [ref, list, running, paid, mine] = await Promise.all([
      fetchRiderReferral(),
      fetchRiderReferrals(),
      fetchRiderTargets(),
      fetchRiderTargetHistory(),
      fetchRiderBadges(),
    ]);
    setBadges(mine);
    setReferral(ref);
    setInvites(list);
    setTargets(running);
    setTargetHistory(paid);
    setLoaded(true);
    setRefreshing(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const shareInvite = async () => {
    try {
      await Share.share({ message: riderInviteMessage(referral) });
    } catch (_) {}
  };

  const copyCode = async () => {
    await Clipboard.setStringAsync(referral.code).catch(() => {});
    Haptics.selectionAsync().catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(main)'))}
          hitSlop={12}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={22} color={colors.charcoal} />
        </Pressable>
        <Text style={styles.headerTitle}>Rewards</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            tintColor={colors.green}
          />
        }
      >
        {loaded && badges.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardLabel}>BADGES</Text>
            {badges.map((b) => (
              <BadgeRow key={b.badge} badge={b} />
            ))}
            <Text style={styles.small}>
              {BADGE_PRIORITY_TEXT} Counted over the last {badges[0].window_days} days; a badge is lost if the numbers
              drop.
            </Text>
          </View>
        ) : null}

        {loaded && targets.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardLabel}>TARGET BONUS</Text>
            {targets.map((t) => (
              <TargetRow key={`${t.campaign_id}-${t.period_start}`} target={t} />
            ))}
            <Text style={styles.small}>
              A ride counts when you deliver it in the period. Cancelled, failed and returned trips don't count. The
              bonus is added to your balance as credit within 10 minutes of reaching the target.
            </Text>
          </View>
        ) : null}

        {loaded && targetHistory.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardLabel}>BONUSES PAID</Text>
            {targetHistory.map((h) => (
              <View key={`${h.campaign_id}-${h.period_start}`} style={styles.listRow}>
                <View style={styles.rowBetween}>
                  <Text style={styles.listMain}>{h.name}</Text>
                  <Text style={[styles.listMain, styles.good]}>{formatNaira(h.reward_kobo)}</Text>
                </View>
                <Text style={styles.listSub}>
                  {h.rides} rides · {formatLagosDate(h.period_start)} to {formatLagosDate(targetLastDay(h.period_end))}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {!loaded ? null : !referral ? (
          <Text style={styles.empty}>Couldn't load your rewards. Pull down to try again.</Text>
        ) : referral.enabled ? (
          <View style={styles.card}>
            <Text style={styles.cardLabel}>INVITE RIDERS</Text>
            <Text style={styles.lead}>
              Get {formatNaira(referral.reward_kobo)} credit when a rider you invite is approved and makes{' '}
              {referral.deliveries_needed} deliveries within {referral.window_days} days.
            </Text>

            <Text style={styles.small}>Your invite code is your phone number</Text>
            <Pressable style={styles.codeBox} onPress={copyCode} accessibilityRole="button" accessibilityHint="Copies your code">
              <Text style={styles.code}>{referral.code}</Text>
              <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={18} color={colors.green} />
            </Pressable>

            <Button onPress={shareInvite} variant="primary" size="md" block>
              Share invite link
            </Button>
            <Text style={styles.small}>
              They apply at portal.nodelink.ng/apply and enter your number under "Invited by a rider?". The link fills it
              in. This code is for riders only, not customers.
            </Text>

            <View style={styles.statsRow}>
              <Stat label="Invited" value={referral.invited ?? 0} />
              <Stat label="Rewarded" value={referral.rewarded ?? 0} />
              <Stat label="Earned" value={formatNaira(referral.earned_kobo ?? 0)} />
            </View>

            {invites.map((r, i) => (
              <View key={`${r.first_name}-${r.invited_at}-${i}`} style={styles.listRow}>
                <Text style={styles.listMain}>{r.first_name || 'Rider'}</Text>
                <Text style={[styles.listSub, r.status === 'rewarded' && styles.good]}>{inviteStatusText(r)}</Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={styles.empty}>Rider invites are switched off right now.</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function BadgeRow({ badge: b }) {
  const meta = BADGES[b.badge] || { name: b.badge, icon: 'ribbon', color: colors.green };
  return (
    <View style={styles.badgeRow}>
      <View style={[styles.badgeIcon, { backgroundColor: b.earned ? `${meta.color}1F` : colors.bg }]}>
        <Ionicons name={b.earned ? meta.icon : `${meta.icon}-outline`} size={20} color={b.earned ? meta.color : colors.muted} />
      </View>
      <View style={{ flex: 1 }}>
        <View style={styles.rowBetween}>
          <Text style={styles.listMain}>{meta.name}</Text>
          <Text style={[styles.badgeState, b.earned && { color: meta.color }]}>{b.earned ? 'Earned' : 'Not yet'}</Text>
        </View>
        <Text style={styles.listSub}>{badgeProgressText(b)}</Text>
      </View>
    </View>
  );
}

function TargetRow({ target: t }) {
  const done = Math.min(t.rides_done ?? 0, t.rides_needed);
  const pct = t.rides_needed > 0 ? done / t.rides_needed : 0;
  const paid = t.status === 'paid';
  return (
    <View style={styles.target}>
      <View style={styles.rowBetween}>
        <Text style={styles.listMain}>{t.name}</Text>
        <Text style={[styles.listMain, styles.good]}>{formatNaira(t.reward_kobo)}</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.round(pct * 100)}%` }, paid && styles.fillPaid]} />
      </View>
      <Text style={[styles.listSub, paid && styles.good]}>
        {paid
          ? `Reached · ${formatNaira(t.reward_kobo)} bonus paid${t.awarded_at ? ` ${formatLagosDate(t.awarded_at)}` : ''}`
          : `${t.rides_done ?? 0} of ${t.rides_needed} rides · ends ${formatLagosDate(targetLastDay(t.period_end))} · ${formatNaira(
              t.reward_kobo
            )} bonus`}
      </Text>
      {Array.isArray(t.node_names) && t.node_names.length > 0 ? (
        <Text style={styles.small}>Rides only count when picked up at: {t.node_names.join(', ')}</Text>
      ) : null}
    </View>
  );
}

function Stat({ label, value }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.white,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  backBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', marginRight: spacing.sm },
  headerTitle: { ...typography.titleSm, color: colors.charcoal },
  content: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm + 4 },
  empty: { ...typography.caption, color: colors.muted, textAlign: 'center', marginTop: spacing.lg },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 12,
  },
  cardLabel: { ...typography.label, color: colors.muted },
  lead: { fontSize: 14, color: colors.charcoal, lineHeight: 20 },
  small: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  codeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.green,
    borderRadius: radius.md,
    paddingVertical: 14,
    backgroundColor: colors.softGreen,
  },
  code: { fontSize: 22, fontWeight: '900', color: colors.green, letterSpacing: 2 },
  statsRow: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, backgroundColor: colors.bg, borderRadius: radius.sm, padding: 10, alignItems: 'center' },
  statValue: { fontSize: 17, fontWeight: '800', color: colors.charcoal },
  statLabel: { fontSize: 11, fontWeight: '600', color: colors.muted, marginTop: 2 },
  listRow: {
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  listMain: { fontSize: 15, fontWeight: '700', color: colors.charcoal },
  listSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  good: { color: colors.green, fontWeight: '700' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  badgeIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  badgeState: { fontSize: 12, fontWeight: '800', color: colors.muted },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  target: { gap: 6, paddingVertical: 4 },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.bg, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4, backgroundColor: colors.orange },
  fillPaid: { backgroundColor: colors.green },
});
