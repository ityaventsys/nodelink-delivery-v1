import { createContext, useContext, useEffect, useRef } from 'react';
import { supabase } from './supabaseClient';
import { CALL_STATUS } from '@nodelink/shared';
import { useCallController } from './callController';
import CallOverlay from '../components/CallOverlay';

// App-wide voice-call state. Mounted once in app/_layout.js, above the router,
// so an incoming call surfaces on any screen and an active call survives
// navigation. Renders <CallOverlay> itself.
//
// FOREGROUND ONLY: the incoming-call listener is a Realtime subscription on
// `calls` INSERTs where this user is the customer. It only fires while the app
// is open. Waking a killed phone needs VoIP push + CallKeep — the deferred
// follow-up (DEVELOPMENT.md → "Voice calls").

const CallContext = createContext(null);

export function CallProvider({ children }) {
  const controller = useCallController();
  const onIncomingRef = useRef(controller.onIncoming);
  onIncomingRef.current = controller.onIncoming;

  useEffect(() => {
    let channel = null;
    let cancelled = false;

    async function subscribe(userId) {
      if (!userId) return;
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.access_token) supabase.realtime.setAuth(session.access_token);
      if (cancelled) return;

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
            if (row?.status === CALL_STATUS.RINGING) onIncomingRef.current?.(row);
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
