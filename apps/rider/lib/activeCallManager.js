import { supabase } from './supabaseClient';
import {
  startOrderCall,
  acceptCall,
  cancelCall,
  hangupCall,
  markCallConnected,
  subscribeToCall,
} from './calls';
import * as Haptics from 'expo-haptics';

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
      initiator: 'rider', // 'rider' | 'customer'
      durationSeconds: 0,
      isMuted: false,
      isSpeaker: false,
      errorMessage: null,
    };
    this.timer = null;
    this.unsubscribe = null;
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

  _startTimer() {
    this._stopTimer();
    this.state.durationSeconds = 0;
    this.timer = setInterval(() => {
      this.state.durationSeconds += 1;
      this._notify();
    }, 1000);
  }

  _stopTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  _cleanupChannel() {
    if (this.unsubscribe) {
      try {
        this.unsubscribe();
      } catch (_) {}
      this.unsubscribe = null;
    }
  }

  /**
   * Cleans up any existing stale call for an order so new calls can ring.
   */
  async clearStaleCall(orderId) {
    if (!orderId) return;
    try {
      const { data: staleCalls } = await supabase
        .from('calls')
        .select('id, status, created_at')
        .eq('order_id', orderId)
        .in('status', ['ringing', 'accepted', 'connected'])
        .limit(1);

      if (staleCalls && staleCalls.length > 0) {
        const stale = staleCalls[0];
        if (stale.status === 'ringing') {
          await cancelCall(stale.id).catch(() => {});
        } else {
          await hangupCall(stale.id, 'failed').catch(() => {});
        }
      }
    } catch (_) {}
  }

  /**
   * Initiates an outbound voice call to the customer for an order.
   */
  async startOutboundCall({ orderId, orderRef, customerName }) {
    if (!orderId) throw new Error('Order ID is required to start a call.');

    // Reset previous state
    this._stopTimer();
    this._cleanupChannel();

    this.state = {
      visible: true,
      callId: null,
      orderId,
      orderRef: orderRef || null,
      customerName: customerName || 'Customer',
      status: 'ringing',
      initiator: 'rider',
      durationSeconds: 0,
      isMuted: false,
      isSpeaker: false,
      errorMessage: null,
    };
    this._notify();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    let callRow = null;

    try {
      // 1. Try placing the call via call_ring
      callRow = await startOrderCall(orderId);
    } catch (ringErr) {
      // If a call is already in progress for this order, check if we can reuse or clear it
      if (ringErr.message?.includes('call is already in progress')) {
        const { data: existingCalls } = await supabase
          .from('calls')
          .select('*')
          .eq('order_id', orderId)
          .in('status', ['ringing', 'accepted', 'connected'])
          .order('created_at', { ascending: false })
          .limit(1);

        if (existingCalls && existingCalls.length > 0) {
          const existing = existingCalls[0];
          const ageMs = Date.now() - new Date(existing.created_at).getTime();

          // If the existing call is older than 45 seconds, cancel it and re-ring
          if (ageMs > 45000) {
            if (existing.status === 'ringing') {
              await cancelCall(existing.id).catch(() => {});
            } else {
              await hangupCall(existing.id, 'failed').catch(() => {});
            }
            // Retry fresh ring
            callRow = await startOrderCall(orderId);
          } else {
            // Fresh existing call — attach to it
            callRow = existing;
          }
        } else {
          throw ringErr;
        }
      } else {
        throw ringErr;
      }
    }

    if (!callRow?.id) {
      this.state.status = 'failed';
      this.state.errorMessage = 'Could not place voice call.';
      this._notify();
      setTimeout(() => this.close(), 2000);
      return;
    }

    this.state.callId = callRow.id;
    this.state.status = callRow.status || 'ringing';
    this._notify();

    // Subscribe to realtime updates for this call session
    this.unsubscribe = subscribeToCall(callRow.id, {
      onCallUpdate: (updatedCall) => {
        this.handleCallUpdate(updatedCall);
      },
      onSignal: (signal) => {
        console.log('[ActiveCallManager] incoming signal:', signal?.kind);
      },
    });
  }

  /**
   * Accepts an incoming call from customer and opens the active call UI.
   */
  async acceptIncomingCall(callRow, customerName) {
    if (!callRow?.id) return;

    this._stopTimer();
    this._cleanupChannel();

    this.state = {
      visible: true,
      callId: callRow.id,
      orderId: callRow.order_id,
      orderRef: null,
      customerName: customerName || 'Customer',
      status: 'connected',
      initiator: 'customer',
      durationSeconds: 0,
      isMuted: false,
      isSpeaker: false,
      errorMessage: null,
    };
    this._startTimer();
    this._notify();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

    // Subscribe to updates
    this.unsubscribe = subscribeToCall(callRow.id, {
      onCallUpdate: (updatedCall) => {
        this.handleCallUpdate(updatedCall);
      },
      onSignal: (signal) => {
        console.log('[ActiveCallManager] incoming signal:', signal?.kind);
      },
    });

    markCallConnected(callRow.id, false).catch(() => {});
  }

  handleCallUpdate(callRow) {
    if (!callRow || callRow.id !== this.state.callId) return;

    const newStatus = callRow.status;
    this.state.status = newStatus;

    if (newStatus === 'accepted' || newStatus === 'connected') {
      if (!this.timer) {
        this._startTimer();
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        markCallConnected(callRow.id, false).catch(() => {});
      }
    } else if (
      newStatus === 'declined' ||
      newStatus === 'ended' ||
      newStatus === 'canceled' ||
      newStatus === 'missed' ||
      newStatus === 'failed'
    ) {
      this._stopTimer();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      this._notify();
      setTimeout(() => {
        this.close();
      }, 1500);
      return;
    }

    this._notify();
  }

  async endCurrentCall() {
    const { callId, status } = this.state;
    this._stopTimer();

    if (callId) {
      if (status === 'ringing') {
        cancelCall(callId).catch(() => {});
      } else {
        hangupCall(callId, 'hangup').catch(() => {});
      }
    }

    this.state.status = 'ended';
    this._notify();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});

    setTimeout(() => {
      this.close();
    }, 800);
  }

  toggleMute() {
    this.state.isMuted = !this.state.isMuted;
    this._notify();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }

  toggleSpeaker() {
    this.state.isSpeaker = !this.state.isSpeaker;
    this._notify();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }

  close() {
    this._stopTimer();
    this._cleanupChannel();
    this.state.visible = false;
    this.state.callId = null;
    this.state.status = 'idle';
    this.state.durationSeconds = 0;
    this._notify();
  }
}

export const activeCallManager = new ActiveCallManager();
