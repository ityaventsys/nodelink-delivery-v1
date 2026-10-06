import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation, typography } from '../lib/theme';
import { formatManeuverDistance, getManeuverIcon } from '../lib/navigation';

const INSTRUCTION_LINES = 2;

export function InAppNavigationHUD({
  activeStep,
  nextStep,
  distanceToNextMeters,
  remainingDistanceKm,
  remainingDurationMins,
  isArrived,
  routeLost,
  destinationLabel,
  isCameraFollowing,
  onToggleCameraFollow,
  onOpenExternalMaps,
  onBack,
  topInset = 48,
  onLayout,
}) {
  // The instruction is clamped to keep the banner compact; "View more" opens the rest.
  const [expanded, setExpanded] = useState(false);
  const [isClamped, setIsClamped] = useState(false);
  const instruction = activeStep?.instruction;
  useEffect(() => {
    setExpanded(false);
  }, [instruction]);

  if (isArrived) {
    return (
      <View style={[styles.arrivedBanner, { top: topInset }]} pointerEvents="box-none" onLayout={onLayout}>
        <View style={styles.arrivedCard}>
          {onBack && (
            <Pressable
              onPress={onBack}
              style={({ pressed }) => [styles.hudBackBtn, pressed && styles.btnPressed]}
              accessibilityLabel="Go back"
              accessibilityRole="button"
              hitSlop={8}
            >
              <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
            </Pressable>
          )}
          <View style={styles.arrivedIconCircle}>
            <Ionicons name="checkmark-circle" size={28} color="#10B981" />
          </View>
          <View style={styles.arrivedTextCol}>
            <Text style={styles.arrivedTitle}>You Have Arrived!</Text>
            <Text style={styles.arrivedSubtitle} numberOfLines={1}>
              {destinationLabel || 'Destination reached'}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  if (!activeStep) return null;

  const iconName = getManeuverIcon(activeStep.modifier, activeStep.type);
  const formattedDistance = formatManeuverDistance(distanceToNextMeters);

  return (
    <>
      {/* Top Turn-by-Turn Instruction Banner */}
      <View style={[styles.topBannerContainer, { top: topInset }]} pointerEvents="box-none" onLayout={onLayout}>
        <View style={styles.maneuverCard}>
          {onBack && (
            <Pressable
              onPress={onBack}
              style={({ pressed }) => [styles.hudBackBtn, pressed && styles.btnPressed]}
              accessibilityLabel="Go back"
              accessibilityRole="button"
              hitSlop={8}
            >
              <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
            </Pressable>
          )}

          {/* Turn Arrow Icon */}
          <View style={styles.iconCircle}>
            <Ionicons name={iconName} size={28} color="#FFFFFF" />
          </View>

          {/* Turn Info */}
          <View style={styles.maneuverTextCol}>
            <Text style={styles.distanceText}>{formattedDistance}</Text>
            <Text style={styles.instructionText} numberOfLines={expanded ? undefined : INSTRUCTION_LINES}>
              {instruction}
            </Text>
            {/* Unclamped copy, never shown: it only counts the lines the full text needs. */}
            <Text
              style={[styles.instructionText, styles.instructionMeasure]}
              onTextLayout={(e) => setIsClamped(e.nativeEvent.lines.length > INSTRUCTION_LINES)}
              accessible={false}
              importantForAccessibility="no-hide-descendants"
              pointerEvents="none"
            >
              {instruction}
            </Text>
            {isClamped && (
              <Pressable
                onPress={() => setExpanded((v) => !v)}
                style={({ pressed }) => [styles.viewMoreBtn, pressed && styles.btnPressed]}
                accessibilityRole="button"
                accessibilityLabel={expanded ? 'Show less of the direction' : 'Show the full direction'}
                hitSlop={8}
              >
                <Text style={styles.viewMoreText}>{expanded ? 'View less' : 'View more'}</Text>
                <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={13} color="#6EE7B7" />
              </Pressable>
            )}
          </View>
        </View>

        {/* Next-turn preview + hand-off to Google Maps */}
        <View style={styles.subRow}>
          {routeLost ? (
            <View style={styles.nextStepPill}>
              <Ionicons name="warning" size={13} color={colors.text.secondary} />
              <Text style={styles.nextStepText} numberOfLines={1}>
                Off route — try Google Maps
              </Text>
            </View>
          ) : nextStep ? (
            <View style={styles.nextStepPill}>
              <Text style={styles.nextStepLabel}>Then</Text>
              <Ionicons
                name={getManeuverIcon(nextStep.modifier, nextStep.type)}
                size={13}
                color={colors.text.secondary}
              />
              <Text style={styles.nextStepText} numberOfLines={1}>
                {nextStep.instruction}
              </Text>
            </View>
          ) : (
            <View />
          )}
          {onOpenExternalMaps && (
            <Pressable
              onPress={onOpenExternalMaps}
              style={({ pressed }) => [styles.googleMapsBtn, pressed && styles.btnPressed]}
              accessibilityLabel="Navigate with Google Maps"
              accessibilityHint="Opens Google Maps with voice turn-by-turn to this destination"
              accessibilityRole="button"
            >
              <Ionicons name="navigate" size={13} color="#FFFFFF" />
              <Text style={styles.googleMapsText}>Google Maps</Text>
            </Pressable>
          )}
        </View>
      </View>

      {/* Floating Re-center Camera Button (when user has panned away) */}
      {!isCameraFollowing && onToggleCameraFollow && (
        <View style={styles.recenterContainer} pointerEvents="box-none">
          <Pressable
            onPress={onToggleCameraFollow}
            style={({ pressed }) => [styles.recenterBtn, pressed && styles.btnPressed]}
            accessibilityLabel="Re-center camera on vehicle"
            accessibilityRole="button"
          >
            <Ionicons name="locate" size={18} color="#10B981" />
            <Text style={styles.recenterText}>Re-center</Text>
          </Pressable>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  topBannerContainer: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 100,
    alignItems: 'center',
  },
  maneuverCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E293B', // Dark slate Uber/Bolt-style high-contrast banner
    borderRadius: radius.xl,
    paddingHorizontal: 16,
    paddingVertical: 14,
    width: '100%',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  iconCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#10B981', // Brand green maneuver circle
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  maneuverTextCol: {
    flex: 1,
    justifyContent: 'center',
  },
  distanceText: {
    color: '#10B981',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  instructionText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 18,
    marginTop: 1,
  },
  instructionMeasure: {
    position: 'absolute',
    left: 0,
    right: 0,
    opacity: 0,
  },
  viewMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 3,
    marginTop: 4,
  },
  viewMoreText: {
    color: '#6EE7B7',
    fontSize: 12,
    fontWeight: '700',
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    width: '100%',
    marginTop: 6,
  },
  googleMapsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#2563EB',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.full,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 5,
    elevation: 5,
  },
  googleMapsText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  nextStepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(30, 41, 59, 0.92)',
    paddingHorizontal: 12,
    paddingVertical: 4.5,
    borderRadius: radius.full,
    flexShrink: 1,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  nextStepLabel: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  nextStepText: {
    color: '#E2E8F0',
    fontSize: 11,
    fontWeight: '500',
    maxWidth: 220,
  },
  arrivedBanner: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 100,
  },
  arrivedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#064E3B',
    borderRadius: radius.xl,
    paddingHorizontal: 16,
    paddingVertical: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
    borderWidth: 1.5,
    borderColor: '#10B981',
  },
  arrivedIconCircle: {
    marginRight: 12,
  },
  arrivedTextCol: {
    flex: 1,
  },
  arrivedTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  arrivedSubtitle: {
    color: '#A7F3D0',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  recenterContainer: {
    position: 'absolute',
    bottom: 240,
    right: 16,
    zIndex: 90,
  },
  recenterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.full,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 5,
    elevation: 4,
    borderWidth: 1,
    borderColor: colors.border.subtle,
  },
  recenterText: {
    color: '#10B981',
    fontSize: 13,
    fontWeight: '700',
  },
  hudBackBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    marginRight: 10,
    marginLeft: -4,
  },
  btnPressed: {
    opacity: 0.75,
  },
});
