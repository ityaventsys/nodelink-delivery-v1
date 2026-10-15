import { useCallback, useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import ChatThread from '../../components/ChatThread';
import ReportRiderSheet from '../../components/ReportRiderSheet';
import { openRiderThread, useChatThread } from '../../lib/chat';
import { fetchAssignedRider } from '../../lib/calls';
import { supabase } from '../../lib/supabaseClient';
import { useCall } from '../../lib/callContext';
import { canCallOnOrder } from '../../components/CallButton';
import { coverChatOrder } from '../../lib/chatForeground';

const STARTERS = [
  "Hi, I'm the sender for this order.",
  'How far away are you?',
  'Please call me when you arrive.',
  'The package is ready for pickup.',
];

// Customer ↔ rider chat for one order (portal migration 0036).
// Automatically enforces view-only mode when delivery is delivered, cancelled,
// or marked closed.
export default function RiderChatScreen() {
  const {
    orderId,
    closed: closedParam,
    orderStatus: orderStatusParam,
    riderName: riderNameParam,
  } = useLocalSearchParams();
  const [order, setOrder] = useState(null);
  const [riderName, setRiderName] = useState(riderNameParam || null);
  const { startCall } = useCall();
  // null = closed; { messageId } — messageId null reports the rider as a whole.
  const [report, setReport] = useState(null);

  const currentStatus = order?.status || orderStatusParam;
  const isDeliveryDone =
    currentStatus === 'delivered' ||
    currentStatus === 'cancelled' ||
    currentStatus === 'failed' ||
    currentStatus === 'returned';
  const isClosed =
    closedParam === '1' ||
    closedParam === 'true' ||
    Boolean(isDeliveryDone);

  // Load order status to enforce view-only lock for delivered/terminal orders
  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    supabase
      .from('orders')
      .select('id, status, assigned_rider_id')
      .eq('id', orderId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled && data) {
          setOrder(data);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  // The conversation is on screen — no system notification for its pushes.
  useEffect(() => coverChatOrder(orderId), [orderId]);

  // Real rider name for the incoming bubbles (Track doesn't pass one).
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
        ? openRiderThread(orderId, { closed: isClosed })
        : Promise.resolve({ thread: null, error: 'No order selected.' }),
    [orderId, isClosed]
  );

  const chat = useChatThread(open);

  const handleCall =
    !isClosed && order && canCallOnOrder(order)
      ? () => startCall(order)
      : undefined;

  return (
    <>
      <ChatThread
        {...chat}
        peerTitle={riderName || 'Your Courier'}
        peerSubtitle={isClosed ? 'Delivery completed · View-only' : 'Live Delivery Chat · Active'}
        peerRole="COURIER"
        onCall={handleCall}
        incomingLabel={riderName || 'Courier'}
        emptyText={
          isClosed
            ? 'No messages were exchanged on this delivery.'
            : 'Say hello to your courier — messages appear here in real time.'
        }
        starters={isClosed ? [] : STARTERS}
        closed={isClosed || Boolean(chat.closed)}
        closedNote="This delivery is complete. You can read the conversation but can't send new messages."
        reportLabel="Report rider"
        onReport={orderId ? () => setReport({ messageId: null }) : undefined}
        onReportMessage={
          orderId
            ? (msg) => {
                // Only a message the rider sent can be reported (portal 0118).
                if (msg.sender_role === 'rider') setReport({ messageId: msg.id });
              }
            : undefined
        }
      />
      <ReportRiderSheet
        visible={Boolean(report)}
        orderId={orderId}
        chatMessageId={report?.messageId ?? null}
        onClose={() => setReport(null)}
      />
    </>
  );
}
