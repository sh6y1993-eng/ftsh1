import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  FriendProfileSummary,
  FriendsSnapshot,
  PlayerProfile,
  RoomInviteNotification
} from '../types/game';
import {
  X,
  UserPlus,
  Users,
  Search,
  Copy,
  Check,
  Send,
  Trash2,
  Play,
  Lock,
  RefreshCw,
  Sparkles,
  Wifi,
  Flag,
  Ban,
  ShieldOff,
  Clock,
  UserCheck,
  UserX
} from 'lucide-react';
import { sounds } from '../utils/audio';
import { apiFetch as fetch } from '../services/supabaseClient';
import {
  getLatestFriendsSnapshot,
  normalizeFriendsSnapshot,
  subscribeFriendsSnapshot,
  FRIEND_REQUEST_EVENT,
  FriendRequestEventDetail
} from '../services/friendsEvents';
import { ReportPlayerModal } from './ReportPlayerModal';

interface FriendsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: PlayerProfile | null;
  activeRoomCode?: string;
  activeRoomName?: string;
  activeCategoryId?: string;
  activeStagesCount?: number;
  onJoinRoomCode?: (roomCode: string) => void;
  onCreatePrivateRoomAndInvite?: (friend: FriendProfileSummary) => void;
  onUpdateUser?: (user: PlayerProfile) => void;
}

type SearchResult = FriendProfileSummary & { isFriend?: boolean };

// Fallback polling only; live updates arrive over the presence WebSocket
const FRIENDS_POLL_INTERVAL_MS = 15000;

