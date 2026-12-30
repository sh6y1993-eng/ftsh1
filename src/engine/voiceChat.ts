/**
 * Voice chat rules (pure, shared by the server and the tests).
 *
 * 1. The feature exists only for accounts the owner switched on (`enabled`). Everybody else gets no UI and
 *    the server answers 404, so they cannot even tell the feature exists.
 * 2. Only the OWNER decides who may talk to whom: he links two usernames together (admin panel). Players cannot
 *    add anybody themselves, and nobody outside a link can ever reach another player by voice.
 * 3. A link is symmetric (both sides see each other) and both accounts must still have the feature on.
 */

export interface VoiceState {
  enabled: boolean;
  /** the people the owner linked this account with (usernames) */
  peers: string[];
}

export type VoiceUsers = Record<string, { voiceChat?: VoiceState } | undefined>;

export const VOICE_MAX_PEERS = 20;
export const VOICE_SIGNAL_KINDS = ['call', 'accept', 'reject', 'busy', 'offer', 'answer', 'ice', 'hangup'] as const;
export type VoiceSignalKind = (typeof VOICE_SIGNAL_KINDS)[number];
/** SDP / ICE payloads stay far below this; anything bigger is dropped */
export const VOICE_MAX_SIGNAL_BYTES = 16 * 1024;

export function emptyVoice(): VoiceState {
  return { enabled: false, peers: [] };
}

export function normalizeVoiceName(raw: unknown): string {
  return String(raw || '').trim().replace(/^@+/, '').toLowerCase();
}

function stateOf(users: VoiceUsers, name: string): VoiceState | null {
  const u = users[name];
  return u && u.voiceChat ? u.voiceChat : null;
}

function ensureState(users: VoiceUsers, name: string): VoiceState | null {
  const u = users[name];
  if (!u) return null;
  if (!u.voiceChat) u.voiceChat = emptyVoice();
  const v = u.voiceChat;
  if (!Array.isArray(v.peers)) v.peers = [];
  return v;
}

export function isVoiceEnabled(users: VoiceUsers, name: string): boolean {
  return Boolean(stateOf(users, normalizeVoiceName(name))?.enabled);
}

/** The only gate for real-time voice signalling */
export function canVoiceTalk(users: VoiceUsers, a: string, b: string): boolean {
  const x = normalizeVoiceName(a);
  const y = normalizeVoiceName(b);
  if (!x || !y || x === y) return false;
  const sa = stateOf(users, x);
  const sb = stateOf(users, y);
  if (!sa?.enabled || !sb?.enabled) return false;
  return sa.peers.includes(y) && sb.peers.includes(x);
}

function drop(list: string[], name: string) {
  const i = list.indexOf(name);
  if (i >= 0) list.splice(i, 1);
}

/** The owner switches the feature on/off for an account. Switching off removes every link. */
export function setVoiceEnabled(users: VoiceUsers, rawName: string, enabled: boolean): boolean {
  const name = normalizeVoiceName(rawName);
  const v = ensureState(users, name);
  if (!v) return false;
  v.enabled = enabled;
  if (!enabled) {
    for (const other of v.peers) {
      const o = stateOf(users, other);
      if (o) drop(o.peers, name);
    }
    v.peers = [];
  }
  return true;
}

/** Owner links two accounts so they can talk to each other */
export function linkVoicePeers(users: VoiceUsers, rawA: string, rawB: string): { ok: true } | { ok: false; code: 'DENIED' | 'LIMIT' } {
  const a = normalizeVoiceName(rawA);
  const b = normalizeVoiceName(rawB);
  if (!a || !b || a === b) return { ok: false, code: 'DENIED' };
  if (!isVoiceEnabled(users, a) || !isVoiceEnabled(users, b)) return { ok: false, code: 'DENIED' };
  const sa = ensureState(users, a)!;
  const sb = ensureState(users, b)!;
  if (!sa.peers.includes(b) && sa.peers.length >= VOICE_MAX_PEERS) return { ok: false, code: 'LIMIT' };
  if (!sb.peers.includes(a) && sb.peers.length >= VOICE_MAX_PEERS) return { ok: false, code: 'LIMIT' };
  if (!sa.peers.includes(b)) sa.peers.push(b);
  if (!sb.peers.includes(a)) sb.peers.push(a);
  return { ok: true };
}

/** Owner cuts the link on both sides */
export function unlinkVoicePeers(users: VoiceUsers, rawA: string, rawB: string): boolean {
  const a = normalizeVoiceName(rawA);
  const b = normalizeVoiceName(rawB);
  const sa = stateOf(users, a);
  const sb = stateOf(users, b);
  if (!sa && !sb) return false;
  if (sa) drop(sa.peers, b);
  if (sb) drop(sb.peers, a);
  return true;
}

export function validateVoiceSignal(kind: unknown, data: unknown): kind is VoiceSignalKind {
  if (typeof kind !== 'string' || !(VOICE_SIGNAL_KINDS as readonly string[]).includes(kind)) return false;
  if (data === undefined || data === null) return true;
  try {
    return JSON.stringify(data).length <= VOICE_MAX_SIGNAL_BYTES;
  } catch {
    return false;
  }
}

/** What the app is allowed to see about its own voice state */
export function voiceViewForClient(users: VoiceUsers, rawName: string): Pick<VoiceState, 'peers'> | null {
  const v = stateOf(users, normalizeVoiceName(rawName));
  if (!v?.enabled) return null;
  // a link only counts while the other side still has the feature
  return { peers: v.peers.filter(p => stateOf(users, p)?.enabled) };
}
