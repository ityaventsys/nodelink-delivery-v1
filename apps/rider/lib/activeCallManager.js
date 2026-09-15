import { supabase } from './supabaseClient';
import {
  CALL_PHASE,
  CALL_STATUS,
  SIGNAL_KIND,
  RING_TIMEOUT_MS,
  isTerminalCallStatus,
} from '@nodelink/shared';
import {
  callRing,
  callAccept,
  callDecline,
  callCancel,
  callHangup,
  callConnected,
  sendSignal,
} from './calls';
import { getIceServers } from './rtc/ice';
import {
  createPeer,
  getLocalAudioStream,
  attachLocalStream,
  toSessionDescription,
  toIceCandidate,
  detectRelayUsed,
  teardownPeer,
  mungeOpus,
  isWebRTCAvailable,
} from './rtc/peer';
import { openCallChannels } from './rtc/signaling';
import { callSoundManager } from './callSoundManager';
import { ensureMicrophonePermission } from './permissions';
import * as Haptics from 'expo-haptics';

let InCallManager = null;
try {
  InCallManager = require('react-native-incall-manager').default;
} catch (_) {
  // Graceful fallback if native module is not linked in development client
}

const ic = (fn) => {
  try {
    if (InCallManager) fn();
  } catch {
    /* InCallManager is native + best-effort */
  }
};

class ActiveCallManager {
  constructor() {
    this.listeners = new Set();
    this.state = {
      visible: false,
      callId: null,
      orderId: null,
      orderRef: null,
      customerName: 'Customer',
      status: 'idle', // 'idle' | 'ringing' | 'accepted' | 'connected' | 'declined' | 'ended' | 'failed'
      phase: CALL_PHASE.IDLE,
      initiator: 'rider', // 'rider' | 'customer'
      durationSeconds: 0,
      isMuted: false,
      isSpeaker: false,
      errorMessage: null,
    };

    this.pc = null;
    this.localStream = null;
    this.remoteStream = null;
    this.channels = null;

    this.pending = { offer: null, ice: [] };
    this.remoteSet = false;
    this.connectedSent = false;
    this.iceRestarted = false;
    this.tornDown = false;

    this.ringTimer = null;
    this.endTimer = null;
    this.durationTimer = null;
    this.startedAt = 0;
    this.incomingCall = null;
    this.incomingCustomerName = null;
  }

  setIncomingCall(call, customerName = 'Customer') {
    this.incomingCall = call;
    this.incomingCustomerName = customerName;
    this._notify();
  }

  clearIncomingCall() {
    this.incomingCall = null;
    this.incomingCustomerName = null;
    this._notify();
  }

  hasIncomingCall() {
    return Boolean(this.incomingCall && this.incomingCall.status === 'ringing');
  }

  isCallActive() {
    const { phase, status } = this.state;
    return (
      phase === CALL_PHASE.ACTIVE ||
      phase === CALL_PHASE.CONNECTING ||
      phase === CALL_PHASE.OUTGOING_RINGING ||
      phase === CALL_PHASE.INCOMING_RINGING ||
      ['ringing', 'accepted', 'connected'].includes(status) ||
      this.hasIncomingCall()
    );
  }

  getState() {
    return this.state;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  _notify() {
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch (err) {
        console.warn('[ActiveCallManager] Listener error:', err);
      }
    }
  }

  _clearTimers() {
    if (this.ringTimer) {
      clearTimeout(this.ringTimer);
      this.ringTimer = null;
    }
    if (this.endTimer) {
      clearTimeout(this.endTimer);
      this.endTimer = null;
    }
    if (this.durationTimer) {
      clearInterval(this.durationTimer);
      this.durationTimer = null;
    }
  }

  _startTimer() {
    if (this.durationTimer) return;
    this.startedAt = Date.now();
    this.state.durationSeconds = 0;
    this.durationTimer = setInterval(() => {
      this.state.durationSeconds = Math.max(0, Math.floor((Date.now() - this.startedAt) / 1000));
      this._notify();
    }, 1000);
  }

