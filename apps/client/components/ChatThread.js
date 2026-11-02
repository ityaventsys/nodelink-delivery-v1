import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  FlatList,
  Pressable,
  Modal,
} from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '@nodelink/shared';
import Icon from './Icon';
import KeyboardAvoider from './KeyboardAvoider';
import DotLoader from './DotLoader';
import ChatBackground from './ChatBackground';
import VoiceBubble from './VoiceBubble';
import FileBubble from './FileBubble';
import { MAX_BODY, MAX_VOICE_MS } from '../lib/chat';
import { useVoiceRecorder, MicPermissionError } from '../lib/voiceNote';
import { pickImage, pickPdf, AttachmentError } from '../lib/attachment';
import { useToast } from '../lib/toast';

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

const Bubble = memo(function Bubble({ msg, incomingLabel, onLongPress }) {
  const mine = msg.sender_role === 'customer';
  const isVoice = msg.kind === 'voice';
  const isFile = msg.kind === 'file';
  const isNodeAgent = msg.sender_role === 'agent' || /agent/i.test(incomingLabel);
  const longPress = onLongPress && !mine && !msg.pending ? () => onLongPress(msg) : undefined;

  return (
    <View style={[styles.bubbleWrapper, mine ? styles.bubbleMineAlign : styles.bubbleTheirsAlign]}>
      <Pressable
        style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}
        onLongPress={longPress}
        disabled={!longPress}
      >
        {!mine ? (
          <View style={styles.senderBadgeRow}>
            <View style={[styles.senderPill, isNodeAgent ? styles.senderPillAgent : styles.senderPillCourier]}>
              <Ionicons
                name={isNodeAgent ? 'business' : 'bicycle'}
                size={10}
                color={isNodeAgent ? '#16A34A' : '#2563EB'}
              />
              <Text style={[styles.senderPillText, isNodeAgent ? styles.senderPillTextAgent : styles.senderPillTextCourier]}>
                {incomingLabel || (isNodeAgent ? 'Node Agent' : 'Courier')}
              </Text>
            </View>
          </View>
        ) : null}

        {isVoice ? (
          <VoiceBubble msg={msg} mine={mine} />
        ) : isFile ? (
          <FileBubble msg={msg} mine={mine} />
        ) : (
          <Text style={[styles.bubbleText, mine ? styles.bubbleTextMine : styles.bubbleTextTheirs]}>
            {msg.body}
          </Text>
        )}

        <View style={styles.bubbleFooter}>
          <Text style={[styles.bubbleTime, mine ? styles.bubbleTimeMine : styles.bubbleTimeTheirs]}>
            {formatTime(msg.created_at)}
          </Text>
          {mine ? (
            <Ionicons
              name={msg.read_at ? 'checkmark-done' : msg.pending ? 'time-outline' : 'checkmark'}
              size={13}
              color={msg.read_at ? '#53BDEB' : 'rgba(255, 255, 255, 0.7)'}
              style={{ marginLeft: 3 }}
            />
          ) : null}
        </View>
      </Pressable>
    </View>
  );
});

const MessageList = memo(function MessageList({ listRef, messages, incomingLabel, emptyText, onLongPressMessage }) {
  return (
    <FlatList
      ref={listRef}
      data={messages}
      keyExtractor={(m) => String(m.id)}
      contentContainerStyle={styles.listContent}
      keyboardShouldPersistTaps="handled"
      renderItem={({ item }) => (
        <Bubble msg={item} incomingLabel={incomingLabel} onLongPress={onLongPressMessage} />
      )}
      onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
      onLayout={() => listRef.current?.scrollToEnd({ animated: false })}
      showsVerticalScrollIndicator={false}
      ListEmptyComponent={
        emptyText ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="chatbubbles-outline" size={32} color={colors.green} />
            </View>
            <Text style={styles.emptyTitle}>Direct Conversation</Text>
            <Text style={styles.emptyText}>{emptyText}</Text>
          </View>
        ) : null
      }
    />
  );
});

