import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Alert,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius, typography } from '../../lib/theme';
import { Button } from '../../components/Button';
import { session } from '../../lib/session';
import { supabase } from '../../lib/supabaseClient';
import {
  POLICY_SECTIONS,
  SHORT_CHECKBOX_DECLARATION,
  RIDER_POLICY_VERSION,
  RIDER_POLICY_EFFECTIVE_DATE,
} from '../../constants/policy';

export default function RiderPolicyScreen() {
  const { returnTo } = useLocalSearchParams();
  const [hasScrolledToBottom, setHasScrolledToBottom] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const scrollViewRef = useRef(null);

  const handleScroll = (event) => {
    const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
    const isCloseToBottom = layoutMeasurement.height + contentOffset.y >= contentSize.height - 90;
    if (isCloseToBottom && !hasScrolledToBottom) {
      setHasScrolledToBottom(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  };

  const handleScrollToBottom = () => {
    scrollViewRef.current?.scrollToEnd({ animated: true });
    setHasScrolledToBottom(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };

  const handleAcceptPolicy = async () => {
    if (!hasScrolledToBottom || !agreed || submitting) return;
    setSubmitting(true);

    try {
      const sess = await session.get();
      const currentSessionToken = sess?.token || ('sess_' + Date.now());
      const nowIso = new Date().toISOString();

      await session.set({
        ...sess,
        acceptedPolicyVersion: RIDER_POLICY_VERSION,
        acceptedPolicyAt: nowIso,
        policySessionToken: currentSessionToken,
      });

      if (sess?.riderId) {
        try {
          await supabase
            .from('riders')
            .update({
              policy_agreed_version: RIDER_POLICY_VERSION,
              policy_agreed_at: nowIso,
            })
            .eq('id', sess.riderId);
        } catch (dbErr) {
          console.warn('[RiderPolicy] Could not update riders table policy stamp:', dbErr?.message);
        }
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

      if (returnTo) {
        router.replace(returnTo);
      } else {
        router.replace('/(main)');
      }
    } catch (err) {
      console.error('[RiderPolicy] Acceptance error:', err);
      Alert.alert('Error', 'Unable to record your agreement. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {/* Top Header Card - Clean Single Document Look */}
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <View style={styles.headerBrandBadge}>
            <Ionicons name="shield-checkmark" size={13} color="#059669" />
            <Text style={styles.headerBrandText}>NodeLink Rider Agreement</Text>
          </View>
          <Text style={styles.versionText}>v{RIDER_POLICY_VERSION} • {RIDER_POLICY_EFFECTIVE_DATE}</Text>
        </View>

        <Text style={styles.title}>Rider Risk, Safety & Conduct Policy</Text>
        <Text style={styles.subtitle}>
          Read through this agreement. Scroll to the bottom to confirm and accept.
        </Text>
      </View>

      {/* Policy Content Scroll View - Unified Flow */}
      <View style={styles.scrollWrapper}>
        <ScrollView
          ref={scrollViewRef}
          onScroll={handleScroll}
          scrollEventThrottle={32}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={true}
        >
          {POLICY_SECTIONS.map((section, idx) => (
            <View key={section.id} style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={[styles.sectionNumberBadge, { backgroundColor: `${section.badgeColor}15` }]}>
                  <Text style={[styles.sectionNumberText, { color: section.badgeColor }]}>
                    {idx === 0 ? '0' : idx}
                  </Text>
                </View>
                <Text style={styles.sectionTitle}>{section.title}</Text>
              </View>

              {section.summary ? (
                <Text style={styles.sectionSummary}>{section.summary}</Text>
              ) : null}

              {/* Bullet points */}
              {section.bullets && section.bullets.length > 0 ? (
                <View style={styles.bulletsContainer}>
                  {section.bullets.map((b, bIdx) => (
                    <View key={bIdx} style={styles.bulletRow}>
                      <View style={[styles.bulletDot, { backgroundColor: section.badgeColor }]} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.bulletTitle}>{b.title}</Text>
                        <Text style={styles.bulletText}>{b.text}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}

              {/* Matrix if present (Section 8) */}
              {section.matrix && section.matrix.length > 0 ? (
                <View style={styles.matrixContainer}>
                  <View style={styles.matrixHeaderRow}>
                    <Text style={styles.matrixHeaderLeft}>INFRACTION</Text>
                    <Text style={styles.matrixHeaderRight}>ENFORCEMENT ACTION</Text>
                  </View>
                  {section.matrix.map((m, mIdx) => (
                    <View
                      key={mIdx}
                      style={[
                        styles.matrixRow,
                        mIdx % 2 === 1 && { backgroundColor: '#F8FAFC' },
                      ]}
                    >
                      <View style={styles.matrixLeft}>
                        <Text style={styles.matrixIssue}>{m.issue}</Text>
                      </View>
                      <View style={styles.matrixRight}>
                        <Text style={styles.matrixAction}>{m.action}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ))}

          {/* End of Document marker */}
          <View style={styles.endDoc}>
            <View style={styles.endDocLine} />
            <View style={styles.endDocBadge}>
              <Ionicons name="checkmark-done" size={16} color="#059669" />
              <Text style={styles.endDocText}>End of Policy Document</Text>
            </View>
            <View style={styles.endDocLine} />
          </View>

          {/* Embedded in-scroll agreement section when scrolled to bottom */}
          {hasScrolledToBottom && (
            <View style={styles.embeddedAgreeBox}>
              <View style={styles.embeddedAgreeHeader}>
                <Ionicons name="shield-checkmark" size={16} color="#065F46" />
                <Text style={styles.embeddedAgreeTitle}>Rider Declaration</Text>
              </View>
              <Pressable
                style={styles.checkboxRow}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  setAgreed((prev) => !prev);
                }}
              >
                <View style={[styles.checkbox, agreed && styles.checkboxActive]}>
                  {agreed ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}
                </View>
                <Text style={styles.checkboxText}>
                  {SHORT_CHECKBOX_DECLARATION}
                </Text>
              </Pressable>
            </View>
          )}
        </ScrollView>

        {/* Floating scroll down button when not yet at bottom */}
        {!hasScrolledToBottom && (
          <Pressable style={styles.scrollDownPill} onPress={handleScrollToBottom}>
            <Text style={styles.scrollDownText}>Scroll to bottom to agree</Text>
            <Ionicons name="arrow-down" size={14} color="#FFFFFF" />
          </Pressable>
        )}
      </View>

      {/* Footer */}
      <View style={styles.footer}>
        {!hasScrolledToBottom ? (
          <View style={styles.pendingScrollPrompt}>
            <Ionicons name="arrow-down-circle-outline" size={16} color="#64748B" />
            <Text style={styles.pendingScrollPromptText}>
              Scroll through the document to reveal the agreement
            </Text>
          </View>
        ) : (
          <Button
            onPress={handleAcceptPolicy}
            disabled={!agreed || submitting}
            loading={submitting}
            size="lg"
            variant="primary"
            style={styles.submitBtn}
            icon={agreed ? <Ionicons name="checkmark-circle" size={18} color="#FFF" /> : null}
          >
            {agreed ? 'Accept & Enter Dispatch' : 'Check declaration box above'}
          </Button>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  headerBrandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  headerBrandText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  versionText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94A3B8',
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.charcoal,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 12.5,
    color: '#64748B',
    marginTop: 2,
    lineHeight: 17,
  },
  scrollWrapper: {
    flex: 1,
    position: 'relative',
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: 40,
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.04,
        shadowRadius: 3,
      },
      android: {
        elevation: 1,
      },
    }),
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  sectionNumberBadge: {
    width: 24,
    height: 24,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionNumberText: {
    fontSize: 12,
    fontWeight: '800',
  },
  sectionTitle: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '800',
    color: colors.charcoal,
    lineHeight: 20,
  },
  sectionSummary: {
    fontSize: 13,
    color: '#334155',
    lineHeight: 19,
    marginBottom: 6,
  },
  bulletsContainer: {
    marginTop: 6,
    gap: 8,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 6,
  },
  bulletTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 1,
  },
  bulletText: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 17,
  },
  matrixContainer: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    overflow: 'hidden',
  },
  matrixHeaderRow: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  matrixHeaderLeft: {
    flex: 1,
    fontSize: 9.5,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.5,
  },
  matrixHeaderRight: {
    flex: 1.2,
    fontSize: 9.5,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.5,
  },
  matrixRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    padding: 10,
    backgroundColor: '#FFFFFF',
  },
  matrixLeft: {
    flex: 1,
    paddingRight: 8,
  },
  matrixIssue: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#1E293B',
  },
  matrixRight: {
    flex: 1.2,
  },
  matrixAction: {
    fontSize: 11.5,
    color: '#DC2626',
    fontWeight: '600',
  },
  endDoc: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 18,
    gap: 10,
  },
  endDocLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E2E8F0',
  },
  endDocBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  endDocText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#059669',
  },
  embeddedAgreeBox: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1.5,
    borderColor: '#A7F3D0',
    borderRadius: 16,
    padding: 16,
    marginTop: 4,
    marginBottom: 16,
  },
  embeddedAgreeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  embeddedAgreeTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#065F46',
  },
  scrollDownPill: {
    position: 'absolute',
    bottom: 16,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0F172A',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  scrollDownText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  footer: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
  },
  pendingScrollPrompt: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
  },
  pendingScrollPromptText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#059669',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxActive: {
    borderColor: '#10B981',
    backgroundColor: '#10B981',
  },
  checkboxText: {
    flex: 1,
    fontSize: 12,
    color: '#064E3B',
    lineHeight: 18,
    fontWeight: '500',
  },
  submitBtn: {
    width: '100%',
    borderRadius: 14,
  },
});
