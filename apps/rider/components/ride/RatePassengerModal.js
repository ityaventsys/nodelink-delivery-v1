import React, { useState } from 'react';
import { View, Text, StyleSheet, Modal, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, elevation } from '../../lib/theme';

const PASSENGER_TAGS = [
  'Polite & respectful',
  'Ready on arrival',
  'Easy to find',
  'Pleasant conversation',
];

export default function RatePassengerModal({
  visible,
  passengerName = 'Aminat S.',
  earningsNaira = '₦1,480',
  fareNaira = '₦1,850',
  onSubmit,
}) {
  const [stars, setStars] = useState(5);
  const [selectedTags, setSelectedTags] = useState(['Ready on arrival', 'Polite & respectful']);

  function handleStarPress(val) {
    Haptics.selectionAsync().catch(() => {});
    setStars(val);
  }

  function toggleTag(tag) {
    Haptics.selectionAsync().catch(() => {});
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  }

  function handleSubmit() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (onSubmit) {
      onSubmit({ stars, tags: selectedTags });
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide">
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.checkBadge}>
            <Ionicons name="checkmark" size={26} color={colors.white} />
          </View>

          <Text style={styles.title}>Trip Finished!</Text>
          <Text style={styles.subtitle}>You completed the ride with {passengerName}.</Text>

          {/* Earnings Card */}
          <View style={styles.earningsBox}>
            <Text style={styles.earningsLabel}>YOUR EARNINGS</Text>
            <Text style={styles.earningsValue}>{earningsNaira}</Text>
            <Text style={styles.fareCollectedText}>Total collected: {fareNaira}</Text>
          </View>

          {/* Star Rating Row */}
          <Text style={styles.rateHeading}>RATE PASSENGER</Text>
          <View style={styles.starsRow}>
            {[1, 2, 3, 4, 5].map((star) => (
              <Pressable key={star} onPress={() => handleStarPress(star)} hitSlop={6}>
                <Ionicons
                  name={star <= stars ? 'star' : 'star-outline'}
                  size={32}
                  color={star <= stars ? '#F59E0B' : '#CBD5E1'}
                  style={{ marginHorizontal: 4 }}
                />
              </Pressable>
            ))}
          </View>

          {/* Tag Chips */}
          <View style={styles.tagsContainer}>
            {PASSENGER_TAGS.map((tag) => {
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

          {/* Complete Button */}
          <Pressable style={styles.submitBtn} onPress={handleSubmit}>
            <Text style={styles.submitBtnText}>Done • Go Back Online</Text>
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
    padding: 22,
    alignItems: 'center',
    ...elevation.high,
  },
  checkBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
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
    marginBottom: 16,
    textAlign: 'center',
  },
  earningsBox: {
    width: '100%',
    backgroundColor: '#F0FDF4',
    borderRadius: radius.lg,
    padding: 14,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#DCFCE7',
    marginBottom: 16,
  },
  earningsLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.green,
    letterSpacing: 0.8,
  },
  earningsValue: {
    fontSize: 26,
    fontWeight: '900',
    color: colors.text,
    marginTop: 2,
  },
  fareCollectedText: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  rateHeading: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.muted,
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  starsRow: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'center',
    marginBottom: 20,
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
    fontWeight: '600',
  },
  tagTextActive: {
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
