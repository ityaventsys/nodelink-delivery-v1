import { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TextInput, Pressable } from 'react-native';
import { useRouter, Stack, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { toE164Ng } from '@nodelink/shared';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Button from '../../components/Button';
import RatingStars from '../../components/RatingStars';
import { supabase } from '../../lib/supabaseClient';
import { useToast } from '../../lib/toast';

const DEFAULT_RATING = 2;

export default function ProfileScreen() {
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
  const [loggingOut, setLoggingOut] = useState(false);

  useFocusEffect(
    useCallback(() => {
      supabase.auth.getUser().then(async ({ data }) => {
        const user = data?.user;
        if (!user?.id) return;
        setUserId(user.id);

        const { data: client } = await supabase
          .from('clients')
          .select('phone, full_name, address, rating')
          .eq('id', user.id)
          .single();

        setFullName(client?.full_name ?? null);
        setBusinessAddress(client?.address ?? null);
        setRating(client?.rating ?? DEFAULT_RATING);

        if (client?.phone) {
          setPhone(client.phone);
          return;
        }

        const fallbackPhone = toE164Ng(user.phone);
        if (!fallbackPhone) return;

        setPhone(fallbackPhone);
        const { error: upsertError } = await supabase
          .from('clients')
          .upsert({ id: user.id, phone: fallbackPhone });
        if (upsertError) {
          console.warn('[profile] clients self-heal upsert failed:', upsertError.message);
        }
      });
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
    }
  }

  async function handleLogout() {
    setLoggingOut(true);
    await supabase.auth.signOut();
    router.replace('/(auth)/sign-up');
  }

  const initials = fullName
    ? fullName
        .split(' ')
        .filter(Boolean)
        .map((n) => n[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : null;

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <Stack.Screen options={{ title: 'Profile' }} />
      
      {/* Avatar Header */}
      <View style={styles.header}>
        <View style={styles.avatarWrap}>
          {initials ? (
            <Text style={styles.avatarText}>{initials}</Text>
          ) : (
            <Ionicons name="person" size={36} color={colors.white} />
          )}
        </View>
        <Text style={styles.userName}>{fullName || 'NodeLink Customer'}</Text>
        <Text style={styles.userPhone}>{phone ?? '—'}</Text>
      </View>

      {/* Profile Details Card */}
      <View style={styles.card}>
        {/* Full Name Row */}
        <View style={styles.row}>
          <View style={styles.rowLeft}>
            <Ionicons name="person-outline" size={18} color={colors.muted} />
            <Text style={styles.label}>Name</Text>
          </View>
          {editingName ? (
            <TextInput
              style={styles.nameInput}
              value={nameDraft}
              onChangeText={setNameDraft}
              placeholder="Add your name"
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
                  <Text style={fullName ? styles.value : styles.valueMuted}>
                    {fullName || 'Add name'}
                  </Text>
                  <Ionicons name="pencil" size={14} color={colors.green} style={{ marginLeft: 4 }} />
                </>
              )}
            </Pressable>
          )}
        </View>

        <View style={styles.divider} />

        {/* Phone Row */}
        <View style={styles.row}>
          <View style={styles.rowLeft}>
            <Ionicons name="call-outline" size={18} color={colors.muted} />
            <Text style={styles.label}>Phone</Text>
          </View>
          <Text style={styles.value}>{phone ?? '—'}</Text>
        </View>

        <View style={styles.divider} />

        {/* Business Address Row */}
        <Pressable
          style={styles.row}
          onPress={() => router.push('/(main)/edit-business-address')}
          hitSlop={8}
        >
          <View style={styles.rowLeft}>
            <Ionicons name="location-outline" size={18} color={colors.muted} />
            <Text style={styles.label}>Address</Text>
          </View>
          <View style={styles.addressRight}>
            <Text
              style={[
                businessAddress ? styles.value : styles.valueMuted,
                styles.addressValue,
              ]}
              numberOfLines={1}
            >
              {businessAddress || 'Add address'}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={colors.muted} />
          </View>
        </Pressable>

        <View style={styles.divider} />

        {/* Customer Rating Row */}
        <View style={styles.row}>
          <View style={styles.rowLeft}>
            <Ionicons name="star-outline" size={18} color={colors.muted} />
            <Text style={styles.label}>Rating</Text>
          </View>
          <RatingStars rating={rating} />
        </View>
      </View>

      <View style={styles.footer}>
        <Button
          label="Log out"
          variant="secondary"
          loading={loggingOut}
          onPress={handleLogout}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg, padding: 20 },
  header: {
    alignItems: 'center',
    marginVertical: 18,
  },
  avatarWrap: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    ...elevation.sm,
  },
  avatarText: {
    color: colors.white,
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  userName: {
    color: colors.charcoal,
    fontSize: 18,
    fontWeight: '800',
  },
  userPhone: {
    color: colors.muted,
    fontSize: 13,
    marginTop: 3,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: 18,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...elevation.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    gap: 12,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  divider: { height: 1, backgroundColor: colors.borderLight },
  label: { color: colors.charcoal, fontSize: 14, fontWeight: '600' },
  value: { color: colors.charcoal, fontSize: 14, fontWeight: '700' },
  valueMuted: { color: colors.muted, fontSize: 14, fontStyle: 'italic' },
  editPressable: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  nameInput: {
    color: colors.charcoal,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
    minWidth: 140,
    padding: 0,
  },
  addressRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  addressValue: {
    flexShrink: 1,
    textAlign: 'right',
    maxWidth: 160,
  },
  footer: { marginTop: 'auto', paddingTop: 20 },
});
