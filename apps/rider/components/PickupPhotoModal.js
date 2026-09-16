import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  Image,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing, radius } from '../lib/theme';
import { Button } from './Button';
import { capturePickupPhoto, selectPickupPhotoFromLibrary } from '../lib/pickupPhoto';

/**
 * Modal to guide rider in capturing the mandatory "first state of the item" photo
 * before marking the order as picked up.
 */
export function PickupPhotoModal({
  visible,
  onClose,
  order,
  currentPhotoUri,
  onPhotoCaptured,
}) {
  const [loading, setLoading] = useState(false);
  const [previewUri, setPreviewUri] = useState(currentPhotoUri || null);
  const [validationError, setValidationError] = useState('');

  // Sync state if currentPhotoUri changes externally
  React.useEffect(() => {
    if (currentPhotoUri) {
      setPreviewUri(currentPhotoUri);
    }
  }, [currentPhotoUri]);

  const handleSnap = async () => {
    setValidationError('');
    setLoading(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      const res = await capturePickupPhoto();
      if (res?.uri) {
        setPreviewUri(res.uri);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    } catch (err) {
      console.warn('[PickupPhotoModal] Camera error:', err);
      setValidationError(err?.message || 'Could not launch camera.');
    } finally {
      setLoading(false);
    }
  };

  const handlePickLibrary = async () => {
    setValidationError('');
    setLoading(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      const res = await selectPickupPhotoFromLibrary();
      if (res?.uri) {
        setPreviewUri(res.uri);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    } catch (err) {
      console.warn('[PickupPhotoModal] Gallery error:', err);
      setValidationError(err?.message || 'Could not pick from gallery.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAndConfirm = () => {
    if (!previewUri) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setValidationError('Please snap or select a photo of the parcel first.');
      return;
    }
    setValidationError('');
    onPhotoCaptured(previewUri);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.iconWrap}>
              <Ionicons name="camera" size={22} color="#059669" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Pickup Verification Photo</Text>
              <Text style={styles.sub}>
                Snap the initial condition of the item
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color="#64748B" />
            </Pressable>
          </View>

          {/* Guidelines Box */}
          <View style={styles.infoBox}>
            <Ionicons name="shield-checkmark" size={18} color="#059669" />
            <Text style={styles.infoText}>
              Photographing the parcel at pickup protects you against false damage or missing item claims.
            </Text>
          </View>

          {/* Validation Alert Message if triggered */}
          {validationError ? (
            <View style={styles.alertBox}>
              <Ionicons name="alert-circle" size={17} color={colors.danger} />
              <Text style={styles.alertText}>{validationError}</Text>
            </View>
          ) : null}

          {/* Photo Preview or Capture Area */}
          {previewUri ? (
            <View style={styles.previewContainer}>
              <Image source={{ uri: previewUri }} style={styles.previewImage} resizeMode="cover" />
              <View style={styles.badgeRow}>
                <View style={styles.successBadge}>
                  <Ionicons name="checkmark-circle" size={14} color="#10B981" />
                  <Text style={styles.successBadgeText}>Photo Ready</Text>
                </View>
                <Pressable
                  onPress={handleSnap}
                  style={styles.retakeBtn}
                  disabled={loading}
                >
                  <Ionicons name="camera-reverse" size={15} color="#475569" />
                  <Text style={styles.retakeBtnText}>Retake</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="cube-outline" size={36} color="#94A3B8" />
              </View>
              <Text style={styles.emptyTitle}>No photo captured yet</Text>
              <Text style={styles.emptySub}>
                Take a clear photo showing the sealed parcel on or next to your bike.
              </Text>
            </View>
          )}

          {/* Actions */}
          <View style={styles.actionRow}>
            {!previewUri ? (
              <>
                <Button
                  onPress={handleSnap}
                  loading={loading}
                  disabled={loading}
                  variant="primary"
                  size="md"
                  style={{ flex: 1.4 }}
                  icon={<Ionicons name="camera" size={18} color="#FFF" />}
                >
                  Take Photo
                </Button>
                <Button
                  onPress={handlePickLibrary}
                  disabled={loading}
                  variant="secondary"
                  size="md"
                  style={{ flex: 1 }}
                  icon={<Ionicons name="images-outline" size={16} color="#334155" />}
                >
                  Gallery
                </Button>
              </>
            ) : (
              <Button
                onPress={handleSaveAndConfirm}
                loading={loading}
                disabled={loading}
                variant="primary"
                size="md"
                block
                icon={<Ionicons name="checkmark-done" size={18} color="#FFF" />}
              >
                Use This Photo & Proceed
              </Button>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxl,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.charcoal,
    letterSpacing: -0.2,
  },
  sub: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 12,
    padding: spacing.sm,
    marginBottom: spacing.md,
  },
  infoText: {
    flex: 1,
    fontSize: 12,
    color: '#166534',
    lineHeight: 18,
    fontWeight: '500',
  },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 10,
    marginBottom: spacing.sm,
  },
  alertText: {
    flex: 1,
    fontSize: 13,
    color: colors.danger,
    fontWeight: '600',
  },
  emptyContainer: {
    height: 180,
    borderWidth: 2,
    borderColor: '#E2E8F0',
    borderStyle: 'dashed',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  emptyIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#EDF2F7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 4,
  },
  emptySub: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    maxWidth: 260,
    lineHeight: 17,
  },
  previewContainer: {
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: '#10B981',
    backgroundColor: '#0F172A',
    marginBottom: spacing.lg,
    position: 'relative',
  },
  previewImage: {
    width: '100%',
    height: 200,
  },
  badgeRow: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  successBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
  },
  successBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  retakeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
  retakeBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
