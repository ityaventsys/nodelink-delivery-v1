import { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Share, RefreshControl } from 'react-native';
import { Stack, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { colors, radius } from '../../lib/theme';
import Button from '../../components/Button';
import DotLoader from '../../components/DotLoader';
import { useToast } from '../../lib/toast';
import { fetchMyCoupons, fetchMyReferral, fetchMyReferrals, inviteShareMessage } from '../../lib/rewards';

function naira(kobo) {
  if (kobo == null) return '₦ —';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

function shortDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('en-NG', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
}

const REFERRAL_STATUS = {
  signed_up: 'Signed up',
  first_order_placed: 'First order placed',
  rewarded: 'Delivered · you got a coupon',
};

const COUPON_STATUS = {
  available: 'Ready to use',
  held: 'On an order in progress',
  used: 'Used',
  expired: 'Expired',
};

/**
 * Invite friends and the coupon wallet (portal 0159). Invite: the friend
 * gets `friend_kobo` off their first order, the customer a `referrer_kobo`
 * coupon (valid `coupon_days`) once it's delivered. No landing page — the
 * code is shared with the Play Store link.
 */
export default function RewardsScreen() {
  const { showToast } = useToast();
  const [referral, setReferral] = useState(null);
  const [invites, setInvites] = useState([]);
  const [coupons, setCoupons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [ref, list, wallet] = await Promise.all([fetchMyReferral(), fetchMyReferrals(), fetchMyCoupons()]);
    setReferral(ref);
    setInvites(list);
    setCoupons(wallet);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  async function shareCode() {
    if (!referral?.code) return;
    try {
      await Share.share({ message: inviteShareMessage(referral.code, referral.friend_kobo) });
    } catch {
      // Share sheet dismissed or unavailable: nothing to do.
    }
  }

  async function copyCode() {
    if (!referral?.code) return;
    await Clipboard.setStringAsync(referral.code).catch(() => {});
    showToast('Code copied');
  }

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Invite & coupons' }} />
      <ScrollView
        contentContainerStyle={styles.scroll}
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
        {loading ? (
          <DotLoader color={colors.green} size={8} style={{ marginVertical: 24 }} />
        ) : !referral ? (
          <Text style={styles.empty}>Couldn’t load your invite code. Pull down to try again.</Text>
        ) : (
          <>
            {!referral.discounts_live ? (
              <View style={styles.soonBox}>
                <Ionicons name="time-outline" size={16} color="#B45309" />
                <Text style={styles.soonText}>
                  Codes and coupons can’t be used in the app yet. Friends who sign up with your code now get their
                  discount once it’s switched on.
                </Text>
              </View>
            ) : null}

            {referral.enabled ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>INVITE FRIENDS</Text>
                <Text style={styles.lead}>
                  Your friend gets {naira(referral.friend_kobo)} off their first delivery. When it’s delivered, you get
                  a {naira(referral.referrer_kobo)} coupon, valid {referral.coupon_days} days.
                </Text>
                <Pressable style={styles.codeBox} onPress={copyCode} accessibilityRole="button" accessibilityHint="Copies your code">
                  <Text style={styles.code}>{referral.code}</Text>
                  <Ionicons name="copy-outline" size={18} color={colors.green} />
                </Pressable>
                <Button label="Share my code" onPress={shareCode} />
                <Text style={styles.small}>
                  For phone numbers that have never sent with NodeLink. Instead of the welcome code, not as well.
                </Text>
                <View style={styles.statsRow}>
                  <Stat label="Invited" value={referral.invited ?? 0} />
                  <Stat label="Rewarded" value={referral.rewarded ?? 0} />
                </View>
                {invites.map((r, i) => (
                  <View key={`${r.phone_last3}-${r.invited_at}-${i}`} style={styles.listRow}>
                    <Text style={styles.listMain}>•••{r.phone_last3}</Text>
                    <Text style={styles.listSub}>{REFERRAL_STATUS[r.status] || r.status}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            <View style={styles.card}>
              <Text style={styles.cardTitle}>YOUR COUPONS</Text>
              {coupons.length === 0 ? (
                <Text style={styles.lead}>No coupons yet. Invite a friend to earn one.</Text>
              ) : (
                coupons.map((c) => (
                  <View key={c.id} style={styles.listRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.listMain, c.status !== 'available' && styles.dim]}>{naira(c.amount_kobo)}</Text>
                      <Text style={styles.listSub}>
                        {c.reason === 'referral_reward' ? 'Invite reward' : 'From NodeLink'}
                        {c.status === 'available' || c.status === 'held' ? ` · until ${shortDate(c.expires_at)}` : ''}
                      </Text>
                    </View>
                    <Text style={[styles.badge, c.status === 'available' && styles.badgeOn]}>
                      {COUPON_STATUS[c.status] || c.status}
                    </Text>
                  </View>
                ))
              )}
              <Text style={styles.small}>Pick a coupon on the confirm screen. One per order.</Text>
            </View>
          </>
        )}
      </ScrollView>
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
  wrap: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 20, paddingBottom: 48, gap: 14 },
  empty: { color: colors.muted, fontSize: 14, textAlign: 'center', marginTop: 24 },
  soonBox: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: radius.lg,
    padding: 12,
  },
  soonText: { flex: 1, color: '#92400E', fontSize: 13, lineHeight: 18, fontWeight: '600' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 12,
  },
  cardTitle: { color: colors.subtle, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  lead: { color: colors.charcoal, fontSize: 14, lineHeight: 20 },
  codeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.green,
    borderRadius: radius.lg,
    paddingVertical: 14,
    backgroundColor: colors.mintLight,
  },
  code: { color: colors.green, fontSize: 24, fontWeight: '900', letterSpacing: 3 },
  small: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  statsRow: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, backgroundColor: colors.softGray, borderRadius: radius.md, padding: 10, alignItems: 'center' },
  statValue: { color: colors.charcoal, fontSize: 20, fontWeight: '800' },
  statLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  listMain: { color: colors.charcoal, fontSize: 15, fontWeight: '700' },
  listSub: { color: colors.muted, fontSize: 12, marginTop: 2 },
  dim: { color: colors.subtle },
  badge: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: colors.softGray,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  badgeOn: { color: colors.green, backgroundColor: colors.mintLight },
});
