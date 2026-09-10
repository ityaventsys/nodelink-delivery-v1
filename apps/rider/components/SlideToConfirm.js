import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  PanResponder,
  Animated,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, typography, elevation } from '../lib/theme';

const TRACK_HEIGHT = 58;
const THUMB_SIZE = 48;
const THUMB_MARGIN = 5;

/**
 * Uber / Bolt style Slide-To-Confirm button.
 * Eliminates accidental taps while riding and delivers tactile confidence.
 */
export function SlideToConfirm({
  label = 'Slide to Confirm',
  completedLabel = 'Confirmed',
  onConfirm,
  loading = false,
  disabled = false,
  variant = 'green', // 'green' | 'blue' | 'orange'
  style,
}) {
  const [trackWidth, setTrackWidth] = useState(0);
  const [isCompleted, setIsCompleted] = useState(false);
  const dragX = useRef(new Animated.Value(0)).current;
  const isDragging = useRef(false);

  const themeColors = {
    green: {
      trackBg: 'rgba(16, 185, 129, 0.12)',
      trackBorder: 'rgba(16, 185, 129, 0.35)',
      fillBg: colors.green,
      thumbBg: colors.green,
      text: colors.green,
      iconColor: colors.white,
    },
    blue: {
      trackBg: 'rgba(59, 130, 246, 0.12)',
      trackBorder: 'rgba(59, 130, 246, 0.35)',
      fillBg: colors.blue,
      thumbBg: colors.blue,
      text: colors.blue,
      iconColor: colors.white,
    },
    orange: {
      trackBg: 'rgba(245, 158, 11, 0.12)',
      trackBorder: 'rgba(245, 158, 11, 0.35)',
      fillBg: colors.orange,
      thumbBg: colors.orange,
      text: colors.orange,
      iconColor: colors.white,
    },
  }[variant] || {
    trackBg: 'rgba(16, 185, 129, 0.12)',
    trackBorder: 'rgba(16, 185, 129, 0.35)',
    fillBg: colors.green,
    thumbBg: colors.green,
    text: colors.green,
    iconColor: colors.white,
  };

  const maxDrag = Math.max(0, trackWidth - THUMB_SIZE - THUMB_MARGIN * 2);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !loading && !disabled && !isCompleted,
      onMoveShouldSetPanResponder: (_, gesture) =>
        !loading && !disabled && !isCompleted && Math.abs(gesture.dx) > 5,
      onPanResponderGrant: () => {
        isDragging.current = true;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      },
      onPanResponderMove: (_, gesture) => {
        if (!isDragging.current) return;
        const currentMax = trackWidth - THUMB_SIZE - THUMB_MARGIN * 2;
        if (currentMax <= 0) return;

        const newX = Math.min(Math.max(0, gesture.dx), currentMax);
        dragX.setValue(newX);

        if (newX > currentMax * 0.82 && newX < currentMax * 0.88) {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        }
      },
      onPanResponderRelease: (_, gesture) => {
        isDragging.current = false;
        const currentMax = trackWidth - THUMB_SIZE - THUMB_MARGIN * 2;
        if (currentMax <= 0) return;

        if (gesture.dx >= currentMax * 0.78) {
          Animated.spring(dragX, {
            toValue: currentMax,
            useNativeDriver: false,
            bounciness: 4,
          }).start(() => {
            setIsCompleted(true);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            if (onConfirm) onConfirm();
          });
        } else {
          Animated.spring(dragX, {
            toValue: 0,
            useNativeDriver: false,
            bounciness: 8,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        isDragging.current = false;
        Animated.spring(dragX, {
          toValue: 0,
          useNativeDriver: false,
        }).start();
      },
    })
  ).current;

  const handleLayout = (e) => {
    const width = e.nativeEvent.layout.width;
    setTrackWidth(width);
  };

  const fillWidth = dragX.interpolate({
    inputRange: [0, Math.max(1, maxDrag)],
    outputRange: [THUMB_SIZE + THUMB_MARGIN * 2, trackWidth || 300],
    extrapolate: 'clamp',
  });

  const textOpacity = dragX.interpolate({
    inputRange: [0, Math.max(1, maxDrag * 0.65)],
    outputRange: [1, 0.05],
    extrapolate: 'clamp',
  });

  const thumbScale = dragX.interpolate({
    inputRange: [0, Math.max(1, maxDrag)],
    outputRange: [1, 1.06],
    extrapolate: 'clamp',
  });

  return (
    <View
      style={[
        styles.track,
        {
          backgroundColor: themeColors.trackBg,
          borderColor: themeColors.trackBorder,
        },
        disabled && styles.disabledTrack,
        style,
      ]}
      onLayout={handleLayout}
    >
      {trackWidth > 0 ? (
        <Animated.View
          style={[
            styles.progressFill,
            {
              backgroundColor: themeColors.fillBg,
              width: fillWidth,
              opacity: isCompleted ? 1 : 0.25,
            },
          ]}
        />
      ) : null}

      <Animated.View
        style={[styles.labelWrap, { opacity: isCompleted ? 0 : textOpacity }]}
        pointerEvents="none"
      >
        <Text style={[styles.labelText, { color: themeColors.text }]}>
          {label}
        </Text>
        <View style={styles.chevronsRow}>
          <Ionicons name="chevron-forward" size={14} color={themeColors.text} style={{ opacity: 0.4 }} />
          <Ionicons name="chevron-forward" size={14} color={themeColors.text} style={{ opacity: 0.7 }} />
          <Ionicons name="chevron-forward" size={14} color={themeColors.text} />
        </View>
      </Animated.View>

      {isCompleted ? (
        <View style={styles.labelWrap} pointerEvents="none">
          <Text style={styles.completedText}>
            {completedLabel}
          </Text>
        </View>
      ) : null}

      <Animated.View
        {...panResponder.panHandlers}
        style={[
          styles.thumb,
          {
            backgroundColor: themeColors.thumbBg,
            transform: [{ translateX: dragX }, { scale: thumbScale }],
          },
        ]}
      >
        {loading ? (
          <ActivityIndicator size="small" color={colors.white} />
        ) : isCompleted ? (
          <Ionicons name="checkmark" size={24} color={colors.white} />
        ) : (
          <Ionicons name="arrow-forward" size={22} color={themeColors.iconColor} />
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    borderWidth: 1.5,
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    ...elevation.sm,
  },
  disabledTrack: {
    opacity: 0.5,
  },
  progressFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: TRACK_HEIGHT / 2,
  },
  labelWrap: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: THUMB_SIZE,
    gap: 4,
  },
  labelText: {
    ...typography.bodyBold,
    fontSize: 14.5,
    letterSpacing: 0.3,
  },
  chevronsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 2,
  },
  completedText: {
    ...typography.bodyBold,
    fontSize: 15,
    color: colors.white,
    letterSpacing: 0.4,
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    marginLeft: THUMB_MARGIN,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.md,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 5,
  },
});
