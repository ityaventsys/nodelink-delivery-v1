import { useState, useRef } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  ScrollView,
  Pressable,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { looksLikePhoneNumber, toE164Ng } from '@nodelink/shared';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Field from '../../components/Field';
import Button from '../../components/Button';
import KeyboardAvoider from '../../components/KeyboardAvoider';
import { sendOtp } from '../../lib/otpAuth';

export default function SignUpScreen() {
  const scrollRef = useRef(null);
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  // A friend's invite code (portal 0159), applied once the phone is verified.
  const [showInvite, setShowInvite] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const e164 = toE164Ng(phone);
  const validPhone = looksLikePhoneNumber(e164);

  async function handleSendOtp() {
    if (!validPhone || sending) return;
    setSending(true);
    setError(null);
    const { error: sendError } = await sendOtp(e164);
    setSending(false);
    if (sendError) {
      setError(sendError);
      return;
    }
    const invite = inviteCode.trim();
    router.push({ pathname: '/(auth)/verify-otp', params: invite ? { phone: e164, invite } : { phone: e164 } });
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoider style={styles.flex} scrollRef={scrollRef}>
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.logoWrap}>
            <Image
              source={require('../../assets/logo-horizontal.png')}
              style={styles.logo}
              resizeMode="contain"
            />
          </View>

          <View style={styles.heroSection}>
            <Text style={styles.title}>Send a package</Text>
            <Text style={styles.sub}>
              Sign in with your Nigerian mobile number. We'll text a 6-digit verification code.
            </Text>
          </View>

          <View style={styles.card}>
            <Field
              label="Phone number"
              placeholder="0803 000 0000"
              keyboardType="phone-pad"
              value={phone}
              onChangeText={(t) => {
                setPhone(t);
                if (error) setError(null);
              }}
              editable={!sending}
            />
            <View style={styles.hintRow}>
              <Ionicons name="information-circle-outline" size={14} color={colors.muted} />
              <Text style={styles.hint}>{e164 || '+234 …'}</Text>
            </View>

            {showInvite ? (
              <Field
                label="Invite code (optional)"
                placeholder="e.g. NLQ9NRR3"
                value={inviteCode}
                onChangeText={(t) => setInviteCode(t.toUpperCase().replace(/\s/g, ''))}
                autoCapitalize="characters"
                editable={!sending}
                style={{ marginTop: 6 }}
              />
            ) : (
              <Pressable onPress={() => setShowInvite(true)} hitSlop={8} style={styles.inviteLink}>
                <Text style={styles.inviteLinkText}>Have an invite code?</Text>
              </Pressable>
            )}

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={colors.orange} />
                <Text style={styles.error}>{error}</Text>
              </View>
            ) : null}

            <View style={{ marginTop: 8 }}>
              <Button
                label="Send Verification Code"
                disabled={!validPhone}
                loading={sending}
                onPress={handleSendOtp}
              />
            </View>
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <Text style={styles.footerText}>Secured by NodeLink Global Service</Text>
        </View>
      </KeyboardAvoider>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  inviteLink: { alignSelf: 'flex-start', marginTop: 4, marginBottom: 4 },
  inviteLinkText: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  flex: { flex: 1 },
  scroll: { padding: 24, paddingBottom: 36 },
  logoWrap: { alignItems: 'flex-start', marginTop: 12, marginBottom: 28 },
  logo: { width: 150, height: 48 },
  heroSection: { marginBottom: 24 },
  title: { color: colors.charcoal, fontSize: 32, fontWeight: '800', letterSpacing: -0.5 },
  sub: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 8 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 22,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...elevation.sm,
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 6,
    marginBottom: 16,
  },
  hint: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 107, 0, 0.08)',
    padding: 10,
    borderRadius: radius.md,
    marginBottom: 14,
  },
  error: { color: colors.orange, fontSize: 13, fontWeight: '600', flex: 1 },
  footer: { paddingVertical: 16, paddingHorizontal: 24 },
  footerText: { color: colors.muted, fontSize: 11, textAlign: 'center', fontWeight: '500' },
});
