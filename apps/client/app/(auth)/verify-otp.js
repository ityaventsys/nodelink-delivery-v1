import { useState } from 'react';
import { View, Text, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '@nodelink/shared';
import Field from '../../components/Field';
import Button from '../../components/Button';

export default function VerifyOtpScreen() {
  const { phone } = useLocalSearchParams();
  const router = useRouter();
  const [code, setCode] = useState('');

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View>
          <Text style={styles.kicker}>Verification</Text>
          <Text style={styles.title}>Enter the code</Text>
          <Text style={styles.sub}>Sent to {phone}</Text>
          <Field
            placeholder="••••••"
            keyboardType="number-pad"
            maxLength={6}
            value={code}
            onChangeText={setCode}
          />
        </View>
        <View>
          <Button
            label="Verify"
            disabled={code.length < 6}
            onPress={() => router.replace('/(main)')}
          />
          <Text style={styles.resend}>Resend code in 0:24</Text>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  flex: { flex: 1, padding: 24, justifyContent: 'space-between' },
  kicker: { color: colors.green, fontWeight: '700', letterSpacing: 0.6, marginBottom: 8 },
  title: { color: colors.charcoal, fontSize: 32, fontWeight: '700' },
  sub: { color: colors.muted, fontSize: 16, marginTop: 8, marginBottom: 28 },
  resend: { textAlign: 'center', color: colors.blue, marginTop: 16, fontWeight: '600' },
});
