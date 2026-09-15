import { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TextInput, Pressable } from 'react-native';
import { useRouter, Stack, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, toE164Ng } from '@nodelink/shared';
import ProfileIcon from '../../components/ProfileIcon';
import Button from '../../components/Button';
import RatingStars from '../../components/RatingStars';
import { supabase } from '../../lib/supabaseClient';
import { useToast } from '../../lib/toast';

// Shown until clients.rating has a real value on the row — a brand-new
// customer has no rating history yet, so this isn't "0 stars," it's "not
// rated poorly or well yet." Portal writes the real value (rider-facing
// write path, see DEVELOPMENT.md → "Business address + customer rating");
// the client only ever reads it.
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

  // Refetches on every focus (not just mount) so returning from the business
  // address editor picks up a save without a manual refresh.
  useFocusEffect(
    useCallback(() => {
      // clients.phone is the e164 string we upserted at verifyOtp time (see
      // lib/otpAuth.js) — read from there rather than auth.users.phone, whose
      // stored format (with/without the leading +) isn't guaranteed here.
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

        // Self-heal: the clients row can be missing if verifyOtp()'s upsert
        // was ever missed (e.g. a session created before the clients table
        // grant existed) and no order has been placed since to trigger
        // create_order()'s own fallback upsert. auth.users.phone holds the
        // right digits but without the guaranteed leading '+' — normalize via
        // toE164Ng rather than trust the raw format.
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
    setFullName(trimmed || null); // optimistic — full_name is optional, empty clears it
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

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <Stack.Screen options={{ title: 'Profile' }} />
      <View style={styles.avatarWrap}>
        <ProfileIcon size={40} color={colors.white} />
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.label}>Name</Text>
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
            <Pressable onPress={startEditingName} hitSlop={8}>
              {savingName ? (
                <ActivityIndicator size="small" color={colors.blue} />
              ) : (
                <Text style={fullName ? styles.value : styles.valueMuted}>
                  {fullName || 'Add name'}
                </Text>
              )}
            </Pressable>
          )}
        </View>
        <View style={styles.divider} />
        <View style={styles.row}>
          <Text style={styles.label}>Phone number</Text>
          <Text style={styles.value}>{phone ?? '—'}</Text>
        </View>
        <View style={styles.divider} />
        <Pressable
          style={styles.row}
          onPress={() => router.push('/(main)/edit-business-address')}
          hitSlop={8}
        >
          <Text style={styles.label}>Business address</Text>
          <Text
            style={[
              businessAddress ? styles.value : styles.valueMuted,
              styles.addressValue,
            ]}
          >
            {businessAddress || 'Add business address'}
          </Text>
        </Pressable>
        <View style={styles.divider} />
        <View style={styles.row}>
          <Text style={styles.label}>Rating</Text>
          <RatingStars rating={rating} />
        </View>
      </View>

      <View style={styles.footer}>
        <Button label="Log out" variant="accent" loading={loggingOut} onPress={handleLogout} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas, padding: 24 },
  avatarWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginTop: 12,
    marginBottom: 24,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 20,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    gap: 12,
  },
  divider: { height: 1, backgroundColor: colors.border },
  label: { color: colors.muted, fontSize: 14 },
  value: { color: colors.charcoal, fontSize: 15, fontWeight: '600' },
  addressValue: { flexShrink: 1, textAlign: 'right' },
  valueMuted: { color: colors.muted, fontSize: 15, fontStyle: 'italic' },
  nameInput: {
    color: colors.charcoal,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'right',
    minWidth: 140,
    padding: 0,
  },
  footer: { marginTop: 'auto' },
});
