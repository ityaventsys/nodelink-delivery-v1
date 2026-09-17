import { memo, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  FlatList,
  Pressable,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Stack } from 'expo-router';
import { colors, radius } from '@nodelink/shared';
import Icon from './Icon';
import { MAX_BODY, MAX_VOICE_MS } from '../lib/chat';
import { useVoiceRecorder, MicPermissionError } from '../lib/voiceNote';
import { pickImage, pickPdf, AttachmentError } from '../lib/attachment';
import { useToast } from '../lib/toast';
import ChatBackground from './ChatBackground';
import VoiceBubble from './VoiceBubble';
import FileBubble from './FileBubble';

function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatElapsed(ms) {
  const total = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// Memoized: without this, every bubble re-rendered on every ChatThread
// re-render — every keystroke in the composer, and every ~200ms tick of the
// voice-recording timer (see MessageList's comment below) — including the
// async signed-URL work inside VoiceBubble/FileBubble. React.memo's shallow
// prop comparison means a given message's row only re-renders when its own
// `msg`/`incomingLabel` actually change (e.g. a read receipt arriving).
const Bubble = memo(function Bubble({ msg, incomingLabel }) {
  const mine = msg.sender_role === 'customer';
  const isVoice = msg.kind === 'voice';
  const isFile = msg.kind === 'file';
  return (
    <View style={[styles.bubbleRow, mine ? styles.rowMine : styles.rowTheirs]}>
      <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
        {!mine ? <Text style={styles.senderLabel}>{incomingLabel}</Text> : null}
        {isVoice ? (
          <VoiceBubble msg={msg} mine={mine} />
        ) : isFile ? (
          <FileBubble msg={msg} mine={mine} />
        ) : (
          <Text style={[styles.bubbleText, mine && styles.bubbleTextMine]}>{msg.body}</Text>
        )}
        <Text style={[styles.bubbleMeta, mine && styles.bubbleMetaMine]}>
          {formatTime(msg.created_at)}
          {mine && msg.read_at ? ' · Read' : ''}
        </Text>
      </View>
    </View>
  );
});

// Split out from ChatThread's main render, and memoized, for the same
// reason Bubble is: ChatThread itself re-renders on every keystroke and on
// every ~200ms tick of useVoiceRecorder's polled elapsedMs (expo-audio's
// useAudioRecorderState) — both live in ChatThread because the composer and
// the record button need them. Without this split, that meant the entire
// FlatList (and every mounted Bubble under it) re-rendering 5×/second while
// recording, and once per keystroke while typing. Since `messages` and
// `incomingLabel` are referentially stable across those re-renders,
// React.memo lets this whole subtree bail out — only re-rendering when a
// message actually arrives/changes.
const MessageList = memo(function MessageList({ listRef, messages, incomingLabel, emptyText }) {
  return (
    <FlatList
      ref={listRef}
      data={messages}
      keyExtractor={(m) => String(m.id)}
      contentContainerStyle={styles.listContent}
      keyboardShouldPersistTaps="handled"
      renderItem={({ item }) => <Bubble msg={item} incomingLabel={incomingLabel} />}
      onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
      onLayout={() => listRef.current?.scrollToEnd({ animated: false })}
      ListEmptyComponent={emptyText ? <Text style={styles.empty}>{emptyText}</Text> : null}
    />
  );
});

/**
 * Presentational chat view — the list, the composer, keyboard handling.
 * All conversation state comes from `useChatThread` (lib/chat.js).
 */
export default function ChatThread({
  title,
  incomingLabel = 'Them',
  emptyText,
  starters = [],
  messages = [],
  loading = false,
  error = null,
  sending = false,
  sendingVoice = false,
  sendingFile = false,
  stub = false,
  stubNote,
  closed = false,
  closedNote,
  onSend,
  onSendVoice,
  onSendFile,
}) {
  const [input, setInput] = useState('');
  const [focused, setFocused] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const listRef = useRef(null);
  const { showToast } = useToast();

  const {
    status: recStatus,
    elapsedMs: recElapsedMs,
    start: recStart,
    stopAndGet: recStopAndGet,
    cancel: recCancel,
  } = useVoiceRecorder();
  const recording = recStatus !== 'idle';
  const autoStoppedRef = useRef(false);

  const composerDisabled = loading || stub || closed || sendingFile;
  const canSend = Boolean(input.trim()) && !sending && !composerDisabled;
  const canRecord = !composerDisabled && !sending && !sendingVoice && typeof onSendVoice === 'function';
  const canAttach = !composerDisabled && !sending && !sendingVoice && typeof onSendFile === 'function';

  // A read-only transcript (stub, or a closed rider thread) — banner + copy.
  const notice = stub ? stubNote : closed ? closedNote : null;
  const noticeShown = Boolean(notice) && (stub || closed);

  // Prewritten openers — shown only on a fresh, writable thread so the
  // customer can tap to start instead of composing from scratch.
  const showStarters =
    !loading && !stub && !closed && !error && messages.length === 0 && starters.length > 0 && !recording;

  async function send(raw) {
    const body = String(raw ?? '').trim();
    if (!body || sending || composerDisabled) return;
    setInput('');
    const { ok } = (await onSend?.(body)) ?? {};
    if (!ok) setInput(body); // don't lose what they typed / tapped
  }

  async function startRecording() {
    if (!canRecord || recording) return;
    autoStoppedRef.current = false;
    try {
      await recStart();
    } catch (e) {
      let message = 'Could not start recording. Try again.';
      if (e instanceof MicPermissionError) {
        message = e.canAskAgain
          ? 'Allow microphone access to send a voice note.'
          : 'Microphone access is off — turn it on in Settings to send voice notes.';
      }
      showToast(message, { tone: 'error' });
    }
  }

  async function finishRecording() {
    let clip;
    try {
      clip = await recStopAndGet();
    } catch {
      showToast('Could not save that recording.', { tone: 'error' });
      return;
    }
    if (!clip) {
      showToast('Hold on a moment longer — that recording was too short.');
      return;
    }
    const { ok } = (await onSendVoice?.(clip)) ?? {};
    if (!ok && !error) showToast('Voice note not sent. Try again.', { tone: 'error' });
  }

  async function runPick(kind) {
    setAttachOpen(false);
    try {
      const file =
        kind === 'camera'
          ? await pickImage({ camera: true })
          : kind === 'pdf'
            ? await pickPdf()
            : await pickImage();
      if (!file) return; // cancelled
      const { ok } = (await onSendFile?.(file)) ?? {};
      if (!ok && !error) showToast('Attachment not sent. Try again.', { tone: 'error' });
    } catch (e) {
      const message = e instanceof AttachmentError ? e.message : 'Could not attach that file.';
      showToast(message, { tone: 'error' });
    }
  }

  // Hard 5-minute cap: stop and send once it's reached (spec §2).
  useEffect(() => {
    if (recStatus === 'recording' && recElapsedMs >= MAX_VOICE_MS && !autoStoppedRef.current) {
      autoStoppedRef.current = true;
      finishRecording();
    }
  }, [recStatus, recElapsedMs]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <KeyboardAvoidingView
      style={styles.wrap}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      // roughly the custom StackHeader height on iOS (status-bar inset +
      // HEADER_TOP_MARGIN + title row + padding)
      keyboardVerticalOffset={Platform.OS === 'ios' ? 120 : 0}
    >
      <ChatBackground />
      <Stack.Screen options={{ title: title || 'Chat' }} />

      {noticeShown ? (
        <View style={styles.stubBanner}>
          <Text style={styles.stubText}>{notice}</Text>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.centre}>
          <ActivityIndicator color={colors.green} />
        </View>
      ) : (
        <MessageList
          listRef={listRef}
          messages={messages}
          incomingLabel={incomingLabel}
          emptyText={emptyText}
        />
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {sendingVoice ? <Text style={styles.hint}>Sending voice note…</Text> : null}
      {sendingFile ? <Text style={styles.hint}>Sending attachment…</Text> : null}

      {showStarters ? (
        <View style={styles.starters}>
          {starters.slice(0, 4).map((s) => (
            <Pressable
              key={s}
              style={styles.starter}
              onPress={() => send(s)}
              disabled={sending}
            >
              <Text style={styles.starterText}>{s}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {closed ? (
        <View style={styles.closedFooter}>
          <Text style={styles.closedFooterText}>This conversation is closed</Text>
        </View>
      ) : recording ? (
        <View style={styles.inputRow}>
          <Pressable onPress={recCancel} hitSlop={10} style={styles.recIconBtn}>
            <Icon name="trash" size={22} color={colors.orange} />
          </Pressable>
          <View style={styles.recMeter}>
            <View style={styles.recDot} />
            <Text style={styles.recTime}>{formatElapsed(recElapsedMs)}</Text>
            <Text style={styles.recLabel}>
              {recStatus === 'finalizing' ? 'Sending…' : 'Recording…'}
            </Text>
          </View>
          <Pressable
            onPress={finishRecording}
            hitSlop={10}
            style={[styles.sendBtn, recStatus === 'finalizing' && styles.sendBtnOff]}
            disabled={recStatus === 'finalizing'}
          >
            <Icon name="send" size={20} color={colors.white} />
          </Pressable>
        </View>
      ) : (
        <View style={styles.inputRow}>
          <Pressable
            onPress={() => setAttachOpen(true)}
            disabled={!canAttach}
            hitSlop={8}
            style={[styles.attachBtn, !canAttach && styles.sendBtnOff]}
          >
            <Icon name="paperclip" size={22} color={colors.muted} />
          </Pressable>
          <TextInput
            style={[
              styles.input,
              focused && styles.inputFocused,
              composerDisabled && styles.inputDisabled,
            ]}
            value={input}
            onChangeText={setInput}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={
              stub ? 'Not available yet' : sendingFile ? 'Sending attachment…' : 'Type a message…'
            }
            placeholderTextColor={colors.muted}
            multiline
            maxLength={MAX_BODY}
            editable={!composerDisabled}
          />
          {input.trim() ? (
            <Pressable
              style={[styles.sendBtn, !canSend && styles.sendBtnOff]}
              onPress={() => send(input)}
              disabled={!canSend}
            >
              {sending ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Icon name="send" size={20} color={colors.white} />
              )}
            </Pressable>
          ) : (
            <Pressable
              style={[styles.sendBtn, !canRecord && styles.sendBtnOff]}
              onPress={startRecording}
              disabled={!canRecord}
            >
              <Icon name="mic" size={20} color={colors.white} />
            </Pressable>
          )}
        </View>
      )}

      <Modal
        visible={attachOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAttachOpen(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setAttachOpen(false)}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Attach</Text>
            <Pressable style={styles.sheetRow} onPress={() => runPick('library')}>
              <Icon name="image" size={22} color={colors.green} />
              <Text style={styles.sheetLabel}>Photo library</Text>
            </Pressable>
            <Pressable style={styles.sheetRow} onPress={() => runPick('camera')}>
              <Icon name="camera" size={22} color={colors.green} />
              <Text style={styles.sheetLabel}>Take photo</Text>
            </Pressable>
            <Pressable style={styles.sheetRow} onPress={() => runPick('pdf')}>
              <Icon name="file" size={22} color={colors.green} />
              <Text style={styles.sheetLabel}>PDF document</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.canvas },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  stubBanner: {
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  stubText: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  listContent: { padding: 16, paddingBottom: 8, flexGrow: 1 },
  empty: {
    color: colors.muted,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 'auto',
    marginBottom: 'auto',
    paddingHorizontal: 24,
    lineHeight: 20,
  },
  bubbleRow: { flexDirection: 'row', marginBottom: 10 },
  rowMine: { justifyContent: 'flex-end' },
  rowTheirs: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '82%', borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleMine: { backgroundColor: colors.green, borderBottomRightRadius: 4 },
  bubbleTheirs: { backgroundColor: colors.white, borderBottomLeftRadius: 4 },
  senderLabel: { color: colors.muted, fontSize: 11, fontWeight: '700', marginBottom: 3 },
  bubbleText: { color: colors.charcoal, fontSize: 15, lineHeight: 20 },
  bubbleTextMine: { color: colors.white },
  bubbleMeta: { color: colors.muted, fontSize: 11, marginTop: 4, alignSelf: 'flex-end' },
  bubbleMetaMine: { color: 'rgba(255,255,255,0.8)' },
  error: { color: colors.orange, fontSize: 13, paddingHorizontal: 16, paddingBottom: 6 },
  hint: { color: colors.muted, fontSize: 12, paddingHorizontal: 16, paddingBottom: 6 },
  starters: { paddingHorizontal: 12, paddingBottom: 10, gap: 8, alignItems: 'flex-start' },
  starter: {
    maxWidth: '100%',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  starterText: { color: colors.charcoal, fontSize: 13, fontWeight: '500' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.white,
  },
  closedFooter: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
  },
  closedFooterText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  attachBtn: {
    width: 40,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingTop: 8,
    paddingBottom: 28,
  },
  sheetTitle: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 14,
    paddingHorizontal: 20,
  },
  sheetLabel: { color: colors.charcoal, fontSize: 16, fontWeight: '500' },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 44,
    backgroundColor: colors.canvas,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.charcoal,
  },
  inputFocused: {
    borderColor: colors.green,
    borderWidth: 2,
  },
  inputDisabled: { opacity: 0.5 },
  // WhatsApp-style round send / mic button
  sendBtn: {
    backgroundColor: colors.green,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnOff: { opacity: 0.4 },
  recIconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recMeter: {
    flex: 1,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    backgroundColor: colors.canvas,
    borderRadius: radius.md,
  },
  recDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.orange },
  recTime: { color: colors.charcoal, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  recLabel: { color: colors.muted, fontSize: 13 },
});
