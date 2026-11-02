import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  Keyboard,
  Image,
  Linking,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as DocumentPicker from 'expo-document-picker';
import { colors, spacing, radius, typography, elevation } from '../lib/theme';
import { session } from '../lib/session';
import { supabase } from '../lib/supabaseClient';
import { ChatDoodleBackground } from '../components/ChatDoodleBackground';
import { ReportCustomerSheet } from '../components/ReportCustomerSheet';
import {
  getOrderChatThread,
  fetchChatMessages,
  sendChatMessage,
  sendChatVoiceNote,
  sendChatAttachment,
  markChatRead,
  subscribeToOrderChat,
} from '../lib/orderChat';
import { getStorageSignedUrl } from '../lib/tickets';
import { activeCallManager } from '../lib/activeCallManager';
import { setActiveChatThreadId } from '../lib/globalMessageWatcher';
import { ensureMicrophonePermission } from '../lib/permissions';
import {
  VOICE_NOTE_PRESET,
  disposePlayer,
  setRiderAudioMode,
  startPlayer,
  startRecorder,
  stopRecorder,
} from '../lib/audio';

const QUICK_REPLIES = [
  "I'm on my way with your package! 🛵",
  "I've arrived at the pickup node 📦",
  "I'm outside your delivery address 📍",
  "Traffic delay, will be there shortly ⏳",
  "Please come out for handoff 🔔",
];

