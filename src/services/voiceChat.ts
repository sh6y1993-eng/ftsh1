/**
 * Private voice chat client (WebRTC audio, signalling through the existing presence WebSocket).
 * Nothing here runs for accounts the owner did not switch the feature on for: `voiceState()` answers 404 for them,
 * so no UI is shown and no microphone is ever requested.
 */
import { apiFetch } from './supabaseClient';

export type VoiceCallStatus = 'idle' | 'calling' | 'ringing' | 'connecting' | 'connected';

export interface VoiceCallState {
  status: VoiceCallStatus;
  peer: string | null;
  muted: boolean;
  error: string | null;
}

export interface VoiceLists {
  peers: string[];
}

type Sender = (message: Record<string, unknown>) => boolean;

let sender: Sender | null = null;
let me = '';
let state: VoiceCallState = { status: 'idle', peer: null, muted: false, error: null };
const listeners = new Set<() => void>();

let pc: RTCPeerConnection | null = null;
let localStream: MediaStream | null = null;
let remoteAudio: HTMLAudioElement | null = null;
let ringTimer: ReturnType<typeof setTimeout> | null = null;
let pendingIce: RTCIceCandidateInit[] = [];
let iceCache: RTCIceServer[] | null = null;

const RING_MS = 45000;

function emit() {
  listeners.forEach(l => l());
}
function setState(patch: Partial<VoiceCallState>) {
  state = { ...state, ...patch };
  emit();
}

export function subscribeVoice(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
export function getVoiceCallState(): VoiceCallState {
  return state;
}

/** Called by App.tsx once the presence socket exists: `send` must put the message on that socket */
export function configureVoiceTransport(username: string, send: Sender) {
  me = username.trim().replace(/^@+/, '').toLowerCase();
  sender = send;
}

export function notifyVoiceChanged() {
  window.dispatchEvent(new CustomEvent('fatteshha:voice-changed'));
}

async function post(path: string, body: Record<string, unknown>) {
  const res = await apiFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: me, ...body })
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

/** null = the feature does not exist for this account */
export async function fetchVoiceState(username: string): Promise<VoiceLists | null> {
  me = username.trim().replace(/^@+/, '').toLowerCase();
  try {
    const { status, data } = await post('/api/voice/state', {});
    if (status === 404 || !data?.success) return null;
    return { peers: data.peers || [] };
  } catch {
    return null;
  }
}

async function loadIce(): Promise<RTCIceServer[]> {
  if (iceCache) return iceCache;
  try {
    const { data } = await post('/api/voice/ice', {});
    if (data?.success && Array.isArray(data.iceServers)) {
      iceCache = data.iceServers;
      return data.iceServers;
    }
  } catch {
    // fall through to the public STUN default
  }
  return [{ urls: 'stun:stun.l.google.com:19302' }];
}

function signal(to: string, kind: string, data?: unknown) {
  sender?.({ type: 'VOICE_SIGNAL', payload: { from: me, to, kind, data: data ?? null } });
}

function clearRing() {
  if (ringTimer) clearTimeout(ringTimer);
  ringTimer = null;
}

function cleanup(error: string | null = null) {
  clearRing();
  pendingIce = [];
  try { pc?.close(); } catch { /* ignore */ }
  pc = null;
  localStream?.getTracks().forEach(t => t.stop());
  localStream = null;
  if (remoteAudio) {
    remoteAudio.srcObject = null;
    remoteAudio.remove();
    remoteAudio = null;
  }
  setState({ status: 'idle', peer: null, muted: false, error });
}

async function getMic(): Promise<MediaStream | null> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false
    });
  } catch {
    return null;
  }
}

