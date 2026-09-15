import { supabase } from '../supabaseClient';
import { fetchCall, fetchSignals } from '../calls';

// Realtime channels for a live voice call (migration 0033):
//   1. `calls` row      — postgres_changes UPDATE, id=eq.<call_id>. Source of
//                          truth for call state.
//   2. `call_signals`   — postgres_changes INSERT, call_id=eq.<call_id>. On
//                          subscribe, SELECT the backlog first (sees offer + early ICE),
//                          remember last id, then apply only rows from the other role.

/**
 * @param {string} callId
 * @param {'customer'|'rider'} myRole
 * @param {{ onCallUpdate: (row) => void, onSignal: (row) => void }} handlers
 * @returns {Promise<{ resync: () => Promise<void>, close: () => void }>}
 */
export async function openCallChannels(callId, myRole, { onCallUpdate, onSignal }) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (session?.access_token) supabase.realtime.setAuth(session.access_token);

  let lastSignalId = 0;
  const seen = new Set();

  const applySignal = (row) => {
    if (!row) return;
    if (row.id != null) lastSignalId = Math.max(lastSignalId, row.id);
    if (row.from_role === myRole || seen.has(row.id)) return;
    seen.add(row.id);
    onSignal?.(row);
  };

  // Drain the backlog before subscribing so nothing is missed
  const { data: backlog } = await fetchSignals(callId, 0);
  (backlog ?? []).forEach(applySignal);

  const channel = supabase
    .channel(`call:${callId}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'calls', filter: `id=eq.${callId}` },
      ({ new: row }) => onCallUpdate?.(row)
    )
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'call_signals', filter: `call_id=eq.${callId}` },
      ({ new: row }) => applySignal(row)
    )
    .subscribe();

  return {
    async resync() {
      const { data: rows } = await fetchSignals(callId, lastSignalId);
      (rows ?? []).forEach(applySignal);
      const { data: row } = await fetchCall(callId);
      if (row) onCallUpdate?.(row);
    },
    close() {
      supabase.removeChannel(channel);
    },
  };
}
