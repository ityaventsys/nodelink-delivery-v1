import { useCallback, useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import ChatThread from '../../components/ChatThread';
import { openRiderThread, useChatThread } from '../../lib/chat';
import { fetchAssignedRider } from '../../lib/calls';

const STARTERS = [
  "Hi, I'm the sender for this order.",
  'How far away are you?',
  'Please call me when you arrive.',
  'The package is ready for pickup.',
];

// Customer ↔ rider chat for one order (portal migration 0036). Same engine as
// the node-agent chat — `openRiderThread` → `chat_open_rider_thread`, then
// `useChatThread` handles history / realtime / send.
//
// Reached from Track two ways:
//   - active delivery → "Message your rider" (full read/write)
//   - finished delivery, ≤ 7 days → "View conversation" with `closed=1` (the
//     transcript is still readable but every write RPC rejects it, so the
//     composer is hidden). After the 7-day purge (0037) the RPC raises
//     "no longer available" and ChatThread shows that as an error.
export default function RiderChatScreen() {
  const { orderId, closed: closedParam, riderName: riderNameParam } = useLocalSearchParams();
  const closed = closedParam === '1';
  const [riderName, setRiderName] = useState(riderNameParam || null);

  // Real rider name for the incoming bubbles (Track doesn't pass one).
  // `order_assigned_rider` only returns a row while the order is active, so
  // this fills in for live deliveries and silently no-ops for closed ones.
  useEffect(() => {
    if (!orderId || riderNameParam) return;
    let cancelled = false;
    fetchAssignedRider(orderId).then(({ data }) => {
      if (!cancelled && data?.name) setRiderName(data.name);
    });
    return () => {
      cancelled = true;
    };
  }, [orderId, riderNameParam]);

  const open = useCallback(
    () =>
      orderId
        ? openRiderThread(orderId, { closed })
        : Promise.resolve({ thread: null, error: 'No order selected.' }),
    [orderId, closed]
  );

  const chat = useChatThread(open);

  return (
    <ChatThread
      title={closed ? 'Conversation with rider' : 'Message your rider'}
      incomingLabel={riderName || 'Rider'}
      emptyText={
        closed
          ? 'No messages were exchanged on this delivery.'
          : 'Say hello to your rider — messages appear here in real time.'
      }
      starters={STARTERS}
      closedNote="This delivery is complete. You can read the conversation but can't send new messages."
      {...chat}
    />
  );
}
