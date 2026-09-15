import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  Image,
  Modal,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { colors, radius } from '@nodelink/shared';
import Icon from './Icon';
import { signFileUrl, isImageMime } from '../lib/chat';

function formatBytes(n) {
  if (!n || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// One file attachment inside a chat bubble: an inline image thumbnail with a
// full-screen viewer, or a PDF card that opens in the platform browser.
// `mine` flips the colours to sit on the green outgoing bubble. The bucket is
// private, so every preview goes through a lazily-minted signed URL that is
// re-minted on expiry (spec §3).
export default function FileBubble({ msg, mine }) {
  const cacheRef = useRef({ url: null, at: 0 });
  const [url, setUrl] = useState(null);
  const [status, setStatus] = useState('idle'); // idle | loading | ready | error
  const [viewerOpen, setViewerOpen] = useState(false);

  const isImage = isImageMime(msg.file_mime);

  const getUrl = useCallback(
    async (force) => {
      const c = cacheRef.current;
      if (!force && c.url && Date.now() - c.at < 55 * 60 * 1000) return c.url;
      const signed = await signFileUrl(msg.file_path);
      cacheRef.current = { url: signed, at: Date.now() };
      return signed;
    },
    [msg.file_path]
  );

  const load = useCallback(
    async (force = false) => {
      setStatus('loading');
      const signed = await getUrl(force);
      if (!signed) {
        setStatus('error');
        return null;
      }
      setUrl(signed);
      setStatus('ready');
      return signed;
    },
    [getUrl]
  );

  // FlatList only mounts rows near the viewport, so loading on mount is
  // effectively "on scroll into view" (spec §3). Images auto-load; PDFs wait
  // for a tap.
  useEffect(() => {
    if (isImage) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isImage]);

  const openPdf = useCallback(async () => {
    const signed = url || (await load());
    if (signed) WebBrowser.openBrowserAsync(signed).catch(() => setStatus('error'));
  }, [url, load]);

  const name = msg.file_name || (isImage ? 'Photo' : 'Document.pdf');
  const size = formatBytes(msg.file_size_bytes);

  if (isImage) {
    return (
      <View style={styles.wrap}>
        <Pressable
          onPress={() => (status === 'ready' ? setViewerOpen(true) : load(true))}
          style={styles.thumbWrap}
        >
          {status === 'ready' && url ? (
            <Image source={{ uri: url }} style={styles.thumb} resizeMode="cover" />
          ) : (
            <View style={[styles.thumb, styles.thumbPlaceholder]}>
              {status === 'error' ? (
                <View style={styles.retry}>
                  <Icon name="refresh" size={20} color={colors.muted} />
                  <Text style={styles.retryText}>Tap to retry</Text>
                </View>
              ) : (
                <ActivityIndicator color={colors.green} />
              )}
            </View>
          )}
        </Pressable>

        <Text style={[styles.meta, mine && styles.metaMine]} numberOfLines={1}>
          {name}
          {size ? ` · ${size}` : ''}
        </Text>
        {msg.body ? (
          <Text style={[styles.caption, mine && styles.captionMine]}>{msg.body}</Text>
        ) : null}

        <Modal
          visible={viewerOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setViewerOpen(false)}
        >
          <View style={styles.backdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setViewerOpen(false)} />
            {url ? <Image source={{ uri: url }} style={styles.full} resizeMode="contain" /> : null}
            <Pressable
              style={styles.viewerClose}
              onPress={() => setViewerOpen(false)}
              hitSlop={12}
            >
              <Icon name="close" size={26} color={colors.white} />
            </Pressable>
          </View>
        </Modal>
      </View>
    );
  }

  // PDF card
  return (
    <View style={styles.wrap}>
      <Pressable onPress={openPdf} style={[styles.pdfCard, mine && styles.pdfCardMine]}>
        <View style={[styles.pdfIcon, mine && styles.pdfIconMine]}>
          {status === 'loading' ? (
            <ActivityIndicator size="small" color={mine ? colors.white : colors.green} />
          ) : (
            <Icon name="file" size={22} color={mine ? colors.white : colors.green} />
          )}
        </View>
        <View style={styles.pdfBody}>
          <Text style={[styles.pdfName, mine && styles.captionMine]} numberOfLines={2}>
            {name}
          </Text>
          <Text style={[styles.meta, mine && styles.metaMine]}>
            PDF{size ? ` · ${size}` : ''}
          </Text>
        </View>
      </Pressable>
      {status === 'error' ? (
        <Text style={[styles.meta, mine && styles.metaMine]}>Couldn’t open — tap to retry</Text>
      ) : null}
      {msg.body ? (
        <Text style={[styles.caption, mine && styles.captionMine]}>{msg.body}</Text>
      ) : null}
    </View>
  );
}

const THUMB_W = 220;

const styles = StyleSheet.create({
  wrap: { minWidth: THUMB_W },
  thumbWrap: { borderRadius: radius.sm, overflow: 'hidden' },
  thumb: { width: THUMB_W, height: 240, borderRadius: radius.sm },
  thumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.06)',
  },
  retry: { alignItems: 'center', gap: 6 },
  retryText: { color: colors.muted, fontSize: 12 },
  meta: { color: colors.muted, fontSize: 11, marginTop: 5 },
  metaMine: { color: 'rgba(255,255,255,0.85)' },
  caption: { color: colors.charcoal, fontSize: 15, lineHeight: 20, marginTop: 8 },
  captionMine: { color: colors.white },
  pdfCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
  },
  pdfCardMine: {},
  pdfIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,135,81,0.12)',
  },
  pdfIconMine: { backgroundColor: 'rgba(255,255,255,0.2)' },
  pdfBody: { flex: 1 },
  pdfName: { color: colors.charcoal, fontSize: 14, fontWeight: '600' },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  full: { width: '100%', height: '100%' },
  viewerClose: {
    position: 'absolute',
    top: 48,
    right: 20,
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
