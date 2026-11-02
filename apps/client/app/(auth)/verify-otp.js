import { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Alert } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Field, { PinField } from '../../components/Field';
import Button from '../../components/Button';
import KeyboardAvoider from '../../components/KeyboardAvoider';
import { sendOtp, verifyOtp } from '../../lib/otpAuth';
import { resolvePostAuthRoute } from '../../lib/policyGate';
import { setReferralCode } from '../../lib/rewards';
import { extractOtp, useSmsOtp } from '../../lib/otpInput';

const RESEND_COOLDOWN_SECONDS = 30;

export default function VerifyOtpScreen() {
  const scrollRef = useRef(null);
  const { phone, invite } = useLocalSearchParams();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState(null);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS);
  const [smsListenKey, setSmsListenKey] = useState(0);

  // Android: fills the boxes from the incoming SMS after the user taps
  // "Allow" on the system consent sheet. Re-armed on resend (one SMS per listen).
  useSmsOtp(
    (smsCode) => {
      setCode(smsCode);
      setError(null);
    },
    { length: 6, enabled: !verifying, restartKey: smsListenKey }
  );

  async function handlePaste() {
    try {
      const pasted = extractOtp(await Clipboard.getStringAsync(), 6);
      if (pasted.length === 6) {
        setCode(pasted);
        setError(null);
      } else {
        setError('Copy the 6-digit code from your message first, then tap Paste.');
      }
    } catch (_) {
      setError('Could not read the clipboard. Type the code instead.');
    }
  }

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setInterval(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  async function handleVerify() {
    if (code.length < 6 || verifying) return;
    setVerifying(true);
    setError(null);
    const { error: verifyError } = await verifyOtp(phone, code);
    setVerifying(false);
    if (verifyError) {
      setError(verifyError);
      return;
    }
    router.replace(await resolvePostAuthRoute());
    // A friend's code from the sign-up screen (portal 0159). Not fatal: the
    // customer can still type it as the code on their first order.
    if (invite) {
      const result = await setReferralCode(String(invite));
      if (!result.ok) {
        Alert.alert('Invite code not added', `${result.error} You can still enter it on your first order.`);
      }
    }
  }

  // Typed the wrong number and the code will never arrive: back to sign-up,
  // which still holds what they typed. If this screen is somehow the first
  // in the stack, replace it with sign-up instead.
  function changeNumber() {
    if (verifying) return;
    if (router.canGoBack()) router.back();
    else router.replace('/(auth)/sign-up');
  }

  async function handleResend() {
    if (cooldown > 0 || resending) return;
    setResending(true);
    setError(null);
    const { error: resendError } = await sendOtp(phone);
    setResending(false);
    if (resendError) {
      setError(resendError);
      return;
    }
    setCode('');
    setCooldown(RESEND_COOLDOWN_SECONDS);
    setSmsListenKey((k) => k + 1);
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoider style={styles.flex} scrollRef={scrollRef}>
        <ScrollView ref={scrollRef} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Pressable
            onPress={changeNumber}
            hitSlop={10}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Back to change phone number"
          >
            <Ionicons name="chevron-back" size={20} color={colors.charcoal} />
          </Pressable>

          <View style={styles.badge}>
            <Ionicons name="shield-checkmark" size={14} color={colors.green} />
            <Text style={styles.kicker}>SECURE VERIFICATION</Text>
          </View>

          <Text style={styles.title}>Enter the 6-digit code</Text>
          <Text style={styles.sub}>
            We texted a code to <Text style={styles.phoneText}>{phone}</Text>
          </Text>
          <Pressable
            onPress={changeNumber}
            hitSlop={8}
            style={styles.changeNumberBtn}
            accessibilityRole="button"
          >
            <Ionicons name="create-outline" size={15} color={colors.green} />
            <Text style={styles.changeNumberText}>Wrong number? Change it</Text>
          </Pressable>

          <View style={styles.card}>
            <PinField
              value={code}
              onChangeText={(v) => {
                setCode(v);
                if (error) setError(null);
              }}
              length={6}
              mask={false}
              allowToggleMask={false}
              editable={!verifying}
            />

            <Pressable onPress={handlePaste} disabled={verifying} hitSlop={8} style={styles.pasteBtn}>
              <Ionicons name="clipboard-outline" size={15} color={colors.green} />
              <Text style={styles.pasteText}>Paste code</Text>
            </Pressable>

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={colors.orange} />
                <Text style={styles.error}>{error}</Text>
              </View>
            ) : null}

            <View style={{ marginTop: 12 }}>
              <Button
                label="Verify & Continue"
                disabled={code.length < 6}
                loading={verifying}
                onPress={handleVerify}
              />
            </View>

            <View style={{ marginTop: 8 }}>
              <Button
                label={
                  cooldown > 0
                    ? `Resend code in 0:${String(cooldown).padStart(2, '0')}`
                    : 'Resend verification code'
                }
                variant="ghost"
                disabled={cooldown > 0}
                loading={resending}
                onPress={handleResend}
              />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoider>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  scroll: { padding: 24, paddingBottom: 36 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: colors.softGreen,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    marginTop: 12,
    marginBottom: 12,
  },
  kicker: { color: colors.green, fontWeight: '800', letterSpacing: 0.6, fontSize: 11 },
  title: { color: colors.charcoal, fontSize: 30, fontWeight: '800', letterSpacing: -0.5 },
  sub: { color: colors.muted, fontSize: 14, marginTop: 8, lineHeight: 20 },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  changeNumberBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 6,
    marginTop: 4,
    marginBottom: 18,
  },
  changeNumberText: { color: colors.green, fontSize: 13, fontWeight: '700' },
  phoneText: { color: colors.charcoal, fontWeight: '700' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 22,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...elevation.sm,
  },
  codeInput: {
    fontSize: 24,
    letterSpacing: 8,
    textAlign: 'center',
    fontWeight: '700',
  },
  pasteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'center',
    paddingVertical: 4,
  },
  pasteText: { color: colors.green, fontSize: 13, fontWeight: '700' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 107, 0, 0.08)',
    padding: 10,
    borderRadius: radius.md,
    marginTop: 10,
  },
  error: { color: colors.orange, fontSize: 13, fontWeight: '600', flex: 1 },
});
