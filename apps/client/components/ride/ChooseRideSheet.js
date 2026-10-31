import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, TextInput, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, elevation } from '../../lib/theme';
import { useRideDraft } from '../../lib/rideDraft';
import { RIDE_TIERS, RIDE_TIER_CONFIG } from '@nodelink/shared';

function formatNaira(kobo) {
  if (kobo == null) return '—';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

export default function ChooseRideSheet({ onConfirmRide, onBack }) {
  const { draft, selectTier, patchRide } = useRideDraft();
  const [noteModalVisible, setNoteModalVisible] = useState(false);
  const [driverNoteInput, setDriverNoteInput] = useState(draft.driverNote || '');

  const tierKeys = [
    RIDE_TIERS.MOTO,
    RIDE_TIERS.STANDARD,
    RIDE_TIERS.COMFORT,
    RIDE_TIERS.NODESEND_XL,
  ];

  function handleSelect(tierId) {
    Haptics.selectionAsync().catch(() => {});
    selectTier(tierId);
  }

  function handleSaveNote() {
    patchRide({ driverNote: driverNoteInput });
    setNoteModalVisible(false);
  }

  const selectedConfig = RIDE_TIER_CONFIG[draft.selectedTier] || RIDE_TIER_CONFIG[RIDE_TIERS.STANDARD];
  const currentFare = draft.fareKobo || selectedConfig.baseFareKobo;

  return (
    <View style={styles.sheetContainer}>
      {/* Drag Bar & Header */}
      <View style={styles.header}>
        <View style={styles.dragBar} />
        <View style={styles.headerRow}>
          <Pressable onPress={onBack} hitSlop={10} style={styles.backButton}>
            <Ionicons name="arrow-back" size={20} color={colors.text} />
          </Pressable>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.title}>Choose a Ride</Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              To: {draft.dropoffAddress || 'Selected Destination'}
            </Text>
          </View>
        </View>
      </View>

      {/* Tier Options List */}
      <ScrollView
        style={styles.tierList}
        contentContainerStyle={styles.tierListContent}
        showsVerticalScrollIndicator={false}
      >
        {tierKeys.map((tierId) => {
          const item = RIDE_TIER_CONFIG[tierId];
          const isSelected = draft.selectedTier === tierId;
          const distanceKm = draft.distanceKm || 5.2;
          const fare = item.baseFareKobo + Math.round(distanceKm * item.perKmKobo);

          return (
            <Pressable
              key={tierId}
              style={[
                styles.tierCard,
                isSelected && styles.tierCardSelected,
              ]}
              onPress={() => handleSelect(tierId)}
            >
              <View style={[styles.tierIconBox, isSelected && styles.tierIconBoxSelected]}>
                <Ionicons
                  name={item.icon}
                  size={26}
                  color={isSelected ? colors.green : colors.charcoal}
                />
              </View>

              <View style={styles.tierInfo}>
                <View style={styles.tierNameRow}>
                  <Text style={styles.tierName}>{item.name}</Text>
                  <View style={styles.seatsBadge}>
                    <Ionicons name="person" size={11} color={colors.muted} />
                    <Text style={styles.seatsText}>{item.seats}</Text>
                  </View>
                </View>
                <Text style={styles.tierTagline}>{item.tagline}</Text>
                <Text style={styles.etaText}>~{item.etaMins} mins away</Text>
              </View>

              <View style={styles.priceColumn}>
                <Text style={[styles.priceText, isSelected && styles.priceTextSelected]}>
                  {formatNaira(fare)}
                </Text>
                {isSelected && (
                  <View style={styles.checkPill}>
                    <Ionicons name="checkmark" size={12} color={colors.white} />
                  </View>
                )}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Bottom Payment and Controls */}
      <View style={styles.footer}>
        <View style={styles.footerRow}>
          {/* Payment Method Selector */}
          <Pressable
            style={styles.paymentButton}
            onPress={() => {
              const next = draft.paymentMethod === 'cash' ? 'card' : 'cash';
              patchRide({ paymentMethod: next });
              Haptics.selectionAsync().catch(() => {});
            }}
          >
            <Ionicons
              name={draft.paymentMethod === 'cash' ? 'cash-outline' : 'card-outline'}
              size={18}
              color={colors.green}
            />
            <Text style={styles.paymentText}>
              {draft.paymentMethod === 'cash' ? 'Cash to Driver' : 'Card / Bank'}
            </Text>
            <Ionicons name="chevron-down" size={14} color={colors.muted} />
          </Pressable>

          {/* Add Note Button */}
          <Pressable
            style={[styles.noteButton, !!draft.driverNote && styles.noteButtonActive]}
            onPress={() => setNoteModalVisible(true)}
          >
            <Ionicons
              name={draft.driverNote ? 'chatbubble-ellipses' : 'chatbubble-ellipses-outline'}
              size={16}
              color={draft.driverNote ? colors.green : colors.muted}
            />
            <Text style={[styles.noteButtonText, !!draft.driverNote && styles.noteButtonTextActive]}>
              {draft.driverNote ? 'Note added' : 'Add note'}
            </Text>
          </Pressable>
        </View>

        {/* Primary Book Button */}
        <Pressable
          style={({ pressed }) => [styles.confirmButton, pressed && styles.buttonPressed]}
          onPress={() => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            if (onConfirmRide) {
              onConfirmRide();
            }
          }}
        >
          <Text style={styles.confirmButtonText}>
            Confirm {selectedConfig.name} • {formatNaira(currentFare)}
          </Text>
          <Ionicons name="arrow-forward" size={18} color={colors.white} />
        </Pressable>
      </View>

      {/* Note for Driver Modal */}
      <Modal visible={noteModalVisible} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Note for Driver</Text>
            <Text style={styles.modalSubtitle}>
              Give pickup details (e.g., gate color, waiting in lobby).
            </Text>

            <TextInput
              style={styles.modalInput}
              placeholder="e.g. I am standing near the Pharmacy sign..."
              placeholderTextColor={colors.subtle}
              value={driverNoteInput}
              onChangeText={setDriverNoteInput}
              multiline
              maxLength={120}
              autoFocus
            />

            <View style={styles.modalActions}>
              <Pressable
                style={styles.modalCancel}
                onPress={() => setNoteModalVisible(false)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Pressable style={styles.modalSave} onPress={handleSaveNote}>
                <Text style={styles.modalSaveText}>Save Note</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  sheetContainer: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xxl || 24,
    borderTopRightRadius: radius.xxl || 24,
    borderWidth: 1,
    borderColor: colors.border,
    maxHeight: '85%',
    ...elevation.high,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  dragBar: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: {
    padding: 6,
    marginRight: 8,
  },
  headerTitleWrap: {
    flex: 1,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
  },
  subtitle: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 1,
  },
  tierList: {
    maxHeight: 290,
  },
  tierListContent: {
    padding: 16,
    gap: 10,
  },
  tierCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
  },
  tierCardSelected: {
    borderColor: colors.green,
    backgroundColor: '#F0FDF4',
  },
  tierIconBox: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  tierIconBoxSelected: {
    backgroundColor: '#DCFCE7',
  },
  tierInfo: {
    flex: 1,
  },
  tierNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tierName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    marginRight: 6,
  },
  seatsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    gap: 2,
  },
  seatsText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.muted,
  },
  tierTagline: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  etaText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.green,
    marginTop: 2,
  },
  priceColumn: {
    alignItems: 'flex-end',
    marginLeft: 8,
  },
  priceText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.charcoal,
  },
  priceTextSelected: {
    color: colors.green,
    fontSize: 16,
  },
  checkPill: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    backgroundColor: colors.white,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 10,
  },
  paymentButton: {
    flex: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  paymentText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  noteButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  noteButtonActive: {
    borderColor: colors.green,
    backgroundColor: '#F0FDF4',
  },
  noteButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
  },
  noteButtonTextActive: {
    color: colors.green,
    fontWeight: '700',
  },
  confirmButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.green,
    paddingVertical: 14,
    borderRadius: radius.lg,
    gap: 8,
    ...elevation.medium,
  },
  buttonPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  confirmButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.white,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: 20,
    ...elevation.high,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  modalSubtitle: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 4,
    marginBottom: 14,
  },
  modalInput: {
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: radius.md,
    padding: 12,
    fontSize: 14,
    color: colors.text,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 16,
  },
  modalCancel: {
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.muted,
  },
  modalSave: {
    backgroundColor: colors.green,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: radius.md,
  },
  modalSaveText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.white,
  },
});
