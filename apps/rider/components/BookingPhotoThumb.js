import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import PhotoViewer from './PhotoViewer';
import { bookingPhotoUrl } from '../lib/standardRecheck';

/**
 * The sender's booking photo (orders.booking_photo_path, bucket
 * package-photos) as a tappable thumbnail that opens a zoomable viewer.
 * Readable by the rider assigned to an in-state order, any option (portal
 * 0179). Shows a grey placeholder when there's no photo.
 */
export function BookingPhotoThumb({ path, size = 72 }) {
  const [url, setUrl] = useState(null);
  const [state, setState] = useState(path ? 'loading' : 'none'); // loading | loaded | error | none
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!path) {
      setUrl(null);
      setState('none');
      return undefined;
    }
    setState('loading');
    bookingPhotoUrl(path).then((signed) => {
      if (cancelled) return;
      setUrl(signed);
      if (!signed) setState('error');
    });
    return () => {
      cancelled = true;
    };
  }, [path]);

  const box = [styles.box, { width: size, height: size }];
  if (!path) {
    return (
      <View style={[box, styles.none]}>
        <Ionicons name="image-outline" size={18} color={colors.muted} />
      </View>
    );
  }

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        disabled={state !== 'loaded'}
        style={box}
        accessibilityRole="imagebutton"
        accessibilityLabel="Open the sender's photo"
      >
        {url ? (
          <Image
            source={{ uri: url }}
            style={styles.image}
            resizeMode="cover"
            resizeMethod="resize"
            onLoad={() => setState('loaded')}
            onError={() => setState('error')}
          />
        ) : null}
        {state === 'loading' ? (
          <View style={styles.overlay}>
            <ActivityIndicator color="#FFFFFF" size="small" />
          </View>
        ) : state === 'error' ? (
          <View style={styles.overlay}>
            <Ionicons name="image-outline" size={18} color="#CBD5E1" />
          </View>
        ) : (
          <View style={styles.zoomBadge}>
            <Ionicons name="expand" size={11} color="#FFFFFF" />
          </View>
        )}
      </Pressable>
      <PhotoViewer visible={open && !!url} uri={url} title="Sender's photo" onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.sm, overflow: 'hidden', backgroundColor: '#0F172A' },
  none: { backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  zoomBadge: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    padding: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(15,23,42,0.7)',
  },
});

/**
 * Small "Sender's photo" pill for the job details row: signs the URL only
 * when tapped, then opens the zoomable viewer.
 */
export function BookingPhotoPill({ path, style, textStyle, iconColor = '#4F46E5' }) {
  const [signed, setSigned] = useState(null); // { url, at }
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  if (!path) return null;
  const url = signed?.url ?? null;

  const show = async () => {
    // Signed URLs last 10 min; a trip is longer, so re-sign an old one.
    if (signed && Date.now() - signed.at < 8 * 60 * 1000) {
      setOpen(true);
      return;
    }
    setBusy(true);
    const fresh = await bookingPhotoUrl(path);
    setBusy(false);
    if (fresh) {
      setSigned({ url: fresh, at: Date.now() });
      setOpen(true);
    }
  };

  return (
    <>
      <Pressable onPress={show} disabled={busy} style={style} hitSlop={6} accessibilityRole="button">
        {busy ? (
          <ActivityIndicator size="small" color={iconColor} />
        ) : (
          <Ionicons name="image-outline" size={12} color={iconColor} />
        )}
        <Text style={textStyle}>Sender's photo</Text>
      </Pressable>
      <PhotoViewer visible={open && !!url} uri={url} title="Sender's photo" onClose={() => setOpen(false)} />
    </>
  );
}
