import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, Image, TextInput, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, elevation } from '../../lib/theme';
import { useRideDraft } from '../../lib/rideDraft';

function formatNaira(kobo) {
  if (kobo == null) return '—';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

const FEEDBACK_TAGS = [
  'Smooth ride',
  'Polite driver',
  'Clean vehicle',
  'AC working well',
  'Good music',
  'Fast route',
];

const TIP_OPTIONS = [
  { label: 'No Tip', kobo: 0 },
  { label: '+₦200', kobo: 20000 },
  { label: '+₦500', kobo: 50000 },
  { label: '+₦1,000', kobo: 100000 },
];

export default function RideRatingSheet({ onFinish }) {
  const { draft, completeTrip } = useRideDraft();
  const [stars, setStars] = useState(5);
  const [selectedTags, setSelectedTags] = useState(['Smooth ride', 'Polite driver']);
  const [selectedTipKobo, setSelectedTipKobo] = useState(0);
  const [comment, setComment] = useState('');

  function handleStarPress(starCount) {
    Haptics.selectionAsync().catch(() => {});
    setStars(starCount);
  }

  function toggleTag(tag) {
    Haptics.selectionAsync().catch(() => {});
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  }

  function handleTipSelect(kobo) {
    Haptics.selectionAsync().catch(() => {});
    setSelectedTipKobo(kobo);
  }

  function handleSubmit() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    completeTrip(stars, selectedTipKobo);
    if (onFinish) {
      onFinish();
    }
  }

  const totalFareKobo = (draft.fareKobo || 185000) + selectedTipKobo;

  return (
    <ScrollView style={styles.sheet} contentContainerStyle={styles.content}>
      <View style={styles.dragBar} />

      {/* Done Check Banner */}
      <View style={styles.checkCircle}>
        <Ionicons name="checkmark" size={28} color={colors.white} />
      </View>
      <Text style={styles.title}>You have arrived!</Text>
      <Text style={styles.subtitle}>Hope you enjoyed your trip with NodeLink.</Text>

      {/* Fare Receipt Card */}
      <View style={styles.receiptCard}>
        <View style={styles.receiptRow}>
          <Text style={styles.receiptLabel}>Trip Fare (Upfront)</Text>
          <Text style={styles.receiptValue}>{formatNaira(draft.fareKobo || 185000)}</Text>
        </View>

        {selectedTipKobo > 0 && (
          <View style={styles.receiptRow}>
            <Text style={styles.receiptLabel}>Driver Tip</Text>
            <Text style={[styles.receiptValue, { color: colors.green }]}>
              {formatNaira(selectedTipKobo)}
            </Text>
          </View>
        )}

        <View style={styles.receiptDivider} />

        <View style={styles.receiptRow}>
          <Text style={styles.totalLabel}>Total Paid</Text>
          <Text style={styles.totalValue}>{formatNaira(totalFareKobo)}</Text>
        </View>

        <View style={styles.paymentMethodPill}>
          <Ionicons
            name={draft.paymentMethod === 'cash' ? 'cash-outline' : 'card-outline'}
            size={14}
            color={colors.green}
          />
          <Text style={styles.paymentMethodText}>
            {draft.paymentMethod === 'cash' ? 'Paid in Cash to Driver' : 'Charged to Card'}
          </Text>
        </View>
      </View>

      {/* Driver Card */}
      <View style={styles.driverSection}>
        <Image
          source={{
            uri:
              draft.driver?.photo ||
              'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
          }}
          style={styles.driverAvatar}
        />
        <Text style={styles.driverName}>{draft.driver?.name || 'Ibrahim Danladi'}</Text>
        <Text style={styles.driverVehicle}>
          {draft.driver?.vehicleColor || 'Silver'} {draft.driver?.vehicleModel || 'Toyota Corolla'} •{' '}
          {draft.driver?.licensePlate || 'RSH-842-AB'}
        </Text>
      </View>

      {/* Star Rating Interactive */}
      <View style={styles.starsRow}>
        {[1, 2, 3, 4, 5].map((star) => (
          <Pressable key={star} onPress={() => handleStarPress(star)} hitSlop={6}>
            <Ionicons
              name={star <= stars ? 'star' : 'star-outline'}
              size={34}
              color={star <= stars ? '#F59E0B' : '#CBD5E1'}
              style={{ marginHorizontal: 4 }}
            />
          </Pressable>
        ))}
      </View>

      {/* Feedback Chips */}
      <Text style={styles.tagsHeading}>WHAT WENT WELL?</Text>
      <View style={styles.tagsContainer}>
        {FEEDBACK_TAGS.map((tag) => {
          const active = selectedTags.includes(tag);
          return (
            <Pressable
              key={tag}
              style={[styles.tagChip, active && styles.tagChipActive]}
              onPress={() => toggleTag(tag)}
            >
              <Text style={[styles.tagText, active && styles.tagTextActive]}>{tag}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Tip Driver Options */}
      <Text style={styles.tagsHeading}>ADD A TIP FOR DRIVER</Text>
      <View style={styles.tipsRow}>
        {TIP_OPTIONS.map((tip) => {
          const isSelected = selectedTipKobo === tip.kobo;
          return (
            <Pressable
              key={tip.label}
              style={[styles.tipButton, isSelected && styles.tipButtonActive]}
              onPress={() => handleTipSelect(tip.kobo)}
            >
              <Text style={[styles.tipButtonText, isSelected && styles.tipButtonTextActive]}>
                {tip.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Submit / Done Button */}
      <Pressable style={styles.submitBtn} onPress={handleSubmit}>
        <Text style={styles.submitBtnText}>Done • Back to Home</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xxl || 24,
    borderTopRightRadius: radius.xxl || 24,
    ...elevation.high,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 36,
    alignItems: 'center',
  },
  dragBar: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    marginBottom: 14,
  },
  checkCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    ...elevation.medium,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
  },
  subtitle: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
    marginBottom: 14,
  },
  receiptCard: {
    width: '100%',
    backgroundColor: '#F8FAFC',
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 16,
  },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: 3,
  },
  receiptLabel: {
    fontSize: 13,
    color: colors.muted,
  },
  receiptValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  receiptDivider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 8,
  },
  totalLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  totalValue: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  paymentMethodPill: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 6,
  },
  paymentMethodText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.green,
  },
  driverSection: {
    alignItems: 'center',
    marginBottom: 12,
  },
  driverAvatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    marginBottom: 6,
    borderWidth: 2,
    borderColor: '#DCFCE7',
  },
  driverName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  driverVehicle: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  starsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginVertical: 10,
  },
  tagsHeading: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.8,
    alignSelf: 'flex-start',
    marginTop: 12,
    marginBottom: 8,
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    width: '100%',
    marginBottom: 10,
  },
  tagChip: {
    backgroundColor: '#F1F5F9',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  tagChipActive: {
    backgroundColor: '#ECFDF5',
    borderColor: colors.green,
  },
  tagText: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: '500',
  },
  tagTextActive: {
    color: colors.green,
    fontWeight: '700',
  },
  tipsRow: {
    flexDirection: 'row',
    gap: 8,
    width: '100%',
    marginBottom: 20,
  },
  tipButton: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    paddingVertical: 9,
    borderRadius: radius.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  tipButtonActive: {
    backgroundColor: '#ECFDF5',
    borderColor: colors.green,
  },
  tipButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  tipButtonTextActive: {
    color: colors.green,
    fontWeight: '700',
  },
  submitBtn: {
    width: '100%',
    backgroundColor: colors.green,
    paddingVertical: 14,
    borderRadius: radius.lg,
    alignItems: 'center',
    ...elevation.medium,
  },
  submitBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.white,
  },
});
