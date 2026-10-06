import { createContext, useContext, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import notifee, { EventType } from '@notifee/react-native';
import { supabase } from './supabaseClient';
import { CALL_STATUS, CALL_PHASE, isTerminalCallStatus } from '@nodelink/shared';
import { useCallController } from './callController';
import { fetchCall, callDecline, callHangup } from './calls';
import RNCallKeep, { setupCallKeep } from './callKeep';
import { dismissIncomingCallNotification } from './incomingCallNotification';
import CallOverlay from '../components/CallOverlay';

// App-wide voice-call state. Mounted once in app/_layout.js, above the router,
// so an incoming call surfaces on any screen and an active call survives
// navigation. Renders <CallOverlay> itself.
//
// Android background/lock-screen calling (2026-09-14): the Realtime `calls`
// INSERT subscription below still only fires while the app's JS is alive —
// that hasn't changed. What's new is everything downstream of a real FCM
// push (lib/push.js's background handler → CallKeep.displayIncomingCall +
// the notifee full-screen notification), and the reconciliation this file
// now does so the in-app UI catches up correctly regardless of *how* the
// call was answered/declined (in-app button, CallKeep/Bluetooth, or the
// notification's own Answer/Decline actions) or *when* this JS session
// first saw it (already ringing, or answered before this session existed
// at all — see resumeCall() in callController.js).

const CallContext = createContext(null);

export function CallProvider({ children }) {
  const controller = useCallController();
  const controllerRef = useRef(controller);
  controllerRef.current = controller;

  // --- Realtime: brand-new `ringing` rows, foreground-fast-path -------

  useEffect(() => {
    let channel = null;
    let cancelled = false;
    // The initial getSession() and onAuthStateChange's INITIAL_SESSION both call
    // subscribe() at startup. supabase.channel() hands back the existing channel
    // for a topic, so the slower call would add a listener to one that is already
    // subscribed, which throws. Only the latest call may go on to subscribe.
    let latestAttempt = 0;

    async function subscribe(userId) {
      const attempt = ++latestAttempt;
      if (!userId) return;
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled || attempt !== latestAttempt) return;
      if (session?.access_token) supabase.realtime.setAuth(session.access_token);
      teardown();

      channel = supabase
        .channel(`incoming-calls:${userId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'calls',
            filter: `customer_id=eq.${userId}`,
          },
          ({ new: row }) => {
            if (row?.status === CALL_STATUS.RINGING) controllerRef.current.onIncoming?.(row);
          }
        )
        .subscribe();
    }

    function teardown() {
      if (channel) {
        supabase.removeChannel(channel);
        channel = null;
      }
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!cancelled) subscribe(session?.user?.id);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      teardown();
      subscribe(session?.user?.id);
    });

    return () => {
      cancelled = true;
      teardown();
      sub?.subscription?.unsubscribe();
    };
  }, []);

  // --- Catch-up: reconcile with the DB directly on mount + app-foreground
  // (covers a missed/never-delivered Realtime event, and a call answered
  // from the native UI while this JS session didn't exist yet or was
  // backgrounded when it happened) ------------------------------------

  useEffect(() => {
    async function catchUp() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const c = controllerRef.current;
      if (c.phase !== CALL_PHASE.IDLE) return; // already tracking something

      const { data } = await supabase
        .from('calls')
        .select('*')
        .eq('customer_id', user.id)
        .in('status', [CALL_STATUS.RINGING, CALL_STATUS.ACCEPTED, CALL_STATUS.CONNECTED])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!data) return;
      if (data.status === CALL_STATUS.RINGING) c.onIncoming(data);
      else c.resumeCall(data);
    }

    catchUp();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') catchUp();
    });
    return () => sub.remove();
  }, []);

  // --- CallKeep: setup + answerCall/endCall, the single funnel every
  // answer/decline path (in-app button, Bluetooth, the notifee actions
  // below) ultimately drives through -----------------------------------

  useEffect(() => {
    let answerListener;
    let endListener;
    let cancelled = false;

    async function resolveAndAnswer(callUUID) {
      const c = controllerRef.current;
      if (c.phase === CALL_PHASE.INCOMING_RINGING && c.call?.id === callUUID) {
        c.accept();
        return;
      }
      if (c.phase !== CALL_PHASE.IDLE) return; // mid some other call already
      const { data } = await fetchCall(callUUID);
      if (data && !isTerminalCallStatus(data.status)) c.resumeCall(data);
    }

    async function resolveAndEnd(callUUID) {
      const c = controllerRef.current;
      if (c.call?.id === callUUID) {
        if (c.phase === CALL_PHASE.INCOMING_RINGING) c.decline();
        else if (c.phase !== CALL_PHASE.IDLE) c.hangup();
        return;
      }
      // Never touched by this JS session (e.g. declined from the
      // notification before the app ever opened) — nothing local to tear
      // down, just tell the server directly.
      const { data } = await fetchCall(callUUID);
      if (!data || isTerminalCallStatus(data.status)) return;
      if (data.status === CALL_STATUS.RINGING) callDecline(callUUID);
      else callHangup(callUUID, 'hangup');
    }

    setupCallKeep().then(async () => {
      if (cancelled) return;
      answerListener = RNCallKeep.addEventListener('answerCall', ({ callUUID }) => {
        dismissIncomingCallNotification(callUUID);
        resolveAndAnswer(callUUID);
      });
      endListener = RNCallKeep.addEventListener('endCall', ({ callUUID }) => {
        dismissIncomingCallNotification(callUUID);
        resolveAndEnd(callUUID);
      });

      // Replays anything CallKeep buffered before these listeners existed
      // — the cold-start-answered-from-a-killed-app case.
      const initial = await RNCallKeep.getInitialEvents();
      RNCallKeep.clearInitialEvents();
      for (const { name, data } of initial ?? []) {
        if (name === 'RNCallKeepPerformAnswerCallAction') resolveAndAnswer(data.callUUID);
        else if (name === 'RNCallKeepPerformEndCallAction') resolveAndEnd(data.callUUID);
      }
    });

    return () => {
      cancelled = true;
      answerListener?.remove();
      endListener?.remove();
    };
  }, []);

  // --- notifee: the notification's own Answer/Decline actions route
  // INTO CallKeep, not around it — same funnel as above either way ------

  useEffect(() => {
    return notifee.onForegroundEvent(({ type, detail }) => {
      if (type !== EventType.ACTION_PRESS) return;
      const callId = detail.notification?.data?.call_id;
      if (!callId) return;
      if (detail.pressAction?.id === 'answer') RNCallKeep.answerIncomingCall(callId);
      else if (detail.pressAction?.id === 'decline') RNCallKeep.rejectCall(callId);
    });
  }, []);

  return (
    <CallContext.Provider value={controller}>
      {children}
      <CallOverlay call={controller} />
    </CallContext.Provider>
  );
}

/**
 * @returns {ReturnType<typeof useCallController>}
 */
export function useCall() {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall must be used inside <CallProvider> — see app/_layout.js');
  return ctx;
}
