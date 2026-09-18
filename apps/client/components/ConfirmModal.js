import React from 'react';
import { Modal, View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import Button from './Button';

const TONES = {
  danger: {
    icon: 'alert-circle',
    iconColor: '#DC2626',
    iconBg: '#FEE2E2',
    confirmVariant: 'accent',
  },
  warning: {
    icon: 'warning',
    iconColor: '#EA580C',
    iconBg: '#FFEDD5',
    confirmVariant: 'accent',
  },
  success: {
    icon: 'checkmark-circle',
    iconColor: '#16A34A',
    iconBg: '#DCFCE7',
    confirmVariant: 'primary',
  },
  info: {
    icon: 'information-circle',
    iconColor: '#2563EB',
    iconBg: '#DBEAFE',
    confirmVariant: 'primary',
  },
};

export default function ConfirmModal({
  visible,
  title,
  message,
  confirmLabel = 'Okay',
  cancelLabel = 'Cancel',
  tone = 'warning',
  iconName,
  onConfirm,
  onCancel,
}) {
  const toneConfig = TONES[tone] || TONES.warning;
  const icon = iconName || toneConfig.icon;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel}>
        <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
          <View style={[styles.iconWrap, { backgroundColor: toneConfig.iconBg }]}>
            <Ionicons name={icon} size={28} color={toneConfig.iconColor} />
          </View>

          {title ? <Text style={styles.title}>{title}</Text> : null}
          {message ? <Text style={styles.message}>{message}</Text> : null}

          <View style={styles.buttonStack}>
            <Button
              label={confirmLabel}
              variant={toneConfig.confirmVariant}
              onPress={onConfirm}
            />
            {cancelLabel ? (
              <Button
                label={cancelLabel}
                variant="ghost"
                onPress={onCancel}
              />
            ) : null}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.8)',
    shadowColor: '#0F172A',
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    color: colors.charcoal,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
    marginBottom: 8,
  },
  message: {
    color: '#475569',
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 22,
    fontWeight: '400',
  },
  buttonStack: {
    gap: 10,
  },
});