async function buildConnection(peer: string): Promise<boolean> {
  const mic = await getMic();
  if (!mic) {
    cleanup('لازم تسمح للتطبيق باستخدام المايك من الإعدادات');
    return false;
  }
  localStream = mic;
  const connection = new RTCPeerConnection({ iceServers: await loadIce() });
  pc = connection;
  mic.getTracks().forEach(t => connection.addTrack(t, mic));
  connection.onicecandidate = e => {
    if (e.candidate) signal(peer, 'ice', e.candidate.toJSON());
  };
  connection.ontrack = e => {
    if (!remoteAudio) {
      remoteAudio = document.createElement('audio');
      remoteAudio.autoplay = true;
      (remoteAudio as any).playsInline = true;
      remoteAudio.style.display = 'none';
      document.body.appendChild(remoteAudio);
    }
    remoteAudio.srcObject = e.streams[0] || new MediaStream([e.track]);
    void remoteAudio.play().catch(() => { /* user gesture already happened (call/accept tap) */ });
  };
  connection.onconnectionstatechange = () => {
    if (pc !== connection) return;
    if (connection.connectionState === 'connected') {
      clearRing();
      setState({ status: 'connected', error: null });
    } else if (connection.connectionState === 'failed') {
      cleanup('انقطع الاتصال، حاول مرة ثانية');
    } else if (connection.connectionState === 'disconnected') {
      // brief network blips recover on their own; give it a few seconds
      setTimeout(() => {
        if (pc === connection && connection.connectionState !== 'connected') {
          if (state.peer) signal(state.peer, 'hangup');
          cleanup('انقطع الاتصال');
        }
      }, 6000);
    }
  };
  return true;
}

export async function startCall(peer: string) {
  if (state.status !== 'idle') return;
  setState({ status: 'calling', peer, error: null });
  signal(peer, 'call');
  clearRing();
  ringTimer = setTimeout(() => {
    if (state.status === 'calling') {
      signal(peer, 'hangup');
      cleanup('ما رد');
    }
  }, RING_MS);
}

export async function acceptCall() {
  if (state.status !== 'ringing' || !state.peer) return;
  const peer = state.peer;
  setState({ status: 'connecting' });
  if (!(await buildConnection(peer))) {
    signal(peer, 'reject');
    return;
  }
  signal(peer, 'accept');
}

export function rejectCall() {
  if (state.peer) signal(state.peer, 'reject');
  cleanup();
}

export function hangup() {
  if (state.peer) signal(state.peer, 'hangup');
  cleanup();
}

export function toggleMute() {
  if (!localStream) return;
  const next = !state.muted;
  localStream.getAudioTracks().forEach(t => {
    t.enabled = !next;
  });
  setState({ muted: next });
}

/** Messages from the presence socket (the server already checked that both sides may talk) */
export async function handleVoiceSignal(from: string, kind: string, data: any) {
  const peer = String(from || '').toLowerCase();
  if (!peer) return;
  switch (kind) {
    case 'call': {
      if (state.status !== 'idle') {
        signal(peer, 'busy');
        return;
      }
      setState({ status: 'ringing', peer, error: null });
      clearRing();
      ringTimer = setTimeout(() => {
        if (state.status === 'ringing') cleanup();
      }, RING_MS);
      return;
    }
    case 'accept': {
      if (state.status !== 'calling' || state.peer !== peer) return;
      clearRing();
      setState({ status: 'connecting' });
      if (!(await buildConnection(peer)) || !pc) {
        signal(peer, 'hangup');
        return;
      }
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      signal(peer, 'offer', { type: offer.type, sdp: offer.sdp });
      return;
    }
    case 'offer': {
      if (state.peer !== peer || !pc) return;
      await pc.setRemoteDescription({ type: 'offer', sdp: String(data?.sdp || '') });
      for (const c of pendingIce) await pc.addIceCandidate(c).catch(() => {});
      pendingIce = [];
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      signal(peer, 'answer', { type: answer.type, sdp: answer.sdp });
      return;
    }
    case 'answer': {
      if (state.peer !== peer || !pc) return;
      await pc.setRemoteDescription({ type: 'answer', sdp: String(data?.sdp || '') });
      for (const c of pendingIce) await pc.addIceCandidate(c).catch(() => {});
      pendingIce = [];
      return;
    }
    case 'ice': {
      if (state.peer !== peer || !data) return;
      if (pc && pc.remoteDescription) await pc.addIceCandidate(data).catch(() => {});
      else pendingIce.push(data);
      return;
    }
    case 'reject':
    case 'hangup': {
      if (state.peer === peer) cleanup();
      return;
    }
    case 'busy': {
      if (state.peer === peer) cleanup(data?.offline ? 'غير متصل الحين' : 'مشغول بمكالمة ثانية');
      return;
    }
  }
}
