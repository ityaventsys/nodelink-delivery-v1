import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Alert,
  Modal,
  Pressable,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing } from '../lib/theme';
import { activeCallManager } from '../lib/activeCallManager';

export function ContactCallModal({
  visible,
  onClose,
  customerName = 'Customer',
  orderRef = '',
  phone = '',
  onInAppCall,
  onCellularCall,
}) {
  const handleInApp = () => {
    if (activeCallManager.isCallActive()) {
      Alert.alert(
        'Call Already in Progress',
        activeCallManager.hasIncomingCall()
          ? 'You have an incoming call ringing. Please answer or decline the call first.'
          : 'You are already on an active call. Please end the current call before placing a new one.'
      );
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    if (onInAppCall) onInAppCall();
  };

  const handleCellular = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (onCellularCall) onCellularCall();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.handle} />

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.iconCircle}>
              <Ionicons name="call" size={20} color="#10B981" />
            </View>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>Contact Customer</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {customerName}{orderRef ? ` • Ref: ${orderRef}` : ''}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeRoundBtn} hitSlop={10}>
              <Ionicons name="close" size={18} color="#64748B" />
            </Pressable>
          </View>

          {/* Option 1: In-App Voice Call */}
          <Pressable
            style={({ pressed }) => [styles.optionCard, pressed && styles.cardPressed]}
            onPress={handleInApp}
            accessibilityRole="button"
            accessibilityLabel="Make free in-app voice call"
          >
            <View style={[styles.optionIconBox, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
              <Ionicons name="call" size={20} color="#10B981" />
            </View>
            <View style={styles.optionContent}>
              <View style={styles.optionTitleRow}>
                <Text style={styles.optionTitle}>In-App Voice Call</Text>
                <View style={styles.freeBadge}>
                  <Text style={styles.freeBadgeText}>FREE • IN-APP</Text>
                </View>
              </View>
              <Text style={styles.optionDesc}>
                HD audio call over internet (no airtime charged)
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
          </Pressable>

          {/* Option 2: Direct Cellular SIM Call */}
          {phone ? (
            <Pressable
              style={({ pressed }) => [styles.optionCard, pressed && styles.cardPressed]}
              onPress={handleCellular}
              accessibilityRole="button"
              accessibilityLabel={`Call ${phone} directly`}
            >
              <View style={[styles.optionIconBox, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}>
                <Ionicons name="phone-portrait-outline" size={20} color="#0284C7" />
              </View>
              <View style={styles.optionContent}>
                <View style={styles.optionTitleRow}>
                  <Text style={styles.optionTitle}>Direct Cellular Call</Text>
                  <View style={styles.simBadge}>
                    <Text style={styles.simBadgeText}>CELLULAR SIM</Text>
                  </View>
                </View>
                <Text style={styles.optionDesc} numberOfLines={1}>
                  {phone} (opens phone dialer)
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
            </Pressable>
          ) : null}

          {/* Cancel Button */}
          <Pressable onPress={onClose} style={({ pressed }) => [styles.cancelBtn, pressed && styles.cardPressed]}>
            <Text style={styles.cancelBtnText}>Cancel</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.lg,
    paddingBottom: 36,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E2E8F0',
    alignSelf: 'center',
    marginBottom: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 18,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCopy: {
    flex: 1,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.charcoal,
  },
  subtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
    fontWeight: '500',
  },
  closeRoundBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  cardPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.99 }],
  },
  optionIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  optionContent: {
    flex: 1,
  },
  optionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  optionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.charcoal,
  },
  freeBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  freeBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#059669',
  },
  simBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  simBadgeText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#475569',
  },
  optionDesc: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 3,
  },
  cancelBtn: {
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    marginTop: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
});
