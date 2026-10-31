import React from 'react';
import { View, Text, StyleSheet, Modal, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, elevation } from '../../lib/theme';
import { DRIVER_SERVICES } from '@nodelink/shared';

const SERVICE_OPTIONS = [
  {
    id: DRIVER_SERVICES.RIDES,
    title: 'Passenger Rides',
    subtitle: 'Roam freely anywhere in the city. No node check-in needed.',
    badge: 'ROAMING',
    icon: 'car-sport',
    iconBg: '#DCFCE7',
    iconColor: colors.green,
  },
  {
    id: DRIVER_SERVICES.DELIVERIES,
    title: 'Parcel Deliveries',
    subtitle: 'Node-based delivery orders from NodeLink service nodes.',
    badge: 'NODE REQUIRED',
    icon: 'cube',
    iconBg: '#EFF6FF',
    iconColor: colors.blue,
  },
  {
    id: DRIVER_SERVICES.BOTH,
    title: 'All Services (Both)',
    subtitle: 'Accept passenger trips and parcel dispatches to maximize earnings.',
    badge: 'MAX EARNINGS',
    icon: 'flash',
    iconBg: '#FEF3C7',
    iconColor: '#D97706',
  },
];

export default function DriverServiceSelectorModal({
  visible,
  currentService = DRIVER_SERVICES.BOTH,
  onSelectService,
  onClose,
}) {
  function handleSelect(id) {
    Haptics.selectionAsync().catch(() => {});
    if (onSelectService) {
      onSelectService(id);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide">
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.dragBar} />

          <View style={styles.header}>
            <Text style={styles.title}>Duty & Service Preferences</Text>
            <Text style={styles.subtitle}>
              Choose what trips you want to receive on this shift.
            </Text>
          </View>

          <View style={styles.optionsList}>
            {SERVICE_OPTIONS.map((opt) => {
              const isSelected = currentService === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  style={[
                    styles.optionCard,
                    isSelected && styles.optionCardSelected,
                  ]}
                  onPress={() => handleSelect(opt.id)}
                >
                  <View style={[styles.iconBox, { backgroundColor: opt.iconBg }]}>
                    <Ionicons name={opt.icon} size={22} color={opt.iconColor} />
                  </View>

                  <View style={styles.infoWrap}>
                    <View style={styles.titleRow}>
                      <Text style={styles.optionTitle}>{opt.title}</Text>
                      <View style={styles.badgePill}>
                        <Text style={styles.badgeText}>{opt.badge}</Text>
                      </View>
                    </View>
                    <Text style={styles.optionSubtitle}>{opt.subtitle}</Text>
                  </View>

                  <View
                    style={[
                      styles.radioCircle,
                      isSelected && styles.radioCircleSelected,
                    ]}
                  >
                    {isSelected && <View style={styles.radioInnerDot} />}
                  </View>
                </Pressable>
              );
            })}
          </View>

          <Pressable style={styles.doneButton} onPress={onClose}>
            <Text style={styles.doneButtonText}>Save & Update Duty</Text>
          </Pressable>
        </View>
      </View>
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
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xxl || 24,
    borderTopRightRadius: radius.xxl || 24,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 32,
    ...elevation.high,
  },
  dragBar: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 14,
  },
  header: {
    marginBottom: 18,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.text,
  },
  subtitle: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
  optionsList: {
    gap: 12,
    marginBottom: 20,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: radius.xl,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
  },
  optionCardSelected: {
    backgroundColor: '#F0FDF4',
    borderColor: colors.green,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  infoWrap: {
    flex: 1,
    marginRight: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  optionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  badgePill: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.sm,
  },
  badgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.muted,
  },
  optionSubtitle: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
    lineHeight: 16,
  },
  radioCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleSelected: {
    borderColor: colors.green,
  },
  radioInnerDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.green,
  },
  doneButton: {
    backgroundColor: colors.green,
    paddingVertical: 14,
    borderRadius: radius.lg,
    alignItems: 'center',
    ...elevation.medium,
  },
  doneButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.white,
  },
});
