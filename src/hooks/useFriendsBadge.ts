import { useEffect, useState } from 'react';
import { apiFetch } from '../services/supabaseClient';
import {
  getLatestFriendsSnapshot,
  normalizeFriendsSnapshot,
  publishFriendsSnapshot,
  subscribeFriendsSnapshot
} from '../services/friendsEvents';

const BADGE_REFRESH_MS = 30_000;

/**
 * Number of things waiting for the player in the friends system: incoming friend requests + room invites.
 * Updated instantly by the presence socket, and refreshed from the server on mount, on app resume and every
 * 30s, so a request sent while the app was closed or the socket was down still shows up.
 */
export function useFriendsBadge(username?: string | null): number {
  const clean = (username || '').trim().toLowerCase();
  const isGuest = !clean || clean.startsWith('guest_');
  const countOf = (snap: ReturnType<typeof normalizeFriendsSnapshot> | null) =>
    snap ? snap.incomingRequests.length + snap.pendingInvites.length : 0;
  const [count, setCount] = useState(() => (isGuest ? 0 : countOf(getLatestFriendsSnapshot(clean))));

  useEffect(() => {
    if (isGuest) {
      setCount(0);
      return;
    }
    let alive = true;
    const unsubscribe = subscribeFriendsSnapshot(clean, snap => {
      if (alive) setCount(countOf(snap));
    });
    const refresh = async () => {
      try {
        const res = await apiFetch(`/api/friends?username=${encodeURIComponent(clean)}`);
        if (!(res.headers.get('content-type') || '').includes('application/json')) return;
        const data = await res.json();
        if (alive && res.ok && data?.success) {
          publishFriendsSnapshot(clean, data);
          setCount(countOf(normalizeFriendsSnapshot(data)));
        }
      } catch {
        // offline: keep the last known number
      }
    };
    void refresh();
    const timer = setInterval(refresh, BADGE_REFRESH_MS);
    window.addEventListener('fatteshha:app-resumed', refresh);
    return () => {
      alive = false;
      unsubscribe();
      clearInterval(timer);
      window.removeEventListener('fatteshha:app-resumed', refresh);
    };
  }, [clean, isGuest]);

  return count;
}
