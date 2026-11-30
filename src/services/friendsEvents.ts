/**
 * Lightweight in-app bus for live friends data.
 *
 * The global presence WebSocket (App.tsx) receives authoritative server pushes
 * (FRIENDS_PRESENCE_UPDATED, FRIEND_REQUEST_*, ROOM_INVITE_RECEIVED) and
 * republishes them here so any open screen (FriendsModal, lobby) updates
 * instantly instead of waiting for the next poll.
 */
import { FriendsSnapshot, FriendProfileSummary } from '../types/game';

export const FRIENDS_SNAPSHOT_EVENT = 'fatteshha:friends-snapshot';
export const FRIEND_REQUEST_EVENT = 'fatteshha:friend-request';

export type FriendRequestEventDetail =
  | { kind: 'RECEIVED'; from: FriendProfileSummary }
  | { kind: 'ACCEPTED'; by: FriendProfileSummary };

let latestSnapshot: { username: string; snapshot: FriendsSnapshot } | null = null;

export function normalizeFriendsSnapshot(raw: any): FriendsSnapshot {
  return {
    friends: Array.isArray(raw?.friends) ? raw.friends : [],
    suggestions: Array.isArray(raw?.suggestions) ? raw.suggestions : [],
    pendingInvites: Array.isArray(raw?.pendingInvites) ? raw.pendingInvites : [],
    incomingRequests: Array.isArray(raw?.incomingRequests) ? raw.incomingRequests : [],
    outgoingRequests: Array.isArray(raw?.outgoingRequests) ? raw.outgoingRequests : []
  };
}

export function publishFriendsSnapshot(username: string, raw: any) {
  const snapshot = normalizeFriendsSnapshot(raw);
  latestSnapshot = { username: (username || '').trim().toLowerCase(), snapshot };
  try {
    window.dispatchEvent(new CustomEvent(FRIENDS_SNAPSHOT_EVENT, { detail: latestSnapshot }));
  } catch {
    // Ignore (non-browser)
  }
}

export function getLatestFriendsSnapshot(username: string): FriendsSnapshot | null {
  const clean = (username || '').trim().toLowerCase();
  return latestSnapshot && latestSnapshot.username === clean ? latestSnapshot.snapshot : null;
}

export function clearFriendsSnapshot() {
  latestSnapshot = null;
}

export function publishFriendRequestEvent(detail: FriendRequestEventDetail) {
  try {
    window.dispatchEvent(new CustomEvent(FRIEND_REQUEST_EVENT, { detail }));
  } catch {
    // Ignore
  }
}

export function subscribeFriendsSnapshot(
  username: string,
  handler: (snapshot: FriendsSnapshot) => void
): () => void {
  const clean = (username || '').trim().toLowerCase();
  const listener = (event: Event) => {
    const detail = (event as CustomEvent).detail as { username: string; snapshot: FriendsSnapshot } | undefined;
    if (detail && detail.username === clean) handler(detail.snapshot);
  };
  window.addEventListener(FRIENDS_SNAPSHOT_EVENT, listener);
  return () => window.removeEventListener(FRIENDS_SNAPSHOT_EVENT, listener);
}