export const FriendsModal: React.FC<FriendsModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  activeRoomCode,
  onJoinRoomCode,
  onCreatePrivateRoomAndInvite,
  onUpdateUser
}) => {
  const [friends, setFriends] = useState<FriendProfileSummary[]>([]);
  const [suggestions, setSuggestions] = useState<FriendProfileSummary[]>([]);
  const [pendingInvites, setPendingInvites] = useState<RoomInviteNotification[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendProfileSummary[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendProfileSummary[]>([]);
  const [usernameInput, setUsernameInput] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [copiedMyUsername, setCopiedMyUsername] = useState(false);
  const [invitedUsernames, setInvitedUsernames] = useState<Record<string, boolean>>({});
  const [blockedUsers, setBlockedUsers] = useState<
    { username: string; displayName: string; avatar: string }[]
  >([]);
  const [showBlockedList, setShowBlockedList] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ username: string; displayName: string } | null>(null);
  const searchSeqRef = useRef(0);

  const myUsername = (currentUser?.username || '').trim();
  const myClean = myUsername.replace(/^@+/, '').toLowerCase();

  // Reset transient state when switching accounts
  useEffect(() => {
    setFriends([]);
    setSuggestions([]);
    setPendingInvites([]);
    setIncomingRequests([]);
    setOutgoingRequests([]);
    setSearchResults([]);
    setInvitedUsernames({});
    setBlockedUsers([]);
    setStatusMsg(null);
  }, [myClean]);

  const isJsonResponse = (res: Response | null): res is Response =>
    Boolean(res && (res.headers.get('content-type') || '').includes('application/json'));

  const readJson = async (res: Response | null): Promise<any> =>
    isJsonResponse(res) ? res.json().catch(() => null) : null;

  const applySnapshot = useCallback((snapshot: FriendsSnapshot) => {
    setFriends(snapshot.friends);
    // Incoming requesters are listed first in server suggestions for legacy builds;
    // this build shows them in the dedicated "incoming requests" section instead.
    setSuggestions(snapshot.suggestions.filter(s => s.requestStatus !== 'INCOMING').slice(0, 8));
    setPendingInvites(snapshot.pendingInvites);
    setIncomingRequests(snapshot.incomingRequests);
    setOutgoingRequests(snapshot.outgoingRequests);
  }, []);

  const applyServerPayload = useCallback(
    (data: any) => {
      if (!data) return;
      if (
        Array.isArray(data.friends) ||
        Array.isArray(data.incomingRequests) ||
        Array.isArray(data.outgoingRequests)
      ) {
        applySnapshot(normalizeFriendsSnapshot(data));
      }
      if (data.user && onUpdateUser) {
        onUpdateUser(data.user);
      }
    },
    [applySnapshot, onUpdateUser]
  );

  const fetchFriendsData = useCallback(async () => {
    if (!myUsername) return;
    try {
      setLoading(true);
      const [friendsRes, blockedRes] = await Promise.all([
        fetch(`/api/friends?username=${encodeURIComponent(myUsername)}`).catch(() => null),
        fetch(`/api/moderation/blocked?username=${encodeURIComponent(myUsername)}`).catch(() => null)
      ]);

      const data = await readJson(friendsRes);
      if (friendsRes?.ok && data?.success) {
        applySnapshot(normalizeFriendsSnapshot(data));
      }

      const bData = await readJson(blockedRes);
      if (blockedRes?.ok && bData?.success && Array.isArray(bData.blockedDetails)) {
        setBlockedUsers(bData.blockedDetails);
      }
    } catch {
      // Ignore network error; next poll / live push will refresh
    } finally {
      setLoading(false);
    }
  }, [myUsername, applySnapshot]);

  // Initial load + fallback polling while open
  useEffect(() => {
    if (!isOpen || !myUsername) return;
    const cached = getLatestFriendsSnapshot(myUsername);
    if (cached) applySnapshot(cached);
    fetchFriendsData();
    const interval = setInterval(fetchFriendsData, FRIENDS_POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [isOpen, myUsername, fetchFriendsData, applySnapshot]);

  // Live server pushes (presence, requests, invites) via the global presence socket
  useEffect(() => {
    if (!isOpen || !myUsername) return;
    const unsubscribe = subscribeFriendsSnapshot(myUsername, applySnapshot);
    const onRequestEvent = (event: Event) => {
      const detail = (event as CustomEvent).detail as FriendRequestEventDetail | undefined;
      if (!detail) return;
      if (detail.kind === 'RECEIVED') {
        setStatusMsg({ text: `📨 وصلك طلب صداقة من «${detail.from.displayName}» (@${detail.from.username})`, type: 'success' });
      } else if (detail.kind === 'ACCEPTED') {
        setStatusMsg({ text: `🎉 «${detail.by.displayName}» قبل طلب صداقتك!`, type: 'success' });
      }
    };
    window.addEventListener(FRIEND_REQUEST_EVENT, onRequestEvent);
    return () => {
      unsubscribe();
      window.removeEventListener(FRIEND_REQUEST_EVENT, onRequestEvent);
    };
  }, [isOpen, myUsername, applySnapshot]);

  // Live search (server-side, authenticated)
  useEffect(() => {
    const q = usernameInput.trim().replace(/^@+/, '');
    const seq = ++searchSeqRef.current;
    if (!q || q.length < 2 || !myUsername) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/friends/search?q=${encodeURIComponent(q)}&username=${encodeURIComponent(myUsername)}`
        ).catch(() => null);
        const data = await readJson(res);
        // Ignore stale responses from older keystrokes
        if (seq !== searchSeqRef.current) return;
        setSearchResults(res?.ok && data?.success && Array.isArray(data.results) ? data.results.slice(0, 8) : []);
      } catch {
        if (seq === searchSeqRef.current) setSearchResults([]);
      } finally {
        if (seq === searchSeqRef.current) setSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [usernameInput, myUsername]);

  // Keep search result badges in sync with the latest relationship state
  useEffect(() => {
    if (searchResults.length === 0) return;
    const friendSet = new Set(friends.map(f => f.username.toLowerCase()));
    const outSet = new Set(outgoingRequests.map(f => f.username.toLowerCase()));
    const inSet = new Set(incomingRequests.map(f => f.username.toLowerCase()));
    setSearchResults(prev => {
      let changed = false;
      const next = prev.map(r => {
        const key = r.username.toLowerCase();
        const status = friendSet.has(key)
          ? 'FRIEND'
          : outSet.has(key)
          ? 'OUTGOING'
          : inSet.has(key)
          ? 'INCOMING'
          : 'NONE';
        if (status === r.requestStatus) return r;
        changed = true;
        return { ...r, requestStatus: status, isFriend: status === 'FRIEND' } as SearchResult;
      });
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [friends, outgoingRequests, incomingRequests]);

  if (!isOpen) return null;

  const postJson = (url: string, body: Record<string, unknown>) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).catch(() => null);

  const handleCopyMyUsername = () => {
    if (!myUsername) return;
    sounds.playTap();
    navigator.clipboard?.writeText(myUsername).catch(() => undefined);
    setCopiedMyUsername(true);
    setTimeout(() => setCopiedMyUsername(false), 2000);
  };

  const handleAddFriend = async (targetUsername?: string) => {
    const rawTarget = (targetUsername ?? usernameInput).trim().replace(/^@+/, '').toLowerCase();
    if (!rawTarget) {
      sounds.playError();
      setStatusMsg({ text: 'يرجى كتابة اسم المستخدم الفريد للصديق أولاً', type: 'error' });
      return;
    }
    if (!myUsername || busyKey) return;

    sounds.playTap();
    setStatusMsg(null);
    setBusyKey(`add:${rawTarget}`);
    try {
      let res = await postJson('/api/friends/request', { username: myUsername, friendUsername: rawTarget });
      let data = await readJson(res);
      // Older server (e.g. during a staged rollout) has no /api/friends/request yet:
      // fall back to the legacy endpoint, which adds the friend immediately there.
      // Only a genuine 404 means "endpoint missing": a 502/503 HTML page during a restart must not
      // be mistaken for an old server.
      if (res && res.status === 404) {
        res = await postJson('/api/friends/add', { username: myUsername, friendUsername: rawTarget });
        data = await readJson(res);
        if (res?.ok && data?.success && !data.status) {
          data = { ...data, status: 'ACCEPTED' };
        }
      }
      if (res?.ok && data?.success) {
        applyServerPayload(data);
        setUsernameInput('');
        setSearchResults([]);
        if (data.status === 'ACCEPTED') {
          sounds.playMultiplayerWordScore(2, 0);
          setStatusMsg({
            text: `🎉 أصبحتما أصدقاء! تمت إضافة «${data.addedFriend?.displayName || rawTarget}» (@${rawTarget})`,
            type: 'success'
          });
        } else if (data.status === 'ALREADY_REQUESTED') {
          setStatusMsg({ text: `طلب الصداقة إلى @${rawTarget} بانتظار الموافقة بالفعل ⏳`, type: 'success' });
        } else {
          sounds.playMultiplayerWordScore(1, 0);
          setStatusMsg({
            text: `📨 تم إرسال طلب صداقة إلى «${data.requestedFriend?.displayName || rawTarget}» (@${rawTarget}). سيظهر في قائمتك فور قبوله.`,
            type: 'success'
          });
        }
        return;
      }
      sounds.playError();
      setStatusMsg({
        text:
          data?.error ||
          (res?.status === 401 ? 'انتهت الجلسة، يرجى تسجيل الدخول مجدداً' : 'تعذر إرسال طلب الصداقة حالياً، حاول مرة أخرى'),
        type: 'error'
      });
    } catch {
      sounds.playError();
      setStatusMsg({ text: 'تعذر إرسال طلب الصداقة حالياً، يرجى المحاولة مرة أخرى', type: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRespondToRequest = async (fromUsername: string, displayName: string, accept: boolean) => {
    if (!myUsername || busyKey) return;
    sounds.playTap();
    setBusyKey(`req:${fromUsername}`);
    try {
      const res = await postJson(accept ? '/api/friends/requests/accept' : '/api/friends/requests/decline', {
        username: myUsername,
        fromUsername
      });
      const data = await readJson(res);
      if (res?.ok && data?.success) {
        applyServerPayload(data);
        if (accept) sounds.playMultiplayerWordScore(2, 0);
        setStatusMsg({
          text: accept ? `🎉 أصبحت أنت و«${displayName}» أصدقاء!` : `تم رفض طلب الصداقة من «${displayName}»`,
          type: 'success'
        });
      } else {
        sounds.playError();
        setStatusMsg({
          text: data?.error || (res?.status === 404 && !data ? 'الخادم قيد التحديث حالياً، حاول مرة أخرى بعد قليل' : 'تعذر تنفيذ العملية حالياً'),
          type: 'error'
        });
        fetchFriendsData();
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleCancelRequest = async (toUsername: string, displayName: string) => {
    if (!myUsername || busyKey) return;
    sounds.playTap();
    setBusyKey(`cancel:${toUsername}`);
    try {
      const res = await postJson('/api/friends/requests/cancel', { username: myUsername, toUsername });
      const data = await readJson(res);
      if (res?.ok && data?.success) {
        applyServerPayload(data);
        setStatusMsg({ text: `تم إلغاء طلب الصداقة المرسل إلى «${displayName}»`, type: 'success' });
      } else {
        sounds.playError();
        setStatusMsg({
          text: data?.error || (res?.status === 404 && !data ? 'الخادم قيد التحديث حالياً، حاول مرة أخرى بعد قليل' : 'تعذر إلغاء الطلب حالياً'),
          type: 'error'
        });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveFriend = async (friendUsername: string, friendDisplayName: string) => {
    if (!myUsername || busyKey) return;
    sounds.playTap();
    setBusyKey(`remove:${friendUsername}`);
    try {
      const res = await postJson('/api/friends/remove', { username: myUsername, friendUsername });
      const data = await readJson(res);
      if (res?.ok && data?.success) {
        applyServerPayload(data);
        setStatusMsg({ text: `تمت إزالة «${friendDisplayName}» من قائمة الأصدقاء`, type: 'success' });
      } else {
        sounds.playError();
        setStatusMsg({ text: data?.error || 'تعذر إزالة الصديق حالياً', type: 'error' });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleBlockPlayer = async (targetUsername: string, targetDisplayName: string) => {
    if (!myUsername) return;
    sounds.playTap();
    try {
      const res = await postJson('/api/moderation/block', { username: myUsername, targetUsername });
      const data = await readJson(res);
      if (res?.ok && data?.success) {
        sounds.playVictory();
        if (data.user && onUpdateUser) onUpdateUser(data.user);
        setStatusMsg({
          text: `🚫 تم حظر «${targetDisplayName}» ولن يظهر لك في الغرف أو قائمة الأصدقاء`,
          type: 'success'
        });
        await fetchFriendsData();
      } else {
        sounds.playError();
        setStatusMsg({ text: data?.error || 'تعذر حظر اللاعب حالياً', type: 'error' });
      }
    } catch {
      sounds.playError();
    }
  };

  const handleUnblockPlayer = async (targetUsername: string, targetDisplayName: string) => {
    if (!myUsername) return;
    sounds.playTap();
    try {
      const res = await postJson('/api/moderation/unblock', { username: myUsername, targetUsername });
      const data = await readJson(res);
      if (res?.ok && data?.success) {
        sounds.playVictory();
        if (data.user && onUpdateUser) onUpdateUser(data.user);
        setStatusMsg({
          text: `✓ تم إلغاء حظر «${targetDisplayName}»`,
          type: 'success'
        });
        await fetchFriendsData();
      }
    } catch {
      sounds.playError();
    }
  };

  const handleSendDirectInvite = async (friend: FriendProfileSummary) => {
    if (!myUsername) return;
    sounds.playTap();

    // Not inside a waiting room: create a private room first, then invite automatically
    if (!activeRoomCode) {
      if (onCreatePrivateRoomAndInvite) {
        onCreatePrivateRoomAndInvite(friend);
        onClose();
      } else {
        setStatusMsg({ text: 'أنشئ غرفة أولاً ثم ادعُ صديقك إليها', type: 'error' });
      }
      return;
    }

    try {
      const res = await postJson('/api/friends/invite', {
        fromUsername: myUsername,
        toUsername: friend.username,
        roomCode: activeRoomCode
      });
      const data = await readJson(res);
      if (res?.ok && data?.success) {
        sounds.playMultiplayerWordScore(2, 0);
        setInvitedUsernames(prev => ({ ...prev, [friend.username]: true }));
        setStatusMsg({
          text: data.deliveredLive
            ? `📩 وصلت الدعوة فوراً إلى «${friend.displayName}» للانضمام إلى الغرفة #${activeRoomCode}!`
            : `📩 تم إرسال الدعوة إلى «${friend.displayName}» وستظهر له عند فتح اللعبة`,
          type: 'success'
        });
      } else {
        sounds.playError();
        setStatusMsg({ text: data?.error || 'تعذر إرسال الدعوة حالياً', type: 'error' });
      }
    } catch {
      sounds.playError();
      setStatusMsg({ text: 'تعذر إرسال الدعوة حالياً', type: 'error' });
    }
  };

  const handleDismissInvite = async (invite: RoomInviteNotification) => {
    setPendingInvites(prev => prev.filter(i => i.id !== invite.id));
    if (!myUsername) return;
    await postJson('/api/friends/invites/dismiss', {
      username: myUsername,
      inviteId: invite.id,
      roomCode: invite.roomCode
    });
  };

  const handleAcceptInvite = async (invite: RoomInviteNotification) => {
    sounds.playVictory();
    await handleDismissInvite(invite);
    if (onJoinRoomCode) {
      onJoinRoomCode(invite.roomCode);
      onClose();
    }
  };

  const renderAddButtonForStatus = (
    target: FriendProfileSummary,
    status: FriendProfileSummary['requestStatus'],
    compact = false
  ) => {
    const busy = busyKey === `add:${target.username.toLowerCase()}`;
    if (status === 'FRIEND') {
      return (
        <span className="text-[11px] font-bold text-lime-400 px-2.5 py-1 rounded-lg bg-lime-400/10">✓ صديق بالفعل</span>
      );
    }
    if (status === 'OUTGOING') {
      return (
        <span className="text-[11px] font-bold text-amber-300 px-2.5 py-1 rounded-lg bg-amber-400/10 flex items-center gap-1">
          <Clock className="w-3.5 h-3.5" />
          <span>بانتظار الموافقة</span>
        </span>
      );
    }
    if (status === 'INCOMING') {
      return (
        <button
          type="button"
          disabled={Boolean(busyKey)}
          onClick={() => handleRespondToRequest(target.username, target.displayName, true)}
          className="px-3 py-1.5 rounded-lg bg-lime-400 hover:bg-lime-300 text-slate-950 font-black text-xs flex items-center gap-1 cursor-pointer disabled:opacity-60"
        >
          <UserCheck className="w-3.5 h-3.5" />
          <span>قبول طلبه</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        disabled={Boolean(busyKey)}
        onClick={() => handleAddFriend(target.username)}
        className={
          compact
            ? 'px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/50 text-sky-200 font-black text-xs flex items-center gap-1 transition-all cursor-pointer disabled:opacity-60'
            : 'px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-xs flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-60'
        }
      >
        {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
        <span className="whitespace-nowrap">طلب صداقة</span>
      </button>
    );
  };

  const renderStatusBadge = (friend: FriendProfileSummary) => {
    switch (friend.onlineStatus) {
      case 'IN_ROOM':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/50 text-amber-300 text-[11px] font-black">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
            <span>بانتظار منافس في غرفة #{friend.activeRoomCode}</span>
          </span>
        );
      case 'IN_GAME':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-500/20 border border-purple-400/50 text-purple-300 text-[11px] font-black">
            <span className="w-2 h-2 rounded-full bg-purple-400 animate-pulse" />
            <span>يلعب مباراة الآن 🎮</span>
          </span>
        );
      case 'ONLINE':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-lime-400/20 border border-lime-400/50 text-lime-300 text-[11px] font-black">
            <span className="w-2 h-2 rounded-full bg-lime-400 shadow-[0_0_8px_#a3e635]" />
            <span>متصل الآن • جاهز للتحدي</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400 text-[11px] font-bold">
            <span className="w-2 h-2 rounded-full bg-slate-500" />
            <span>غير متصل حالياً</span>
          </span>
        );
    }
  };

  const onlineFriendsCount = friends.filter(f => f.onlineStatus !== 'OFFLINE').length;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-[#010a12]/85 backdrop-blur-md ios-modal-scroll select-none"
    >
      <div className="min-h-dvh w-full flex items-start sm:items-center justify-center px-2.5 pt-[max(calc(env(safe-area-inset-top,0px)+0.85rem),3.35rem)] pb-[calc(env(safe-area-inset-bottom,0px)+4.5rem)] sm:p-5">
        <div
          className="relative w-full max-w-[620px] rounded-[30px] sm:rounded-[36px] overflow-hidden animate-in zoom-in-95 duration-200 my-0 sm:my-auto max-h-[calc(100dvh-5rem)] sm:max-h-[92dvh] flex flex-col"
        style={{
          background: 'linear-gradient(180deg, #07253a 0%, #041624 50%, #020d16 100%)',
          border: '2.5px solid #38bdf8',
          boxShadow:
            '0 0 42px rgba(56, 189, 248, 0.4), inset 0 0 24px rgba(14, 165, 233, 0.2), 0 20px 60px rgba(0, 0, 0, 0.9)'
        }}
      >
        {/* Top Specular Neon Highlight */}
        <div
          className="pointer-events-none absolute inset-x-16 top-0 h-[3px] rounded-full"
          style={{
            background: 'linear-gradient(90deg, transparent 0%, #bae6fd 50%, transparent 100%)',
            boxShadow: '0 0 18px 3px #38bdf8'
          }}
        />

        {/* ==================== 1. HEADER ==================== */}
        <div className="px-4 sm:px-6 pt-4 sm:pt-5 pb-3 border-b border-sky-500/25 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-b from-sky-400 to-blue-600 p-0.5 shadow-[0_0_15px_rgba(56,189,248,0.45)]">
              <div className="w-full h-full rounded-[14px] bg-[#061e30] flex items-center justify-center text-sky-300">
                <Users className="w-6 h-6" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg sm:text-xl font-black text-white">الأصدقاء والدعوات</h2>
                <span className="px-2.5 py-0.5 rounded-full bg-lime-400/20 border border-lime-400/40 text-lime-300 text-xs font-black">
                  {onlineFriendsCount} متصل الآن
                </span>
              </div>
              <p className="text-xs text-sky-200/80 font-bold">
                أضف أصدقاءك بمعرفهم الفريد وادعهم مباشرة إلى غرفتك الخاصة!
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                fetchFriendsData();
              }}
              className="w-9 h-9 rounded-full bg-[#0b2b40] hover:bg-[#123d59] border border-sky-400/40 flex items-center justify-center text-sky-300 transition-all cursor-pointer"
              title="تحديث الحالة"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                onClose();
              }}
              className="w-10 h-10 rounded-full bg-[#0d3349] hover:bg-[#144763] border border-[#5299be] flex items-center justify-center text-white transition-all cursor-pointer"
              title="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* ==================== SCROLLABLE BODY ==================== */}
        <div className="p-4 sm:p-6 ios-modal-scroll space-y-4 flex-1">
          {!myUsername && (
            <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-400/50 text-rose-100 text-xs font-bold text-center">
              سجّل الدخول بحسابك أولاً لتتمكن من إضافة الأصدقاء ودعوتهم إلى غرفك.
            </div>
          )}

          {/* My Unique Username Banner */}
          {myUsername && (
          <div className="p-3.5 rounded-2xl bg-[#041421]/90 border border-sky-400/35 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-bold text-slate-300">اسم المستخدم الفريد الخاص بك:</span>
              <span
                dir="ltr"
                className="px-3 py-1 rounded-xl bg-sky-500/20 border border-sky-400/50 text-sky-200 font-mono font-black text-sm"
              >
                @{myUsername}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyMyUsername}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white flex items-center gap-1.5 border border-slate-600 transition-all cursor-pointer"
            >
              {copiedMyUsername ? (
                <>
                  <Check className="w-3.5 h-3.5 text-lime-400" />
                  <span className="text-lime-400">تم نسخ المعرف</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-sky-400" />
                  <span>نسخ المعرف لمشاركته</span>
                </>
              )}
            </button>
          </div>
          )}

          {/* Active Private Room Notice if user is currently hosting/waiting */}
          {activeRoomCode && (
            <div className="p-3 rounded-2xl bg-lime-500/15 border border-lime-400/40 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black text-lime-200">
                <Lock className="w-4 h-4 text-lime-400 shrink-0" />
                <span>
                  غرفتك الحالية جاهزة (#{activeRoomCode}) — اضغط «دعوة للغرفة» بجانب أي صديق لإرسال دعوة فورية!
                </span>
              </div>
            </div>
          )}

          {/* Incoming Direct Room Invitations */}
          {pendingInvites.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span>دعوات الغرف الخاصة الواردة ({pendingInvites.length}):</span>
              </div>
              {pendingInvites.map(inv => (
                <div
                  key={inv.id}
                  className="p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/20 via-emerald-500/15 to-sky-500/20 border-2 border-amber-400/60 flex items-center justify-between gap-3 flex-wrap shadow-lg"
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={inv.fromAvatar}
                      alt={inv.fromDisplayName}
                      className="w-11 h-11 rounded-full object-cover border-2 border-amber-400"
                    />
                    <div>
                      <div className="text-sm font-black text-white">
                        {inv.fromDisplayName}{' '}
                        <span dir="ltr" className="text-xs font-mono text-amber-300">
                          (@{inv.fromUsername})
                        </span>
                      </div>
                      <div className="text-xs text-slate-200 font-bold">
                        يدعوك إلى «{inv.roomName}» • رمز الغرفة:{' '}
                        <span className="font-mono font-black text-sky-300">#{inv.roomCode}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleAcceptInvite(inv)}
                      className="px-4 py-2 rounded-xl bg-gradient-to-b from-[#d9ff43] to-[#65a30d] text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-md hover:brightness-105 active:scale-95 transition-all cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>قبول والانضمام فوراً</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDismissInvite(inv)}
                      className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
                    >
                      تجاهل
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Incoming Friend Requests */}
          {incomingRequests.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-black text-lime-300 flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-lime-400" />
                <span>طلبات صداقة واردة ({incomingRequests.length}):</span>
              </div>
              {incomingRequests.map(reqUser => {
                const busy = busyKey === `req:${reqUser.username}`;
                return (
                  <div
                    key={`in_${reqUser.username}`}
                    className="p-3 rounded-2xl bg-lime-500/10 border border-lime-400/45 flex items-center justify-between gap-3 flex-wrap"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={reqUser.avatar}
                        alt={reqUser.displayName}
                        className="w-10 h-10 rounded-full object-cover border-2 border-lime-400 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-black text-white truncate">{reqUser.displayName}</div>
                        <div dir="ltr" className="text-[11px] font-mono text-lime-300 truncate">
                          @{reqUser.username}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 mr-auto">
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => handleRespondToRequest(reqUser.username, reqUser.displayName, true)}
                        className="px-3.5 py-2 rounded-xl bg-gradient-to-b from-[#a3e635] to-[#4d7c0f] text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer disabled:opacity-60"
                      >
                        {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}
                        <span>قبول</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => handleRespondToRequest(reqUser.username, reqUser.displayName, false)}
                        className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 border border-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>رفض</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Outgoing (pending) Friend Requests */}
          {outgoingRequests.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-black text-amber-200 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-amber-300" />
                <span>طلبات مرسلة بانتظار الموافقة ({outgoingRequests.length}):</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {outgoingRequests.map(reqUser => (
                  <div
                    key={`out_${reqUser.username}`}
                    className="p-2.5 rounded-2xl bg-[#04131f] border border-amber-400/30 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={reqUser.avatar}
                        alt={reqUser.displayName}
                        className="w-8 h-8 rounded-full object-cover border border-amber-300/60 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-black text-white truncate">{reqUser.displayName}</div>
                        <div dir="ltr" className="text-[11px] font-mono text-amber-200/80 truncate">
                          @{reqUser.username}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(busyKey)}
                      onClick={() => handleCancelRequest(reqUser.username, reqUser.displayName)}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 border border-slate-700 text-[11px] font-bold cursor-pointer shrink-0 disabled:opacity-60"
                    >
                      إلغاء الطلب
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Add Friend by Unique Username Input */}
          {myUsername && (
          <div className="p-4 rounded-2xl bg-[#051a2b] border border-sky-400/40 space-y-3">
            <label className="block text-xs sm:text-sm font-black text-white flex items-center gap-1.5">
              <UserPlus className="w-4 h-4 text-sky-400" />
              <span>إضافة صديق عبر اسم المستخدم الفريد (Username):</span>
            </label>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-sky-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  dir="ltr"
                  value={usernameInput}
                  onChange={e => setUsernameInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      handleAddFriend();
                    }
                  }}
                  placeholder="ابحث بالمعرف أو الاسم (حرفان على الأقل)"
                  maxLength={40}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full h-11 pr-10 pl-3 rounded-xl bg-[#03111c] border border-sky-500/45 focus:border-sky-300 text-white font-mono text-sm focus:outline-none"
                />
              </div>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => handleAddFriend()}
                className="h-11 px-4 sm:px-5 rounded-xl bg-gradient-to-b from-[#a3e635] to-[#4d7c0f] hover:brightness-110 text-slate-950 font-black text-xs sm:text-sm flex items-center gap-1.5 shadow-lg active:scale-95 transition-all cursor-pointer shrink-0 disabled:opacity-60"
              >
                <UserPlus className="w-4 h-4" />
                <span>إرسال طلب صداقة</span>
              </button>
            </div>

            {/* Live Search Autocomplete Matches */}
            {searchResults.length > 0 && (
              <div className="rounded-xl bg-[#03101a] border border-sky-500/30 divide-y divide-slate-800/80 overflow-hidden">
                {searchResults.map(sr => (
                  <div
                    key={sr.username}
                    className="p-2.5 flex items-center justify-between gap-2 hover:bg-sky-500/10 transition-colors"
                  >
                    <div className="flex items-center gap-2.5">
                      <img
                        src={sr.avatar}
                        alt={sr.displayName}
                        className="w-9 h-9 rounded-full object-cover border border-sky-400"
                      />
                      <div>
                        <div className="text-xs font-black text-white">{sr.displayName}</div>
                        <div dir="ltr" className="text-[11px] font-mono text-sky-400">
                          @{sr.username}
                        </div>
                      </div>
                    </div>
                    {renderAddButtonForStatus(sr, sr.requestStatus || (sr.isFriend ? 'FRIEND' : 'NONE'))}
                  </div>
                ))}
              </div>
            )}
            {searchResults.length === 0 && usernameInput.trim().replace(/^@+/, '').length >= 2 && !searching && (
              <div className="text-[11px] text-slate-400 font-bold px-1">
                لا توجد نتائج مطابقة. تأكد من المعرف أو اضغط «إرسال طلب صداقة» إذا كنت تعرف المعرف بالضبط.
              </div>
            )}

            {/* Status Feedback Message */}
            {statusMsg && (
              <div
                className={`p-2.5 rounded-xl text-xs font-bold border ${
                  statusMsg.type === 'success'
                    ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                    : 'bg-rose-500/15 border-rose-400/50 text-rose-200'
                }`}
              >
                {statusMsg.text}
              </div>
            )}
          </div>
          )}
          {!myUsername && statusMsg && (
            <div className="p-2.5 rounded-xl text-xs font-bold border bg-rose-500/15 border-rose-400/50 text-rose-200">
              {statusMsg.text}
            </div>
          )}

          {/* ==================== MY FRIENDS LIST ==================== */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white flex items-center gap-1.5">
                <Users className="w-4 h-4 text-sky-400" />
                <span>قائمة أصدقائك ({friends.length})</span>
              </h3>
              <span className="text-[11px] text-slate-400 font-bold">
                تتحدث حالة الاتصال والغرف تلقائياً
              </span>
            </div>

            {friends.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#041421]/60 border border-dashed border-slate-700 text-center text-xs text-slate-400">
                لا يوجد أصدقاء بعد. ابحث عن صديقك بمعرفه الفريد وأرسل له طلب صداقة، وسيظهر هنا فور قبوله!
              </div>
            ) : (
              <div className="space-y-2.5">
                {friends.map(friend => {
                  const wasInvited = invitedUsernames[friend.username];
                  return (
                    <div
                      key={friend.username}
                      className="p-3.5 rounded-2xl bg-[#051a2b]/95 border border-sky-500/35 hover:border-sky-400/60 transition-all flex items-center justify-between gap-3 flex-wrap"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative shrink-0">
                          <img
                            src={friend.avatar}
                            alt={friend.displayName}
                            className="w-12 h-12 rounded-full object-cover border-2 border-sky-400"
                          />
                          <span
                            className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 border-[#051a2b] ${
                              friend.onlineStatus === 'ONLINE'
                                ? 'bg-lime-400'
                                : friend.onlineStatus === 'IN_ROOM'
                                ? 'bg-amber-400'
                                : friend.onlineStatus === 'IN_GAME'
                                ? 'bg-purple-400'
                                : 'bg-slate-500'
                            }`}
                          />
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-black text-white truncate">
                              {friend.displayName}
                            </span>
                            <span
                              dir="ltr"
                              className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-[11px] font-mono font-bold text-sky-300"
                            >
                              @{friend.username}
                            </span>
                            <span className="text-[11px] font-bold text-amber-300">
                              🏆 {friend.multiplayerWins} فوز
                            </span>
                          </div>
                          <div className="mt-1">{renderStatusBadge(friend)}</div>
                        </div>
                      </div>

                      {/* Friend Action Buttons: Join their Room OR Invite to Private Room */}
                      <div className="flex items-center gap-2 mr-auto">
                        {friend.onlineStatus === 'IN_ROOM' &&
                          friend.activeRoomCode &&
                          friend.activeRoomCode !== activeRoomCode &&
                          onJoinRoomCode && (
                            <button
                              type="button"
                              onClick={() => {
                                sounds.playTap();
                                onJoinRoomCode(friend.activeRoomCode!);
                                onClose();
                              }}
                              className="px-3 py-2 rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-md hover:brightness-105 active:scale-95 transition-all cursor-pointer"
                            >
                              <Wifi className="w-3.5 h-3.5" />
                              <span>انضم لغرفته #{friend.activeRoomCode}</span>
                            </button>
                          )}

                        <button
                          type="button"
                          onClick={() => handleSendDirectInvite(friend)}
                          className={`px-3.5 py-2 rounded-xl font-black text-xs flex items-center gap-1.5 transition-all cursor-pointer ${
                            wasInvited
                              ? 'bg-emerald-500/25 border border-emerald-400 text-emerald-200'
                              : 'bg-gradient-to-b from-[#38bdf8] to-[#0284c7] hover:brightness-110 text-slate-950 shadow-md active:scale-95'
                          }`}
                        >
                          {wasInvited ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>تم إرسال الدعوة</span>
                            </>
                          ) : (
                            <>
                              <Send className="w-3.5 h-3.5" />
                              <span>
                                {activeRoomCode
                                  ? `دعوة للغرفة #${activeRoomCode}`
                                  : 'دعوة لغرفة خاصة 🔒'}
                              </span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRemoveFriend(friend.username, friend.displayName)}
                          className="p-2 rounded-xl bg-slate-900 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-slate-800 transition-colors cursor-pointer"
                          title="إزالة من الأصدقاء"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                        {currentUser?.username && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setReportTarget({
                                  username: friend.username,
                                  displayName: friend.displayName
                                })
                              }
                              className="p-2 rounded-xl bg-slate-900 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-slate-800 transition-colors cursor-pointer"
                              title="الإبلاغ عن اللاعب"
                            >
                              <Flag className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleBlockPlayer(friend.username, friend.displayName)}
                              className="p-2 rounded-xl bg-slate-900 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-slate-800 transition-colors cursor-pointer"
                              title="حظر اللاعب"
                            >
                              <Ban className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* ==================== SUGGESTED PLAYERS TO ADD ==================== */}
          {suggestions.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-800/80">
              <span className="text-xs font-black text-sky-300 block">
                لاعبون مقترحون في فتّشها (إضافة سريعة بالمعرف الفريد):
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {suggestions.map(sug => (
                  <div
                    key={sug.username}
                    className="p-2.5 rounded-2xl bg-[#04131f] border border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={sug.avatar}
                        alt={sug.displayName}
                        className="w-9 h-9 rounded-full object-cover border border-sky-400/60 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-black text-white truncate">
                          {sug.displayName}
                        </div>
                        <div dir="ltr" className="text-[11px] font-mono text-sky-400 truncate">
                          @{sug.username}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {renderAddButtonForStatus(sug, 'NONE', true)}
                      {currentUser?.username && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setReportTarget({
                                username: sug.username,
                                displayName: sug.displayName
                              })
                            }
                            className="p-1.5 rounded-xl bg-slate-900 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-slate-800 cursor-pointer"
                            title="إبلاغ"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBlockPlayer(sug.username, sug.displayName)}
                            className="p-1.5 rounded-xl bg-slate-900 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-slate-800 cursor-pointer"
                            title="حظر"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ==================== BLOCKED PLAYERS MANAGEMENT ==================== */}
          {currentUser?.username && (
            <div className="pt-2 border-t border-slate-800/80 space-y-2">
              <button
                type="button"
                onClick={() => setShowBlockedList(prev => !prev)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#04131f] border border-slate-800 hover:border-rose-400/40 flex items-center justify-between text-xs font-black text-slate-300 cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Ban className="w-3.5 h-3.5 text-rose-400" />
                  <span>قائمة المحظورين ({blockedUsers.length})</span>
                </span>
                <span className="text-[11px] text-sky-400">
                  {showBlockedList ? 'إخفاء' : 'عرض وإدارة'}
                </span>
              </button>

              {showBlockedList && (
                <div className="space-y-2">
                  {blockedUsers.length === 0 ? (
                    <div className="p-3 rounded-xl bg-[#04131f] border border-slate-800 text-[11px] text-slate-400 text-center">
                      لا يوجد لاعبون محظورون حالياً
                    </div>
                  ) : (
                    blockedUsers.map(b => (
                      <div
                        key={b.username}
                        className="p-2.5 rounded-xl bg-[#04131f] border border-rose-500/30 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <img
                            src={b.avatar}
                            alt={b.displayName}
                            className="w-8 h-8 rounded-full object-cover border border-rose-400/50 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-black text-white truncate">{b.displayName}</div>
                            <div dir="ltr" className="text-[10px] font-mono text-slate-400 truncate">
                              @{b.username}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleUnblockPlayer(b.username, b.displayName)}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-emerald-500/20 border border-slate-700 hover:border-emerald-400/50 text-[11px] font-black text-slate-200 flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <ShieldOff className="w-3 h-3" />
                          <span>إلغاء الحظر</span>
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      </div>

      {reportTarget && (
        <ReportPlayerModal
          isOpen={true}
          onClose={() => setReportTarget(null)}
          currentUser={currentUser}
          targetUsername={reportTarget.username}
          targetDisplayName={reportTarget.displayName}
          context="FRIENDS"
          onReported={(updatedUser) => {
            if (updatedUser && onUpdateUser) onUpdateUser(updatedUser);
            fetchFriendsData();
          }}
        />
      )}
    </div>
  );
};
