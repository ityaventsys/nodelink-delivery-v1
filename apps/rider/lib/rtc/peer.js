let webrtcModule = null;
let isWebRTCAvailable = false;

try {
  webrtcModule = require('react-native-webrtc');
  if (webrtcModule && webrtcModule.RTCPeerConnection) {
    isWebRTCAvailable = true;
  }
} catch (err) {
  console.info('[WebRTC] Native WebRTC module is not present in Expo Go. In-app voice calling requires a development build.');
}

const RTCPeerConnection = webrtcModule?.RTCPeerConnection;
const RTCSessionDescription = webrtcModule?.RTCSessionDescription;
const RTCIceCandidate = webrtcModule?.RTCIceCandidate;
const mediaDevices = webrtcModule?.mediaDevices;

export { isWebRTCAvailable };

// Audio-only RTCPeerConnection wrapper for rider app.
// Media is phone-to-phone Opus stream (~24kbps mono DTX).

/**
 * @param {{
 *   iceServers: RTCIceServer[],
 *   onIceCandidate: (candidateJson: object) => void,
 *   onRemoteStream: (stream: MediaStream) => void,
 *   onConnectionState: (state: string) => void,
 * }} opts
 */
export function createPeer({ iceServers, onIceCandidate, onRemoteStream, onConnectionState }) {
  if (!isWebRTCAvailable || !RTCPeerConnection) {
    return {
      addEventListener: () => {},
      removeEventListener: () => {},
      close: () => {},
      addTrack: () => {},
      getSenders: () => [],
      setLocalDescription: async () => {},
      setRemoteDescription: async () => {},
      createOffer: async () => ({ type: 'offer', sdp: '' }),
      createAnswer: async () => ({ type: 'answer', sdp: '' }),
      addIceCandidate: async () => {},
      getStats: async () => [],
      connectionState: 'closed',
    };
  }

  const pc = new RTCPeerConnection({
    iceServers,
    iceTransportPolicy: 'all',
    bundlePolicy: 'max-bundle',
  });

  pc.addEventListener('icecandidate', (e) => {
    if (e.candidate) onIceCandidate?.(e.candidate.toJSON());
  });

  pc.addEventListener('track', (e) => {
    const stream = e.streams?.[0];
    if (stream) onRemoteStream?.(stream);
  });

  pc.addEventListener('connectionstatechange', () => {
    onConnectionState?.(pc.connectionState);
  });

  return pc;
}

/** getUserMedia({ audio: true }) — mic capture. */
export async function getLocalAudioStream() {
  if (!isWebRTCAvailable || !mediaDevices?.getUserMedia) {
    return {
      getTracks: () => [],
      getAudioTracks: () => [],
    };
  }
  return mediaDevices.getUserMedia({ audio: true, video: false });
}

export function attachLocalStream(pc, stream) {
  if (!stream?.getTracks || !pc?.addTrack) return;
  stream.getTracks().forEach((t) => pc.addTrack(t, stream));
}

export function toSessionDescription(payload) {
  if (!isWebRTCAvailable || !RTCSessionDescription) return payload;
  return new RTCSessionDescription(payload);
}

export function toIceCandidate(payload) {
  if (!isWebRTCAvailable || !RTCIceCandidate) return payload;
  return new RTCIceCandidate(payload);
}

// Low-bitrate Opus config: mono, DTX, FEC, 24 kbps cap.
export function mungeOpus(sdp) {
  try {
    const lines = sdp.split('\r\n');
    const opus = lines.find((l) => /^a=rtpmap:(\d+) opus\//i.test(l));
    if (!opus) return sdp;
    const pt = opus.match(/^a=rtpmap:(\d+) /)[1];
    const fmtpIdx = lines.findIndex((l) => l.startsWith(`a=fmtp:${pt} `));
    const params = 'stereo=0;usedtx=1;useinbandfec=1;maxaveragebitrate=24000';
    if (fmtpIdx === -1) {
      const rtpmapIdx = lines.findIndex((l) => l.startsWith(`a=rtpmap:${pt} `));
      lines.splice(rtpmapIdx + 1, 0, `a=fmtp:${pt} ${params}`);
    } else {
      lines[fmtpIdx] = `${lines[fmtpIdx]};${params}`;
    }
    return lines.join('\r\n');
  } catch {
    return sdp;
  }
}

/**
 * Detects if the connection went through TURN relay via stats.
 */
export async function detectRelayUsed(pc) {
  try {
    const stats = await pc.getStats();
    const entries = [];
    stats.forEach((v) => entries.push(v));

    const pair =
      entries.find((s) => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded') ||
      entries.find((s) => s.type === 'candidate-pair' && s.state === 'succeeded');
    if (!pair) return false;

    const local = entries.find((s) => s.id === pair.localCandidateId);
    const remote = entries.find((s) => s.id === pair.remoteCandidateId);
    return local?.candidateType === 'relay' || remote?.candidateType === 'relay';
  } catch {
    return false;
  }
}

/** Stops every track and closes peer connection. */
export function teardownPeer(pc, localStream) {
  try {
    localStream?.getTracks().forEach((t) => t.stop());
  } catch {}
  try {
    pc?.getSenders?.().forEach((s) => s.track && s.track.stop());
  } catch {}
  try {
    pc?.close();
  } catch {}
}
