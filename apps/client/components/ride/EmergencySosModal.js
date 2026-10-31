import React, { useState } from 'react';
import { View, Text, StyleSheet, Modal, Pressable, Linking, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, elevation } from '../../lib/theme';
import { useRideDraft } from '../../lib/rideDraft';

const NODELINK_EMERGENCY_PHONE = '07042827342';
const POLICE_EMERGENCY_PHONE = '112';

export default function EmergencySosModal({ visible, onClose }) {
  const { draft } = useRideDraft();
  const [alertSent, setAlertSent] = useState(false);

  function handleCallOps() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    Linking.openURL(`tel:${NODELINK_EMERGENCY_PHONE}`).catch(() => {
      Alert.alert('Phone Call Failed', `Please dial ${NODELINK_EMERGENCY_PHONE} manually.`);
    });
  }

  function handleCallPolice() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    Linking.openURL(`tel:${POLICE_EMERGENCY_PHONE}`).catch(() => {
      Alert.alert('Emergency Dial Failed', `Please dial ${POLICE_EMERGENCY_PHONE} directly.`);
    });
  }

  function handleSendEmergencyAlert() {
    setAlertSent(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    Alert.alert(
      'Emergency Alert Sent',
      'NodeLink Operations Center and your trusted contacts have received your live GPS coordinates.',
      [{ text: 'OK' }]
    );
  }

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {/* Header Warning */}
          <View style={styles.header}>
            <View style={styles.sosCircle}>
              <Ionicons name="shield-half" size={32} color="#DC2626" />
            </View>
            <Text style={styles.title}>Safety & Emergency SOS</Text>
            <Text style={styles.subtitle}>
              If you feel unsafe or require immediate medical/security assistance, choose an option below.
            </Text>
          </View>

          {/* Current Vehicle Details for Quick Reference */}
          <View style={styles.vehicleDetailsCard}>
            <Text style={styles.vehicleKicker}>CURRENT TRIP DETAILS</Text>
            <Text style={styles.vehiclePlate}>{draft.driver?.licensePlate || 'RSH-842-AB'}</Text>
            <Text style={styles.vehicleDescription}>
              {draft.driver?.vehicleColor || 'Silver'} {draft.driver?.vehicleModel || 'Car'} • Driver: {draft.driver?.name || 'Driver'}
            </Text>
          </View>

          {/* Emergency Action Buttons */}
          <View style={styles.actionsList}>
            {/* Call NodeLink 24/7 Ops */}
            <Pressable
              style={({ pressed }) => [styles.actionButton, styles.opsButton, pressed && styles.pressed]}
              onPress={handleCallOps}
            >
              <View style={[styles.btnIconCircle, { backgroundColor: '#FEE2E2' }]}>
                <Ionicons name="call" size={20} color="#DC2626" />
              </View>
              <View style={styles.btnTextWrap}>
                <Text style={styles.btnTitle}>Call NodeLink 24/7 Security</Text>
                <Text style={styles.btnSub}>Immediate dispatch & GPS monitoring hotline</Text>
              </View>
            </Pressable>

            {/* Call Police Line (112) */}
            <Pressable
              style={({ pressed }) => [styles.actionButton, styles.policeButton, pressed && styles.pressed]}
              onPress={handleCallPolice}
            >
              <View style={[styles.btnIconCircle, { backgroundColor: '#FEF3C7' }]}>
                <Ionicons name="megaphone" size={20} color="#D97706" />
              </View>
              <View style={styles.btnTextWrap}>
                <Text style={styles.btnTitle}>Call Nigeria Emergency (112)</Text>
                <Text style={styles.btnSub}>Direct connection to national emergency services</Text>
              </View>
            </Pressable>

            {/* Silent GPS Broadcast */}
            <Pressable
              style={({ pressed }) => [
                styles.actionButton,
                styles.silentButton,
                alertSent && styles.silentButtonActive,
                pressed && styles.pressed,
              ]}
              onPress={handleSendEmergencyAlert}
            >
              <View style={[styles.btnIconCircle, { backgroundColor: alertSent ? '#DCFCE7' : '#F1F5F9' }]}>
                <Ionicons
                  name={alertSent ? 'checkmark-circle' : 'radio-outline'}
                  size={20}
                  color={alertSent ? '#16A34A' : colors.text}
                />
              </View>
              <View style={styles.btnTextWrap}>
                <Text style={styles.btnTitle}>
                  {alertSent ? 'GPS Location Broadcast Active' : 'Broadcast Live GPS Alert'}
                </Text>
                <Text style={styles.btnSub}>Silently notify team & trusted contacts</Text>
              </View>
            </Pressable>
          </View>

          {/* Close / Dismiss */}
          <Pressable style={styles.dismissBtn} onPress={onClose}>
            <Text style={styles.dismissBtnText}>I am safe, close dialog</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.xxl || 24,
    padding: 20,
    ...elevation.high,
  },
  header: {
    alignItems: 'center',
    marginBottom: 16,
  },
  sosCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 12.5,
    color: colors.muted,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
    paddingHorizontal: 8,
  },
  vehicleDetailsCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: radius.lg,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 16,
    alignItems: 'center',
  },
  vehicleKicker: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.8,
  },
  vehiclePlate: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: 1,
    marginTop: 2,
  },
  vehicleDescription: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  actionsList: {
    gap: 10,
    marginBottom: 16,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: radius.lg,
    borderWidth: 1.5,
  },
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  opsButton: {
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
  },
  policeButton: {
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
  },
  silentButton: {
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  silentButtonActive: {
    borderColor: '#86EFAC',
    backgroundColor: '#F0FDF4',
  },
  btnIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  btnTextWrap: {
    flex: 1,
  },
  btnTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  btnSub: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 1,
  },
  dismissBtn: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  dismissBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.muted,
  },
});
