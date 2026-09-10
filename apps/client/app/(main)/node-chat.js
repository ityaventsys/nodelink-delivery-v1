import { useCallback } from 'react';
import { useLocalSearchParams } from 'expo-router';
import ChatThread from '../../components/ChatThread';
import { openNodeThread, useChatThread } from '../../lib/chat';

const STARTERS = [
  'Hello, I need help with a delivery.',
  'Is a rider available right now?',
  'I have a question about pickup at this node.',
  'What time do you close today?',
];

export default function NodeChatScreen() {
  const { nodeId, nodeName, orderId } = useLocalSearchParams();

  const open = useCallback(
    () =>
      nodeId
        ? openNodeThread(nodeId, orderId ?? null)
        : Promise.resolve({ thread: null, error: 'No service node to message.' }),
    [nodeId, orderId]
  );

  const chat = useChatThread(open);

  return (
    <ChatThread
      title={nodeName ? `Message · ${nodeName}` : 'Message node'}
      incomingLabel="Node agent"
      emptyText={`Send a message to the agents at ${nodeName || 'this node'} — they'll reply here.`}
      starters={STARTERS}
      {...chat}
    />
  );
}
