import React from 'react';
import { View, Text, StyleSheet, Pressable, Platform } from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, blur as blurTokens, icons, typography, elevation } from '../lib/theme';

const TABS = [
  { name: 'index', label: 'Home', outline: 'home-outline', solid: 'home' },
  { name: 'jobs', label: 'Jobs', outline: 'briefcase-outline', solid: 'briefcase' },
  { name: 'account', label: 'Account', outline: 'person-circle-outline', solid: 'person-circle' },
];

/**
 * Compact floating liquid glass pill tab bar — sleek Uber/Bolt style floating navigation.
 */
export function FloatingTabBar({ state, descriptors, navigation }) {
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, MIN_BOTTOM_INSET);

  return (
    <View pointerEvents="box-none" style={[styles.host, { paddingBottom: bottom }]}>
      <View style={styles.pill}>
        {Platform.OS === 'ios' ? (
          <>
            <BlurView intensity={blurTokens.strong} tint="light" style={StyleSheet.absoluteFill} />
            <View style={[StyleSheet.absoluteFill, styles.wash]} />
          </>
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.androidFill]} />
        )}
        <View style={styles.row}>
          {state.routes.map((route, index) => {
            const focused = state.index === index;
            const meta = TABS.find((t) => t.name === route.name) || {
              label: descriptors[route.key]?.options?.title || route.name,
              outline: 'ellipse-outline',
              solid: 'ellipse',
            };
            const activeColor = colors.green;
            const inactiveColor = '#94A3B8';

            const onPress = () => {
              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!focused && !event.defaultPrevented) {
                Haptics.selectionAsync().catch(() => {});
                navigation.navigate(route.name);
              }
            };

            return (
              <Pressable
                key={route.key}
                onPress={onPress}
                accessibilityRole="button"
                accessibilityState={focused ? { selected: true } : {}}
                style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
              >
                <View style={[styles.iconWrap, focused && styles.iconWrapActive]}>
                  <Ionicons
                    name={focused ? meta.solid : meta.outline}
                    size={19}
                    color={focused ? activeColor : inactiveColor}
                  />
                </View>
                <Text
                  style={[
                    styles.label,
                    { color: focused ? activeColor : inactiveColor },
                    focused && styles.labelActive,
                  ]}
                >
                  {meta.label}
                </Text>
                {focused ? <View style={styles.activePillDot} /> : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

/** Space reserved so scroll content clears the compact floating bar */
export const TAB_BAR_CLEARANCE = 78;

const MIN_BOTTOM_INSET = 8;

/**
 * TAB_BAR_CLEARANCE plus whatever the system navigation bar adds. The bar lifts
 * itself by the bottom inset, so anything pinned above it has to lift too.
 */
export function useTabBarClearance() {
  const insets = useSafeAreaInsets();
  return TAB_BAR_CLEARANCE + Math.max(insets.bottom, MIN_BOTTOM_INSET) - MIN_BOTTOM_INSET;
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  pill: {
    width: '100%',
    maxWidth: 320,
    borderRadius: 28,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.85)',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  wash: {
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
  },
  androidFill: {
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 5,
    paddingHorizontal: spacing.xs,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 1,
    position: 'relative',
  },
  itemPressed: {
    opacity: 0.8,
  },
  iconWrap: {
    width: 44,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
  },
  label: {
    ...typography.micro,
    fontSize: 10,
    fontWeight: '600',
    marginTop: 1,
    letterSpacing: 0.1,
  },
  labelActive: {
    fontWeight: '800',
    color: colors.green,
  },
  activePillDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: colors.green,
    marginTop: 1,
  },
});
