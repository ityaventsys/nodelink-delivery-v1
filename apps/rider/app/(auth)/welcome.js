import React from 'react';
import { View, Text, StyleSheet, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { colors, spacing, typography, radius } from '../../lib/theme';
import { Button } from '../../components/Button';
import { BrandText, ProductByline } from '../../components/BrandText';

function PerkItem({ icon, title, desc }) {
  return (
    <View style={styles.perkItem}>
      <View style={styles.perkIcon}>
        <Ionicons name={icon} size={18} color="#10B981" />
      </View>
      <View style={styles.perkCopy}>
        <Text style={styles.perkTitle}>{title}</Text>
        <Text style={styles.perkDesc}>{desc}</Text>
      </View>
    </View>
  );
}

export default function Welcome() {
  return (
    <View style={styles.root}>
      <View style={styles.atmosphere} />
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.content}>
          <View style={styles.logoCard}>
            <Image
              source={require('../../assets/riderappicon.png')}
              style={styles.logo}
              resizeMode="contain"
            />
          </View>
          <BrandText rider style={styles.brand} />
          <Text style={styles.title}>Deliver with speed.{'\n'}Earn with clarity.</Text>
          <Text style={styles.sub}>
            The official dispatch app for NodeLink logistics riders across regional service nodes.
          </Text>

          <View style={styles.perksContainer}>
            <PerkItem
              icon="flash-outline"
              title="Instant Node Dispatch"
              desc="Accept delivery requests from your checked-in service node in real time."
            />
            <PerkItem
              icon="shield-checkmark-outline"
              title="Secure Delivery Pins"
              desc="Verify orders and package handoffs with tamper-proof security."
            />
            <PerkItem
              icon="wallet-outline"
              title="Clear Transparent Payouts"
              desc="Track daily completed trips and confirm payment receipt."
            />
          </View>
        </View>

        <View style={styles.footer}>
          <Button
            onPress={() => router.push('/(auth)/sign-in')}
            size="lg"
            style={styles.btnPrimary}
          >
            Sign in as Rider
          </Button>
          <Button
            variant="ghost"
            size="lg"
            onPress={() => router.push('/(onboarding)/phone')}
            style={styles.btnSecondary}
          >
            Register as New Rider
          </Button>
          <ProductByline style={styles.byline} />
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  atmosphere: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#F0FDF4',
    opacity: 0.8,
  },
  safe: { flex: 1, paddingHorizontal: spacing.xl },
  content: { flex: 1, justifyContent: 'center' },
  logoCard: {
    width: 88,
    height: 88,
    borderRadius: 24,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  logo: { width: 68, height: 68 },
  brand: { fontSize: 16, fontWeight: '700', color: colors.green },
  title: {
    ...typography.display,
    fontSize: 28,
    lineHeight: 36,
    color: colors.charcoal,
    marginTop: spacing.md,
    letterSpacing: -0.4,
  },
  sub: {
    ...typography.body,
    fontSize: 14,
    color: '#64748B',
    marginTop: spacing.sm,
    lineHeight: 21,
  },
  perksContainer: {
    marginTop: spacing.xl,
    gap: 14,
  },
  perkItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  perkIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  perkCopy: { flex: 1 },
  perkTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.charcoal,
  },
  perkDesc: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 1,
  },
  footer: {
    gap: 10,
    paddingBottom: spacing.md,
  },
  btnPrimary: {
    width: '100%',
    borderRadius: 16,
  },
  btnSecondary: {
    width: '100%',
    borderRadius: 16,
    borderColor: '#CBD5E1',
  },
  byline: { textAlign: 'center', marginTop: spacing.xs },
});
