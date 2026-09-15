// Voice-call state machine + vocabulary, shared between the client and rider
// apps. PURE — no imports, no react-native, no supabase. The RN/WebRTC/Supabase
// glue lives in each app's `lib/` (client: `lib/calls.js`, `lib/rtc/*`,
// `lib/callController.js`). This file is the one piece both apps run verbatim.
//
// Backend: portal migration 0033 (`calls`, `call_signals`, `device_tokens`,
// the `call_*` RPCs). `calls.status` is the source of truth for where a call
// is; the local `phase` below is derived from it plus the few things only the
// device knows (peer connected, user tapped accept, ring timed out).

// `calls.status` values, straight from the migration.
export const CALL_STATUS = {
  RINGING: 'ringing',
  ACCEPTED: 'accepted',
  CONNECTED: 'connected',
  ENDED: 'ended',
  DECLINED: 'declined',
  MISSED: 'missed',
  CANCELED: 'canceled',
  FAILED: 'failed',
};

export const TERMINAL_CALL_STATUSES = [
  CALL_STATUS.ENDED,
  CALL_STATUS.DECLINED,
  CALL_STATUS.MISSED,
  CALL_STATUS.CANCELED,
  CALL_STATUS.FAILED,
];

export const isTerminalCallStatus = (s) => TERMINAL_CALL_STATUSES.includes(s);

// `call_signals.kind`.
export const SIGNAL_KIND = {
  OFFER: 'offer',
  ANSWER: 'answer',
  ICE: 'ice',
  BYE: 'bye',
  RENEGOTIATE: 'renegotiate',
};

// Local UI phase — a superset of the wire statuses, split so the caller and
// callee "ringing" screens can differ and so "connecting" (accepted, peer not
// up yet) is visible.
export const CALL_PHASE = {
  IDLE: 'idle',
  OUTGOING_RINGING: 'outgoing_ringing',
  INCOMING_RINGING: 'incoming_ringing',
  CONNECTING: 'connecting',
  ACTIVE: 'active',
  ENDED: 'ended', // brief terminal card before returning to idle
};

// Caller: this long in `ringing` with no `accepted` → give up. Callee: this
// long showing the incoming screen with no user action → auto-decline. The
// server sweeper (`expire_stale_calls`) is the backstop at 60s/90s.
export const RING_TIMEOUT_MS = 45000;

// Which side of a call this session is. Client app is always 'customer';
// the rider app passes its `current_rider_id()` value as `riderId`.
export function resolveRole(call, { uid, riderId } = {}) {
  if (!call) return null;
  if (uid && call.customer_id === uid) return 'customer';
  if (riderId && call.rider_id === riderId) return 'rider';
  return null;
}

// Human label for a terminal status, shown on the brief "ended" card.
export function endLabelFor(status, { noAnswer = false } = {}) {
  if (noAnswer) return 'No answer';
  switch (status) {
    case CALL_STATUS.DECLINED:
      return 'Call declined';
    case CALL_STATUS.MISSED:
      return 'No answer';
    case CALL_STATUS.CANCELED:
      return 'Call canceled';
    case CALL_STATUS.FAILED:
      return 'Call failed';
    default:
      return 'Call ended';
  }
}

export const initialCallState = {
  phase: CALL_PHASE.IDLE,
  call: null, // latest `calls` row snapshot
  order: null, // the order the call is on, when we started it
  role: null, // 'customer' | 'rider'
  endLabel: null,
  peerConnected: false,
};

// Map a `calls` row status to a phase, respecting local knowledge (whether the
// peer media is up yet).
function phaseFromStatus(status, { peerConnected }) {
  switch (status) {
    case CALL_STATUS.RINGING:
      return null; // caller/callee decides its own ringing phase
    case CALL_STATUS.ACCEPTED:
      return peerConnected ? CALL_PHASE.ACTIVE : CALL_PHASE.CONNECTING;
    case CALL_STATUS.CONNECTED:
      return CALL_PHASE.ACTIVE;
    default:
      return isTerminalCallStatus(status) ? CALL_PHASE.ENDED : null;
  }
}

/**
 * @param {typeof initialCallState} state
 * @param {{ type: string, [k: string]: any }} event
 */
export function callReducer(state, event) {
  switch (event.type) {
    // Local: user placed a call. `call` is the fresh `ringing` row from call_ring.
    case 'START_OUTGOING':
      return {
        ...initialCallState,
        phase: CALL_PHASE.OUTGOING_RINGING,
        call: event.call,
        order: event.order ?? null,
        role: event.role ?? 'customer',
      };

    // A `ringing` row we're the callee of arrived (INSERT or push).
    case 'INCOMING':
      if (state.phase !== CALL_PHASE.IDLE) return state; // already in a call — ignore
      return {
        ...initialCallState,
        phase: CALL_PHASE.INCOMING_RINGING,
        call: event.call,
        role: event.role ?? 'customer',
      };

    // Local: callee tapped Accept (before the row UPDATE round-trips).
    case 'ACCEPT_LOCAL':
      if (state.phase !== CALL_PHASE.INCOMING_RINGING) return state;
      return { ...state, phase: CALL_PHASE.CONNECTING };

    // Fresh `calls` row snapshot (realtime UPDATE or a resync SELECT).
    case 'CALL_ROW': {
      const row = event.call;
      if (!row || (state.call && row.id !== state.call.id)) return state;
      const next = { ...state, call: row };
      if (isTerminalCallStatus(row.status)) {
        return {
          ...next,
          phase: CALL_PHASE.ENDED,
          endLabel: endLabelFor(row.status),
          peerConnected: false,
        };
      }
      const mapped = phaseFromStatus(row.status, state);
      return mapped ? { ...next, phase: mapped } : next;
    }

    // Local: RTCPeerConnection reached 'connected'.
    case 'PEER_CONNECTED':
      return { ...state, peerConnected: true, phase: CALL_PHASE.ACTIVE };

    // Local: peer connection failed/closed and ICE restart didn't recover.
    case 'PEER_LOST':
      return {
        ...state,
        phase: CALL_PHASE.ENDED,
        endLabel: endLabelFor(CALL_STATUS.FAILED),
        peerConnected: false,
      };

    // Local: ring timer elapsed (caller or callee).
    case 'RING_TIMEOUT':
      if (
        state.phase !== CALL_PHASE.OUTGOING_RINGING &&
        state.phase !== CALL_PHASE.INCOMING_RINGING
      ) {
        return state;
      }
      return {
        ...state,
        phase: CALL_PHASE.ENDED,
        endLabel: endLabelFor(CALL_STATUS.MISSED, { noAnswer: true }),
      };

    // Local: user hung up / canceled / declined.
    case 'LOCAL_END':
      return {
        ...state,
        phase: CALL_PHASE.ENDED,
        endLabel: event.label ?? endLabelFor(CALL_STATUS.ENDED),
        peerConnected: false,
      };

    // Dismiss the terminal card, back to idle.
    case 'RESET':
      return initialCallState;

    default:
      return state;
  }
}