  _teardown() {
    if (this.tornDown) return;
    this.tornDown = true;

    this._clearTimers();
    callSoundManager.stopAll().catch(() => {});

    ic(() => InCallManager.stopRingtone());
    ic(() => InCallManager.stopRingback());
    ic(() => InCallManager.setKeepScreenOn(false));
    ic(() => InCallManager.stop());

    try {
      teardownPeer(this.pc, this.localStream);
    } catch (_) {}

    if (this.channels) {
      try {
        this.channels.close();
      } catch (_) {}
      this.channels = null;
    }

    this.pc = null;
    this.localStream = null;
    this.remoteStream = null;
    this.pending = { offer: null, ice: [] };
    this.remoteSet = false;
    this.connectedSent = false;
    this.iceRestarted = false;
  }

  async flushPendingIce() {
    if (!this.pc || !this.remoteSet) return;
    const queued = this.pending.ice;
    this.pending.ice = [];
    for (const cand of queued) {
      try {
        await this.pc.addIceCandidate(toIceCandidate(cand));
      } catch (e) {
        console.warn('[ActiveCallManager] addIceCandidate (flush) failed:', e?.message || e);
      }
    }
  }

  async applyOffer(payload) {
    if (!this.pc) {
      this.pending.offer = payload;
      return;
    }
    try {
      await this.pc.setRemoteDescription(toSessionDescription(payload));
      this.remoteSet = true;
      await this.flushPendingIce();

      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(
        toSessionDescription({ type: answer.type, sdp: mungeOpus(answer.sdp) })
      );
      if (this.state.callId) {
        await sendSignal(this.state.callId, SIGNAL_KIND.ANSWER, this.pc.localDescription);
      }
    } catch (e) {
      console.warn('[ActiveCallManager] applyOffer failed:', e?.message || e);
    }
  }

  async handleSignal(row) {
    if (!row) return;
    const { kind, payload } = row;

    if (kind === SIGNAL_KIND.BYE) {
      this._handleRemoteEnd('Call ended');
      return;
    }
    if (kind === SIGNAL_KIND.OFFER) {
      await this.applyOffer(payload);
      return;
    }
    if (kind === SIGNAL_KIND.ANSWER) {
      if (!this.pc) return;
      try {
        await this.pc.setRemoteDescription(toSessionDescription(payload));
        this.remoteSet = true;
        await this.flushPendingIce();
      } catch (e) {
        console.warn('[ActiveCallManager] setRemoteDescription(answer) failed:', e?.message || e);
      }
      return;
    }
    if (kind === SIGNAL_KIND.ICE) {
      if (!this.pc || !this.remoteSet) {
        this.pending.ice.push(payload);
        return;
      }
      try {
        await this.pc.addIceCandidate(toIceCandidate(payload));
      } catch (e) {
        console.warn('[ActiveCallManager] addIceCandidate failed:', e?.message || e);
      }
    }
  }

  async buildPeer() {
    const { iceServers } = await getIceServers();
    const pc = createPeer({
      iceServers,
      onIceCandidate: (cand) => {
        if (this.state.callId) {
          sendSignal(this.state.callId, SIGNAL_KIND.ICE, cand).catch(() => {});
        }
      },
      onRemoteStream: (stream) => {
        this.remoteStream = stream;
        ic(() => InCallManager.start({ media: 'audio' }));
      },
      onConnectionState: (connState) => {
        this.handleConnectionState(connState);
      },
    });
    this.pc = pc;

    try {
      const stream = await getLocalAudioStream();
      this.localStream = stream;
      attachLocalStream(pc, stream);
    } catch (micErr) {
      console.warn('[ActiveCallManager] microphone access error:', micErr?.message || micErr);
    }

    return pc;
  }

