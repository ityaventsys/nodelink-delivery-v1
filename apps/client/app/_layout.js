import { useCallback, useEffect, useRef, useState } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View, Animated, StyleSheet, Easing } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { colors } from '@nodelink/shared';
import { OrderDraftProvider } from '../lib/orderDraft';
import { ToastProvider } from '../lib/toast';
import { CallProvider } from '../lib/callContext';
import NetworkStatusBar from '../components/NetworkStatusBar';

// Keep the native OS splash up (icon-only — Android 12+'s splash slot is
// masked to a ~66%-visible inner circle, same rule as adaptive icons, so it
// can't show a full lockup with text; see DEVELOPMENT.md → "Splash screen"
// for the full story) until this branded screen below has painted, then
// swap it away. This is what actually shows the full "NodeLink / We
// connect, we deliver" lockup on launch.
SplashScreen.preventAutoHideAsync().catch(() => {});

// Long enough to see the bounce-in settle and a couple of glow pulses, short
// enough not to feel like a delay. Tune this and BOUNCE_MS together if the
// animation feels rushed or overlong.
const MIN_BRANDED_SPLASH_MS = 1400;
const BOUNCE_MS = 650;

export default function RootLayout() {
  const [showBrandedSplash, setShowBrandedSplash] = useState(true);
  const scale = useRef(new Animated.Value(0.6)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const glow = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, {
        toValue: 1,
        friction: 4,
        tension: 60,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 300,
        useNativeDriver: true,
      }),
    ]).start(() => {
      // Gentle glow/pulse loop once the bounce has settled — subtle, not
      // distracting, just enough life while the splash is up.
      Animated.loop(
        Animated.sequence([
          Animated.timing(glow, {
            toValue: 1,
            duration: 550,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(glow, {
            toValue: 0,
            duration: 550,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      ).start();
    });

    const timer = setTimeout(() => setShowBrandedSplash(false), MIN_BRANDED_SPLASH_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onBrandedSplashLayout = useCallback(() => {
    // Our own splash has painted underneath — safe to remove the native
    // (icon-only) one now without a flash of blank screen in between.
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  if (showBrandedSplash) {
    const glowScale = glow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });
    const glowOpacity = glow.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] });

    return (
      <View style={styles.splash} onLayout={onBrandedSplashLayout}>
        <Animated.Image
          source={require('../assets/splash-logo.png')}
          style={[
            styles.splashImage,
            {
              opacity: Animated.multiply(opacity, glowOpacity),
              transform: [{ scale: Animated.multiply(scale, glowScale) }],
            },
          ]}
          resizeMode="contain"
        />
      </View>
    );
  }

  return (
    <OrderDraftProvider>
      <ToastProvider>
        <CallProvider>
          <StatusBar style="dark" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.canvas },
              animation: 'slide_from_right',
            }}
          />
          <NetworkStatusBar />
        </CallProvider>
      </ToastProvider>
    </OrderDraftProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashImage: {
    width: 260,
    height: 260,
  },
});
