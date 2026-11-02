import { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TextInput,
  Pressable,
  ScrollView,
  Alert,
} from 'react-native';
import { useRouter, Stack, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { toE164Ng } from '@nodelink/shared';
import { colors, radius, elevation } from '../../lib/theme';
import { supabase } from '../../lib/supabaseClient';
import { unregisterPushToken } from '../../lib/push';
import { useToast } from '../../lib/toast';
import { openLegalPage } from '../../lib/legal';
import { APP_VERSION } from '../../lib/appVersion';
import { deleteAccount } from '../../lib/accountDeletion';
import KeyboardAvoider from '../../components/KeyboardAvoider';

const DEFAULT_RATING = 5.0;

function SettingsRow({ icon, iconColor = colors.green, label, subtitle, value, onPress, isLast = false }) {
  return (
    <>
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        style={({ pressed }) => [styles.row, pressed && onPress && styles.rowPressed]}
      >
        <View style={[styles.rowIconBox, { backgroundColor: `${iconColor}15` }]}>
          <Ionicons name={icon} size={18} color={iconColor} />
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

export default function ProfileScreen() {
  const scrollRef = useRef(null);
  const router = useRouter();
  const { showToast } = useToast();
  const [userId, setUserId] = useState(null);
  const [phone, setPhone] = useState(null);
  const [fullName, setFullName] = useState(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [businessAddress, setBusinessAddress] = useState(null);
  const [rating, setRating] = useState(DEFAULT_RATING);
  const [ordersCount, setOrdersCount] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let isMounted = true;

      supabase.auth.getUser().then(async ({ data }) => {
        const user = data?.user;
        if (!user?.id || !isMounted) return;
        setUserId(user.id);

        const { data: client } = await supabase
          .from('clients')
          .select('phone, full_name, address, rating')
          .eq('id', user.id)
          .maybeSingle();

        if (isMounted) {
          setFullName(client?.full_name ?? null);
          setBusinessAddress(client?.address ?? null);
          setRating(client?.rating ?? DEFAULT_RATING);
        }

        // Count customer's orders
        const { count } = await supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('customer_id', user.id);

        if (isMounted && count != null) {
          setOrdersCount(count);
        }

        if (client?.phone) {
          if (isMounted) setPhone(client.phone);
          return;
        }

        const fallbackPhone = toE164Ng(user.phone);
        if (!fallbackPhone) return;

        if (isMounted) setPhone(fallbackPhone);
        const { error: upsertError } = await supabase
          .from('clients')
          .upsert({ id: user.id, phone: fallbackPhone });
        if (upsertError) {
          console.warn('[profile] clients self-heal upsert failed:', upsertError.message);
        }
      });

      return () => {
        isMounted = false;
      };
    }, [])
  );

  function startEditingName() {
    setNameDraft(fullName ?? '');
    setEditingName(true);
  }

  async function handleSaveName() {
    if (!userId) {
      setEditingName(false);
      return;
    }
    const trimmed = nameDraft.trim();
    const previous = fullName;
    setSavingName(true);
    setFullName(trimmed || null);
    const { error } = await supabase
      .from('clients')
      .update({ full_name: trimmed || null })
      .eq('id', userId);
    setSavingName(false);
    setEditingName(false);
    if (error) {
      setFullName(previous);
      showToast('Could not save your name. Try again.', { tone: 'error' });
    } else {
      showToast('Profile name updated.', { tone: 'success' });
    }
  }

  function handleLogoutPress() {
    Alert.alert('Sign Out', 'Are you sure you want to sign out of NodeLink?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          setLoggingOut(true);
          try {
            await unregisterPushToken();
            await supabase.auth.signOut();
          } catch (e) {
            console.warn('[profile] signOut error:', e?.message || e);
          }
          setLoggingOut(false);
          router.replace('/(auth)/sign-up');
        },
      },
    ]);
  }

  function handleDeleteAccountPress() {
    Alert.alert(
      'Delete account?',
      'Your profile and saved address are removed. Records of past orders are kept for as long as the law requires.\n\nThis cannot be undone.',
      [
        { text: 'What is deleted?', onPress: () => openLegalPage('deleteAccount') },
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: async () => {
            setDeletingAccount(true);
            const result = await deleteAccount();
            setDeletingAccount(false);
            if (result.ok) {
              router.replace('/(auth)/sign-up');
              return;
            }
            Alert.alert(result.refused ? 'Account not deleted yet' : 'Something went wrong', result.message);
          },
        },
      ]
    );
  }

  const initials = fullName
    ? fullName
        .split(' ')
        .filter(Boolean)
        .map((n) => n[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : 'NL';

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <Stack.Screen options={{ title: 'Profile' }} />

      <KeyboardAvoider style={styles.keyboardAvoider} scrollRef={scrollRef}>
      <ScrollView
        ref={scrollRef}
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Top Header Row */}
        <View style={styles.headerRow}>
          <Text style={styles.pageTitle}>Account Profile</Text>
          <View style={styles.activeTag}>
            <View style={styles.activeDot} />
            <Text style={styles.activeTagText}>VERIFIED</Text>
          </View>
        </View>

        {/* Sleek Hero Profile Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={styles.avatarWrap}>
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarText}>{initials}</Text>
              </View>
              <View style={styles.onlineBadge} />
            </View>

            <View style={styles.heroCopy}>
              <View style={styles.heroNameRow}>
                <Text style={styles.heroName} numberOfLines={1}>
                  {fullName || 'NodeLink Customer'}
                </Text>
                <View style={styles.verifiedBadge}>
                  <Ionicons name="shield-checkmark" size={10} color="#059669" />
                  <Text style={styles.verifiedLabel}>ACTIVE</Text>
                </View>
              </View>

              <View style={styles.phoneRow}>
                <Ionicons name="call-outline" size={12} color="#64748B" />
                <Text style={styles.heroPhone}>{phone || 'No phone registered'}</Text>
              </View>
            </View>
          </View>

          {/* Quick Metrics Bar */}
          <View style={styles.statsRow}>
            <View style={styles.statCol}>
              <View style={styles.statIconRow}>
                <Ionicons name="star" size={12} color="#F59E0B" />
                <Text style={styles.statVal}>{Number(rating || DEFAULT_RATING).toFixed(1)}</Text>
              </View>
              <Text style={styles.statLbl}>RATING</Text>
            </View>

            <View style={styles.statDivider} />

            <View style={styles.statCol}>
              <View style={styles.statIconRow}>
                <Ionicons name="cube" size={12} color="#059669" />
                <Text style={styles.statVal}>{ordersCount}</Text>
              </View>
              <Text style={styles.statLbl}>ORDERS</Text>
            </View>

            <View style={styles.statDivider} />

            <Pressable
              style={styles.statCol}
              onPress={() => router.push('/(main)/edit-business-address')}
            >
              <View style={styles.statIconRow}>
                <Ionicons
                  name={businessAddress ? 'location' : 'location-outline'}
                  size={12}
                  color={businessAddress ? '#0284C7' : '#94A3B8'}
                />
                <Text
                  style={[styles.statVal, { color: businessAddress ? '#0284C7' : '#64748B' }]}
                  numberOfLines={1}
                >
                  {businessAddress ? 'Saved' : 'Not set'}
                </Text>
              </View>
              <Text style={styles.statLbl}>ADDRESS</Text>
            </Pressable>
          </View>
        </View>

        {/* Section: Account & Info */}
        <Text style={styles.sectionHeader}>PERSONAL & BUSINESS DETAILS</Text>
        <View style={styles.cardGroup}>
          <View style={styles.row}>
            <View style={[styles.rowIconBox, { backgroundColor: 'rgba(11, 91, 79, 0.1)' }]}>
              <Ionicons name="person-outline" size={18} color={colors.green} />
            </View>
            <View style={styles.rowCopy}>
              <Text style={styles.rowLabel}>Display Name</Text>
              <Text style={styles.rowSubtitle}>Used for order communication and receipts</Text>
            </View>
            {editingName ? (
              <TextInput
                style={styles.nameInput}
                value={nameDraft}
                onChangeText={setNameDraft}
                placeholder="Your name"
                placeholderTextColor={colors.muted}
                autoFocus
                autoCapitalize="words"
                returnKeyType="done"
                onSubmitEditing={handleSaveName}
                onBlur={handleSaveName}
                editable={!savingName}
              />
            ) : (
              <Pressable onPress={startEditingName} hitSlop={8} style={styles.editPressable}>
                {savingName ? (
                  <ActivityIndicator size="small" color={colors.green} />
                ) : (
                  <>
                    <Text style={fullName ? styles.rowValue : styles.valueMuted} numberOfLines={1}>
                      {fullName || 'Add name'}
                    </Text>
                    <Ionicons name="pencil" size={13} color={colors.green} style={{ marginLeft: 4 }} />
                  </>
                )}
              </Pressable>
            )}
          </View>

          <View style={styles.divider} />

          <SettingsRow
            icon="call-outline"
            iconColor="#0284C7"
            label="Phone Number"
            subtitle="Verified login identifier"
            value={phone ?? '—'}
          />

          <View style={styles.divider} />

          <SettingsRow
            icon="location-outline"
            iconColor="#D97706"
            label="Delivery / Pickup Address"
            subtitle={businessAddress || 'Tap to set default address'}
            onPress={() => router.push('/(main)/edit-business-address')}
            isLast
          />
        </View>

        {/* Section: Activity & Orders */}
        <Text style={styles.sectionHeader}>ORDERS & ACTIVITY</Text>
        <View style={styles.cardGroup}>
          <SettingsRow
            icon="time-outline"
            iconColor="#10B981"
            label="Order History"
            subtitle="View previous deliveries, receipts, and status"
            onPress={() => router.push('/(main)/order-history')}
          />
          <SettingsRow
            icon="navigate-outline"
            iconColor="#6366F1"
            label="Live Order Tracking"
            subtitle="Track packages currently in transit with couriers"
            onPress={() => router.push('/(main)/track-order')}
          />
          <SettingsRow
            icon="gift-outline"
            iconColor="#F59E0B"
            label="Invite & coupons"
            subtitle="Share your code, see your coupons"
            onPress={() => router.push('/(main)/rewards')}
            isLast
          />
        </View>

        {/* Section: Support */}
        <Text style={styles.sectionHeader}>SUPPORT & SYSTEM</Text>
        <View style={styles.cardGroup}>
          <SettingsRow
            icon="chatbubbles-outline"
            iconColor="#0EA5E9"
            label="Node Agent Support"
            subtitle="Chat directly with your nearest hub agent"
            onPress={() => router.push('/(main)/contact-agent')}
          />
          <SettingsRow
            icon="information-circle-outline"
            iconColor="#64748B"
            label="App Version"
            value={`v${APP_VERSION || '1.0.0'}`}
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
          <SettingsRow
            icon="trash-outline"
            iconColor="#EF4444"
            label="Delete account"
            subtitle={deletingAccount ? 'Deleting…' : 'Permanently remove your account and data'}
            onPress={deletingAccount ? undefined : handleDeleteAccountPress}
            isLast
          />
        </View>

        {/* Sign Out CTA */}
        <View style={styles.signOutWrap}>
          <Pressable
            style={({ pressed }) => [styles.signOutBtn, pressed && styles.signOutBtnPressed]}
            onPress={handleLogoutPress}
            disabled={loggingOut}
          >
            {loggingOut ? (
              <ActivityIndicator size="small" color="#EF4444" />
            ) : (
              <>
                <Ionicons name="log-out-outline" size={18} color="#EF4444" />
                <Text style={styles.signOutBtnText}>Log Out</Text>
              </>
            )}
          </Pressable>
        </View>
      </ScrollView>
      </KeyboardAvoider>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  keyboardAvoider: { flex: 1 },
  safe: { flex: 1, backgroundColor: '#F8FAFC' },
  container: { flex: 1 },
  content: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 40,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.charcoal,
    letterSpacing: -0.4,
  },
  activeTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#059669',
  },
  activeTagText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#065F46',
    letterSpacing: 0.5,
  },
  heroCard: {
    backgroundColor: '#F0FDF4',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    marginBottom: 24,
    shadowColor: '#059669',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 14,
  },
  avatarWrap: { position: 'relative' },
  avatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  avatarText: {
    color: colors.white,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  onlineBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 13,
    height: 13,
    borderRadius: 6.5,
    backgroundColor: '#10B981',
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
    letterSpacing: -0.2,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  verifiedLabel: {
    fontSize: 9,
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
    fontSize: 14,
    fontWeight: '800',
    color: colors.charcoal,
  },
  statLbl: {
    fontSize: 9,
    fontWeight: '700',
    color: '#065F46',
    marginTop: 2,
    letterSpacing: 0.4,
  },
  statDivider: {
    width: 1,
    height: 18,
    backgroundColor: '#DCFCE7',
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.8,
    marginBottom: 8,
    marginLeft: 4,
  },
  cardGroup: {
    backgroundColor: colors.white,
    borderRadius: 18,
    paddingHorizontal: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOpacity: 0.02,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 12,
  },
  rowPressed: { opacity: 0.6 },
  rowIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: { flex: 1 },
  rowLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.charcoal,
  },
  rowSubtitle: {
    fontSize: 11.5,
    color: colors.muted,
    marginTop: 2,
  },
  rowValue: {
    fontSize: 13,
    color: colors.charcoal,
    fontWeight: '700',
    maxWidth: 140,
  },
  valueMuted: {
    fontSize: 13,
    color: colors.muted,
    fontStyle: 'italic',
  },
  editPressable: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  nameInput: {
    color: colors.charcoal,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'right',
    minWidth: 130,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.green,
  },
  divider: { height: 1, backgroundColor: '#F1F5F9' },
  signOutWrap: {
    marginTop: 8,
    marginBottom: 16,
  },
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 14,
    paddingVertical: 14,
  },
  signOutBtnPressed: {
    backgroundColor: '#FEE2E2',
    opacity: 0.85,
  },
  signOutBtnText: {
    color: '#EF4444',
    fontSize: 14,
    fontWeight: '700',
  },
});
