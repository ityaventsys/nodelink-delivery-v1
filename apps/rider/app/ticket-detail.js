import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ActivityIndicator,
  Keyboard,
  Image,
  Alert,
  Linking,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as DocumentPicker from 'expo-document-picker';
import { Audio } from 'expo-av';
import { colors, spacing, radius, typography, elevation } from '../lib/theme';
import { StatusPill } from '../components/StatusPill';
import { ChatDoodleBackground } from '../components/ChatDoodleBackground';
import { session } from '../lib/session';
import {
  fetchTicketMessages,
  sendTicketMessage,
  sendTicketAttachment,
  sendTicketVoiceNote,
  getStorageSignedUrl,
  subscribeToTicketMessages,
} from '../lib/tickets';
import { supabase } from '../lib/supabaseClient';
import { setActiveTicketId } from '../lib/globalMessageWatcher';
import { ensureMicrophonePermission } from '../lib/permissions';

function formatDuration(ms) {
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Subcomponent: Voice Note Player
function VoiceBubblePlayer({ payload, isRider }) {
  const [sound, setSound] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [positionMs, setPositionMs] = useState(0);
  const [signedUrl, setSignedUrl] = useState(null);

  useEffect(() => {
    return () => {
      if (sound) {
        sound.unloadAsync().catch(() => {});
      }
    };
  }, [sound]);

  const fetchUrl = async () => {
    if (signedUrl) return signedUrl;
    if (payload.signedUrl) {
      setSignedUrl(payload.signedUrl);
      return payload.signedUrl;
    }
    try {
      const bucket = payload.bucket || 'chat-voice';
      const url = await getStorageSignedUrl(bucket, payload.path);
      if (url) {
        setSignedUrl(url);
        return url;
      }
      return null;
    } catch (_) {
      return null;
    }
  };

  const togglePlay = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (isPlaying && sound) {
      await sound.pauseAsync();
      setIsPlaying(false);
      return;
    }

    if (sound) {
      await sound.playAsync();
      setIsPlaying(true);
      return;
    }

    setLoadingAudio(true);
    try {
      const url = await fetchUrl();
      if (!url) {
        Alert.alert('Audio unavailable', 'Unable to retrieve voice note recording.');
        setLoadingAudio(false);
        return;
      }

      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
      });

      const { sound: newSound } = await Audio.Sound.createAsync(
        { uri: url },
        { shouldPlay: true },
        (status) => {
          if (status.isLoaded) {
            setPositionMs(status.positionMillis);
            if (status.didJustFinish) {
              setIsPlaying(false);
              setPositionMs(0);
              newSound.setPositionAsync(0).catch(() => {});
            }
          }
        }
      );

      setSound(newSound);
      setIsPlaying(true);
    } catch (err) {
      console.warn('Playback error:', err.message);
    } finally {
      setLoadingAudio(false);
    }
  };

  const displayTime = isPlaying && positionMs > 0 ? positionMs : payload.durationMs || 0;

  return (
    <View style={styles.voiceNoteWrap}>
      <Pressable
        onPress={togglePlay}
        style={[
          styles.voicePlayBtn,
          isRider ? styles.voicePlayBtnRider : styles.voicePlayBtnAgent,
        ]}
        hitSlop={8}
      >
        {loadingAudio ? (
          <ActivityIndicator size="small" color={isRider ? colors.green : colors.charcoal} />
        ) : (
          <Ionicons
            name={isPlaying ? 'pause' : 'play'}
            size={18}
            color={isRider ? colors.green : colors.charcoal}
          />
        )}
      </Pressable>
      <View style={styles.voiceProgressWrap}>
        <View style={styles.voiceWaveBar}>
          <View
            style={[
              styles.voiceWaveFill,
              {
                width:
                  payload.durationMs > 0
                    ? `${Math.min(100, Math.round((positionMs / payload.durationMs) * 100))}%`
                    : '0%',
              },
            ]}
          />
        </View>
        <Text style={styles.voiceDurationText}>
          {formatDuration(displayTime)} • Voice Note
        </Text>
      </View>
    </View>
  );
}

