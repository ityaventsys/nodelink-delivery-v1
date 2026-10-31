import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, elevation } from '../../lib/theme';

export default function ModeSwitchPill({ mode = 'ride', onSelectMode, style }) {
  function handleSelect(newMode) {
    if (newMode === mode) return;
    Haptics.selectionAsync().catch(() => {});
    if (onSelectMode) {
      onSelectMode(newMode);
    }
  }

  return (
    <View style={[styles.container, style]}>
      {/* Ride Option */}
      <Pressable
        style={[styles.segment, mode === 'ride' && styles.segmentActive]}
        onPress={() => handleSelect('ride')}
        hitSlop={6}
      >
        <Ionicons
          name="car-sport"
          size={16}
          color={mode === 'ride' ? colors.white : colors.muted}
          style={styles.icon}
        />
        <Text style={[styles.label, mode === 'ride' && styles.labelActive]}>
          Ride
        </Text>
      </Pressable>

      {/* Send (Package) Option */}
      <Pressable
        style={[styles.segment, mode === 'send' && styles.segmentActive]}
        onPress={() => handleSelect('send')}
        hitSlop={6}
      >
        <Ionicons
          name="cube-outline"
          size={16}
          color={mode === 'send' ? colors.white : colors.muted}
          style={styles.icon}
        />
        <Text style={[styles.label, mode === 'send' && styles.labelActive]}>
          Send Package
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: radius.full,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.border,
    alignSelf: 'center',
    ...elevation.medium,
  },
  segment: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: radius.full,
  },
  segmentActive: {
    backgroundColor: colors.green,
    shadowColor: colors.green,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  icon: {
    marginRight: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.muted,
  },
  labelActive: {
    color: colors.white,
    fontWeight: '700',
  },
});
