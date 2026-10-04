import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TextInput, StyleSheet, Pressable, KeyboardAvoidingView, Platform } from 'react-native';
import { colors } from '../lib/theme';
import Button from './Button';

// A confirm dialog that collects a typed reason (cancelling an order a rider
// is already on, rejecting a returned package — portal 0094). `required`
// keeps the confirm button disabled until something is typed.
export default function ReasonModal({
  visible,
  title,
  message,
  placeholder = 'Type your reason',
  required = false,
  confirmLabel = 'Confirm',
  cancelLabel = 'Go back',
  loading = false,
  error = null,
  onConfirm,
  onCancel,
}) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (visible) setReason('');
  }, [visible]);

  const missing = required && !reason.trim();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.backdrop} onPress={loading ? undefined : onCancel}>
          <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
            {title ? <Text style={styles.title}>{title}</Text> : null}
            {message ? <Text style={styles.message}>{message}</Text> : null}

            <Text style={styles.label}>{required ? 'Reason (required)' : 'Reason (optional)'}</Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder={placeholder}
              placeholderTextColor={colors.muted}
              style={styles.input}
              multiline
              maxLength={300}
              editable={!loading}
            />
            {error ? <Text style={styles.error}>{error}</Text> : null}

            <View style={styles.buttonStack}>
              <Button
                label={confirmLabel}
                variant="accent"
                loading={loading}
                disabled={missing || loading}
                onPress={() => onConfirm?.(reason.trim())}
              />
              <Button label={cancelLabel} variant="ghost" disabled={loading} onPress={onCancel} />
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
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
  label: { color: colors.muted, fontSize: 13, fontWeight: '700', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    minHeight: 84,
    fontSize: 14,
    color: colors.charcoal,
    textAlignVertical: 'top',
  },
  error: { color: colors.danger, fontSize: 13, fontWeight: '600', marginTop: 8 },
  buttonStack: { gap: 10, marginTop: 18 },
});