// Subcomponent: File / Image Attachment Bubble
function FileBubbleAttachment({ payload, isRider }) {
  const [signedUrl, setSignedUrl] = useState(null);
  const [loading, setLoading] = useState(false);

  const isImage = payload.mime?.startsWith('image/');

  const fetchUrl = async () => {
    if (signedUrl) return signedUrl;
    if (payload.signedUrl) {
      setSignedUrl(payload.signedUrl);
      return payload.signedUrl;
    }
    try {
      const bucket = payload.bucket || (isImage ? 'chat-files' : 'rider-documents');
      const url = await getStorageSignedUrl(bucket, payload.path);
      if (url) {
        setSignedUrl(url);
        return url;
      }
      return null;
    } catch (_) {
      return null;
    }
  };

  useEffect(() => {
    if (isImage) {
      fetchUrl();
    }
  }, [isImage]);

  const handleOpen = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setLoading(true);
    const url = await fetchUrl();
    setLoading(false);
    if (url) {
      Linking.openURL(url).catch(() => {
        Alert.alert('Unable to open', 'Cannot open attachment.');
      });
    } else {
      Alert.alert('Attachment unavailable', 'Could not open file link.');
    }
  };

  if (isImage) {
    return (
      <Pressable onPress={handleOpen} style={styles.imageAttachWrap}>
        {signedUrl ? (
          <Image source={{ uri: signedUrl }} style={styles.attachImage} resizeMode="cover" />
        ) : (
          <View style={styles.imageLoadingBox}>
            <ActivityIndicator size="small" color={colors.green} />
          </View>
        )}
        <Text style={styles.attachFileName} numberOfLines={1}>
          {payload.name || 'Photo'}
        </Text>
      </Pressable>
    );
  }

  return (
    <Pressable onPress={handleOpen} style={styles.fileAttachCard}>
      <View style={styles.fileIconWrap}>
        {loading ? (
          <ActivityIndicator size="small" color={colors.charcoal} />
        ) : (
          <Ionicons name="document-text" size={22} color={colors.green} />
        )}
      </View>
      <View style={styles.fileMeta}>
        <Text style={styles.attachFileName} numberOfLines={1}>
          {payload.name || 'Document.pdf'}
        </Text>
        <Text style={styles.attachFileSize}>
          {formatBytes(payload.sizeBytes)} • PDF
        </Text>
      </View>
      <Ionicons name="download-outline" size={18} color="#667781" />
    </Pressable>
  );
}

