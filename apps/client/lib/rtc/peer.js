import {
  RTCPeerConnection,
  RTCSessionDescription,
  RTCIceCandidate,
  mediaDevices,
} from 'react-native-webrtc';

// Thin wrapper over an audio-only RTCPeerConnection (spec §4.4 `peer.ts`).
// No video, ever. The caller (lib/callController.js) owns offer/answer
// sequencing and signaling; this module only builds the objects and reads
// stats back.

/**
 * @param {{
 *   iceServers: RTCIceServer[],
 *   onIceCandidate: (candidateJson: object) => void,
 *   onRemoteStream: (stream: MediaStream) => void,
 *   onConnectionState: (state: string) => void,
 * }} opts
 */
export function createPeer({ iceServers, onIceCandidate, onRemoteStream, onConnectionState }) {
  const pc = new RTCPeerConnection({
    iceServers,
    iceTransportPolicy: 'all', // 'relay' only for forcing a TURN test
    bundlePolicy: 'max-bundle',
  });

  pc.addEventListener('icecandidate', (e) => {
    // A null candidate = end-of-candidates; the trickle backend can skip it.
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

/** getUserMedia({ audio: true }) — mic capture. Throws if permission denied. */
export async function getLocalAudioStream() {
  return mediaDevices.getUserMedia({ audio: true, video: false });
}

export function attachLocalStream(pc, stream) {
  stream.getTracks().forEach((t) => pc.addTrack(t, stream));
}

export function toSessionDescription(payload) {
  return new RTCSessionDescription(payload);
}

export function toIceCandidate(payload) {
  return new RTCIceCandidate(payload);
}

// Shave a little off the data cost: mono, DTX (silence suppression), FEC,
// 24 kbps ceiling. Applied to our local SDP before setLocalDescription — the
// remote end negotiates down to match. Safe to no-op if the m-line shape
// isn't what we expect.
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
 * Was the connected path relayed through TURN? Reads the nominated candidate
 * pair from getStats() and checks both ends' candidate types. Best-effort —
 * returns false if stats aren't shaped as expected.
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

/** Stop every track and close the connection. Safe to call twice. */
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
