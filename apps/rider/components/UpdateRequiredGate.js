import React, { useEffect, useRef, useState } from 'react';
import { AppState, Modal, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography } from '../lib/theme';
import { Button } from './Button';
import { checkUpdateRequired } from '../lib/appVersion';
import { offerStoreUpdate, openStoreUpdate } from '../lib/storeUpdate';
import { getState } from '../lib/riderState';

const RECHECK_MS = 15 * 60 * 1000;

/**
 * Full-screen "Update required" block for a build older than the portal's
 * minimum supported version; "Update now" uses Play's in-app update when it
 * can, else the store page. Checked at launch and when the app returns to
 * the foreground. A rider with a delivery in hand is never blocked — the
 * check runs again once the job is done.
 */
export function UpdateRequiredGate() {
  const [required, setRequired] = useState(null);
  const lastCheckRef = useRef(0);

  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      if (Date.now() - lastCheckRef.current < RECHECK_MS) return;
      if (getState().activeOrder) return;
      lastCheckRef.current = Date.now();
      const result = await checkUpdateRequired();
      if (cancelled) return;
      setRequired(result);
      // Not required: offer Play's optional update if it has one (lib/storeUpdate.js).
      if (!result) offerStoreUpdate();
    };

    check();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);

  if (!required) return null;

  return (
    <Modal visible animationType="fade" onRequestClose={() => {}} statusBarTranslucent>
      <View style={styles.root}>
        <View style={styles.iconWrap}>
          <Ionicons name="cloud-download-outline" size={40} color={colors.green} />
        </View>
        <Text style={styles.title}>Update required</Text>
        <Text style={styles.body}>
          {required.message ||
            'This version of NodeLink Rider is no longer supported. Update the app to keep receiving jobs.'}
        </Text>
        {/* Falls back to the Play page when the portal has no store_url. */}
        <Button block size="lg" onPress={() => openStoreUpdate(required.storeUrl)}>
          Update now
        </Button>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  iconWrap: { marginBottom: spacing.lg },
  title: { ...typography.title, color: colors.charcoal, textAlign: 'center' },
  body: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.xl,
  },
});
