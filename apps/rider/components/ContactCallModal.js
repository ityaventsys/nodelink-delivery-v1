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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
  const insets = useSafeAreaInsets();
  const isMultiContactMode = Boolean(recipientPhone || senderPhone || recipientName || senderName);

  const effectiveRecipientName = recipientName || 'Recipient';
  const effectiveRecipientPhone = recipientPhone || '';
  const effectiveSenderName = senderName || customerName || 'Sender / Merchant';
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
      Alert.alert('Phone Number Unavailable', 'No phone number is registered for this contact.');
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
        <Pressable style={[styles.sheet, { paddingBottom: 32 + insets.bottom }]} onPress={(e) => e.stopPropagation()}>
          {/* Top Grabber */}
          <View style={styles.handle} />

          {/* Modal Header */}
          <View style={styles.header}>
            <View style={styles.iconCircle}>
              <Ionicons name="call" size={20} color="#059669" />
            </View>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>Contact Call Options</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {orderRef ? `Active Order: ${orderRef}` : 'Choose contact method'}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeRoundBtn} hitSlop={12}>
              <Ionicons name="close" size={18} color="#64748B" />
            </Pressable>
          </View>

          <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false}>
            {isMultiContactMode ? (
              <>
                {/* ---------------------------------------------------- */}
                {/* SECTION 1: RECIPIENT (Direct Cellular Only)           */}
                {/* ---------------------------------------------------- */}
                <View style={styles.contactSectionOrange}>
                  <View style={styles.sectionHeaderRow}>
                    <View style={styles.sectionBadgeOrange}>
                      <Ionicons name="flag" size={12} color="#C2410C" />
                      <Text style={styles.sectionBadgeTextOrange}>DELIVERY RECIPIENT</Text>
                    </View>
                    <Text style={styles.sectionSubtitle}>Drop-off destination</Text>
                  </View>

                  {/* Person Details Row */}
                  <View style={styles.personRow}>
                    <View style={styles.avatarCircleOrange}>
                      <Ionicons name="person" size={17} color="#EA580C" />
                    </View>
                    <View style={styles.personMeta}>
                      <Text style={styles.personName} numberOfLines={1}>
                        {effectiveRecipientName}
                      </Text>
                      <Text style={styles.personPhone}>
                        {effectiveRecipientPhone ? `📞 ${effectiveRecipientPhone}` : 'No phone number available'}
                      </Text>
                    </View>
                  </View>

                  {/* Action Button: Direct Cellular Call */}
                  <Pressable
                    style={({ pressed }) => [styles.actionCardOrange, pressed && styles.cardPressed]}
                    onPress={() => handleCellularDial(effectiveRecipientPhone, onRecipientCellularCall)}
                    accessibilityRole="button"
                    accessibilityLabel={`Call recipient at ${effectiveRecipientPhone}`}
                  >
                    <View style={styles.actionIconOrange}>
                      <Ionicons name="call" size={18} color="#FFFFFF" />
                    </View>
                    <View style={styles.actionInfo}>
                      <Text style={styles.actionTitle}>Direct Cellular Call</Text>
                      <Text style={styles.actionDesc}>
                        Mobile SIM call (recipient has no app)
                      </Text>
                    </View>
                    <View style={styles.callPillOrange}>
                      <Text style={styles.callPillTextOrange}>Call</Text>
                      <Ionicons name="arrow-forward" size={13} color="#FFFFFF" />
                    </View>
                  </Pressable>
                </View>

                {/* ---------------------------------------------------- */}
                {/* SECTION 2: SENDER (In-App Voice + Cellular Call)      */}
                {/* ---------------------------------------------------- */}
                <View style={styles.contactSectionGreen}>
                  <View style={styles.sectionHeaderRow}>
                    <View style={styles.sectionBadgeGreen}>
                      <Ionicons name="business" size={12} color="#047857" />
                      <Text style={styles.sectionBadgeTextGreen}>SENDER / MERCHANT</Text>
                    </View>
                    <Text style={styles.sectionSubtitle}>Pickup origin</Text>
                  </View>

                  {/* Person Details Row */}
                  <View style={styles.personRow}>
                    <View style={styles.avatarCircleGreen}>
                      <Ionicons name="business" size={17} color="#059669" />
                    </View>
                    <View style={styles.personMeta}>
                      <Text style={styles.personName} numberOfLines={1}>
                        {effectiveSenderName}
                      </Text>
                      <Text style={styles.personPhone}>
                        {effectiveSenderPhone ? `📞 ${effectiveSenderPhone}` : 'No phone number available'}
                      </Text>
                    </View>
                  </View>

                  {/* Sender Action A: Free In-App Voice Call */}
                  <Pressable
                    style={({ pressed }) => [styles.actionCardGreen, pressed && styles.cardPressed]}
                    onPress={() => handleStartInApp(onSenderInAppCall)}
                    accessibilityRole="button"
                    accessibilityLabel="Free in-app voice call to sender"
                  >
                    <View style={styles.actionIconGreen}>
                      <Ionicons name="call" size={18} color="#FFFFFF" />
                    </View>
                    <View style={styles.actionInfo}>
                      <View style={styles.titleWithTag}>
                        <Text style={styles.actionTitle}>In-App Voice Call</Text>
                        <View style={styles.freeBadge}>
                          <Text style={styles.freeBadgeText}>FREE HD</Text>
                        </View>
                      </View>
                      <Text style={styles.actionDesc}>
                        Free internet call • No airtime charged
                      </Text>
                    </View>
                    <View style={styles.callPillGreen}>
                      <Text style={styles.callPillTextGreen}>Call</Text>
                      <Ionicons name="arrow-forward" size={13} color="#FFFFFF" />
                    </View>
                  </Pressable>

                  {/* Sender Action B: Direct Cellular Call */}
                  <Pressable
                    style={({ pressed }) => [styles.actionCardBlue, pressed && styles.cardPressed]}
                    onPress={() => handleCellularDial(effectiveSenderPhone, onSenderCellularCall)}
                    accessibilityRole="button"
                    accessibilityLabel={`Cellular call to sender at ${effectiveSenderPhone}`}
                  >
                    <View style={styles.actionIconBlue}>
                      <Ionicons name="phone-portrait-outline" size={18} color="#FFFFFF" />
                    </View>
                    <View style={styles.actionInfo}>
                      <View style={styles.titleWithTag}>
                        <Text style={styles.actionTitle}>Direct Cellular Call</Text>
                        <View style={styles.simBadge}>
                          <Text style={styles.simBadgeText}>SIM</Text>
                        </View>
                      </View>
                      <Text style={styles.actionDesc}>
                        Standard mobile call via your phone dialer
                      </Text>
                    </View>
                    <View style={styles.callPillBlue}>
                      <Text style={styles.callPillTextBlue}>Call</Text>
                      <Ionicons name="arrow-forward" size={13} color="#0284C7" />
                    </View>
                  </Pressable>
                </View>
              </>
            ) : (
              /* Fallback Single Contact Mode */
              <View style={styles.contactSectionGreen}>
                <View style={styles.personRow}>
                  <View style={styles.avatarCircleGreen}>
                    <Ionicons name="person" size={17} color="#059669" />
                  </View>
                  <View style={styles.personMeta}>
                    <Text style={styles.personName} numberOfLines={1}>{customerName}</Text>
                    <Text style={styles.personPhone}>{phone ? `📞 ${phone}` : 'No phone number'}</Text>
                  </View>
                </View>

                {/* Free In-App Call */}
                <Pressable
                  style={({ pressed }) => [styles.actionCardGreen, pressed && styles.cardPressed]}
                  onPress={() => handleStartInApp(onInAppCall)}
                >
                  <View style={styles.actionIconGreen}>
                    <Ionicons name="call" size={18} color="#FFFFFF" />
                  </View>
                  <View style={styles.actionInfo}>
                    <View style={styles.titleWithTag}>
                      <Text style={styles.actionTitle}>In-App Voice Call</Text>
                      <View style={styles.freeBadge}>
                        <Text style={styles.freeBadgeText}>FREE HD</Text>
                      </View>
                    </View>
                    <Text style={styles.actionDesc}>Free HD call over internet</Text>
                  </View>
                  <View style={styles.callPillGreen}>
                    <Text style={styles.callPillTextGreen}>Call</Text>
                    <Ionicons name="arrow-forward" size={13} color="#FFFFFF" />
                  </View>
                </Pressable>

                {/* Cellular Call */}
                {phone ? (
                  <Pressable
                    style={({ pressed }) => [styles.actionCardBlue, pressed && styles.cardPressed]}
                    onPress={() => handleCellularDial(phone, onCellularCall)}
                  >
                    <View style={styles.actionIconBlue}>
                      <Ionicons name="phone-portrait-outline" size={18} color="#FFFFFF" />
                    </View>
                    <View style={styles.actionInfo}>
                      <View style={styles.titleWithTag}>
                        <Text style={styles.actionTitle}>Direct Cellular Call</Text>
                        <View style={styles.simBadge}>
                          <Text style={styles.simBadgeText}>SIM</Text>
                        </View>
                      </View>
                      <Text style={styles.actionDesc}>Standard cellular call</Text>
                    </View>
                    <View style={styles.callPillBlue}>
                      <Text style={styles.callPillTextBlue}>Call</Text>
                      <Ionicons name="arrow-forward" size={13} color="#0284C7" />
                    </View>
                  </Pressable>
                ) : null}
              </View>
            )}
          </ScrollView>

          {/* Dismiss Button */}
          <Pressable onPress={onClose} style={({ pressed }) => [styles.cancelBtn, pressed && styles.cardPressed]}>
            <Text style={styles.cancelBtnText}>Dismiss</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 32,
    maxHeight: '88%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 20,
  },
  handle: {
    width: 38,
    height: 4.5,
    borderRadius: 3,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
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
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 12.5,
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
    maxHeight: 480,
  },

  /* Recipient Section */
  contactSectionOrange: {
    marginBottom: 14,
    backgroundColor: '#FFFBF5',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#FED7AA',
  },
  sectionBadgeOrange: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFEDD5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FDBA74',
  },
  sectionBadgeTextOrange: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#C2410C',
    letterSpacing: 0.5,
  },

  /* Sender Section */
  contactSectionGreen: {
    marginBottom: 14,
    backgroundColor: '#F8FCFA',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#BBF7D0',
  },
  sectionBadgeGreen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  sectionBadgeTextGreen: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#047857',
    letterSpacing: 0.5,
  },

  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionSubtitle: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '600',
  },

  /* Person info */
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  avatarCircleOrange: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFEDD5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCircleGreen: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  personMeta: {
    flex: 1,
  },
  personName: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  personPhone: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 1,
  },

  /* Action Cards */
  actionCardOrange: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1.5,
    borderColor: '#FED7AA',
    gap: 10,
    shadowColor: '#EA580C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  actionIconOrange: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: '#EA580C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  callPillOrange: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EA580C',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
  },
  callPillTextOrange: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },

  actionCardGreen: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: '#A7F3D0',
    gap: 10,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  actionIconGreen: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
  },
  callPillGreen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#059669',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
  },
  callPillTextGreen: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },

  actionCardBlue: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1.5,
    borderColor: '#BAE6FD',
    gap: 10,
  },
  actionIconBlue: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: '#0284C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  callPillBlue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F0F9FF',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  callPillTextBlue: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0284C7',
  },

  actionInfo: {
    flex: 1,
  },
  titleWithTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  actionDesc: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },

  freeBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  freeBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#059669',
  },
  simBadge: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  simBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#0284C7',
  },

  cardPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.985 }],
  },

  cancelBtn: {
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 14,
    marginTop: 10,
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
});