function formatDuration(ms) {
  const total = Math.round((ms || 0) / 1000);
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

function dedupeMessages(list) {
  const seen = new Set();
  const result = [];
  for (const item of list) {
    if (!item) continue;
    const key = item.id || ('temp-' + item.created_at);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result;
}

// Subcomponent: Voice Note Player
function VoiceBubblePlayer({ payload, isRider }) {
  const [sound, setSound] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [positionMs, setPositionMs] = useState(0);
  const [signedUrl, setSignedUrl] = useState(payload?.signedUrl || null);

  useEffect(() => {
    return () => {
      disposePlayer(sound);
    };
  }, [sound]);

  const fetchUrl = async () => {
    if (signedUrl) return signedUrl;
    if (payload?.signedUrl) {
      setSignedUrl(payload.signedUrl);
      return payload.signedUrl;
    }
    try {
      const bucket = payload?.bucket || 'chat-voice';
      const url = await getStorageSignedUrl(bucket, payload?.path);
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
      sound.pause();
      setIsPlaying(false);
      return;
    }

    if (sound) {
      sound.play();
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

      await setRiderAudioMode();

      const newSound = startPlayer(
        { uri: url },
        {
          onStatus: (status) => {
            if (!status.isLoaded) return;
            setPositionMs(Math.round((status.currentTime || 0) * 1000));
            setIsPlaying(status.playing);
            if (status.didJustFinish) {
              setIsPlaying(false);
              setPositionMs(0);
              // Rewind so the next tap replays the note from the start.
              newSound.seekTo(0).catch(() => {});
            }
          },
        }
      );

      setSound(newSound);
      setIsPlaying(true);
    } catch (err) {
      console.warn('Voice play error:', err.message);
      Alert.alert('Playback error', 'Could not play voice note.');
    } finally {
      setLoadingAudio(false);
    }
  };

  const dur = payload?.duration_ms || payload?.audio_duration_ms || 0;
  const currentPos = isPlaying ? positionMs : dur;

  return (
    <View style={styles.voicePlayerWrap}>
      <Pressable
        style={[
          styles.voicePlayBtn,
          isRider ? styles.voicePlayBtnRider : styles.voicePlayBtnCustomer,
        ]}
        onPress={togglePlay}
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? 'Pause voice message' : 'Play voice message'}
      >
        {loadingAudio ? (
          <ActivityIndicator size="small" color={isRider ? colors.green : colors.white} />
        ) : (
          <Ionicons
            name={isPlaying ? 'pause' : 'play'}
            size={18}
            color={isRider ? '#0B5B4F' : colors.white}
            style={{ marginLeft: isPlaying ? 0 : 2 }}
          />
        )}
      </Pressable>

      <View style={styles.voiceProgressWrap}>
        <View style={styles.waveformContainer}>
          {[4, 9, 14, 8, 16, 11, 6, 15, 12, 7, 13, 9, 17, 10, 5, 12, 8, 14, 11, 6].map(
            (h, idx) => (
              <View
                key={idx}
                style={[
                  styles.waveformBar,
                  {
                    height: h,
                    backgroundColor: isRider
                      ? 'rgba(255, 255, 255, 0.7)'
                      : 'rgba(15, 23, 42, 0.35)',
                  },
                ]}
              />
            )
          )}
        </View>
        <View style={styles.voiceTimeRow}>
          <Text
            style={[
              styles.voiceTimeText,
              isRider ? styles.voiceTimeTextRider : styles.voiceTimeTextCustomer,
            ]}
          >
            {formatDuration(currentPos)}
          </Text>
          <Ionicons
            name="mic"
            size={12}
            color={isRider ? 'rgba(255, 255, 255, 0.7)' : colors.muted}
          />
        </View>
      </View>
    </View>
  );
}

// Subcomponent: File / Image Attachment Bubble
function FileBubbleAttachment({ payload, isRider }) {
  const [signedUrl, setSignedUrl] = useState(payload?.signedUrl || null);
  const [loading, setLoading] = useState(false);

  const mime = payload?.mime || payload?.file_mime || '';
  const isImage = mime.startsWith('image/');
  const path = payload?.path || payload?.file_path;

  const fetchUrl = async () => {
    if (signedUrl) return signedUrl;
    if (payload?.signedUrl) {
      setSignedUrl(payload.signedUrl);
      return payload.signedUrl;
    }
    try {
      const bucket = payload?.bucket || 'chat-files';
      const url = await getStorageSignedUrl(bucket, path);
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

  const name = payload?.name || payload?.file_name || (isImage ? 'Photo' : 'Document');
  const size = payload?.size || payload?.file_size_bytes;

  if (isImage) {
    return (
      <Pressable onPress={handleOpen} style={styles.imageAttachWrap}>
        {signedUrl ? (
          <Image source={{ uri: signedUrl }} style={styles.attachImage} resizeMode="cover" />
        ) : (
          <View style={styles.imageLoadingBox}>
            <ActivityIndicator size="small" color={isRider ? colors.white : colors.green} />
          </View>
        )}
        <Text
          style={[
            styles.attachImageName,
            isRider ? styles.attachTextRider : styles.attachTextCustomer,
          ]}
          numberOfLines={1}
        >
          {name}
        </Text>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={handleOpen}
      style={[
        styles.fileAttachCard,
        isRider ? styles.fileAttachCardRider : styles.fileAttachCardCustomer,
      ]}
    >
      <View
        style={[
          styles.fileIconWrap,
          isRider ? styles.fileIconWrapRider : styles.fileIconWrapCustomer,
        ]}
      >
        {loading ? (
          <ActivityIndicator size="small" color={isRider ? colors.white : colors.charcoal} />
        ) : (
          <Ionicons
            name="document-text"
            size={22}
            color={isRider ? colors.white : colors.green}
          />
        )}
      </View>
      <View style={styles.fileMetaWrap}>
        <Text
          style={[
            styles.fileNameText,
            isRider ? styles.attachTextRider : styles.attachTextCustomer,
          ]}
          numberOfLines={1}
        >
          {name}
        </Text>
        <Text
          style={[
            styles.fileSubText,
            isRider ? styles.fileSubTextRider : styles.fileSubTextCustomer,
          ]}
        >
          {formatBytes(size) || 'Attachment'} · Tap to view
        </Text>
      </View>
    </Pressable>
  );
}

export default function OrderChatScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();
  const orderId = params?.orderId || params?.order_id;
  const initialThreadId = params?.threadId || params?.thread_id;
  const customerName = params?.customerName || params?.customer_name || 'Customer';
  const orderRef = params?.orderRef || params?.order_ref || (orderId ? '#' + orderId.slice(0, 8).toUpperCase() : '');

  const [riderSession, setRiderSession] = useState(null);
  const [thread, setThread] = useState(initialThreadId ? { id: initialThreadId } : null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [isClosed, setIsClosed] = useState(false);
  const [isExpired, setIsExpired] = useState(false);
  // null = closed; { messageId } — messageId null reports the customer as a whole.
  const [report, setReport] = useState(null);

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const recordingRef = useRef(null);
  const timerRef = useRef(null);

  const flatListRef = useRef(null);

  // 1. Initial Load: Get thread & messages
  useEffect(() => {
    let isMounted = true;

    async function init() {
      try {
        setLoading(true);
        const sess = await session.get();
        if (isMounted) setRiderSession(sess);

        let activeThread = thread;
        if (!activeThread?.id && orderId) {
          activeThread = await getOrderChatThread({
            orderId,
            riderId: sess?.riderId,
          });
          if (isMounted) setThread(activeThread);
        }

        if (activeThread?.isExpired) {
          if (isMounted) {
            setIsExpired(true);
            setIsClosed(true);
          }
          return;
        }

        if (activeThread?.is_closed || activeThread?.closed) {
          if (isMounted) setIsClosed(true);
        }

        // Also check if order status is terminal
        if (orderId) {
          supabase
            .from('orders')
            .select('status')
            .eq('id', orderId)
            .maybeSingle()
            .then(({ data: ord }) => {
              if (isMounted && ord?.status && ['delivered', 'failed', 'cancelled', 'returned'].includes(ord.status)) {
                setIsClosed(true);
              }
            })
            .catch(() => {});
        }

        if (activeThread?.id) {
          const fetched = await fetchChatMessages(activeThread.id);
          if (isMounted) {
            setMessages(dedupeMessages(fetched || []));
            markChatRead(activeThread.id);
          }
        }
      } catch (err) {
        console.warn('[OrderChat] Init error:', err.message);
        if (err.message?.includes('this conversation is no longer available')) {
          if (isMounted) {
            setIsExpired(true);
            setIsClosed(true);
          }
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    init();

    return () => {
      isMounted = false;
    };
  }, [orderId]);

  // 2. Realtime Subscription + 3s Background Polling fallback
  useEffect(() => {
    if (!thread?.id || isExpired) return;

    setActiveChatThreadId(thread.id);

    const sub = subscribeToOrderChat({
      threadId: thread.id,
      onNewMessage: (newMsg) => {
        setMessages((prev) => {
          const withoutDuplicate = prev.filter(
            (m) => m.id !== newMsg.id && !(m.pending && m.body === newMsg.body)
          );
          return dedupeMessages([...withoutDuplicate, newMsg]);
        });
        if (newMsg.sender_role === 'customer') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          markChatRead(thread.id);
        }
      },
      onMessageUpdate: (upMsg) => {
        setMessages((prev) =>
          dedupeMessages(prev.map((m) => (m.id === upMsg.id ? { ...m, ...upMsg } : m)))
        );
      },
    });

    const pollTimer = setInterval(async () => {
      try {
        const fresh = await fetchChatMessages(thread.id);
        if (fresh && fresh.length > 0) {
          setMessages((prev) => {
            const hasPending = prev.some((m) => m.pending);
            if (hasPending) {
              const pendingOnes = prev.filter((m) => m.pending);
              return dedupeMessages([...fresh, ...pendingOnes]);
            }
            if (fresh.length !== prev.length || fresh[fresh.length - 1]?.id !== prev[prev.length - 1]?.id) {
              return dedupeMessages(fresh);
            }
            return prev;
          });
        }
      } catch (_) {}
    }, 3000);

    return () => {
      setActiveChatThreadId(null);
      sub.unsubscribe();
      clearInterval(pollTimer);
    };
  }, [thread?.id, isExpired]);

  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  // Auto scroll to bottom when messages update or keyboard opens
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, () => {
      setIsKeyboardVisible(true);
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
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

  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  }, [messages.length]);

  // Handle Send Text Message
  const handleSend = async (textToSend) => {
    const content = (textToSend || inputText).trim();
    if (!content || sending || !thread?.id || isClosed) return;

    setInputText('');
    setSending(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    const tempId = 'temp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const optimisticMsg = {
      id: tempId,
      thread_id: thread.id,
      sender_role: 'rider',
      sender_id: riderSession?.riderId,
      body: content,
      created_at: new Date().toISOString(),
      pending: true,
      kind: 'text',
    };

    setMessages((prev) => dedupeMessages([...prev, optimisticMsg]));

    try {
      const sent = await sendChatMessage({
        threadId: thread.id,
        riderId: riderSession?.riderId,
        text: content,
      });

      if (sent) {
        setMessages((prev) => {
          const replaced = prev.map((m) => (m.id === tempId ? sent : m));
          return dedupeMessages(replaced);
        });
      }
    } catch (err) {
      if (err?.isClosed || err?.message?.includes('this delivery is closed')) {
        setIsClosed(true);
      } else {
        Alert.alert('Message failed', err?.message || 'Could not send message. Please retry.');
      }
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
    } finally {
      setSending(false);
    }
  };

  // Handle Attach Photo or PDF Document
  const handlePickDocument = async () => {
    if (sending || isRecording || !thread?.id || isClosed) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['image/*', 'application/pdf'],
        copyToCacheDirectory: true,
      });

      if (res.canceled || !res.assets || res.assets.length === 0) return;

      const file = res.assets[0];
      setSending(true);

      const msg = await sendChatAttachment({
        threadId: thread.id,
        riderId: riderSession?.riderId,
        uri: file.uri,
        name: file.name,
        mimeType: file.mimeType || 'application/octet-stream',
        size: file.size,
      });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (msg) {
        setMessages((prev) => dedupeMessages([...prev, msg]));
      }
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 200);
    } catch (err) {
      if (err?.isClosed || err?.message?.includes('this delivery is closed')) {
        setIsClosed(true);
      } else {
        console.warn('Attachment upload failed:', err.message);
        Alert.alert('Upload failed', err?.message || 'Unable to attach file.');
      }
    } finally {
      setSending(false);
    }
  };

  // Voice Note Recording
  const startRecording = async () => {
    if (sending || isRecording || !thread?.id || isClosed) return;
    try {
      const granted = await ensureMicrophonePermission({
        showDialog: true,
        purpose: 'recording voice notes',
      });
      if (!granted) return;

      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

      const recording = await startRecorder(VOICE_NOTE_PRESET, 'voice-note');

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
        const recording = recordingRef.current;
        recordingRef.current = null;
        await stopRecorder(recording);
      }
    } catch (_) {}
  };

  const stopAndSendRecording = async () => {
    if (!recordingRef.current || !thread?.id || isClosed) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;

    const duration = recordingDuration;
    setIsRecording(false);
    setRecordingDuration(0);
    setSending(true);

    try {
      const recording = recordingRef.current;
      recordingRef.current = null;
      const { uri } = await stopRecorder(recording);

      if (!uri) {
        throw new Error('Recording failed to produce an audio file');
      }

      const msg = await sendChatVoiceNote({
        threadId: thread.id,
        riderId: riderSession?.riderId,
        uri,
        durationMs: duration,
      });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (msg) {
        setMessages((prev) => dedupeMessages([...prev, msg]));
      }
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 200);
    } catch (err) {
      if (err?.isClosed || err?.message?.includes('this delivery is closed')) {
        setIsClosed(true);
      } else {
        console.warn('Voice send failed:', err.message);
        Alert.alert('Voice failed', err?.message || 'Could not send voice note.');
      }
    } finally {
      setSending(false);
    }
  };

  // Trigger outbound voice call to customer
  const handleCallCustomer = async () => {
    if (!orderId) return;
    if (activeCallManager.isCallActive()) {
      Alert.alert(
        'Call Already in Progress',
        activeCallManager.hasIncomingCall()
          ? 'You have an incoming call ringing. Please answer or decline the call first.'
          : 'You are already on an active call. Please end the current call before placing a new one.'
      );
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    try {
      await activeCallManager.startOutboundCall({
        orderId,
        orderRef,
        customerName,
      });
    } catch (err) {
      Alert.alert('Call Failed', err?.message || 'Unable to initiate voice call.');
    }
  };

  const openMoreMenu = () => {
    Alert.alert('Options', null, [
      { text: 'Report customer', onPress: () => setReport({ messageId: null }) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  // Long-press on a message the customer sent (portal 0118).
  const openMessageMenu = useCallback((msg) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    Alert.alert('Message', null, [
      { text: 'Report message', onPress: () => setReport({ messageId: msg.id }) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, []);

  // Render individual message
  const renderItem = useCallback(
    ({ item }) => {
      const isRider = item.sender_role === 'rider';
      const reportable = !isRider && !item.pending && item.id && !String(item.id).startsWith('temp-');
      const timeStr = item.created_at
        ? new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : '';

      let voicePayload = null;
      if (item.kind === 'voice' || item.audio_path) {
        voicePayload = {
          type: 'voice',
          path: item.audio_path,
          duration_ms: item.audio_duration_ms,
          signedUrl: item.signedUrl,
        };
      }

      let filePayload = null;
      if (item.kind === 'file' || item.file_path) {
        filePayload = {
          type: 'file',
          path: item.file_path,
          mime: item.file_mime,
          name: item.file_name,
          size: item.file_size_bytes,
          signedUrl: item.signedUrl,
        };
      }

      return (
        <View style={[styles.bubbleWrapper, isRider ? styles.bubbleRiderAlign : styles.bubbleCustomerAlign]}>
          <Pressable
            style={[styles.bubble, isRider ? styles.bubbleRider : styles.bubbleCustomer]}
            onLongPress={reportable && orderId ? () => openMessageMenu(item) : undefined}
            disabled={!reportable || !orderId}
          >
            {voicePayload ? (
              <VoiceBubblePlayer payload={voicePayload} isRider={isRider} />
            ) : filePayload ? (
              <FileBubbleAttachment payload={filePayload} isRider={isRider} />
            ) : (
              <Text style={[styles.bubbleText, isRider ? styles.bubbleTextRider : styles.bubbleTextCustomer]}>
                {item.body}
              </Text>
            )}

            <View style={styles.bubbleFooter}>
              <Text style={[styles.bubbleTime, isRider ? styles.bubbleTimeRider : styles.bubbleTimeCustomer]}>
                {timeStr}
              </Text>
              {isRider && (
                <Ionicons
                  name={item.read_at ? 'checkmark-done' : item.pending ? 'time-outline' : 'checkmark'}
                  size={14}
                  color={item.read_at ? '#53BDEB' : 'rgba(255, 255, 255, 0.7)'}
                  style={{ marginLeft: 3 }}
                />
              )}
            </View>
          </Pressable>
        </View>
      );
    },
    [orderId, openMessageMenu]
  );

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}
    >
      <SafeAreaView style={styles.root} edges={['top']}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable
            style={({ pressed }) => [styles.backBtn, pressed && styles.btnPressed]}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={22} color={colors.charcoal} />
          </Pressable>

          <View style={styles.headerTitleWrap}>
            <View style={styles.customerRow}>
              <Text style={styles.headerTitle} numberOfLines={1} ellipsizeMode="tail">
                {customerName || 'Customer'}
              </Text>
              <View style={styles.roleBadge}>
                <Text style={styles.roleBadgeText}>Client</Text>
              </View>
            </View>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {orderRef ? `Ref: ${orderRef}` : 'Delivery Chat'} · {isClosed ? 'Closed' : 'Active'}
            </Text>
          </View>

          {!isClosed && !isExpired && (
            <Pressable
              style={({ pressed }) => [styles.callHeaderBtn, pressed && styles.btnPressed]}
              onPress={handleCallCustomer}
              accessibilityRole="button"
              accessibilityLabel="Call Customer"
            >
              <View style={styles.callHeaderInner}>
                <Ionicons name="call" size={15} color="#FFFFFF" />
                <Text style={styles.callHeaderText}>Call</Text>
              </View>
            </Pressable>
          )}

          {orderId ? (
            <Pressable
              style={({ pressed }) => [styles.moreBtn, pressed && styles.btnPressed]}
              onPress={openMoreMenu}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="More options"
            >
              <Ionicons name="ellipsis-vertical" size={18} color={colors.charcoal} />
            </Pressable>
          ) : null}
        </View>

        {/* Main Chat Flow */}
        <View style={styles.chatArea}>
          <ChatDoodleBackground />

          {isExpired ? (
            <View style={styles.expiredContainer}>
              <View style={styles.expiredIconCircle}>
                <Ionicons name="time-outline" size={38} color={colors.muted} />
              </View>
              <Text style={styles.expiredTitle}>Conversation Expired</Text>
              <Text style={styles.expiredSubtitle}>
                This conversation is no longer available as the delivery completed over 7 days ago.
              </Text>
              <Pressable style={styles.expiredBackBtn} onPress={() => router.back()}>
                <Text style={styles.expiredBackText}>Return to Dashboard</Text>
              </Pressable>
            </View>
          ) : loading ? (
            <View style={styles.centerContainer}>
              <ActivityIndicator size="large" color={colors.green} />
              <Text style={styles.loadingText}>Connecting to order chat...</Text>
            </View>
          ) : messages.length === 0 ? (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="chatbubbles-outline" size={36} color={colors.green} />
              </View>
              <Text style={styles.emptyTitle}>Chat with your customer</Text>
              <Text style={styles.emptySubtitle}>
                Send updates, ask for directions, or confirm delivery details.
              </Text>
            </View>
          ) : (
            <FlatList
              ref={flatListRef}
              data={messages}
              keyExtractor={(item, index) => (item?.id ? String(item.id) : `msg-${index}`)}
              renderItem={renderItem}
              style={styles.flex}
              contentContainerStyle={styles.listContent}
              onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              initialNumToRender={15}
              maxToRenderPerBatch={10}
              windowSize={7}
              removeClippedSubviews={Platform.OS === 'android'}
            />
          )}

          {/* Closed Delivery Notice Banner OR Input Composer */}
          {isClosed && !isExpired ? (
            <View style={[styles.closedFooter, { paddingBottom: isKeyboardVisible ? 10 : Math.max(insets.bottom, 14) }]}>
              <Ionicons name="lock-closed" size={16} color="#64748B" style={{ marginRight: 8 }} />
              <Text style={styles.closedFooterText}>
                This delivery is completed · Conversation is view-only
              </Text>
            </View>
          ) : !isExpired && (
            <>
              {/* Quick Replies Carousel */}
              <View style={styles.quickRepliesContainer}>
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={QUICK_REPLIES}
                  keyExtractor={(item, index) => `quick-${index}`}
                  contentContainerStyle={styles.quickRepliesList}
                  renderItem={({ item }) => (
                    <Pressable
                      style={styles.quickReplyChip}
                      onPress={() => handleSend(item)}
                      accessibilityRole="button"
                    >
                      <Text style={styles.quickReplyText}>{item}</Text>
                    </Pressable>
                  )}
                />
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
                    placeholder="Message customer..."
                    placeholderTextColor="#8696A0"
                    value={inputText}
                    onChangeText={setInputText}
                    multiline
                    maxLength={4000}
                    onFocus={() => {
                      setTimeout(() => {
                        flatListRef.current?.scrollToEnd({ animated: true });
                      }, 120);
                    }}
                  />
                  {inputText.trim() ? (
                    <Pressable
                      style={styles.sendButton}
                      onPress={() => handleSend()}
                      disabled={sending}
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
                      <Ionicons name="mic" size={20} color={colors.white} />
                    </Pressable>
                  )}
                </View>
              )}
            </>
          )}
        </View>
      </SafeAreaView>

      <ReportCustomerSheet
        visible={Boolean(report)}
        orderId={orderId}
        chatMessageId={report?.messageId ?? null}
        onClose={() => setReport(null)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.06)',
    gap: spacing.sm,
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
    marginRight: 4,
  },
  customerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'nowrap',
  },
  headerTitle: {
    fontSize: 15,
    color: colors.charcoal,
    fontWeight: '700',
    flexShrink: 1,
  },
  roleBadge: {
    backgroundColor: 'rgba(11, 91, 79, 0.08)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(11, 91, 79, 0.15)',
    flexShrink: 0,
  },
  roleBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: colors.green,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  headerSubtitle: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 1,
    fontWeight: '500',
  },
  callHeaderBtn: {
    backgroundColor: '#10B981',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
    shadowColor: '#10B981',
    shadowOpacity: 0.28,
  },
  moreBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callHeaderInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  callHeaderText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  btnPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.97 }],
  },
  chatArea: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  loadingText: {
    ...typography.caption,
    color: colors.muted,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(11, 91, 79, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  emptyTitle: {
    ...typography.titleSm,
    color: colors.charcoal,
    marginBottom: spacing.xs,
  },
  emptySubtitle: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 20,
  },
  listContent: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    gap: 4,
  },
  bubbleWrapper: {
    marginVertical: 2,
    flexDirection: 'row',
  },
  bubbleRiderAlign: {
    justifyContent: 'flex-end',
  },
  bubbleCustomerAlign: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '84%',
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 6,
    borderRadius: 14,
    ...elevation.xs,
  },
  bubbleRider: {
    backgroundColor: '#0B5B4F', // Brand emerald green
    borderTopRightRadius: 2,
  },
  bubbleCustomer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 2,
  },
  bubbleText: {
    ...typography.body,
    fontSize: 14.5,
    lineHeight: 20,
  },
  bubbleTextRider: {
    color: '#FFFFFF',
  },
  bubbleTextCustomer: {
    color: '#111B21',
  },
  bubbleFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 3,
  },
  bubbleTime: {
    fontSize: 10,
  },
  bubbleTimeRider: {
    color: 'rgba(255, 255, 255, 0.75)',
  },
  bubbleTimeCustomer: {
    color: '#667781',
  },
  quickRepliesContainer: {
    backgroundColor: 'rgba(248, 250, 252, 0.94)',
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: 'rgba(226, 232, 240, 0.8)',
  },
  quickRepliesList: {
    paddingHorizontal: spacing.md,
    gap: 8,
  },
  quickReplyChip: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 7,
    ...elevation.xs,
  },
  quickReplyText: {
    ...typography.caption,
    color: colors.charcoal,
    fontWeight: '500',
  },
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
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E2E8F0',
  },
  input: {
    flex: 1,
    minHeight: 38,
    maxHeight: 100,
    backgroundColor: colors.white,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    ...typography.body,
    fontSize: 14.5,
    color: colors.charcoal,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E2E8F0',
  },
  sendButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.xs,
  },
  micBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.xs,
  },
  recordingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    backgroundColor: '#F0F2F5',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.08)',
  },
  recordingCancelBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FEE2E2',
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
    ...typography.titleSm,
    color: colors.charcoal,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  recordingSendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.xs,
  },
  closedFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 12,
    paddingHorizontal: spacing.lg,
  },
  closedFooterText: {
    ...typography.caption,
    color: '#64748B',
    fontWeight: '600',
  },
  expiredContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  expiredIconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  expiredTitle: {
    ...typography.title,
    color: colors.charcoal,
    marginBottom: spacing.xs,
  },
  expiredSubtitle: {
    ...typography.body,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: spacing.lg,
  },
  expiredBackBtn: {
    backgroundColor: colors.green,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
  },
  expiredBackText: {
    ...typography.body,
    color: colors.white,
    fontWeight: '600',
  },
  voicePlayerWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
    minWidth: 200,
  },
  voicePlayBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voicePlayBtnRider: {
    backgroundColor: colors.white,
  },
  voicePlayBtnCustomer: {
    backgroundColor: colors.green,
  },
  voiceProgressWrap: {
    flex: 1,
  },
  waveformContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: 20,
  },
  waveformBar: {
    width: 2.5,
    borderRadius: 1.5,
  },
  voiceTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  voiceTimeText: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  voiceTimeTextRider: {
    color: 'rgba(255, 255, 255, 0.8)',
  },
  voiceTimeTextCustomer: {
    color: colors.muted,
  },
  imageAttachWrap: {
    borderRadius: 10,
    overflow: 'hidden',
    marginBottom: 4,
  },
  attachImage: {
    width: 210,
    height: 160,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
  },
  imageLoadingBox: {
    width: 210,
    height: 160,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachImageName: {
    fontSize: 12,
    marginTop: 4,
    fontWeight: '500',
  },
  attachTextRider: {
    color: '#FFFFFF',
  },
  attachTextCustomer: {
    color: colors.charcoal,
  },
  fileAttachCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: 10,
    maxWidth: 240,
  },
  fileAttachCardRider: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  fileAttachCardCustomer: {
    backgroundColor: '#F1F5F9',
  },
  fileIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileIconWrapRider: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  fileIconWrapCustomer: {
    backgroundColor: '#E2E8F0',
  },
  fileMetaWrap: {
    flex: 1,
  },
  fileNameText: {
    fontSize: 13,
    fontWeight: '600',
  },
  fileSubText: {
    fontSize: 11,
    marginTop: 1,
  },
  fileSubTextRider: {
    color: 'rgba(255, 255, 255, 0.75)',
  },
  fileSubTextCustomer: {
    color: colors.muted,
  },
});
