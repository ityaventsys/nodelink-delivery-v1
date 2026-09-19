import React from 'react';
import { Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { colors } from '@nodelink/shared';
import { extractOtp } from '../lib/otpInput';

// "Paste code" — reads the clipboard, pulls a `length`-digit code out of it
// (a copied SMS message works) and hands it to onPaste. onInvalid
// gets a friendly message when there's no usable code.
export function PasteCodeButton({ onPaste, onInvalid, length = 6, disabled }) {
  async function handlePress() {
    try {
      const code = extractOtp(await Clipboard.getStringAsync(), length);
      if (code.length === length) onPaste(code);
      else onInvalid?.(`Copy the ${length}-digit code from your message first, then tap Paste.`);
    } catch (_) {
      onInvalid?.('Could not read the clipboard. Type the code instead.');
    }
  }

  return (
    <Pressable onPress={handlePress} disabled={disabled} hitSlop={8} style={styles.btn}>
      <Ionicons name="clipboard-outline" size={15} color={colors.green} />
      <Text style={styles.text}>Paste code</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', paddingVertical: 4 },
  text: { color: colors.green, fontSize: 13, fontWeight: '700' },
});