export default function TicketDetailScreen() {
  const insets = useSafeAreaInsets();
  const { ticketId } = useLocalSearchParams();
  const [ticket, setTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newMessage, setNewMessage] = useState('');
  const [sending, setSending] = useState(false);

  // Recording states
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const recordingRef = useRef(null);
  const timerRef = useRef(null);

  const scrollViewRef = useRef(null);

  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, () => {
      setIsKeyboardVisible(true);
      setTimeout(() => {
        scrollViewRef.current?.scrollToEnd({ animated: true });
      }, 100);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setIsKeyboardVisible(false);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const loadData = useCallback(async () => {
    if (!ticketId) return;
    try {
      // 1. Fetch ticket details
      const { data: ticketData } = await supabase
        .from('support_tickets')
        .select('*')
        .eq('id', ticketId)
        .single();
      setTicket(ticketData);

      // 2. Fetch conversation messages
      const msgs = await fetchTicketMessages(ticketId);
      setMessages(msgs);
    } catch (err) {
      console.warn('Error loading ticket thread:', err.message);
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Real-time subscription to incoming support agent messages
  useEffect(() => {
    if (!ticketId) return;
    setActiveTicketId(ticketId);
    const unsubscribe = subscribeToTicketMessages(ticketId, (newMsg) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === newMsg.id)) return prev;
        return [...prev, newMsg];
      });
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 200);
    });
    return () => {
      setActiveTicketId(null);
      if (unsubscribe) unsubscribe();
    };
  }, [ticketId]);

  const handleSendMessage = async () => {
    if (!newMessage.trim() || sending) return;
    const text = newMessage.trim();
    setNewMessage('');
    setSending(true);

    try {
      const msg = await sendTicketMessage(ticketId, text);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      if (msg) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg];
        });
      }
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 200);
    } catch (err) {
      console.warn('Failed to send ticket message:', err.message);
    } finally {
      setSending(false);
    }
  };

  // 1. File & Document picker
  const handlePickDocument = async () => {
    if (sending || isRecording) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['image/*', 'application/pdf'],
        copyToCacheDirectory: true,
      });

      if (res.canceled || !res.assets || res.assets.length === 0) return;

      const file = res.assets[0];
      setSending(true);

      const msg = await sendTicketAttachment({
        ticketId,
        uri: file.uri,
        name: file.name,
        mimeType: file.mimeType || 'application/octet-stream',
        size: file.size,
      });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (msg) {
        setMessages((prev) => [...prev, msg]);
      }
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 200);
    } catch (err) {
      console.warn('Attachment upload failed:', err.message);
      Alert.alert('Upload failed', err?.message || 'Unable to attach file.');
    } finally {
      setSending(false);
    }
  };

  // 2. Audio Voice Note Recording
  const startRecording = async () => {
    if (sending || isRecording) return;
    try {
      const granted = await ensureMicrophonePermission({
        showDialog: true,
        purpose: 'recording voice notes for support',
      });
      if (!granted) return;

      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });

      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

      const recording = new Audio.Recording();
      await recording.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      await recording.startAsync();

      recordingRef.current = recording;
      setIsRecording(true);
      setRecordingDuration(0);

      const start = Date.now();
      timerRef.current = setInterval(() => {
        setRecordingDuration(Date.now() - start);
      }, 200);
    } catch (err) {
      console.warn('Recording start error:', err.message);
      setIsRecording(false);
    }
  };

  const cancelRecording = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    setIsRecording(false);
    setRecordingDuration(0);

    try {
      if (recordingRef.current) {
        await recordingRef.current.stopAndUnloadAsync();
        recordingRef.current = null;
      }
    } catch (_) {}
  };

  const stopAndSendRecording = async () => {
    if (!recordingRef.current) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;

    const duration = recordingDuration;
    setIsRecording(false);
    setRecordingDuration(0);
    setSending(true);

    try {
      await recordingRef.current.stopAndUnloadAsync();
      const uri = recordingRef.current.getURI();
      recordingRef.current = null;

      if (!uri || duration < 800) {
        setSending(false);
        return; // Too short
      }

      const msg = await sendTicketVoiceNote({
        ticketId,
        uri,
        durationMs: duration,
      });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (msg) {
        setMessages((prev) => [...prev, msg]);
      }
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 200);
    } catch (err) {
      console.warn('Voice upload failed:', err.message);
      Alert.alert('Voice upload failed', err?.message || 'Unable to upload voice note.');
    } finally {
      setSending(false);
    }
  };

  const uniqueMessages = useMemo(() => {
    const seen = new Set();
    return messages.filter((m) => {
      if (!m?.id) return true;
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });
  }, [messages]);

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}
    >
      <SafeAreaView style={styles.safe} edges={['top']}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={12}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={22} color={colors.charcoal} />
          </Pressable>
          <View style={styles.headerTitles}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {ticket?.subject || 'Ticket Thread'}
            </Text>
            <Text style={styles.headerSub}>
              Status: {ticket?.status ? ticket.status.replace(/_/g, ' ') : 'open'}
            </Text>
          </View>
          {ticket?.status ? (
            <StatusPill
              label={ticket.status.replace(/_/g, ' ')}
              variant={ticket.status === 'resolved' ? 'green' : ticket.status === 'open' ? 'orange' : 'blue'}
            />
          ) : null}
        </View>

        {/* Chat Area containing Doodle Background and ScrollView */}
        <View style={styles.chatArea}>
          <ChatDoodleBackground />

          {/* Messages Thread */}
          <ScrollView
            ref={scrollViewRef}
            style={styles.thread}
            contentContainerStyle={styles.threadContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
          >
            {loading ? (
              <ActivityIndicator size="small" color={colors.green} style={{ marginTop: spacing.xl }} />
            ) : uniqueMessages.length === 0 ? (
              <View style={styles.emptyThread}>
                <Text style={styles.emptyThreadText}>No messages in this ticket yet.</Text>
              </View>
            ) : (
              uniqueMessages.map((m, idx) => {
                const isRider = m.sender_type === 'rider';
                const isAgent = m.sender_type === 'agent';
                const timeStr = new Date(m.created_at).toLocaleTimeString('en-NG', {
                  hour: '2-digit',
                  minute: '2-digit',
                });

                // Parse if JSON voice note or file
                let mediaPayload = null;
                if (typeof m.message === 'string' && m.message.trim().startsWith('{')) {
                  try {
                    const parsed = JSON.parse(m.message);
                    if (parsed && (parsed.type === 'voice' || parsed.type === 'file')) {
                      mediaPayload = parsed;
                    }
                  } catch (_) {}
                }

                return (
                  <View
                    key={m.id ? `msg-${m.id}` : `msg-idx-${idx}`}
                    style={[
                      styles.messageWrap,
                      isRider ? styles.messageWrapRider : styles.messageWrapAgent,
                    ]}
                  >
                    <View
                      style={[
                        styles.bubble,
                        isRider ? styles.bubbleRider : styles.bubbleAgent,
                      ]}
                    >
                      {!isRider ? (
                        <Text style={styles.senderLabel}>
                          {isAgent ? 'Node Agent / Support' : 'System Notice'}
                        </Text>
                      ) : null}

                      {mediaPayload?.type === 'voice' ? (
                        <VoiceBubblePlayer payload={mediaPayload} isRider={isRider} />
                      ) : mediaPayload?.type === 'file' ? (
                        <FileBubbleAttachment payload={mediaPayload} isRider={isRider} />
                      ) : (
                        <Text
                          style={[
                            styles.messageText,
                            isRider ? styles.messageTextRider : styles.messageTextAgent,
                          ]}
                        >
                          {m.message}
                        </Text>
                      )}

                      <View style={styles.metaRow}>
                        <Text
                          style={[
                            styles.messageTime,
                            isRider ? styles.messageTimeRider : styles.messageTimeAgent,
                          ]}
                        >
                          {timeStr}
                        </Text>
                        {isRider ? (
                          <Ionicons name="checkmark-done" size={14} color="#53BDEB" />
                        ) : null}
                      </View>
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>
        </View>

        {/* Input Bar or Active Recording Bar */}
        {isRecording ? (
          <View style={[styles.recordingBar, { paddingBottom: isKeyboardVisible ? 8 : Math.max(insets.bottom, spacing.sm) }]}>
            <Pressable
              style={styles.recordingCancelBtn}
              onPress={cancelRecording}
              accessibilityLabel="Discard recording"
            >
              <Ionicons name="trash-outline" size={22} color={colors.danger} />
            </Pressable>
            <View style={styles.recordingTimerWrap}>
              <View style={styles.recordingPulseDot} />
              <Text style={styles.recordingTimerText}>
                {formatDuration(recordingDuration)}
              </Text>
            </View>
            <Pressable
              style={styles.recordingSendBtn}
              onPress={stopAndSendRecording}
              accessibilityLabel="Send voice note"
            >
              <Ionicons name="arrow-up" size={20} color={colors.white} />
            </Pressable>
          </View>
        ) : (
          <View style={[styles.inputBar, { paddingBottom: isKeyboardVisible ? 8 : Math.max(insets.bottom, 10) }]}>
            <Pressable
              style={styles.actionBtn}
              accessibilityLabel="Attach photo or document"
              onPress={handlePickDocument}
              disabled={sending}
            >
              <Ionicons name="attach" size={22} color="#54656F" />
            </Pressable>
            <TextInput
              style={styles.input}
              placeholder="Type a message..."
              placeholderTextColor="#8696A0"
              value={newMessage}
              onChangeText={setNewMessage}
              multiline
              maxLength={500}
              onFocus={() => {
                setTimeout(() => {
                  scrollViewRef.current?.scrollToEnd({ animated: true });
                }, 120);
              }}
            />
            {newMessage.trim() ? (
              <Pressable
                onPress={handleSendMessage}
                disabled={sending}
                style={styles.sendBtn}
                accessibilityRole="button"
                accessibilityLabel="Send message"
              >
                {sending ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <Ionicons name="send" size={18} color={colors.white} />
                )}
              </Pressable>
            ) : (
              <Pressable
                style={styles.micBtn}
                accessibilityLabel="Record voice note"
                onPress={startRecording}
                disabled={sending}
              >
                {sending ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <Ionicons name="mic" size={20} color={colors.white} />
                )}
              </Pressable>
            )}
          </View>
        )}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.white,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    zIndex: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  headerTitles: { flex: 1, marginRight: spacing.sm },
  headerTitle: { ...typography.titleSm, color: colors.charcoal },
  headerSub: { ...typography.caption, color: colors.muted, fontSize: 11, textTransform: 'capitalize' },
  chatArea: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  thread: { flex: 1, backgroundColor: 'transparent' },
  threadContent: { padding: spacing.md, paddingBottom: spacing.lg },
  emptyThread: { alignItems: 'center', marginTop: spacing.xl * 2 },
  emptyThreadText: { ...typography.caption, color: '#8696A0' },
  messageWrap: { marginBottom: 6, maxWidth: '84%' },
  messageWrapRider: { alignSelf: 'flex-end' },
  messageWrapAgent: { alignSelf: 'flex-start' },
  bubble: {
    paddingHorizontal: 11,
    paddingTop: 7,
    paddingBottom: 5,
    borderRadius: 10,
    ...elevation.xs,
  },
  bubbleRider: {
    backgroundColor: '#E7FFDB',
    borderTopRightRadius: 2,
  },
  bubbleAgent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 2,
  },
  senderLabel: {
    ...typography.micro,
    color: '#075E54',
    fontWeight: '700',
    fontSize: 11,
    marginBottom: 2,
  },
  messageText: { ...typography.body, fontSize: 14.5, lineHeight: 20 },
  messageTextRider: { color: '#111B21' },
  messageTextAgent: { color: '#111B21' },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 3,
    marginTop: 2,
  },
  messageTime: {
    fontSize: 10,
    color: '#667781',
  },
  messageTimeRider: { color: '#667781' },
  messageTimeAgent: { color: '#667781' },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#F0F2F5',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.08)',
  },
  actionBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 100,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 14.5,
    color: '#111B21',
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#00A884',
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  micBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#00A884',
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  recordingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: '#FFFFFF',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  recordingCancelBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingTimerWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  recordingPulseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.danger,
  },
  recordingTimerText: {
    ...typography.body,
    fontWeight: '700',
    color: colors.charcoal,
  },
  recordingSendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  voiceNoteWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
    minWidth: 180,
  },
  voicePlayBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voicePlayBtnRider: {
    backgroundColor: 'rgba(0, 168, 132, 0.15)',
  },
  voicePlayBtnAgent: {
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
  },
  voiceProgressWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  voiceWaveBar: {
    height: 4,
    backgroundColor: 'rgba(0,0,0,0.12)',
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: 4,
  },
  voiceWaveFill: {
    height: '100%',
    backgroundColor: colors.green,
    borderRadius: 2,
  },
  voiceDurationText: {
    fontSize: 11,
    color: '#667781',
    fontWeight: '600',
  },
  imageAttachWrap: {
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 4,
    maxWidth: 220,
  },
  attachImage: {
    width: 220,
    height: 150,
    borderRadius: 8,
  },
  imageLoadingBox: {
    width: 220,
    height: 150,
    backgroundColor: '#F0F2F5',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  fileAttachCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingHorizontal: 4,
    minWidth: 180,
  },
  fileIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0, 168, 132, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileMeta: {
    flex: 1,
  },
  attachFileName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.charcoal,
  },
  attachFileSize: {
    fontSize: 11,
    color: '#667781',
    marginTop: 2,
  },
});
