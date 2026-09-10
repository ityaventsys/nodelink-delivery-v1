import { supabase } from './supabaseClient';
import {
  startOrderCall,
  acceptCall,
  declineCall,
  cancelCall,
  hangupCall,
  markCallConnected,
  subscribeToCall,
} from './calls';
import { callSoundManager } from './callSoundManager';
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
        .select('id, status, created_at, initiator')
        .eq('order_id', orderId)
        .in('status', ['ringing', 'accepted', 'connected'])
        .limit(1);

      if (staleCalls && staleCalls.length > 0) {
        const stale = staleCalls[0];
        if (stale.status === 'ringing') {
          if (stale.initiator === 'rider') {
            await cancelCall(stale.id).catch(() => {});
          } else {
            await declineCall(stale.id).catch(() => {});
          }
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
    callSoundManager.stopAll().catch(() => {});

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

    // Play "du-du-du..." dialing tone while ringing
    callSoundManager.playDialing().catch(() => {});

    let callRow = null;

    try {
      // 1. Try placing the call via call_ring
      callRow = await startOrderCall(orderId);
    } catch (ringErr) {
      // If a call is already in progress for this order, check existing call
      if (ringErr.message?.includes('call is already in progress') || ringErr.message?.includes('uq_calls_one_live_per_order')) {
        const { data: existingCalls } = await supabase
          .from('calls')
          .select('*')
          .eq('order_id', orderId)
          .in('status', ['ringing', 'accepted', 'connected'])
          .order('created_at', { ascending: false })
          .limit(1);

        if (existingCalls && existingCalls.length > 0) {
          const existing = existingCalls[0];

          // If the customer is ALREADY calling the rider on this order, seamlessly answer it!
          if (existing.initiator === 'customer' && existing.status === 'ringing') {
            return await this.acceptIncomingCall(existing, customerName);
          }

          // Stale or abandoned live call - clean it up and re-ring
          await this.clearStaleCall(orderId);
          callRow = await startOrderCall(orderId);
        } else {
          throw ringErr;
        }
      } else {
        throw ringErr;
      }
    }

    if (!callRow?.id) {
      callSoundManager.stopAll().catch(() => {});
      this.state.status = 'failed';
      this.state.errorMessage = 'Could not place voice call.';
      this._notify();
      setTimeout(() => this.close(), 2000);
      return;
    }

    this.state.callId = callRow.id;
    this.state.initiator = callRow.initiator || 'rider';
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
   * Enforces PRD:
   * 1. Callee validation: rejects if initiator is 'rider'.
   * 2. Calls RPC 'call_accept' FIRST before transitioning state to connected or opening active modal.
   * 3. On success, transitions UI, starts timer, and calls 'call_connected'.
   */
  async acceptIncomingCall(callRow, customerName) {
    if (!callRow?.id) return;

    if (callRow.initiator === 'rider') {
      throw new Error('Only the callee can accept an incoming call.');
    }

    // 1. MUST call RPC 'call_accept' so DB transitions status from 'ringing' to 'accepted'
    await acceptCall(callRow.id);

    // 2. Only proceed if acceptCall succeeded
    this._stopTimer();
    this._cleanupChannel();
    callSoundManager.stopAll().catch(() => {});

    this.state = {
      visible: true,
      callId: callRow.id,
      orderId: callRow.order_id,
      orderRef: null,
      customerName: customerName || 'Customer',
      status: 'accepted',
      initiator: callRow.initiator || 'customer',
      durationSeconds: 0,
      isMuted: false,
      isSpeaker: false,
      errorMessage: null,
    };
    this._notify();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

    // 3. Start timer once accepted
    this._startTimer();
    this.state.status = 'connected';
    this._notify();

    // 4. Subscribe to updates
    this.unsubscribe = subscribeToCall(callRow.id, {
      onCallUpdate: (updatedCall) => {
        this.handleCallUpdate(updatedCall);
      },
      onSignal: (signal) => {
        console.log('[ActiveCallManager] incoming signal:', signal?.kind);
      },
    });

    // 5. Mark connected in DB
    markCallConnected(callRow.id, false).catch((err) => {
      console.warn('[ActiveCallManager] markCallConnected warning:', err.message);
    });
  }

  handleCallUpdate(callRow) {
    if (!callRow || callRow.id !== this.state.callId) return;

    const newStatus = callRow.status;
    this.state.status = newStatus;

    if (newStatus === 'accepted') {
      // Call was accepted by the other party
      callSoundManager.stopAll().catch(() => {});
      if (!this.timer) {
        this._startTimer();
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      // If we initiated the call (rider), transition status to connected in DB
      if (this.state.initiator === 'rider') {
        markCallConnected(callRow.id, false).catch(() => {});
      }
    } else if (newStatus === 'connected') {
      callSoundManager.stopAll().catch(() => {});
      if (!this.timer) {
        this._startTimer();
      }
    } else if (
      newStatus === 'declined' ||
      newStatus === 'ended' ||
      newStatus === 'canceled' ||
      newStatus === 'missed' ||
      newStatus === 'failed'
    ) {
      callSoundManager.stopAll().catch(() => {});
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
    const { callId, status, initiator } = this.state;
    callSoundManager.stopAll().catch(() => {});
    this._stopTimer();

    if (callId) {
      if (status === 'ringing') {
        // Caller cancels; callee declines
        if (initiator === 'rider') {
          cancelCall(callId).catch(() => {});
        } else {
          declineCall(callId).catch(() => {});
        }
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
    callSoundManager.stopAll().catch(() => {});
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