  async handleConnectionState(connState) {
    if (!this.pc || this.tornDown) return;

    if (connState === 'connected') {
      callSoundManager.stopAll().catch(() => {});
      ic(() => InCallManager.stopRingback());
      ic(() => InCallManager.stopRingtone());
      ic(() => InCallManager.setKeepScreenOn(true));

      if (!this.connectedSent && this.state.callId) {
        this.connectedSent = true;
        const relay = await detectRelayUsed(this.pc);
        callConnected(this.state.callId, relay).catch(() => {});
      }

      this.state.status = 'connected';
      this.state.phase = CALL_PHASE.ACTIVE;
      this._startTimer();
      this._notify();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      return;
    }

    if (connState === 'failed') {
      if (this.state.initiator === 'rider' && !this.iceRestarted) {
        this.iceRestarted = true;
        try {
          this.pc.restartIce?.();
          const offer = await this.pc.createOffer({ iceRestart: true });
          await this.pc.setLocalDescription(
            toSessionDescription({ type: offer.type, sdp: mungeOpus(offer.sdp) })
          );
          if (this.state.callId) {
            await sendSignal(this.state.callId, SIGNAL_KIND.OFFER, this.pc.localDescription);
          }
          return;
        } catch (e) {
          console.warn('[ActiveCallManager] ICE restart failed:', e?.message || e);
        }
      }
      if (this.state.callId) callHangup(this.state.callId, 'failed').catch(() => {});
      this._handleRemoteEnd('Connection failed');
      return;
    }

    if (connState === 'closed') {
      this._handleRemoteEnd('Call ended');
    }
  }

  handleCallUpdate(callRow) {
    if (!callRow || callRow.id !== this.state.callId) return;

    const newStatus = callRow.status;
    this.state.status = newStatus;

    if (newStatus === CALL_STATUS.ACCEPTED && this.state.initiator === 'rider') {
      if (this.ringTimer) {
        clearTimeout(this.ringTimer);
        this.ringTimer = null;
      }
      callSoundManager.stopAll().catch(() => {});
      ic(() => InCallManager.stopRingback());
      this.state.phase = CALL_PHASE.CONNECTING;
      this._notify();
    } else if (newStatus === CALL_STATUS.CONNECTED) {
      callSoundManager.stopAll().catch(() => {});
      ic(() => InCallManager.stopRingback());
      ic(() => InCallManager.stopRingtone());
      if (!this.durationTimer) {
        this._startTimer();
      }
      this.state.phase = CALL_PHASE.ACTIVE;
      this._notify();
    } else if (isTerminalCallStatus(newStatus)) {
      this._handleRemoteEnd(
        newStatus === CALL_STATUS.DECLINED
          ? 'Call declined'
          : newStatus === CALL_STATUS.CANCELED
          ? 'Call canceled'
          : newStatus === CALL_STATUS.MISSED
          ? 'No answer'
          : 'Call ended'
      );
    }
  }

