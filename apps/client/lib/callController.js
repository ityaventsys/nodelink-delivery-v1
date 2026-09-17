import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import InCallManager from 'react-native-incall-manager';
import {
  CALL_PHASE,
  CALL_STATUS,
  SIGNAL_KIND,
  RING_TIMEOUT_MS,
  callReducer,
  initialCallState,
  isTerminalCallStatus,
} from '@nodelink/shared';
import {
  callRing,
  callAccept,
  callDecline,
  callCancel,
  callConnected,
  callHangup,
  sendSignal,
  fetchAssignedRider,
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
} from './rtc/peer';
import { openCallChannels } from './rtc/signaling';
import { callSoundManager } from './callSoundManager';

// Orchestrates one voice call for the client app: the @nodelink/shared state
// machine + the RTCPeerConnection + the two Realtime channels + the 45s ring
// timers + audio routing (InCallManager). One instance, owned by
// lib/callContext.js.
//
// FOREGROUND ONLY for now — the callee only sees an incoming call while the
// app is open and subscribed. CallKeep / VoIP push is the deferred follow-up
// (see DEVELOPMENT.md → "Voice calls").

const ic = (fn) => {
  try {
    fn();
  } catch {
    /* InCallManager is native + best-effort; never let it break a call */
  }
};

export function useCallController() {
  const [state, dispatch] = useReducer(callReducer, initialCallState);

  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [remoteStream, setRemoteStream] = useState(null);
  const [riderInfo, setRiderInfo] = useState(null); // order_assigned_rider row

  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const channelsRef = useRef(null);
  const callIdRef = useRef(null);
  const isCallerRef = useRef(false);

  const pendingRef = useRef({ offer: null, ice: [] });
  const remoteSetRef = useRef(false);
  const connectedSentRef = useRef(false);
  const iceRestartedRef = useRef(false);
  const tornDownRef = useRef(false);

  const ringTimerRef = useRef(null);
  const endTimerRef = useRef(null);
  const elapsedTimerRef = useRef(null);
  const startedAtRef = useRef(0);

  const clearTimers = () => {
    [ringTimerRef, endTimerRef, elapsedTimerRef].forEach((r) => {
      if (r.current) {
        clearTimeout(r.current);
        clearInterval(r.current);
        r.current = null;
      }
    });
  };

  // --- teardown ---------------------------------------------------------

  const teardown = useCallback(() => {
    if (tornDownRef.current) return;
    tornDownRef.current = true;

    clearTimers();
    teardownPeer(pcRef.current, localStreamRef.current);
    channelsRef.current?.close();
    callSoundManager.stopAll().catch(() => {});
    ic(() => InCallManager.stopRingtone());
    ic(() => InCallManager.stopRingback());
    ic(() => InCallManager.setKeepScreenOn(false));
    ic(() => InCallManager.stop());

    pcRef.current = null;
    localStreamRef.current = null;
    channelsRef.current = null;
    callIdRef.current = null;
    isCallerRef.current = false;
    pendingRef.current = { offer: null, ice: [] };
    remoteSetRef.current = false;
    connectedSentRef.current = false;
    iceRestartedRef.current = false;

    setMuted(false);
    setSpeaker(false);
    setElapsedMs(0);
    setRemoteStream(null);
    setRiderInfo(null);

    // Hold the terminal card briefly, then reset to idle.
    endTimerRef.current = setTimeout(() => dispatch({ type: 'RESET' }), 2500);
  }, []);

  // Rider name / bike / plate for the call UI (portal RPC order_assigned_rider).
  // Best-effort — the overlay falls back to "Your rider" if it's null.
  const loadRiderInfo = useCallback(async (orderId) => {
    if (!orderId) return;
    const { data } = await fetchAssignedRider(orderId);
    if (data) setRiderInfo(data);
  }, []);

  // --- signaling in ----------------------------------------------------

  const flushPendingIce = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || !remoteSetRef.current) return;
    const queued = pendingRef.current.ice;
    pendingRef.current.ice = [];
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(toIceCandidate(cand));
      } catch (e) {
        console.warn('[call] addIceCandidate (flush) failed:', e?.message || e);
      }
    }
  }, []);

  const applyOffer = useCallback(
    async (payload) => {
      const pc = pcRef.current;
      if (!pc) {
        pendingRef.current.offer = payload;
        return;
      }
      try {
        await pc.setRemoteDescription(toSessionDescription(payload));
        remoteSetRef.current = true;
        await flushPendingIce();

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(
          toSessionDescription({ type: answer.type, sdp: mungeOpus(answer.sdp) })
        );
        if (callIdRef.current) {
          await sendSignal(callIdRef.current, SIGNAL_KIND.ANSWER, pc.localDescription);
        }
      } catch (e) {
        console.warn('[call] applyOffer failed:', e?.message || e);
      }
    },
    [flushPendingIce]
  );

  const handleSignal = useCallback(
    async (row) => {
      const { kind, payload } = row;
      const pc = pcRef.current;

      if (kind === SIGNAL_KIND.BYE) {
        dispatch({ type: 'LOCAL_END', label: 'Call ended' });
        teardown();
        return;
      }
      if (kind === SIGNAL_KIND.OFFER) {
        await applyOffer(payload);
        return;
      }
      if (kind === SIGNAL_KIND.ANSWER) {
        if (!pc) return;
        try {
          await pc.setRemoteDescription(toSessionDescription(payload));
          remoteSetRef.current = true;
          await flushPendingIce();
        } catch (e) {
          console.warn('[call] setRemoteDescription(answer) failed:', e?.message || e);
        }
        return;
      }
      if (kind === SIGNAL_KIND.ICE) {
        if (!pc || !remoteSetRef.current) {
          pendingRef.current.ice.push(payload);
          return;
        }
        try {
          await pc.addIceCandidate(toIceCandidate(payload));
        } catch (e) {
          console.warn('[call] addIceCandidate failed:', e?.message || e);
        }
      }
    },
    [applyOffer, flushPendingIce, teardown]
  );

  // --- calls row updates ----------------------------------------------

  const handleCallRow = useCallback(
    (row) => {
      if (!row || (callIdRef.current && row.id !== callIdRef.current)) return;
      dispatch({ type: 'CALL_ROW', call: row });

      if (row.status === CALL_STATUS.ACCEPTED && isCallerRef.current) {
        if (ringTimerRef.current) {
          clearTimeout(ringTimerRef.current);
          ringTimerRef.current = null;
        }
        ic(() => InCallManager.stopRingback());
      }
      if (isTerminalCallStatus(row.status)) {
        teardown();
      }
    },
    [teardown]
  );

  // --- peer wiring ---------------------------------------------------

  const onConnectionState = useCallback(
    async (connState) => {
      const pc = pcRef.current;
      if (!pc || tornDownRef.current) return;

      if (connState === 'connected') {
        callSoundManager.stopAll().catch(() => {});
        ic(() => InCallManager.stopRingback());
        ic(() => InCallManager.stopRingtone());
        ic(() => InCallManager.setKeepScreenOn(true));

        if (!connectedSentRef.current && callIdRef.current) {
          connectedSentRef.current = true;
          const relay = await detectRelayUsed(pc);
          callConnected(callIdRef.current, relay);
        }
        dispatch({ type: 'PEER_CONNECTED' });

        startedAtRef.current = Date.now();
        if (!elapsedTimerRef.current) {
          elapsedTimerRef.current = setInterval(
            () => setElapsedMs(Date.now() - startedAtRef.current),
            1000
          );
        }
        return;
      }

      if (connState === 'failed') {
        // One ICE-restart attempt from the caller, then give up.
        if (isCallerRef.current && !iceRestartedRef.current) {
          iceRestartedRef.current = true;
          try {
            pc.restartIce?.();
            const offer = await pc.createOffer({ iceRestart: true });
            await pc.setLocalDescription(
              toSessionDescription({ type: offer.type, sdp: mungeOpus(offer.sdp) })
            );
            if (callIdRef.current) {
              await sendSignal(callIdRef.current, SIGNAL_KIND.OFFER, pc.localDescription);
            }
            return;
          } catch (e) {
            console.warn('[call] ICE restart failed:', e?.message || e);
          }
        }
        if (callIdRef.current) callHangup(callIdRef.current, 'failed');
        dispatch({ type: 'PEER_LOST' });
        teardown();
        return;
      }

      if (connState === 'closed') {
        dispatch({ type: 'PEER_LOST' });
        teardown();
      }
    },
    [teardown]
  );

  const buildPeer = useCallback(async () => {
    const { iceServers } = await getIceServers();
    const pc = createPeer({
      iceServers,
      onIceCandidate: (cand) => {
        if (callIdRef.current) sendSignal(callIdRef.current, SIGNAL_KIND.ICE, cand);
      },
      onRemoteStream: (stream) => {
        setRemoteStream(stream);
        ic(() => InCallManager.start({ media: 'audio' }));
      },
      onConnectionState,
    });
    pcRef.current = pc;

    const stream = await getLocalAudioStream();
    localStreamRef.current = stream;
    attachLocalStream(pc, stream);
    return pc;
  }, [onConnectionState]);

  // --- public actions ----------------------------------------------

  const startCall = useCallback(
    async (order) => {
      if (state.phase !== CALL_PHASE.IDLE || !order?.id) return { ok: false };
      tornDownRef.current = false;
      isCallerRef.current = true;

      // '_DTMF_' plays through Android's ToneGenerator (TONE_CDMA_NETWORK_USA_RINGBACK)
      // — an OS-level tone with a decaying volume envelope baked into that
      // specific tone definition (confirmed loud-then-fading on real devices,
      // not an app-side bug: InCallManagerModule.java's myToneGenerator calls
      // tg.startTone() exactly once, no app loop or ducking involved).
      // '_DEFAULT_' plays through a real looping MediaPlayer instead — same
      // stable-volume mechanism already used for the callee's incoming
      // startRingtone('_DEFAULT_') below, which has no such issue.
      ic(() => InCallManager.start({ media: 'audio' }));
      callSoundManager.playDialing().catch(() => {});

      const { data: call, error } = await callRing(order.id);
      if (error || !call?.id) {
        callSoundManager.stopAll().catch(() => {});
        ic(() => InCallManager.stop());
        isCallerRef.current = false;
        return { ok: false, error: error || 'Could not start the call.' };
      }
      callIdRef.current = call.id;
      dispatch({ type: 'START_OUTGOING', call, order });
      loadRiderInfo(order.id);

      channelsRef.current = await openCallChannels(call.id, 'customer', {
        onCallUpdate: handleCallRow,
        onSignal: handleSignal,
      });

      try {
        const pc = await buildPeer();
        const offer = await pc.createOffer({});
        await pc.setLocalDescription(
          toSessionDescription({ type: offer.type, sdp: mungeOpus(offer.sdp) })
        );
        await sendSignal(call.id, SIGNAL_KIND.OFFER, pc.localDescription);
      } catch (e) {
        console.warn('[call] outgoing setup failed:', e?.message || e);
        callHangup(call.id, 'failed');
        dispatch({ type: 'PEER_LOST' });
        teardown();
        return { ok: false, error: 'Could not access the microphone.' };
      }

      ringTimerRef.current = setTimeout(() => {
        callCancel(call.id);
        dispatch({ type: 'RING_TIMEOUT' });
        teardown();
      }, RING_TIMEOUT_MS);

      return { ok: true };
    },
    [state.phase, handleCallRow, handleSignal, buildPeer, teardown, loadRiderInfo]
  );

  // Called by callContext when a `ringing` row we're the callee of arrives.
  const onIncoming = useCallback(
    async (call) => {
      if (state.phase !== CALL_PHASE.IDLE || !call?.id) return;
      if (call.initiator === 'customer') return; // our own outgoing echo
      tornDownRef.current = false;
      isCallerRef.current = false;
      callIdRef.current = call.id;
      dispatch({ type: 'INCOMING', call, role: 'customer' });
      loadRiderInfo(call.order_id);

      callSoundManager.playRingtone().catch(() => {});
      ic(() => InCallManager.startRingtone('_DEFAULT_'));

      channelsRef.current = await openCallChannels(call.id, 'customer', {
        onCallUpdate: handleCallRow,
        onSignal: handleSignal,
      });

      ringTimerRef.current = setTimeout(() => {
        callDecline(call.id);
        dispatch({ type: 'RING_TIMEOUT' });
        teardown();
      }, RING_TIMEOUT_MS);
    },
    [state.phase, handleCallRow, handleSignal, teardown, loadRiderInfo]
  );

  // Picks up a call this JS session never saw `onIncoming()` for — a fresh
  // cold start after the user answered from the native CallKeep/notification
  // UI while the app was backgrounded/killed (see callContext.js's CallKeep
  // `answerCall` listener and its post-`getInitialEvents()` replay path), or
  // the app-foreground catch-up query finding an already-`accepted` row.
  // Drives the state machine straight to CONNECTING — the same two
  // dispatches `accept()` uses (INCOMING then ACCEPT_LOCAL), just without
  // the ringtone/ring-timer since there was never an in-JS ringing phase to
  // show. Only calls `callAccept()` itself if the row is still `ringing`
  // (i.e. nothing else — a CallKeep event handled purely at the RPC level —
  // already flipped it), so this is safe to call speculatively.
  const resumeCall = useCallback(
    async (call) => {
      if (state.phase !== CALL_PHASE.IDLE || !call?.id) return;
      tornDownRef.current = false;
      isCallerRef.current = false;
      callIdRef.current = call.id;
      dispatch({ type: 'INCOMING', call, role: 'customer' });
      dispatch({ type: 'ACCEPT_LOCAL' });
      loadRiderInfo(call.order_id);

      if (call.status === CALL_STATUS.RINGING) {
        await callAccept(call.id);
      }

      channelsRef.current = await openCallChannels(call.id, 'customer', {
        onCallUpdate: handleCallRow,
        onSignal: handleSignal,
      });

      try {
        await buildPeer();
        if (pendingRef.current.offer) {
          const offer = pendingRef.current.offer;
          pendingRef.current.offer = null;
          await applyOffer(offer);
        }
      } catch (e) {
        console.warn('[call] resume setup failed:', e?.message || e);
        callHangup(callIdRef.current, 'failed');
        dispatch({ type: 'PEER_LOST' });
        teardown();
      }
    },
    [state.phase, handleCallRow, handleSignal, buildPeer, applyOffer, teardown, loadRiderInfo]
  );

  const accept = useCallback(async () => {
    if (state.phase !== CALL_PHASE.INCOMING_RINGING || !callIdRef.current) return;
    if (ringTimerRef.current) {
      clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    ic(() => InCallManager.stopRingtone());
    dispatch({ type: 'ACCEPT_LOCAL' });

    await callAccept(callIdRef.current);
    try {
      await buildPeer();
      if (pendingRef.current.offer) {
        const offer = pendingRef.current.offer;
        pendingRef.current.offer = null;
        await applyOffer(offer);
      }
    } catch (e) {
      console.warn('[call] accept setup failed:', e?.message || e);
      callHangup(callIdRef.current, 'failed');
      dispatch({ type: 'PEER_LOST' });
      teardown();
    }
  }, [state.phase, buildPeer, applyOffer, teardown]);

  const decline = useCallback(async () => {
    if (!callIdRef.current) return;
    callDecline(callIdRef.current);
    dispatch({ type: 'LOCAL_END', label: 'Call declined' });
    teardown();
  }, [teardown]);

  const hangup = useCallback(
    async (reason = 'hangup') => {
      const id = callIdRef.current;
      const phase = state.phase;
      if (id) {
        if (phase === CALL_PHASE.OUTGOING_RINGING) callCancel(id);
        else callHangup(id, reason);
        sendSignal(id, SIGNAL_KIND.BYE, {});
      }
      dispatch({
        type: 'LOCAL_END',
        label: phase === CALL_PHASE.OUTGOING_RINGING ? 'Call canceled' : 'Call ended',
      });
      teardown();
    },
    [state.phase, teardown]
  );

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMuted(next);
  }, [muted]);

  const toggleSpeaker = useCallback(() => {
    const next = !speaker;
    ic(() => InCallManager.setForceSpeakerphoneOn(next));
    setSpeaker(next);
  }, [speaker]);

  // Clean up if the provider unmounts mid-call (e.g. sign-out).
  useEffect(() => () => teardown(), [teardown]);

  return {
    phase: state.phase,
    call: state.call,
    order: state.order,
    endLabel: state.endLabel,
    muted,
    speaker,
    elapsedMs,
    remoteStream,
    riderInfo,
    startCall,
    onIncoming,
    resumeCall,
    accept,
    decline,
    hangup,
    toggleMute,
    toggleSpeaker,
  };
}
