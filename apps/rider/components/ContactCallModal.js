import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Alert,
  Modal,
  Pressable,
  Linking,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing } from '../lib/theme';
import { activeCallManager } from '../lib/activeCallManager';

export function ContactCallModal({
  visible,
  onClose,
  orderRef = '',
  // Specific two-contact mode:
  recipientName = '',
  recipientPhone = '',
  onRecipientCellularCall,
  senderName = '',
  senderPhone = '',
  onSenderInAppCall,
  onSenderCellularCall,
  // Legacy / fallback single-contact mode:
  customerName = 'Customer',
  phone = '',
  onInAppCall,
  onCellularCall,
}) {
  const isMultiContactMode = Boolean(recipientPhone || senderPhone || recipientName || senderName);

  const effectiveRecipientName = recipientName || 'Recipient';
  const effectiveRecipientPhone = recipientPhone || '';
  const effectiveSenderName = senderName || customerName || 'Sender';
  const effectiveSenderPhone = senderPhone || phone || '';

  const handleStartInApp = (customHandler) => {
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
    if (customHandler) {
      customHandler();
    } else if (onInAppCall) {
      onInAppCall();
    }
  };

  const handleCellularDial = (targetPhone, customHandler) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (customHandler) {
      customHandler();
      return;
    }
    if (onCellularCall && !targetPhone) {
      onCellularCall();
      return;
    }
    if (!targetPhone) {
      Alert.alert('Phone Number', 'Phone number not available for this contact.');
      return;
    }
    onClose?.();
    const cleanPhone = String(targetPhone).replace(/\s+/g, '');
    Linking.openURL(`tel:${cleanPhone}`).catch(() => {
      Alert.alert('Dialer Error', `Unable to open phone dialer for ${cleanPhone}`);
    });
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

          {/* Modal Header */}
          <View style={styles.header}>
            <View style={styles.iconCircle}>
              <Ionicons name="call" size={20} color="#10B981" />
            </View>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>Contact Call Options</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {orderRef ? `Order Ref: #${orderRef}` : 'Call delivery contacts'}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeRoundBtn} hitSlop={10}>
              <Ionicons name="close" size={18} color="#64748B" />
            </Pressable>
          </View>

          <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false}>
            {isMultiContactMode ? (
              <>
                {/* ---------------------------------------------------- */}
                {/* SECTION 1: RECIPIENT (Cellular Call Only)             */}
                {/* ---------------------------------------------------- */}
                <View style={styles.contactSection}>
                  <View style={styles.sectionHeaderRow}>
                    <Ionicons name="flag" size={14} color="#EA580C" />
                    <Text style={styles.sectionHeaderTitleRecipient}>
                      DELIVERY RECIPIENT
                    </Text>
                  </View>
                  <Text style={styles.contactPersonName}>
                    👤 {effectiveRecipientName}
                  </Text>

                  {/* Recipient Direct Cellular SIM Call */}
                  <Pressable
                    style={({ pressed }) => [styles.optionCardOrange, pressed && styles.cardPressed]}
                    onPress={() => handleCellularDial(effectiveRecipientPhone, onRecipientCellularCall)}
                    accessibilityRole="button"
                    accessibilityLabel={`Call recipient at ${effectiveRecipientPhone}`}
                  >
                    <View style={[styles.optionIconBox, { backgroundColor: '#FFF7ED', borderColor: '#FED7AA' }]}>
                      <Ionicons name="phone-portrait-outline" size={20} color="#EA580C" />
                    </View>
                    <View style={styles.optionContent}>
                      <View style={styles.optionTitleRow}>
                        <Text style={styles.optionTitle}>Direct Cellular Call</Text>
                        <View style={styles.cellularOnlyBadge}>
                          <Text style={styles.cellularOnlyBadgeText}>CELLULAR ONLY</Text>
                        </View>
                      </View>
                      <Text style={styles.optionDesc} numberOfLines={1}>
                        {effectiveRecipientPhone ? `📞 ${effectiveRecipientPhone}` : 'No phone number available'} (opens phone dialer)
                      </Text>
                      <Text style={styles.optionSubNote}>
                        Recipient does not use app; direct cellular call only
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color="#FB923C" />
                  </Pressable>
                </View>

                {/* ---------------------------------------------------- */}
                {/* SECTION 2: SENDER (In-App Call & Cellular Call)       */}
                {/* ---------------------------------------------------- */}
                <View style={styles.contactSection}>
                  <View style={styles.sectionHeaderRow}>
                    <Ionicons name="business" size={14} color="#059669" />
                    <Text style={styles.sectionHeaderTitleSender}>
                      SENDER / SERVICE NODE MERCHANT
                    </Text>
                  </View>
                  <Text style={styles.contactPersonName}>
                    🏛️ {effectiveSenderName}
                  </Text>

                  {/* Sender Option A: Free In-App Voice Call */}
                  <Pressable
                    style={({ pressed }) => [styles.optionCard, pressed && styles.cardPressed]}
                    onPress={() => handleStartInApp(onSenderInAppCall)}
                    accessibilityRole="button"
                    accessibilityLabel="Make free in-app voice call to sender"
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
                        Free HD voice call over internet (no airtime charged)
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
                  </Pressable>

                  {/* Sender Option B: Direct Cellular Call */}
                  <Pressable
                    style={({ pressed }) => [styles.optionCard, pressed && styles.cardPressed]}
                    onPress={() => handleCellularDial(effectiveSenderPhone, onSenderCellularCall)}
                    accessibilityRole="button"
                    accessibilityLabel={`Call sender at ${effectiveSenderPhone}`}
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
                        {effectiveSenderPhone ? `📞 ${effectiveSenderPhone}` : 'No phone number'} (opens phone dialer)
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
                  </Pressable>
                </View>
              </>
            ) : (
              /* Fallback Single Contact Mode */
              <>
                <Pressable
                  style={({ pressed }) => [styles.optionCard, pressed && styles.cardPressed]}
                  onPress={() => handleStartInApp(onInAppCall)}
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

                {phone ? (
                  <Pressable
                    style={({ pressed }) => [styles.optionCard, pressed && styles.cardPressed]}
                    onPress={() => handleCellularDial(phone, onCellularCall)}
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
              </>
            )}
          </ScrollView>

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
    maxHeight: '85%',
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
    marginBottom: 14,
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
  scrollArea: {
    maxHeight: 460,
  },
  contactSection: {
    marginBottom: 14,
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  sectionHeaderTitleRecipient: {
    fontSize: 11,
    fontWeight: '800',
    color: '#EA580C',
    letterSpacing: 0.5,
  },
  sectionHeaderTitleSender: {
    fontSize: 11,
    fontWeight: '800',
    color: '#059669',
    letterSpacing: 0.5,
  },
  contactPersonName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 10,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 11,
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  optionCardOrange: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 11,
    marginBottom: 4,
    borderWidth: 1.5,
    borderColor: '#FED7AA',
    gap: 10,
  },
  cardPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.99 }],
  },
  optionIconBox: {
    width: 42,
    height: 42,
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
    fontSize: 13.5,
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
    fontSize: 9,
    fontWeight: '800',
    color: '#059669',
  },
  simBadge: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  simBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#0284C7',
  },
  cellularOnlyBadge: {
    backgroundColor: '#FFF7ED',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FFEDD5',
  },
  cellularOnlyBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#C2410C',
  },
  optionDesc: {
    fontSize: 11.5,
    color: '#475569',
    marginTop: 2,
  },
  optionSubNote: {
    fontSize: 10.5,
    color: '#94A3B8',
    marginTop: 2,
    fontStyle: 'italic',
  },
  cancelBtn: {
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 14,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
});