  _handleRemoteEnd(message) {
    this._teardown();
    this.state.status = 'ended';
    this.state.phase = CALL_PHASE.ENDED;
    this.state.errorMessage = message;
    this._notify();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});

    this.endTimer = setTimeout(() => {
      this.close();
    }, 1800);
  }

  /**
   * Cleans up any existing stale call for an order so new calls can ring.
   */
  async clearStaleCall(orderId) {
    if (!orderId) return;
    try {
      const { data: staleCalls } = await supabase
        .from('calls')
        .select('id, status, created_at, initiator')
        .eq('order_id', orderId)
        .in('status', ['ringing', 'accepted', 'connected'])
        .limit(1);

      if (staleCalls && staleCalls.length > 0) {
        const stale = staleCalls[0];
        if (stale.status === 'ringing') {
          if (stale.initiator === 'rider') {
            await callCancel(stale.id).catch(() => {});
          } else {
            await callDecline(stale.id).catch(() => {});
          }
        } else {
          await callHangup(stale.id, 'failed').catch(() => {});
        }
      }
    } catch (_) {}
  }

  /**
   * Initiates an outbound voice call to the customer for an order.
   */
  async startOutboundCall({ orderId, orderRef, customerName }) {
    if (!orderId) throw new Error('Order ID is required to start a call.');

    if (this.isCallActive()) {
      const isIncoming = this.state.phase === CALL_PHASE.INCOMING_RINGING || this.hasIncomingCall();
      const { Alert } = require('react-native');
      Alert.alert(
        'Call Already in Progress',
        isIncoming
          ? 'You have an incoming call ringing. Please answer or decline the call first.'
          : 'You are already on an active call. Please end the current call before placing a new one.',
        [{ text: 'OK' }]
      );
      return;
    }

    if (!isWebRTCAvailable) {
      const { Alert } = require('react-native');
      Alert.alert(
        'Development Build Required',
        'In-app VoIP calling requires native WebRTC modules (available in development builds and standalone APKs). Please use the cellular phone button in Expo Go.',
        [{ text: 'OK' }]
      );
      return;
    }

    const hasMic = await ensureMicrophonePermission({
      showDialog: true,
      purpose: 'placing in-app voice calls',
    });
    if (!hasMic) return;

    this._teardown();
    this.tornDown = false;

    this.state = {
      visible: true,
      callId: null,
      orderId,
      orderRef: orderRef || null,
      customerName: customerName || 'Customer',
      status: 'ringing',
      phase: CALL_PHASE.OUTGOING_RINGING,
      initiator: 'rider',
      durationSeconds: 0,
      isMuted: false,
      isSpeaker: false,
      errorMessage: null,
    };
    this._notify();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    // Audio feedback: native ringback or sound manager dialing tone
    ic(() => InCallManager.start({ media: 'audio', ringback: '_DTMF_' }));
    callSoundManager.playDialing().catch(() => {});

    let callRow = null;

    try {
      const { data, error } = await callRing(orderId);
      if (error) throw new Error(error);
      callRow = data;
    } catch (ringErr) {
      if (
        ringErr.message?.includes('call is already in progress') ||
        ringErr.message?.includes('uq_calls_one_live_per_order')
      ) {
        const { data: existingCalls } = await supabase
          .from('calls')
          .select('*')
          .eq('order_id', orderId)
          .in('status', ['ringing', 'accepted', 'connected'])
          .order('created_at', { ascending: false })
          .limit(1);

        if (existingCalls && existingCalls.length > 0) {
          const existing = existingCalls[0];
          if (existing.initiator === 'customer' && existing.status === 'ringing') {
            return await this.acceptIncomingCall(existing, customerName);
          }
          await this.clearStaleCall(orderId);
          const { data: retryData, error: retryErr } = await callRing(orderId);
          if (retryErr) throw new Error(retryErr);
          callRow = retryData;
        } else {
          throw ringErr;
        }
      } else {
        throw ringErr;
      }
    }

    if (!callRow?.id) {
      this._teardown();
      this.state.status = 'failed';
      this.state.errorMessage = 'Could not place voice call.';
      this._notify();
      setTimeout(() => this.close(), 2000);
      return;
    }

    this.state.callId = callRow.id;
    this.state.initiator = 'rider';
    this.state.status = 'ringing';
    this._notify();

    // Subscribe to signaling channels
    this.channels = await openCallChannels(callRow.id, 'rider', {
      onCallUpdate: (row) => this.handleCallUpdate(row),
      onSignal: (row) => this.handleSignal(row),
    });

    // Build WebRTC peer and send SDP Offer
    try {
      const pc = await this.buildPeer();
      const offer = await pc.createOffer({});
      await pc.setLocalDescription(
        toSessionDescription({ type: offer.type, sdp: mungeOpus(offer.sdp) })
      );
      await sendSignal(callRow.id, SIGNAL_KIND.OFFER, pc.localDescription);
    } catch (e) {
      console.warn('[ActiveCallManager] outbound WebRTC setup failed:', e?.message || e);
      callHangup(callRow.id, 'failed').catch(() => {});
      this._handleRemoteEnd('Could not access microphone');
      return;
    }

    // 45s ring timeout: if customer doesn't answer, auto-cancel
    this.ringTimer = setTimeout(() => {
      if (this.state.phase === CALL_PHASE.OUTGOING_RINGING) {
        callCancel(callRow.id).catch(() => {});
        this._handleRemoteEnd('No answer');
      }
    }, RING_TIMEOUT_MS);
  }

  /**
   * Universal entry point to answer an incoming call by ID (e.g. from notification banner action).
   */
  async acceptCallById(callId, orderId, customerName = 'Customer') {
    return this.acceptIncomingCall(
      { id: callId, order_id: orderId, initiator: 'customer' },
      customerName
    );
  }

  /**
   * Compatibility alias for notification listeners.
   */
  async startCall(callId, { orderId, mode = 'incoming', customerName = 'Customer' } = {}) {
    if (mode === 'incoming') {
      return this.acceptCallById(callId, orderId, customerName);
    }
    return this.startOutboundCall({ orderId, customerName });
  }

  /**
   * Accepts an incoming call from customer and establishes WebRTC audio.
   */
  async acceptIncomingCall(callRow, customerName) {
    if (!callRow?.id) return;

    if (callRow.initiator === 'rider') {
      throw new Error('Only the callee can accept an incoming call.');
    }

    if (!isWebRTCAvailable) {
      const { Alert } = require('react-native');
      Alert.alert(
        'Development Build Required',
        'In-app VoIP calling requires native WebRTC modules (available in development builds and standalone APKs).',
        [{ text: 'OK' }]
      );
      return;
    }

    const hasMic = await ensureMicrophonePermission({
      showDialog: true,
      purpose: 'answering in-app voice calls',
    });
    if (!hasMic) {
      await callDecline(callRow.id).catch(() => {});
      return;
    }

    this._teardown();
    this.tornDown = false;

    // 1. Accept call on server
    const { error: acceptErr } = await callAccept(callRow.id);
    if (acceptErr) {
      throw new Error(acceptErr);
    }

    this.state = {
      visible: true,
      callId: callRow.id,
      orderId: callRow.order_id,
      orderRef: null,
      customerName: customerName || 'Customer',
      status: 'accepted',
      phase: CALL_PHASE.CONNECTING,
      initiator: 'customer',
      durationSeconds: 0,
      isMuted: false,
      isSpeaker: false,
      errorMessage: null,
    };
    this._notify();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

    // 2. Open Realtime signaling channels
    this.channels = await openCallChannels(callRow.id, 'rider', {
      onCallUpdate: (row) => this.handleCallUpdate(row),
      onSignal: (row) => this.handleSignal(row),
    });

    // 3. Build peer & reply to pending offer
    try {
      await this.buildPeer();
      if (this.pending.offer) {
        const offer = this.pending.offer;
        this.pending.offer = null;
        await this.applyOffer(offer);
      }
    } catch (e) {
      console.warn('[ActiveCallManager] accept WebRTC setup failed:', e?.message || e);
      callHangup(callRow.id, 'failed').catch(() => {});
      this._handleRemoteEnd('Could not connect audio');
    }
  }

  async endCurrentCall(reason = 'hangup') {
    const { callId, phase } = this.state;
    this._clearTimers();

    if (callId) {
      try {
        await sendSignal(callId, SIGNAL_KIND.BYE, {});
      } catch (_) {}

      if (phase === CALL_PHASE.OUTGOING_RINGING) {
        await callCancel(callId).catch(() => {});
      } else if (phase === CALL_PHASE.INCOMING_RINGING) {
        await callDecline(callId).catch(() => {});
      } else {
        await callHangup(callId, reason).catch(() => {});
      }
    }

    this._teardown();
    this.state.status = 'ended';
    this.state.phase = CALL_PHASE.ENDED;
    this._notify();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});

    setTimeout(() => {
      this.close();
    }, 800);
  }

  toggleMute() {
    if (!this.localStream) return;
    const next = !this.state.isMuted;
    this.localStream.getAudioTracks().forEach((track) => {
      track.enabled = !next;
    });
    this.state.isMuted = next;
    this._notify();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }

  toggleSpeaker() {
    const next = !this.state.isSpeaker;
    ic(() => InCallManager.setForceSpeakerphoneOn(next));
    this.state.isSpeaker = next;
    this._notify();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }

  close() {
    this._teardown();
    this.state.visible = false;
    this.state.callId = null;
    this.state.status = 'idle';
    this.state.phase = CALL_PHASE.IDLE;
    this.state.durationSeconds = 0;
    this.state.isMuted = false;
    this.state.isSpeaker = false;
    this._notify();
  }
}

export const activeCallManager = new ActiveCallManager();
