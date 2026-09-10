import { Modal, View, Text, StyleSheet } from 'react-native';
import { colors, radius } from '@nodelink/shared';
import Button from './Button';

// Blocking confirm dialog — for "are you sure?" on an action that throws
// away in-progress work. Distinct from the toast (transient, non-blocking
// nudges) and from inline error text. Self-contained: no provider, the
// caller owns the `visible` state.
export default function ConfirmModal({
  visible,
  title,
  message,
  confirmLabel = 'Okay',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {title ? <Text style={styles.title}>{title}</Text> : null}
          {message ? <Text style={styles.message}>{message}</Text> : null}
          <Button label={confirmLabel} onPress={onConfirm} />
          <View style={styles.gap} />
          <Button label={cancelLabel} variant="ghost" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 24,
  },
  title: { color: colors.charcoal, fontSize: 18, fontWeight: '700', marginBottom: 8 },
  message: { color: colors.muted, fontSize: 15, lineHeight: 21, marginBottom: 20 },
  gap: { height: 10 },
});
