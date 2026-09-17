import { Modal, View, Text, StyleSheet } from 'react-native';
import { colors, radius, elevation } from '../lib/theme';
import Button from './Button';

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
          <Button label={confirmLabel} variant="accent" onPress={onConfirm} />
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
    backgroundColor: colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 24,
    ...elevation.lg,
  },
  title: { color: colors.charcoal, fontSize: 18, fontWeight: '800', marginBottom: 8 },
  message: { color: colors.muted, fontSize: 14, lineHeight: 20, marginBottom: 20 },
  gap: { height: 10 },
});
