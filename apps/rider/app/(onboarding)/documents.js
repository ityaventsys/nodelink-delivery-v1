import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { colors, spacing, radius, icons } from '../../lib/theme';
import { Button } from '../../components/Button';
import { onboardingStore } from '../../lib/onboardingStore';
import { uploadDocument, checkAllDocumentsAndAdvance } from '../../lib/onboarding/documents';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = ['image/*', 'application/pdf'];

const CARDS = [
  {
    type: 'nin_slip',
    title: 'Valid ID',
    sub: "National ID, Driver's License, or Passport",
    button: 'Upload ID',
  },
  {
    type: 'proof_of_address',
    title: 'Proof of address',
    sub: 'Utility bill or bank statement',
    button: 'Upload proof',
  },
];

export default function Documents() {
  const [uploaded, setUploaded] = useState({});
  const [uploadingType, setUploadingType] = useState(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const state = await onboardingStore.get();
        if (!state.accountId) return;
        const { existingTypes } = await checkAllDocumentsAndAdvance(state.accountId);
        if (!mounted) return;
        setUploaded(Object.fromEntries(existingTypes.map((type) => [type, true])));
      } catch (err) {
        console.warn(err);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const handleUpload = async (type) => {
    if (uploadingType) return;
    setError('');
    setUploadingType(type);
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ACCEPTED_TYPES });
      if (result.canceled) return;
      const file = result.assets[0];
      const mime = file.mimeType || 'application/octet-stream';
      const size = file.size ?? file.fileSize ?? null;
      if (!ACCEPTED_TYPES.some((accepted) => mime.startsWith(accepted.replace('*', '')))) {
        throw new Error('Only images or PDF files are accepted.');
      }
      if (size !== null && size > MAX_FILE_BYTES) {
        throw new Error('File is too large. Maximum size is 10 MB.');
      }
      const state = await onboardingStore.get();
      if (!state.accountId) throw new Error('No account ID');
      await uploadDocument(state.accountId, type, file.uri, mime);
      setUploaded((prev) => ({ ...prev, [type]: true }));
    } catch (err) {
      console.warn(err);
      setError(err?.message || 'Failed to upload document');
    } finally {
      setUploadingType(null);
    }
  };

  const handleNext = async () => {
    if (checking) return;
    setChecking(true);
    setError('');
    try {
      const state = await onboardingStore.get();
      if (!state.accountId) throw new Error('No account ID');

      const { allPresent } = await checkAllDocumentsAndAdvance(state.accountId);

      if (!allPresent) {
        throw new Error('Please upload your ID and proof of address to continue.');
      }

      router.push('/(onboarding)/pin?step=pin_created');
    } catch (err) {
      console.warn(err);
      setError(err.message || 'Failed to verify documents');
    } finally {
      setChecking(false);
    }
  };

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Documents</Text>
        <Text style={styles.sub}>Upload your ID and proof of address</Text>
      </View>

      {CARDS.map((card) => {
        const isUploaded = Boolean(uploaded[card.type]);
        const isLoading = uploadingType === card.type;
        return (
          <View key={card.type} style={[styles.card, isUploaded && styles.cardUploaded]}>
            <View style={styles.cardHeader}>
              <View style={styles.cardCopy}>
                <Text style={styles.cardTitle}>{card.title}</Text>
                <Text style={styles.cardSub}>{card.sub}</Text>
              </View>
              {isUploaded ? (
                <View style={styles.badge}>
                  <Ionicons name={icons.check} size={14} color={colors.white} />
                </View>
              ) : null}
            </View>
            {isUploaded ? (
              <Text style={styles.uploadedText}>Uploaded — tap replace to upload a new file</Text>
            ) : null}
            <Button
              variant="ghost"
              onPress={() => handleUpload(card.type)}
              disabled={Boolean(uploadingType) || checking}
              loading={isLoading}
              style={styles.uploadBtn}
            >
              {isUploaded ? 'Replace' : card.button}
            </Button>
          </View>
        );
      })}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Button onPress={handleNext} loading={checking} style={styles.cta}>
        Continue
      </Button>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: colors.surface },
  content: { padding: spacing.xl, minHeight: '100%' },
  header: { marginBottom: spacing.xl * 2 },
  title: { fontSize: 24, fontWeight: '700', color: colors.charcoal },
  sub: { fontSize: 15, color: colors.muted, marginTop: spacing.sm, lineHeight: 22 },
  card: {
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardUploaded: { borderColor: colors.green },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start' },
  cardCopy: { flex: 1 },
  cardTitle: { fontSize: 16, fontWeight: '600', color: colors.charcoal },
  cardSub: { fontSize: 14, color: colors.muted, marginTop: spacing.xs },
  badge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadedText: { fontSize: 12, color: colors.green, fontWeight: '600', marginTop: spacing.sm },
  uploadBtn: { marginTop: spacing.md },
  cta: { marginTop: spacing.xl * 2 },
  error: { marginTop: spacing.md, fontSize: 14, color: colors.danger, textAlign: 'center' },
});
