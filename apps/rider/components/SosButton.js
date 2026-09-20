import React, { useMemo, useRef, useState } from 'react';
import { Animated, Modal, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing, typography } from '../lib/theme';
import { markSafe, pressSos, useSosState } from '../lib/sos/manager';

const SOS_RED = '#DC2626';
const SIZE = 60;
const EDGE = 12;
const DRAG_THRESHOLD = 6;
// Default spot: just below the home-screen map buttons (stack ends at ~282px).
const DEFAULT_TOP = 300;

// Kept at module level so the button stays where the rider put it while the app is open.
let savedPos = null;

/**
 * Rider SOS control. Drag it anywhere so it never covers other info; it snaps
 * to the nearest side edge. A tap never raises the alert on its own: it opens a
 * confirmation dialog, and the alert only goes out on "Send alert". While an
 * incident is live a tap opens a status sheet instead, from which the rider can
 * add the "I'm safe now" note or send the alert again. Neither of those closes
 * the incident — only NodeLink staff can do that.
 */
export function SosButton() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const sos = useSosState();
  const [mode, setMode] = useState(null); // null | 'confirm' | 'status'

  const bounds = useMemo(
    () => ({
      minX: EDGE,
      maxX: width - SIZE - EDGE,
      minY: insets.top + EDGE,
      maxY: height - SIZE - insets.bottom - EDGE,
    }),
    [width, height, insets.top, insets.bottom]
  );
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;

  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const start = savedPos || { x: bounds.maxX, y: DEFAULT_TOP };
  const pos = useRef(new Animated.ValueXY({ x: start.x, y: clamp(start.y, bounds.minY, bounds.maxY) })).current;
  const origin = useRef({ x: 0, y: 0 });
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const activeRef = useRef(sos.active);
  activeRef.current = sos.active;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          pos.stopAnimation((v) => {
            origin.current = v;
          });
        },
        onPanResponderMove: (_, g) => {
          const b = boundsRef.current;
          pos.setValue({
            x: clamp(origin.current.x + g.dx, b.minX, b.maxX),
            y: clamp(origin.current.y + g.dy, b.minY, b.maxY),
          });
        },
        onPanResponderRelease: (_, g) => {
          const b = boundsRef.current;
          if (Math.abs(g.dx) < DRAG_THRESHOLD && Math.abs(g.dy) < DRAG_THRESHOLD) {
            Haptics.selectionAsync().catch(() => {});
            setMode(activeRef.current ? 'status' : 'confirm');
            return;
          }
          const x = clamp(origin.current.x + g.dx, b.minX, b.maxX);
          const y = clamp(origin.current.y + g.dy, b.minY, b.maxY);
          const snapX = x + SIZE / 2 < (b.minX + b.maxX + SIZE) / 2 ? b.minX : b.maxX;
          savedPos = { x: snapX, y };
          Animated.spring(pos, { toValue: { x: snapX, y }, useNativeDriver: false, bounciness: 6 }).start();
        },
      }),
    [pos]
  );

  const close = () => setMode(null);
  const onConfirm = () => {
    close();
    pressSos();
  };

  const icon = sos.justSent ? 'checkmark' : sos.active || sos.sending ? 'shield-checkmark' : 'warning';
  const statusTitle = sos.markedSafe
    ? 'Team has been told you are safe'
    : sos.acknowledged
      ? 'Help has been notified'
      : 'Alert sent';

  return (
    <>
      <Animated.View
        {...panResponder.panHandlers}
        style={[styles.btn, { transform: pos.getTranslateTransform() }]}
        accessible
        accessibilityRole="button"
        accessibilityLabel="Emergency SOS"
        accessibilityHint="Opens a confirmation before sending an alert. Drag to move."
      >
        <Ionicons name={icon} size={24} color={colors.white} />
        <Text style={styles.btnLabel}>SOS</Text>
      </Animated.View>

      <Modal visible={mode !== null} transparent animationType="fade" onRequestClose={close}>
        {mode === 'confirm' ? (
          <View style={styles.dialogScrim}>
            <View style={styles.dialog}>
              <View style={styles.dialogIcon}>
                <Ionicons name="warning" size={28} color={SOS_RED} />
              </View>
              <Text style={styles.dialogTitle}>
                {sos.active ? 'Send the alert again?' : 'Send emergency alert?'}
              </Text>
              <Text style={styles.body}>
                Only use this if you are in danger or need urgent help. If you continue:
              </Text>
              <View style={styles.bullets}>
                <Text style={styles.bullet}>• The NodeLink support team is alerted right away.</Text>
                <Text style={styles.bullet}>• Your live location is shared with them.</Text>
                <Text style={styles.bullet}>• Audio recording starts as evidence.</Text>
              </View>
              <Pressable onPress={onConfirm} style={styles.danger} accessibilityRole="button" accessibilityLabel="Send alert">
                <Text style={styles.primaryText}>Send alert</Text>
              </Pressable>
              <Pressable onPress={close} style={styles.secondary} accessibilityRole="button" accessibilityLabel="Cancel">
                <Text style={styles.secondaryText}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable style={styles.scrim} onPress={close}>
            <Pressable style={[styles.sheet, { marginBottom: insets.bottom + spacing.lg }]}>
              <Text style={styles.title}>{statusTitle}</Text>
              <Text style={styles.body}>
                Your alert stays open until the NodeLink team confirms you are safe and closes it. Until then
                you can still send the alert again if you need help.
              </Text>
              <Pressable
                disabled={sos.markedSafe}
                onPress={() => {
                  markSafe();
                  close();
                }}
                style={[styles.primary, sos.markedSafe && styles.primaryDone]}
                accessibilityRole="button"
              >
                <Text style={styles.primaryText}>
                  {sos.markedSafe ? 'Team has been told' : "I'm safe now — tell the team"}
                </Text>
              </Pressable>
              <Pressable onPress={() => setMode('confirm')} style={styles.outlineDanger} accessibilityRole="button">
                <Text style={styles.outlineDangerText}>I need help — send alert again</Text>
              </Pressable>
              <Pressable onPress={close} style={styles.secondary} accessibilityRole="button">
                <Text style={styles.secondaryText}>Close</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        )}
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  btn: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SOS_RED,
    borderWidth: 2,
    borderColor: colors.white,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 8,
  },
  btnLabel: {
    marginTop: -2,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    color: colors.white,
  },
  dialogScrim: {
    flex: 1,
    backgroundColor: colors.scrim,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  dialog: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  dialogIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.softDanger,
  },
  dialogTitle: { ...typography.subtitle, color: colors.charcoal, textAlign: 'center' },
  bullets: { gap: 4 },
  bullet: { ...typography.caption, color: colors.charcoal },
  danger: {
    marginTop: spacing.sm,
    backgroundColor: SOS_RED,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  scrim: {
    flex: 1,
    backgroundColor: colors.scrim,
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.lg,
  },
  sheet: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  title: { ...typography.subtitle, color: colors.charcoal },
  body: { ...typography.caption, color: colors.muted },
  primary: {
    marginTop: spacing.sm,
    backgroundColor: colors.green,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  outlineDanger: {
    borderWidth: 1.5,
    borderColor: SOS_RED,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  outlineDangerText: { ...typography.bodyStrong, color: SOS_RED },
  primaryDone: { backgroundColor: colors.border },
  primaryText: { ...typography.bodyStrong, color: colors.white },
  secondary: { paddingVertical: spacing.sm, alignItems: 'center' },
  secondaryText: { ...typography.body, color: colors.muted },
});
