import { useEffect } from 'react';
import { Text, View, StyleSheet, Image } from 'react-native';
import { router } from 'expo-router';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  Easing,
} from 'react-native-reanimated';
import * as Font from 'expo-font';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, motion } from '../lib/theme';
import { session } from '../lib/session';
import { ensureRiderSession } from '../lib/authSession';
import { RIDER_POLICY_VERSION } from '../constants/policy';
import { hasAcceptedCurrentPolicy, syncPolicyAcceptance } from '../lib/policyAcceptance';
import { BrandText } from '../components/BrandText';
import { DotLoader } from '../components/DotLoader';

export default function Splash() {
  const logoOpacity = useSharedValue(0);
  const copyOpacity = useSharedValue(0);

  useEffect(() => {
    logoOpacity.value = withTiming(1, { duration: motion.slow, easing: Easing.out(Easing.cubic) });
    copyOpacity.value = withDelay(200, withTiming(1, { duration: motion.slow }));

    const init = async () => {
      try {
        await Font.loadAsync(Ionicons.font);
      } catch (err) {
        console.warn('Icon font failed to load', err);
      }
      await new Promise((r) => setTimeout(r, 1400));
      const sess = await session.get();

      if (sess) {
        ensureRiderSession().catch(() => {});
        // Strict version match, not mere presence — so a real policy content
        // bump (RIDER_POLICY_VERSION) re-prompts a rider who agreed to an
        // older version, instead of any past acceptance silently covering
        // every future version forever.
        const accepted =
          sess.acceptedPolicyVersion === RIDER_POLICY_VERSION ||
          (await hasAcceptedCurrentPolicy(sess.riderId));
        if (accepted) {
          // Riders who agreed before the portal could store it (0101).
          syncPolicyAcceptance(sess.riderId);
          router.replace('/(main)');
        } else {
          router.replace('/(auth)/policy');
        }
      } else {
        router.replace('/(auth)/welcome');
      }
    };
    init();
  }, [copyOpacity, logoOpacity]);

  const logoStyle = useAnimatedStyle(() => ({
    opacity: logoOpacity.value,
  }));

  const copyStyle = useAnimatedStyle(() => ({
    opacity: copyOpacity.value,
  }));

  return (
    <View style={styles.root}>
      <Animated.View style={[styles.logoWrap, logoStyle]}>
        <Image source={require('../assets/riderappicon.png')} style={styles.logo} resizeMode="contain" />
      </Animated.View>
      <Animated.View style={[styles.copy, copyStyle]}>
        <BrandText rider style={styles.brand} />
        <Text style={styles.caption}>Getting things ready</Text>
        <View style={styles.dots}>
          <DotLoader />
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoWrap: { alignItems: 'center' },
  logo: { width: 112, height: 112 },
  copy: { alignItems: 'center', marginTop: spacing.lg },
  brand: { fontSize: 16 },
  caption: { ...typography.caption, color: colors.muted, marginTop: spacing.sm },
  dots: { marginTop: spacing.md },
});
