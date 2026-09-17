import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Pressable,
  Platform,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useNetworkStatus } from '../lib/network';

export function NetworkOfflineModal() {
  const { isOnline, checkNow } = useNetworkStatus();
  const insets = useSafeAreaInsets();

  // Status can be: 'hidden' | 'offline' | 'restored'
  const [status, setStatus] = useState('hidden');
  const prevOnlineRef = useRef(isOnline);
  const hideTimerRef = useRef(null);
  const slideAnim = useRef(new Animated.Value(140)).current; // 140 is below screen

  useEffect(() => {
    const wasOnline = prevOnlineRef.current;
    prevOnlineRef.current = isOnline;

    if (!isOnline) {
      // 1. Connection dropped: show red offline banner with striked-out wifi
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      setStatus('offline');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});

      Animated.spring(slideAnim, {
        toValue: 0,
        useNativeDriver: true,
        bounciness: 4,
        speed: 12,
      }).start();
    } else if (wasOnline === false && isOnline === true) {
      // 2. Connection restored: show green banner with active wifi
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
      setStatus('restored');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

      Animated.spring(slideAnim, {
        toValue: 0,
        useNativeDriver: true,
        bounciness: 4,
        speed: 12,
      }).start();

      // Keep green banner visible for 3 seconds, then smoothly slide down and unmount
      hideTimerRef.current = setTimeout(() => {
        Animated.timing(slideAnim, {
          toValue: 140,
          duration: 350,
          useNativeDriver: true,
        }).start(() => {
          setStatus('hidden');
        });
      }, 3000);
    }
  }, [isOnline, slideAnim]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  if (status === 'hidden') return null;

  const isOffline = status === 'offline';
  const bottomOffset = Math.max(insets.bottom, 10) + 12;

  return (
    <View pointerEvents="box-none" style={[styles.container, { bottom: bottomOffset }]}>
      <Animated.View
        style={[
          styles.banner,
          isOffline ? styles.bannerOffline : styles.bannerRestored,
          { transform: [{ translateY: slideAnim }] },
        ]}
      >
        <Pressable
          onPress={() => {
            if (isOffline) {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              checkNow();
            }
          }}
          style={({ pressed }) => [styles.bannerInner, pressed && styles.bannerPressed]}
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          accessibilityLabel={isOffline ? 'No internet connection' : 'Internet restored'}
        >
          {/* Left Icon: striked wifi for offline, normal wifi for restored */}
          <View style={[styles.iconCircle, isOffline ? styles.iconCircleOffline : styles.iconCircleRestored]}>
            <Feather
              name={isOffline ? 'wifi-off' : 'wifi'}
              size={16}
              color="#FFFFFF"
            />
          </View>

          {/* Text Information */}
          <View style={styles.textCol}>
            <Text style={styles.titleText}>
              {isOffline ? 'No internet connection' : 'Internet restored'}
            </Text>
            {isOffline ? (
              <Text style={styles.subText}>Reconnecting automatically…</Text>
            ) : null}
          </View>

          {/* Right Status Dot or Tap Hint */}
          {isOffline ? (
            <View style={styles.pulseDotWrap}>
              <View style={styles.pulseDot} />
            </View>
          ) : (
            <Feather name="check" size={16} color="#FFFFFF" style={{ opacity: 0.9 }} />
          )}
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 99999,
  },
  banner: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 12,
  },
  bannerOffline: {
    backgroundColor: '#DC2626', // Vibrant Red
  },
  bannerRestored: {
    backgroundColor: '#10B981', // Vibrant Green
  },
  bannerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 10,
  },
  bannerPressed: {
    opacity: 0.88,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircleOffline: {
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  iconCircleRestored: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  textCol: {
    flex: 1,
    justifyContent: 'center',
  },
  titleText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.2,
  },
  subText: {
    fontSize: 11,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.88)',
    marginTop: 1,
  },
  pulseDotWrap: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
});