import React, { useState } from 'react';
import { View, Text, StyleSheet, Modal, Pressable, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { colors, radius, elevation } from '../../lib/theme';
import { useRideDraft } from '../../lib/rideDraft';

export default function ShareTripModal({ visible, onClose }) {
  const { draft } = useRideDraft();
  const [copied, setCopied] = useState(false);

  const trackingUrl = `https://nodelink.ng/track/ride/${draft.activeRideId || 'demo'}`;
  const shareMessage = `I'm riding with NodeLink in a ${draft.driver?.vehicleColor || 'Silver'} ${draft.driver?.vehicleModel || 'Car'} (Plate: ${draft.driver?.licensePlate || 'RSH-842-AB'}). Follow my trip live: ${trackingUrl}`;

  function handleCopy() {
    Clipboard.setStringAsync(trackingUrl).catch(() => {});
    setCopied(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setTimeout(() => setCopied(false), 2500);
  }

  function handleShareWhatsApp() {
    const url = `whatsapp://send?text=${encodeURIComponent(shareMessage)}`;
    Linking.openURL(url).catch(() => {
      // Fallback to web WhatsApp or copy
      handleCopy();
    });
  }

  function handleShareSms() {
    const url = `sms:?body=${encodeURIComponent(shareMessage)}`;
    Linking.openURL(url).catch(() => handleCopy());
  }

  return (
    <Modal visible={visible} transparent animationType="slide">
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.iconCircle}>
              <Ionicons name="share-social" size={22} color={colors.green} />
            </View>
            <View style={styles.headerInfo}>
              <Text style={styles.title}>Share Your Trip</Text>
              <Text style={styles.subtitle}>
                Friends and family can track your route and driver live in real time.
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={colors.muted} />
            </Pressable>
          </View>

          {/* Trip Summary Pill */}
          <View style={styles.summaryPill}>
            <Ionicons name="car" size={16} color={colors.green} />
            <Text style={styles.summaryText}>
              {draft.driver?.vehicleModel} • {draft.driver?.licensePlate}
            </Text>
          </View>

          {/* Quick Share Actions */}
          <View style={styles.actionsList}>
            <Pressable style={styles.actionBtn} onPress={handleShareWhatsApp}>
              <View style={[styles.actionIconBox, { backgroundColor: '#DCFCE7' }]}>
                <Ionicons name="logo-whatsapp" size={22} color="#16A34A" />
              </View>
              <View style={styles.actionTextWrap}>
                <Text style={styles.actionTitle}>Share via WhatsApp</Text>
                <Text style={styles.actionSub}>Send tracking link directly to trusted chats</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>

            <Pressable style={styles.actionBtn} onPress={handleShareSms}>
              <View style={[styles.actionIconBox, { backgroundColor: '#EFF6FF' }]}>
                <Ionicons name="chatbox-ellipses" size={20} color="#0066FF" />
              </View>
              <View style={styles.actionTextWrap}>
                <Text style={styles.actionTitle}>Send via SMS</Text>
                <Text style={styles.actionSub}>Text link to any emergency contact</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>

            <Pressable style={styles.actionBtn} onPress={handleCopy}>
              <View style={[styles.actionIconBox, { backgroundColor: '#F1F5F9' }]}>
                <Ionicons
                  name={copied ? 'checkmark-circle' : 'copy-outline'}
                  size={20}
                  color={copied ? colors.green : colors.text}
                />
              </View>
              <View style={styles.actionTextWrap}>
                <Text style={styles.actionTitle}>
                  {copied ? 'Link Copied to Clipboard!' : 'Copy Live Link'}
                </Text>
                <Text style={styles.actionSub} numberOfLines={1}>
                  {trackingUrl}
                </Text>
              </View>
            </Pressable>
          </View>

          <Pressable style={styles.doneBtn} onPress={onClose}>
            <Text style={styles.doneBtnText}>Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'flex-end',
  },
  card: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xxl || 24,
    borderTopRightRadius: radius.xxl || 24,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 32,
    ...elevation.high,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#E8F5E9',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  headerInfo: {
    flex: 1,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  subtitle: {
    fontSize: 12.5,
    color: colors.muted,
    marginTop: 2,
    lineHeight: 17,
  },
  closeBtn: {
    padding: 6,
  },
  summaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: radius.md,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
    gap: 8,
  },
  summaryText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  actionsList: {
    gap: 10,
    marginBottom: 18,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
  },
  actionIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  actionTextWrap: {
    flex: 1,
  },
  actionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  actionSub: {
    fontSize: 11.5,
    color: colors.muted,
    marginTop: 1,
  },
  doneBtn: {
    backgroundColor: '#F1F5F9',
    paddingVertical: 12,
    borderRadius: radius.lg,
    alignItems: 'center',
  },
  doneBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
});