export default function ChatThread({
  title,
  peerTitle,
  peerSubtitle,
  peerRole,
  onCall,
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
  reportLabel,
  onReport,
  onReportMessage,
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [input, setInput] = useState('');
  const [attachOpen, setAttachOpen] = useState(false);
  // Header "more" menu ({ msg: null }) or a long-pressed incoming message.
  const [menuFor, setMenuFor] = useState(null);
  const listRef = useRef(null);
  const { showToast } = useToast();

  const isAgent = peerRole === 'AGENT' || /agent/i.test(incomingLabel) || /agent/i.test(title);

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

  const notice = stub ? stubNote : closed ? closedNote : null;
  const noticeShown = Boolean(notice) && (stub || closed);

  const showStarters =
    !loading && !stub && !closed && !error && messages.length === 0 && starters.length > 0 && !recording;

  async function send(raw) {
    const body = String(raw ?? '').trim();
    if (!body || sending || composerDisabled) return;
    setInput('');
    const { ok } = (await onSend?.(body)) ?? {};
    if (!ok) setInput(body);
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
      if (!file) return;
      const { ok } = (await onSendFile?.(file)) ?? {};
      if (!ok && !error) showToast('Attachment not sent. Try again.', { tone: 'error' });
    } catch (e) {
      const message = e instanceof AttachmentError ? e.message : 'Could not attach that file.';
      showToast(message, { tone: 'error' });
    }
  }

  const openMessageMenu = useCallback((msg) => setMenuFor({ msg }), []);

  function pickReport() {
    const msg = menuFor?.msg;
    setMenuFor(null);
    if (msg) onReportMessage?.(msg);
    else onReport?.();
  }

  useEffect(() => {
    if (recStatus === 'recording' && recElapsedMs >= MAX_VOICE_MS && !autoStoppedRef.current) {
      autoStoppedRef.current = true;
      finishRecording();
    }
  }, [recStatus, recElapsedMs]);

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Modern Rider-grade Header */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 4 }]}>
        <Pressable
          style={styles.backBtn}
          onPress={() => router.back()}
          hitSlop={8}
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={20} color={colors.charcoal} />
        </Pressable>

        <View style={styles.headerTitleWrap}>
          <View style={styles.headerNameRow}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {peerTitle || title || incomingLabel}
            </Text>
            <View style={[styles.roleBadge, !isAgent && styles.roleBadgeCourier]}>
              <Text style={[styles.roleBadgeText, !isAgent && styles.roleBadgeTextCourier]}>
                {peerRole || (isAgent ? 'AGENT' : 'COURIER')}
              </Text>
            </View>
          </View>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {peerSubtitle || (closed ? 'Conversation closed' : 'NodeLink Direct · Active')}
          </Text>
        </View>

        {onCall ? (
          <Pressable style={styles.callHeaderBtn} onPress={onCall} hitSlop={6}>
            <Ionicons name="call" size={13} color="#FFFFFF" />
            <Text style={styles.callHeaderText}>Call</Text>
          </Pressable>
        ) : null}

        {onReport ? (
          <Pressable
            style={styles.moreBtn}
            onPress={() => setMenuFor({ msg: null })}
            hitSlop={6}
            accessibilityLabel="More options"
          >
            <Ionicons name="ellipsis-vertical" size={18} color={colors.charcoal} />
          </Pressable>
        ) : null}
      </View>

      <KeyboardAvoider style={styles.wrap}>
        <ChatBackground />

        {noticeShown ? (
          <View style={styles.stubBanner}>
            <Ionicons name="lock-closed-outline" size={14} color="#64748B" />
            <Text style={styles.stubText}>{notice}</Text>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.centre}>
            <DotLoader color={colors.green} size={8} />
          </View>
        ) : (
          <MessageList
            listRef={listRef}
            messages={messages}
            incomingLabel={incomingLabel}
            emptyText={emptyText}
            onLongPressMessage={onReportMessage ? openMessageMenu : undefined}
          />
        )}

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {sendingVoice ? <Text style={styles.hint}>Sending voice note…</Text> : null}
        {sendingFile ? <Text style={styles.hint}>Sending attachment…</Text> : null}

        {/* Quick Replies Horizontal Carousel */}
        {showStarters ? (
          <View style={styles.quickRepliesContainer}>
            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              data={starters.slice(0, 4)}
              keyExtractor={(item, index) => `starter-${index}`}
              contentContainerStyle={styles.quickRepliesList}
              renderItem={({ item }) => (
                <Pressable
                  style={styles.quickReplyChip}
                  onPress={() => send(item)}
                >
                  <Text style={styles.quickReplyText}>{item}</Text>
                </Pressable>
              )}
            />
          </View>
        ) : null}

        {/* Input Bar or Active Recording Bar */}
        {closed ? (
          <View style={[styles.closedFooter, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <Ionicons name="lock-closed" size={14} color="#64748B" />
            <Text style={styles.closedFooterText}>This conversation is view-only.</Text>
          </View>
        ) : recording ? (
          <View style={[styles.recordingBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
            <Pressable style={styles.recTrashBtn} onPress={recCancel} hitSlop={8}>
              <Ionicons name="trash-outline" size={20} color="#EF4444" />
            </Pressable>
            <View style={styles.recMeter}>
              <View style={styles.recDot} />
              <Text style={styles.recTime}>{formatElapsed(recElapsedMs)}</Text>
              <Text style={styles.recLabel}>Recording voice note…</Text>
            </View>
            <Pressable style={styles.recSendBtn} onPress={finishRecording} hitSlop={8}>
              <Ionicons name="arrow-up" size={18} color="#FFFFFF" />
            </Pressable>
          </View>
        ) : (
          <View style={[styles.inputBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
            {canAttach ? (
              <Pressable
                style={styles.attachBtn}
                onPress={() => setAttachOpen(true)}
                hitSlop={6}
              >
                <Ionicons name="attach" size={22} color="#64748B" />
              </Pressable>
            ) : null}

            <TextInput
              style={styles.input}
              placeholder="Type a message…"
              placeholderTextColor="#94A3B8"
              value={input}
              onChangeText={setInput}
              multiline
              maxLength={MAX_BODY}
              editable={!composerDisabled}
            />

            {canSend ? (
              <Pressable style={styles.sendBtn} onPress={() => send(input)} hitSlop={6}>
                <Ionicons name="send" size={16} color="#FFFFFF" />
              </Pressable>
            ) : canRecord ? (
              <Pressable style={styles.micBtn} onPress={startRecording} hitSlop={6}>
                <Ionicons name="mic" size={18} color="#FFFFFF" />
              </Pressable>
            ) : null}
          </View>
        )}

        <Modal visible={attachOpen} transparent animationType="fade" onRequestClose={() => setAttachOpen(false)}>
          <Pressable style={styles.sheetBackdrop} onPress={() => setAttachOpen(false)}>
            <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
              <Text style={styles.sheetTitle}>ATTACH FILE</Text>
              <Pressable style={styles.sheetRow} onPress={() => runPick('library')}>
                <Icon name="image" size={20} color={colors.green} />
                <Text style={styles.sheetLabel}>Photo library</Text>
              </Pressable>
              <Pressable style={styles.sheetRow} onPress={() => runPick('camera')}>
                <Icon name="camera" size={20} color={colors.green} />
                <Text style={styles.sheetLabel}>Take photo</Text>
              </Pressable>
              <Pressable style={styles.sheetRow} onPress={() => runPick('pdf')}>
                <Icon name="file" size={20} color={colors.green} />
                <Text style={styles.sheetLabel}>PDF document</Text>
              </Pressable>
            </View>
          </Pressable>
        </Modal>

        <Modal visible={Boolean(menuFor)} transparent animationType="fade" onRequestClose={() => setMenuFor(null)}>
          <Pressable style={styles.sheetBackdrop} onPress={() => setMenuFor(null)}>
            <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
              <Pressable style={styles.sheetRow} onPress={pickReport}>
                <Ionicons name="flag-outline" size={20} color={colors.orange} />
                <Text style={styles.sheetLabel}>{menuFor?.msg ? 'Report message' : reportLabel || 'Report'}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Modal>
      </KeyboardAvoider>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  wrap: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(0,0,0,0.08)',
    gap: 10,
    zIndex: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    fontSize: 15,
    color: colors.charcoal,
    fontWeight: '700',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  roleBadge: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#86EFAC',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  roleBadgeText: {
    color: '#16A34A',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  roleBadgeCourier: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
  },
  roleBadgeTextCourier: {
    color: '#2563EB',
  },
  headerSubtitle: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 1,
    fontWeight: '500',
  },
  callHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#10B981',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 18,
  },
  moreBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callHeaderText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  centre: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stubBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  stubText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '500',
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexGrow: 1,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    marginTop: 60,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(11, 91, 79, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.charcoal,
    marginBottom: 4,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  bubbleWrapper: {
    marginVertical: 3,
    flexDirection: 'row',
  },
  bubbleMineAlign: {
    justifyContent: 'flex-end',
  },
  bubbleTheirsAlign: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '84%',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingTop: 7,
    paddingBottom: 5,
    shadowColor: '#000000',
    shadowOpacity: 0.05,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  bubbleMine: {
    backgroundColor: '#0B5B4F',
    borderTopRightRadius: 2,
  },
  bubbleTheirs: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E2E8F0',
  },
  senderBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  senderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3.5,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
    borderWidth: 1,
  },
  senderPillAgent: {
    backgroundColor: '#F0FDF4',
    borderColor: '#86EFAC',
  },
  senderPillCourier: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
  },
  senderPillText: {
    fontSize: 9.5,
    fontWeight: '700',
  },
  senderPillTextAgent: {
    color: '#16A34A',
  },
  senderPillTextCourier: {
    color: '#2563EB',
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 19.5,
  },
  bubbleTextMine: {
    color: '#FFFFFF',
  },
  bubbleTextTheirs: {
    color: '#111B21',
  },
  bubbleFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 2,
  },
  bubbleTime: {
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  bubbleTimeMine: {
    color: 'rgba(255, 255, 255, 0.72)',
  },
  bubbleTimeTheirs: {
    color: '#667781',
  },
  error: {
    color: colors.orange,
    fontSize: 12,
    paddingHorizontal: 14,
    paddingBottom: 4,
  },
  hint: {
    color: colors.muted,
    fontSize: 11,
    paddingHorizontal: 14,
    paddingBottom: 4,
  },
  quickRepliesContainer: {
    backgroundColor: 'rgba(248, 250, 252, 0.94)',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(226, 232, 240, 0.8)',
  },
  quickRepliesList: {
    paddingHorizontal: 12,
    gap: 6,
  },
  quickReplyChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  quickReplyText: {
    color: colors.charcoal,
    fontSize: 11.5,
    fontWeight: '500',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: '#F0F2F5',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.08)',
  },
  attachBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E2E8F0',
  },
  input: {
    flex: 1,
    minHeight: 36,
    maxHeight: 90,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 7,
    fontSize: 14,
    color: '#111B21',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E2E8F0',
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#0B5B4F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#0B5B4F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: '#F0F2F5',
  },
  recTrashBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEE2E2',
  },
  recMeter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  recDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#EF4444',
  },
  recTime: {
    color: colors.charcoal,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  recLabel: {
    color: colors.muted,
    fontSize: 12,
  },
  recSendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#0B5B4F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closedFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 12,
    backgroundColor: '#F1F5F9',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E2E8F0',
  },
  closedFooterText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '600',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 12,
    paddingBottom: 24,
  },
  sheetTitle: {
    color: colors.muted,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    paddingHorizontal: 18,
  },
  sheetLabel: {
    color: colors.charcoal,
    fontSize: 14.5,
    fontWeight: '600',
  },
});
