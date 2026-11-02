import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius } from '../lib/theme';
import { Button } from './Button';
import { Field } from './Field';
import PhotoViewer from './PhotoViewer';
import {
  bookingPhotoUrl,
  fetchRecheckState,
  formatKoboNaira,
  onSizeExtraSettled,
  submitRecheck,
} from '../lib/standardRecheck';

// While the sender owes the extra, re-read every 15 s (the push usually
// arrives first and refreshes at once).
const OWED_POLL_MS = 15000;

const toNumber = (text) => {
  const n = Number(String(text || '').replace(',', '.').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
};
const kg = (v) => (v == null ? '—' : `${Number(v).toLocaleString('en-NG', { maximumFractionDigits: 1 })} kg`);

/**
 * In-state Standard, before pickup (portal 0177): the sender's booking photo
 * and weight, a "weigh it" form, and where the extra charge stands. Reports
 * the fresh re-weigh row through `onChange` so the screen can gate pickup
 * and pick up the new price / cash to collect.
 */
export function StandardRecheckCard({ order, onChange }) {
  const orderId = order?.id;
  const [recheck, setRecheck] = useState(null);
  const [photoUrl, setPhotoUrl] = useState(null);
  const [photoState, setPhotoState] = useState('loading'); // loading | loaded | error | none
  const [viewerOpen, setViewerOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showSize, setShowSize] = useState(false);
  const [weight, setWeight] = useState('');
  const [length, setLength] = useState('');
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const load = useCallback(async () => {
    if (!orderId) return;
    const row = await fetchRecheckState(orderId);
    if (!row) return;
    setRecheck(row);
    onChangeRef.current?.(row);
  }, [orderId]);

  useEffect(() => {
    load();
    return onSizeExtraSettled((id) => {
      if (!id || id === orderId) load();
    });
  }, [load, orderId]);

  const status = recheck?.size_extra_status ?? null;
  useEffect(() => {
    if (status !== 'owed') return undefined;
    const t = setInterval(load, OWED_POLL_MS);
    return () => clearInterval(t);
  }, [status, load]);

  const photoPath = recheck?.booking_photo_path ?? order?.booking_photo_path ?? null;
  useEffect(() => {
    let cancelled = false;
    if (!photoPath) {
      setPhotoUrl(null);
      setPhotoState('none');
      return undefined;
    }
    setPhotoState('loading');
    bookingPhotoUrl(photoPath).then((url) => {
      if (cancelled) return;
      setPhotoUrl(url);
      if (!url) setPhotoState('error');
    });
    return () => {
      cancelled = true;
    };
  }, [photoPath]);

  const bookedKg = recheck?.chargeable_kg ?? recheck?.package_weight_kg ?? order?.package_weight_kg;
  const weighed = status != null;
  const showForm = !weighed || editing;
  const settled = status === 'accepted' || status === 'paid';

  const handleSave = async () => {
    setError('');
    const w = toNumber(weight);
    if (!w) {
      setError('Enter the weight in kg.');
      return;
    }
    let size = {};
    if (showSize) {
      const l = toNumber(length);
      const wd = toNumber(width);
      const h = toNumber(height);
      if (!l || !wd || !h) {
        setError('Enter all three sides in cm, or tap "Remove size".');
        return;
      }
      size = { lengthCm: l, widthCm: wd, heightCm: h };
    }
    setSaving(true);
    try {
      await submitRecheck(orderId, { weightKg: w, ...size });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setEditing(false);
      await load();
    } catch (err) {
      setError(err?.message || 'Could not save the weight.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    } finally {
      setSaving(false);
    }
  };

  const startEdit = () => {
    setWeight(recheck?.verified_weight_kg != null ? String(recheck.verified_weight_kg) : '');
    const hasSize = recheck?.verified_length_cm != null;
    setShowSize(hasSize);
    setLength(hasSize ? String(recheck.verified_length_cm) : '');
    setWidth(hasSize ? String(recheck.verified_width_cm) : '');
    setHeight(hasSize ? String(recheck.verified_height_cm) : '');
    setError('');
    setEditing(true);
  };

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Ionicons name="scale-outline" size={15} color={settled || status === 'within' ? '#059669' : '#D97706'} />
        <Text style={styles.title}>CHECK THE PARCEL BEFORE PICKUP</Text>
      </View>

      <View style={styles.bookedRow}>
        {photoPath ? (
          <Pressable
            onPress={() => setViewerOpen(true)}
            disabled={photoState !== 'loaded'}
            style={styles.photoBox}
            accessibilityRole="imagebutton"
            accessibilityLabel="Open the sender's photo"
          >
            {photoUrl ? (
              <Image
                source={{ uri: photoUrl }}
                style={styles.photo}
                resizeMode="cover"
                resizeMethod="resize"
                onLoad={() => setPhotoState('loaded')}
                onError={() => setPhotoState('error')}
              />
            ) : null}
            {photoState === 'loading' ? (
              <View style={styles.photoOverlay}>
                <ActivityIndicator color="#FFFFFF" size="small" />
              </View>
            ) : photoState === 'error' ? (
              <View style={styles.photoOverlay}>
                <Ionicons name="image-outline" size={18} color="#CBD5E1" />
              </View>
            ) : (
              <View style={styles.zoomBadge}>
                <Ionicons name="expand" size={11} color="#FFFFFF" />
              </View>
            )}
          </Pressable>
        ) : (
          <View style={[styles.photoBox, styles.noPhoto]}>
            <Ionicons name="image-outline" size={18} color={colors.muted} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.bookedLabel}>Sender entered</Text>
          <Text style={styles.bookedValue}>{kg(bookedKg)}</Text>
          <Text style={styles.bookedHint}>
            {photoPath ? "Tap the photo to see the sender's picture." : 'The sender added no photo.'}
          </Text>
        </View>
      </View>

      {showForm ? (
        <View style={styles.form}>
          <Text style={styles.formIntro}>
            Weigh it here. If it's 20% or more over what the sender entered, they're asked to pay the difference before
            you can pick it up.
          </Text>
          <Field
            label="Weight you measured (kg)"
            value={weight}
            onChangeText={setWeight}
            keyboardType="decimal-pad"
            placeholder="e.g. 12.5"
          />
          {showSize ? (
            <>
              <View style={styles.sizeRow}>
                <Field label="Length (cm)" value={length} onChangeText={setLength} keyboardType="decimal-pad" style={styles.sizeField} />
                <Field label="Width (cm)" value={width} onChangeText={setWidth} keyboardType="decimal-pad" style={styles.sizeField} />
                <Field label="Height (cm)" value={height} onChangeText={setHeight} keyboardType="decimal-pad" style={styles.sizeField} />
              </View>
              <Pressable onPress={() => setShowSize(false)} hitSlop={8} style={styles.linkBtn}>
                <Text style={styles.linkText}>Remove size</Text>
              </Pressable>
            </>
          ) : (
            <Pressable onPress={() => setShowSize(true)} hitSlop={8} style={styles.linkBtn}>
              <Ionicons name="cube-outline" size={14} color={colors.blue} />
              <Text style={styles.linkText}>Bulky item? Add its size</Text>
            </Pressable>
          )}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.formActions}>
            {editing ? (
              <Button variant="ghost" onPress={() => setEditing(false)} disabled={saving} style={{ flex: 1 }}>
                Cancel
              </Button>
            ) : null}
            <Button onPress={handleSave} loading={saving} style={{ flex: 1 }}>
              Save weight
            </Button>
          </View>
        </View>
      ) : (
        <View style={styles.result}>
          <Text style={styles.measured}>
            You measured {kg(recheck?.verified_chargeable_kg ?? recheck?.verified_weight_kg)}
            {recheck?.verified_length_cm != null
              ? ` (${recheck.verified_length_cm} × ${recheck.verified_width_cm} × ${recheck.verified_height_cm} cm)`
              : ''}
          </Text>
          {status === 'within' ? (
            <Banner tone="ok" icon="checkmark-circle" text="Within what was booked. No extra charge. You can pick it up." />
          ) : status === 'owed' ? (
            <Banner
              tone="wait"
              icon="time-outline"
              text={`The sender owes ${formatKoboNaira(recheck?.size_extra_kobo)} extra. Waiting for them to accept. You can pick up once they do.`}
            />
          ) : settled ? (
            <Banner
              tone="ok"
              icon="checkmark-circle"
              text={`The sender accepted the ${formatKoboNaira(recheck?.size_extra_kobo)} extra. It's added to the order${
                recheck?.amount_to_collect_kobo > 0
                  ? `: collect ${formatKoboNaira(recheck.amount_to_collect_kobo)} cash in total.`
                  : '.'
              }`}
            />
          ) : null}
          {!settled ? (
            <Pressable onPress={startEdit} hitSlop={8} style={styles.linkBtn}>
              <Ionicons name="create-outline" size={14} color={colors.blue} />
              <Text style={styles.linkText}>Weigh again</Text>
            </Pressable>
          ) : null}
        </View>
      )}

      <PhotoViewer
        visible={viewerOpen && !!photoUrl}
        uri={photoUrl}
        title="Sender's photo"
        onClose={() => setViewerOpen(false)}
      />
    </View>
  );
}

function Banner({ tone, icon, text }) {
  const ok = tone === 'ok';
  return (
    <View style={[styles.banner, ok ? styles.bannerOk : styles.bannerWait]}>
      <Ionicons name={icon} size={16} color={ok ? '#059669' : '#D97706'} />
      <Text style={[styles.bannerText, { color: ok ? '#065F46' : '#92400E' }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 10,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5, color: colors.charcoal },
  bookedRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  photoBox: {
    width: 72,
    height: 72,
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
  },
  noPhoto: { backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  photo: { width: '100%', height: '100%' },
  photoOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  zoomBadge: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    padding: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(15,23,42,0.7)',
  },
  bookedLabel: { fontSize: 11, color: colors.muted, fontWeight: '600' },
  bookedValue: { fontSize: 18, color: colors.charcoal, fontWeight: '800' },
  bookedHint: { fontSize: 11, color: colors.muted, marginTop: 2 },
  form: { gap: 4 },
  formIntro: { fontSize: 12, color: colors.muted, lineHeight: 17, marginBottom: 4 },
  sizeRow: { flexDirection: 'row', gap: 8 },
  sizeField: { flex: 1 },
  linkBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingVertical: 4 },
  linkText: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  error: { color: '#DC2626', fontSize: 12, fontWeight: '600' },
  formActions: { flexDirection: 'row', gap: 8, marginTop: 6 },
  result: { gap: 8 },
  measured: { fontSize: 13, color: colors.charcoal, fontWeight: '600' },
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: radius.sm },
  bannerOk: { backgroundColor: '#ECFDF5' },
  bannerWait: { backgroundColor: '#FFFBEB' },
  bannerText: { flex: 1, fontSize: 12, fontWeight: '600', lineHeight: 17 },
});
