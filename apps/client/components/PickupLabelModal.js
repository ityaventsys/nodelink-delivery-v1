import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TextInput, StyleSheet, Pressable } from 'react-native';
import { colors } from '../lib/theme';
import Button from './Button';
import KeyboardAvoider from './KeyboardAvoider';

// Long enough to be a place name or landmark, not a stray letter.
const MIN_LENGTH = 3;

// Lets the sender replace the looked-up pickup name with their own (the place
// they are actually in, or a landmark the rider will recognise) when the map
// has named the wrong one. Only the wording changes; the pin stays put.
export default function PickupLabelModal({ visible, initialValue = '', onSave, onCancel }) {
  const [text, setText] = useState(initialValue);

  useEffect(() => {
    if (visible) setText(initialValue);
    // Reset only when the dialog opens, not while the sender is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const trimmed = text.trim();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoider style={styles.flex}>
        <Pressable style={styles.backdrop} onPress={onCancel}>
          <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.title}>Name this pickup point</Text>
            <Text style={styles.message}>
              If the name shown is wrong, type the place you are in or a nearby landmark your rider will recognise.
            </Text>

            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="e.g. Divine Homes Estate, by the main gate"
              placeholderTextColor={colors.muted}
              style={styles.input}
              multiline
              maxLength={120}
              autoCapitalize="words"
              autoFocus
              selectTextOnFocus
            />

            <View style={styles.buttonStack}>
              <Button label="Save" disabled={trimmed.length < MIN_LENGTH} onPress={() => onSave?.(trimmed)} />
              <Button label="Cancel" variant="ghost" onPress={onCancel} />
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    shadowColor: '#0F172A',
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  title: { color: colors.charcoal, fontSize: 20, fontWeight: '800', letterSpacing: -0.3, marginBottom: 8 },
  message: { color: '#475569', fontSize: 14, lineHeight: 21, marginBottom: 16 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    minHeight: 64,
    fontSize: 14,
    color: colors.charcoal,
    textAlignVertical: 'top',
  },
  buttonStack: { gap: 10, marginTop: 18 },
});
