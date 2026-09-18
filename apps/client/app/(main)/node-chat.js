import { useCallback } from 'react';
import { Linking } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import ChatThread from '../../components/ChatThread';
import { openNodeThread, useChatThread } from '../../lib/chat';

const STARTERS = [
  'Hello, I need help with a delivery.',
  'Is a courier available right now?',
  'I have a question about pickup at this node.',
  'What time do you close today?',
];

export default function NodeChatScreen() {
  const { nodeId, nodeName, orderId, phone } = useLocalSearchParams();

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
      peerTitle={nodeName || 'Service Node Agent'}
      peerSubtitle="Service Node Support · Online"
      peerRole="AGENT"
      incomingLabel="Node Agent"
      emptyText={`Send a message to the agent stationed at ${nodeName || 'this node'} — they will assist you here in real time.`}
      starters={STARTERS}
      onCall={phone ? () => Linking.openURL(`tel:${phone}`) : null}
      {...chat}
    />
  );
}
