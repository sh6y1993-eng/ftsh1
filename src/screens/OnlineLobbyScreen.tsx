import React, { useState, useEffect, useRef } from 'react';
import {
  PlayerProfile,
  OnlineRoom,
  OnlineRoomPlayer,
  PublicRoomSummary,
  ScreenState,
  FriendProfileSummary,
  OnlineGameModeId,
  OnlineDifficulty
} from '../types/game';
import {
  CATEGORIES,
  PREMIUM_CATEGORIES,
  ONLINE_MODE_ITEMS,
  ONLINE_DIFFICULTY_CONFIGS,
  getOnlineDifficultyConfig,
  findCategoryById,
  getRandomCategoryWords
} from '../engine/gameCategories';
import { generateWordSearchGrid } from '../engine/wordSearch';
import { FriendsModal } from '../components/FriendsModal';
import { StoreModal } from '../components/StoreModal';
import { ReportPlayerModal } from '../components/ReportPlayerModal';
import { checkTextModeration } from '../engine/moderation';
import { realtimeSync, assignSeatColor, ONLINE_PLAYER_COLORS } from '../services/realtimeSync';
import {
  Wifi,
  Users,
  Play,
  Copy,
  Check,
  ArrowLeft,
  Zap,
  Globe,
  Lock,
  Sparkles,
  ChevronDown,
  ChevronLeft,
  Crown,
  Shuffle,
  Share2,
  LayoutGrid,
  Pencil,
  Trophy,
  QrCode,
  Info,
  X,
  RefreshCw,
  Send,
  UserPlus,
  Timer,
  Flag,
  Ban
} from 'lucide-react';
import { sounds } from '../utils/audio';
import {
  apiFetch as fetch,
  getStoredAuthToken,
  extractTokenUsernameClient,
  clearStoredAuthToken,
  loginAsGuestAccount,
  saveUserToLocalMap,
  mergePlayerProfiles
} from '../services/supabaseClient';
import { resolveWebSocketUrl } from '../utils/iosNative';
import { FitToScreen } from '../components/FitToScreen';

interface OnlineLobbyScreenProps {
  user: PlayerProfile | null;
  initialMode?: 'ENTRY' | 'CREATE' | 'JOIN';
  initialJoinCode?: string | null;
  initialInviteFriend?: FriendProfileSummary | null;
  onClearInitialLobbyAction?: () => void;
  onUpdateUser?: (user: PlayerProfile) => void;
  onNavigate: (screen: ScreenState) => void;
  onStartOnlineGame: (room: OnlineRoom, ws: WebSocket, isHost: boolean, myPlayerId: string) => void;
}

export const OnlineLobbyScreen: React.FC<OnlineLobbyScreenProps> = ({
  user,
  initialMode = 'ENTRY',
  initialJoinCode = null,
  initialInviteFriend = null,
  onClearInitialLobbyAction,
  onUpdateUser,
  onNavigate,
  onStartOnlineGame
}) => {
  const defaultFirstName = user?.displayName?.split(' ')[0] || 'أحمد';
  const [mode, setMode] = useState<'ENTRY' | 'CREATE' | 'JOIN'>(initialMode);

  // Create Room Form State (matching انشاء غرفه.png)
  const [roomName, setRoomName] = useState<string>(`غرفة ${defaultFirstName}`);
  const [selectedCategory, setSelectedCategory] = useState<string>('kuwait_heritage');
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState<boolean>(false);
  const [stagesCount, setStagesCount] = useState<5 | 10 | 20 | 50>(50);
  const [difficulty, setDifficulty] = useState<OnlineDifficulty>('MEDIUM');
  const [maxPlayers, setMaxPlayers] = useState<2 | 3 | 4>(4);
  const [isPublicRoom, setIsPublicRoom] = useState<boolean>(false); // false = خاصة (selected in screenshot), true = عامة
  const [selectedGameMode, setSelectedGameMode] = useState<OnlineGameModeId>('WORD_RACE');
  const [showStoreModal, setShowStoreModal] = useState<boolean>(false);
  const speedModeOwned = (user?.unlockedOnlineModes || []).includes('SPEED_REVEAL_20S');
  // A new player gets ONE free speed-mode game; after that it must be bought (500 coins) or unlocked with a code
  const speedTrialAvailable = !speedModeOwned && !user?.speedTrialUsed;
  const isSpeedModeUnlocked = speedModeOwned || speedTrialAvailable;

  // Entry Screen Quick Room Code Input & Join Room 5-Character Boxes State
  const [entryRoomCode, setEntryRoomCode] = useState<string>('');
  const entryCodeInputRef = useRef<HTMLInputElement | null>(null);
  const [codeChars, setCodeChars] = useState<string[]>(['K', 'W', 'T', '5', '5']);
  const codeInputsRef = useRef<(HTMLInputElement | null)[]>([]);
  const [showQrModal, setShowQrModal] = useState<boolean>(false);

  // Active Room & WebSocket State
  const [activeRoom, setActiveRoom] = useState<OnlineRoom | null>(null);
  const [isQuickMatchWaiting, setIsQuickMatchWaiting] = useState(false);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isConnected, setIsConnected] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Friends & Direct Room Invitation State
  const [showFriendsModal, setShowFriendsModal] = useState(false);
  const [friendsList, setFriendsList] = useState<FriendProfileSummary[]>([]);
  const [invitedMap, setInvitedMap] = useState<Record<string, boolean>>({});
  const [inviteToast, setInviteToast] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    username: string;
    displayName: string;
    roomCode?: string;
    context?: 'ONLINE_LOBBY' | 'PUBLIC_ROOM';
  } | null>(null);
  const pendingAutoInviteRef = useRef<FriendProfileSummary | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const wsAuthKeyRef = useRef<string>('');
  const verifiedTokenRef = useRef<string | null>(null);
  const reconcilePromiseRef = useRef<Promise<{ username: string; token: string | null }> | null>(null);
  const userRef = useRef(user);
  userRef.current = user;
  const activeRoomRef = useRef<OnlineRoom | null>(null);
  activeRoomRef.current = activeRoom;
  const isStartingMatchRef = useRef(false);
  const hasStartedGameRef = useRef(false);
  const isCheckingCloudJoinRef = useRef(false);

  const getVerifiedSessionAuth = (): { username: string; token: string | null } => {
    const curUser = userRef.current;
    const uname = curUser?.username?.trim() || '';
    if (!uname) return { username: '', token: null };
    const cleanUname = uname.replace(/^@+/, '').toLowerCase().replace(/\s+/g, '_');
    const directToken =
      curUser?.authToken && extractTokenUsernameClient(curUser.authToken) === cleanUname
        ? curUser.authToken
        : null;
    const token = directToken || getStoredAuthToken(uname);
    return { username: uname, token };
  };

  const ensureVerifiedOnlineSession = (
    forceRefreshGuest = false
  ): Promise<{ username: string; token: string | null }> => {
    if (reconcilePromiseRef.current && !forceRefreshGuest) {
      return reconcilePromiseRef.current;
    }

    const task = (async (): Promise<{ username: string; token: string | null }> => {
      const curUser = userRef.current;
      let { username, token } = getVerifiedSessionAuth();
      const isGuest = !curUser || !username || username.toLowerCase().startsWith('guest_');

      if (!forceRefreshGuest && username && token) {
        if (verifiedTokenRef.current === token) {
          return { username, token };
        }
        try {
          const res = await fetch('/api/auth/me', {
            headers: {
              Authorization: `Bearer ${token}`,
              'x-auth-token': token
            }
          });
          if (res.ok) {
            const ct = res.headers.get('content-type') || '';
            if (ct.includes('application/json')) {
              const data = await res.json().catch(() => null);
              if (data?.success && data?.user) {
                verifiedTokenRef.current = token;
                return { username, token };
              }
            }
          } else if (res.status === 401 || res.status === 403) {
            clearStoredAuthToken(username);
            verifiedTokenRef.current = null;
            token = null;
          } else {
            // Non-auth error (e.g. static host 404); keep existing token
            return { username, token };
          }
        } catch {
          // Network unreachable / offline; keep local state
          return { username, token };
        }
      }

      if ((!token || forceRefreshGuest) && isGuest) {
        try {
          if (curUser?.username && curUser.username.toLowerCase().startsWith('guest_')) {
            sessionStorage.setItem('fatteshha_session_guest_id', curUser.username);
          }
        } catch {
          // Ignore storage error
        }

        try {
          const freshGuest = await loginAsGuestAccount();
          const baseFresh: PlayerProfile = {
            ...freshGuest,
            displayName:
              curUser?.displayName && curUser.displayName !== 'لاعب كويتي'
                ? curUser.displayName
                : freshGuest.displayName,
            avatar: curUser?.avatar || freshGuest.avatar
          };
          const merged = curUser
            ? mergePlayerProfiles(baseFresh, {
                ...curUser,
                id: freshGuest.id,
                username: freshGuest.username,
                authToken: freshGuest.authToken
              })
            : baseFresh;
          const ensured: PlayerProfile = {
            ...merged,
            id: freshGuest.id,
            username: freshGuest.username,
            authToken: freshGuest.authToken
          };
          const saved = saveUserToLocalMap(ensured);
          userRef.current = saved;
          onUpdateUser?.(saved);
          verifiedTokenRef.current = saved.authToken || null;
          return {
            username: saved.username,
            token: saved.authToken || null
          };
        } catch {
          return { username, token };
        }
      }

      return { username, token };
    })().finally(() => {
      reconcilePromiseRef.current = null;
    });

    reconcilePromiseRef.current = task;
    return task;
  };

  // Reset match start flags when active room changes
  useEffect(() => {
    hasStartedGameRef.current = false;
    isStartingMatchRef.current = false;
  }, [activeRoom?.code]);

  // Sync default room name when active user changes
  useEffect(() => {
    if (user?.displayName) {
      const first = user.displayName.split(' ')[0];
      setRoomName(`غرفة ${first}`);
    }
  }, [user?.displayName]);

  // Unique per-tab player ID so 2 tabs (even duplicated tabs) or 2 devices can play 1v1 together
  const tabPlayerIdRef = useRef<string>('');
  const tabGuestNameRef = useRef<string>('');
  if (!tabPlayerIdRef.current) {
    const baseId = user?.id || 'guest';
    const isFreshOrDuplicatedWindow =
      typeof window !== 'undefined' && (!window.name || !window.name.startsWith('fts_win_'));
    if (isFreshOrDuplicatedWindow && typeof window !== 'undefined') {
      window.name = `fts_win_${Math.random().toString(36).substring(2, 8)}`;
      sessionStorage.removeItem('fatteshha_online_tab_id');
      sessionStorage.removeItem('fatteshha_online_tab_name');
    }
    let storedTabId = sessionStorage.getItem('fatteshha_online_tab_id');
    if (!storedTabId) {
      storedTabId = `${baseId}_${Math.random().toString(36).substring(2, 7)}`;
      sessionStorage.setItem('fatteshha_online_tab_id', storedTabId);
    }
    let storedTabName = sessionStorage.getItem('fatteshha_online_tab_name');
    if (!storedTabName) {
      const tag = Math.floor(100 + Math.random() * 899);
      storedTabName = `ضيف فتّشها #${tag}`;
      sessionStorage.setItem('fatteshha_online_tab_name', storedTabName);
    }
    tabPlayerIdRef.current = storedTabId;
    tabGuestNameRef.current = storedTabName;
  }

  const getPlayerPayload = (overrideUsername?: string) => ({
    id: tabPlayerIdRef.current,
    username:
      overrideUsername ||
      userRef.current?.username?.trim() ||
      `guest_${tabPlayerIdRef.current.slice(-4)}`,
    displayName:
      userRef.current?.displayName && userRef.current.displayName !== 'لاعب كويتي'
        ? userRef.current.displayName
        : tabGuestNameRef.current || 'ضيف فتّشها',
    avatar: userRef.current?.avatar || '/assets/images/avatar_kuwaiti_boy_1794404782928.jpg'
  });

  // Fetch active public rooms via REST + Supabase Cloud room snapshots
  const fetchPublicRooms = async () => {
    try {
      const viewer = userRef.current?.username;
      const query = viewer ? `?viewer=${encodeURIComponent(viewer)}` : '';
      const [res, cloudRooms] = await Promise.all([
        fetch(`/api/rooms/public${query}`).catch(() => null),
        realtimeSync.fetchCloudPublicRooms().catch(() => [] as PublicRoomSummary[])
      ]);

      const merged = new Map<string, PublicRoomSummary>();
      for (const cr of cloudRooms) {
        if (cr?.code) merged.set(cr.code.toUpperCase(), cr);
      }

      if (res && res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
        const data = await res.json().catch(() => null);
        if (data?.success && Array.isArray(data.rooms)) {
          for (const sr of data.rooms as PublicRoomSummary[]) {
            if (sr?.code) merged.set(sr.code.toUpperCase(), sr);
          }
        }
      }

      const list = Array.from(merged.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      setPublicRooms(list);
    } catch {
      // Ignore
    }
  };

  const blockedSet = new Set((user?.blockedUsers || []).map(u => u.toLowerCase()));
  const visiblePublicRooms = publicRooms.filter(
    r => !r.hostUsername || !blockedSet.has(r.hostUsername.toLowerCase())
  );

  const handleBlockPlayerFromLobby = async (targetUsername: string, targetDisplayName: string) => {
    if (!user?.username || !targetUsername) return;
    sounds.playTap();
    try {
      const res = await fetch('/api/moderation/block', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: user.username,
          targetUsername
        })
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        sounds.playVictory();
        if (data.user && onUpdateUser) {
          onUpdateUser(data.user);
        }
        setInviteToast(`🚫 تم حظر «${targetDisplayName}» ولن تظهر غرفه أو رسائله لك`);
        setTimeout(() => setInviteToast(null), 3500);
        fetchPublicRooms();
      }
    } catch {
      sounds.playError();
    }
  };

  // Initialize or maintain WebSocket connection
  const getWebSocket = (overrideAuth?: { username?: string; token?: string | null }) => {
    const resolved = overrideAuth
      ? { username: overrideAuth.username?.trim() || '', token: overrideAuth.token ?? null }
      : getVerifiedSessionAuth();
    const nextAuthKey = `${resolved.username}:${resolved.token || ''}`;

    if (
      wsRef.current &&
      (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)
    ) {
      if (wsAuthKeyRef.current === nextAuthKey) {
        return wsRef.current;
      }
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }

    wsAuthKeyRef.current = nextAuthKey;
    const wsUrl = resolveWebSocketUrl(undefined, resolved.token, resolved.username);
    const socket = new WebSocket(wsUrl);

    socket.onopen = () => {
      setIsConnected(true);
      socket.send(JSON.stringify({ type: 'GET_PUBLIC_ROOMS', payload: {} }));
      const latestAuth = getVerifiedSessionAuth();
      const sendUname = resolved.username || latestAuth.username;
      const sendToken = resolved.token || latestAuth.token;
      if (sendUname && sendToken) {
        socket.send(
          JSON.stringify({
            type: 'REGISTER_PRESENCE',
            authToken: sendToken,
            payload: { username: sendUname, authToken: sendToken }
          })
        );
      }
    };

    socket.onerror = (e) => {
      console.warn('WS error observed, REST fallback will maintain full functionality:', e);
      setIsConnected(false);
    };

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        const { type, payload } = data;

        if (type === 'PUBLIC_ROOMS_UPDATED') {
          const rooms: PublicRoomSummary[] = payload.rooms || [];
          void realtimeSync.fetchCloudPublicRooms().then(cloudRooms => {
            const merged = new Map<string, PublicRoomSummary>();
            for (const cr of cloudRooms) {
              if (cr?.code) merged.set(cr.code.toUpperCase(), cr);
            }
            for (const sr of rooms) {
              if (sr?.code) merged.set(sr.code.toUpperCase(), sr);
            }
            setPublicRooms(Array.from(merged.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
          });
        } else if (type === 'FRIENDS_PRESENCE_UPDATED') {
          if (Array.isArray(payload?.friends)) {
            setFriendsList(payload.friends);
          }
        } else if (type === 'ROOM_CREATED' || type === 'ROOM_UPDATED') {
          setIsSubmitting(false);
          setActiveRoom(payload.room);
          if (payload.room) {
            void saveRoomLocally(payload.room);
          }
          if (payload.isQuickMatchWaiting) {
            setIsQuickMatchWaiting(true);
          }
          setErrorMsg('');
          // If a private room was created specifically to invite a friend, dispatch the invite immediately
          if (pendingAutoInviteRef.current && payload.room?.code) {
            const targetFriend = pendingAutoInviteRef.current;
            pendingAutoInviteRef.current = null;
            sendDirectRoomInviteToFriend(targetFriend, payload.room.code, payload.room.roomName);
          }
        } else if (type === 'ERROR') {
          if (isCheckingCloudJoinRef.current) {
            // Do not abort while Supabase Cloud Room Snapshot lookup is still in progress
            return;
          }
          const errCode = String(payload?.code || '');
          if (errCode === 'MODE_LOCKED' && user) {
            // The server says speed mode is not owned (e.g. a stale cached profile): fix the local view so the store lets the player buy it
            onUpdateUser?.({
              ...user,
              unlockedOnlineModes: (user.unlockedOnlineModes || []).filter(m => m !== 'SPEED_REVEAL_20S'),
              speedTrialUsed: true
            });
            setSelectedGameMode('WORD_RACE');
          }
          const isAuthWsError = errCode === 'UNAUTHORIZED' || errCode === 'FORBIDDEN_USER_SPOOF';
          if (isAuthWsError) {
            clearStoredAuthToken(getVerifiedSessionAuth().username);
            verifiedTokenRef.current = null;
            if (!isSubmitting && !isStartingMatchRef.current) {
              void ensureVerifiedOnlineSession(true).then((healed) => {
                if (healed.username && healed.token) {
                  getWebSocket(healed);
                }
              });
              return;
            }
          }
          setIsSubmitting(false);
          isStartingMatchRef.current = false;
          sounds.playError();
          setErrorMsg(
            isAuthWsError
              ? 'انتهت صلاحية الجلسة الحالية، يرجى المحاولة مرة أخرى أو إعادة تسجيل الدخول'
              : payload.message || 'حدث خطأ في الغرفة'
          );
          setIsQuickMatchWaiting(false);
        } else if (type === 'GAME_STARTED' && payload?.room) {
          if (hasStartedGameRef.current) return;
          hasStartedGameRef.current = true;
          setIsSubmitting(false);
          sounds.playVictory();
          setIsQuickMatchWaiting(false);
          const myId = tabPlayerIdRef.current;
          onStartOnlineGame(payload.room, socket, payload.room.hostId === myId, myId);
        }
      } catch (err) {
        console.error('WS parse err:', err);
      }
    };

    socket.onclose = () => {
      setIsConnected(false);
    };

    wsRef.current = socket;
    return socket;
  };

  const fetchFriendsList = async () => {
    try {
      const uname = userRef.current?.username?.trim();
      if (!uname) return;
      // Server is the single source of truth for friendships & presence
      const res = await fetch(`/api/friends?username=${encodeURIComponent(uname)}`).catch(() => null);
      if (res && res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
        const data = await res.json().catch(() => null);
        if (data?.success && Array.isArray(data.friends)) {
          setFriendsList(data.friends as FriendProfileSummary[]);
        }
      }
    } catch {
      // Ignore
    }
  };

  const sendDirectRoomInviteToFriend = async (
    friend: FriendProfileSummary,
    overrideCode?: string,
    overrideRoomName?: string
  ) => {
    const code = overrideCode || activeRoom?.code;
    const fromUname = userRef.current?.username?.trim();
    if (!code || !fromUname) return;
    sounds.playTap();
    try {
      const res = await fetch('/api/friends/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromUsername: fromUname,
          toUsername: friend.username,
          roomCode: code
        })
      }).catch(() => null);
      const data =
        res && (res.headers.get('content-type') || '').includes('application/json')
          ? await res.json().catch(() => null)
          : null;
      if (res?.ok && data?.success) {
        sounds.playMultiplayerWordScore(2, 0);
        setInvitedMap(prev => ({ ...prev, [friend.username]: true }));
        setInviteToast(
          `📩 تم إرسال دعوة مباشرة إلى «${friend.displayName}» (@${friend.username}) للانضمام إلى الغرفة #${code}!`
        );
      } else {
        sounds.playError();
        setInviteToast(`⚠️ ${data?.error || 'تعذر إرسال الدعوة حالياً، حاول مرة أخرى'}`);
      }
      setTimeout(() => setInviteToast(null), 3500);
    } catch {
      // Ignore
    }
  };

  // Check if player has an active room on the server to support instant session reconnection
  const checkActiveServerRoom = async () => {
    const uname = userRef.current?.username;
    if (!uname) return;
    try {
      const res = await fetch(`/api/rooms/active-for-player/${encodeURIComponent(uname)}`);
      if (!res.ok || !(res.headers.get('content-type') || '').includes('application/json')) return;
      const data = await res.json();
      if (data.success && data.room) {
        const srvRoom: OnlineRoom = data.room;
        const myP = Object.values(srvRoom.players || {}).find(
          p => p.username?.toLowerCase() === uname.toLowerCase() || p.id === tabPlayerIdRef.current
        );
        if (myP) {
          tabPlayerIdRef.current = myP.id;
          // Rejoin via REST + WS
          await fetch('/api/rooms/rejoin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: srvRoom.code, playerId: myP.id, username: uname })
          });
          const verified = getVerifiedSessionAuth();
          const socket = getWebSocket(verified);
          const sendRejoin = () => {
            socket.send(
              JSON.stringify({
                type: 'ROOM_REJOIN',
                authToken: verified.token || undefined,
                payload: {
                  code: srvRoom.code,
                  playerId: myP.id,
                  username: uname,
                  authToken: verified.token || undefined
                }
              })
            );
          };
          if (socket.readyState === WebSocket.OPEN) {
            sendRejoin();
          } else {
            socket.addEventListener('open', sendRejoin, { once: true });
          }
          if (srvRoom.state === 'PLAYING') {
            onStartOnlineGame(srvRoom, socket, srvRoom.hostId === myP.id, myP.id);
          } else if (!initialJoinCode && !initialInviteFriend) {
            setActiveRoom(srvRoom);
          }
        }
      }
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    let mounted = true;
    void ensureVerifiedOnlineSession().then((verified) => {
      if (!mounted) return;
      getWebSocket(verified);
      void fetchFriendsList();
      void fetchPublicRooms();
      void checkActiveServerRoom();
    });
    const pubInterval = setInterval(() => {
      if (!activeRoomRef.current) {
        void fetchPublicRooms();
      }
    }, 4000);
    return () => {
      mounted = false;
      clearInterval(pubInterval);
      if (!hasStartedGameRef.current && wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // Ignore
        }
        wsRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!user?.username) return;
    const verified = getVerifiedSessionAuth();
    if (verified.username && verified.token && wsAuthKeyRef.current && wsAuthKeyRef.current !== `${verified.username}:${verified.token}`) {
      getWebSocket(verified);
    }
  }, [user?.username, user?.authToken]);

  // Sync initialMode when parent screen switches (e.g. ONLINE_LOBBY vs ONLINE_JOIN)
  useEffect(() => {
    if (!activeRoomRef.current && !initialJoinCode && !initialInviteFriend) {
      setMode(initialMode);
    }
  }, [initialMode, initialJoinCode, initialInviteFriend]);

  // Handle incoming one-click room join or friend invite from Home/Global banner
  useEffect(() => {
    if (initialJoinCode) {
      const clean = initialJoinCode.trim().toUpperCase().slice(0, 5);
      if (clean.length === 5) {
        setCodeChars(clean.split(''));
      }
      setEntryRoomCode(clean);
      setMode('JOIN');
      joinRoomByCode(clean);
      onClearInitialLobbyAction?.();
    } else if (initialInviteFriend) {
      setMode('CREATE');
      pendingAutoInviteRef.current = initialInviteFriend;
      setIsPublicRoom(false);
      void ensureVerifiedOnlineSession().then((verified) => {
        const socket = getWebSocket(verified);
        const currentPlayer = getPlayerPayload(verified.username);
        const cleanRoomName = roomName.trim() || `غرفة ${defaultFirstName}`;
        const sendCreate = () => {
          try {
            socket.send(
              JSON.stringify({
                type: 'ROOM_CREATE',
                authToken: verified.token || undefined,
                payload: {
                  roomName: cleanRoomName,
                  player: currentPlayer,
                  categoryId: selectedCategory,
                  levelNumber: 1,
                  stagesCount,
                  difficulty,
                  maxPlayers,
                  isPublic: false,
                  gameMode: isSpeedModeUnlocked ? selectedGameMode : 'WORD_RACE'
                }
              })
            );
          } catch {
            // Fallback will catch
          }
        };
        if (socket.readyState === WebSocket.OPEN) {
          sendCreate();
        } else {
          socket.addEventListener('open', sendCreate, { once: true });
        }
      });
      onClearInitialLobbyAction?.();
    }
  }, [initialJoinCode, initialInviteFriend]);

  // Generate 5-character Kuwaiti room code like KWT55, Q8R42, FTS88 (used only for offline/static fallback)
  const generateFiveCharCode = (prefix = 'KWT') => {
    const prefixes = [prefix, 'KWT', 'Q8R', 'FTS'];
    const p = prefixes[Math.floor(Math.random() * prefixes.length)].slice(0, 3).padEnd(3, 'K');
    const num = Math.floor(10 + Math.random() * 89);
    return `${p}${num}`;
  };

  // Cross-tab broadcast channel & localStorage store for seamless peer multiplayer on static hosts like Netlify
  const localChannelRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel('fatteshha_online_rooms_channel');
        localChannelRef.current = channel;
        channel.onmessage = (event) => {
          const { type, payload } = event.data || {};
          if (type === 'ROOM_UPDATED' && payload?.room) {
            setActiveRoom((prev) => {
              if (prev && prev.code === payload.room.code) {
                return payload.room;
              }
              return prev;
            });
          }
        };
      }
    } catch {
      // Ignore
    }
    return () => {
      try {
        localChannelRef.current?.close();
      } catch {
        // Ignore
      }
    };
  }, []);

  const saveRoomLocally = (roomObj: OnlineRoom): Promise<void> => {
    try {
      const raw = localStorage.getItem('fatteshha_local_rooms_v1');
      const all: Record<string, OnlineRoom> = raw ? JSON.parse(raw) : {};
      all[roomObj.code] = roomObj;
      localStorage.setItem('fatteshha_local_rooms_v1', JSON.stringify(all));
      localChannelRef.current?.postMessage({ type: 'ROOM_UPDATED', payload: { room: roomObj } });
    } catch {
      // Ignore
    }
    return realtimeSync.saveCloudRoomSnapshot(roomObj);
  };

  const getRoomLocally = (code: string): OnlineRoom | null => {
    try {
      const raw = localStorage.getItem('fatteshha_local_rooms_v1');
      if (!raw) return null;
      const all: Record<string, OnlineRoom> = JSON.parse(raw);
      return all[code.toUpperCase()] || null;
    } catch {
      return null;
    }
  };

  // "ابحث عن لاعب": the server pairs this player with another one who is searching; if nobody shows up within ~10 s a
  // clearly labelled robot (🤖) joins so the game never waits forever.
  const handleQuickMatchSearch = async () => {
    if (isSubmitting) return;
    sounds.playTap();
    setErrorMsg('');
    setIsSubmitting(true);
    const verified = await ensureVerifiedOnlineSession();
    const currentPlayer = getPlayerPayload(verified.username);
    setIsQuickMatchWaiting(true);
    const socket = getWebSocket(verified);
    const sendSearch = () => {
      try {
        socket.send(
          JSON.stringify({
            type: 'QUICK_MATCH',
            authToken: verified.token || undefined,
            payload: {
              player: currentPlayer,
              categoryId: selectedCategory,
              stagesCount: 10,
              difficulty: 'MEDIUM',
              maxPlayers: 2,
              gameMode: 'WORD_RACE'
            }
          })
        );
      } catch {
        setIsSubmitting(false);
        setIsQuickMatchWaiting(false);
        setErrorMsg('تعذر بدء البحث، تأكد من الاتصال وحاول مرة أخرى');
      }
    };
    if (socket.readyState === WebSocket.OPEN) {
      sendSearch();
    } else {
      socket.addEventListener('open', sendSearch, { once: true });
    }
    // If the server never answers (offline / blocked), stop the spinner and say so
    setTimeout(() => {
      if (!activeRoomRef.current) {
        setIsSubmitting(false);
        setIsQuickMatchWaiting(false);
        setErrorMsg('تعذر الوصول إلى السيرفر الآن. حاول مرة أخرى');
      }
    }, 8000);
  };

  // Create Room action with instant visual feedback, server sync, and infallible client-side fallback (for Netlify/Vercel static hosting)
  const handleCreateRoomSubmit = async () => {
    if (isSubmitting) return;
    sounds.playTap();
    setErrorMsg('');

    const cleanRoomName = roomName.trim() || `غرفة ${defaultFirstName}`;
    const roomMod = checkTextModeration(cleanRoomName, 'اسم الغرفة');
    if (!roomMod.allowed) {
      sounds.playError();
      setErrorMsg(roomMod.reason || 'اسم الغرفة يحتوي على ألفاظ غير لائقة، يرجى اختيار اسم مناسب');
      return;
    }

    setIsSubmitting(true);
    const verified = await ensureVerifiedOnlineSession();
    const currentPlayer = getPlayerPayload(verified.username);
    const chosenMode: OnlineGameModeId =
      selectedGameMode === 'SPEED_REVEAL_20S' && isSpeedModeUnlocked ? 'SPEED_REVEAL_20S' : 'WORD_RACE';
    const wantPublic = Boolean(isPublicRoom);
    setIsQuickMatchWaiting(wantPublic);
    let completed = false;

    // Send ROOM_CREATE via WebSocket if available (with isPublic: wantPublic)
    const socket = getWebSocket(verified);
    const sendCreate = () => {
      try {
        socket.send(
          JSON.stringify({
            type: 'ROOM_CREATE',
            authToken: verified.token || undefined,
            payload: {
              roomName: cleanRoomName,
              player: currentPlayer,
              categoryId: selectedCategory,
              levelNumber: 1,
              stagesCount,
              difficulty,
              maxPlayers,
              isPublic: wantPublic,
              gameMode: chosenMode
            }
          })
        );
      } catch {
        // Handled by fallback
      }
    };

    if (socket.readyState === WebSocket.OPEN) {
      sendCreate();
    } else {
      socket.addEventListener('open', sendCreate, { once: true });
    }

    // Immediate REST fallback + infallible client-side & Supabase Cloud creation for Vercel/Netlify static host
    setTimeout(async () => {
      if (completed || activeRoomRef.current) {
        setIsSubmitting(false);
        void fetchPublicRooms();
        return;
      }
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (verified.token) {
          headers['Authorization'] = `Bearer ${verified.token}`;
          headers['x-auth-token'] = verified.token;
        }
        const res = await fetch('/api/rooms/create', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            roomName: cleanRoomName,
            player: currentPlayer,
            categoryId: selectedCategory,
            levelNumber: 1,
            stagesCount,
            difficulty,
            maxPlayers,
            isPublic: wantPublic,
            gameMode: chosenMode
          })
        });
        if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
          const data = await res.json();
          if (data.success && data.room) {
            completed = true;
            await saveRoomLocally(data.room);
            if (!activeRoomRef.current) {
              setActiveRoom(data.room);
            }
            setErrorMsg('');
            setIsSubmitting(false);
            void fetchPublicRooms();
            return;
          }
        }
      } catch (err) {
        console.warn('Backend server unreachable (e.g. static hosting on Vercel). Activating cloud room engine:', err);
      }

      if (completed || activeRoomRef.current) {
        setIsSubmitting(false);
        return;
      }

      // Never create a local-only room: other players could not find its code on the server
      // ("الغرفة غير موجودة"). Ask the player to retry instead.
      setErrorMsg('تعذر إنشاء الغرفة الآن. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.');
      setIsSubmitting(false);
      void fetchPublicRooms();
    }, 450);
  };

  // Join room by code (from دخول الغرفه .png)
  const joinRoomByCode = async (targetCode: string) => {
    if (isSubmitting) return;
    sounds.playTap();
    setErrorMsg('');
    const cleanCode = targetCode.trim().toUpperCase();
    if (!cleanCode || cleanCode.length < 3) {
      setErrorMsg('يرجى إدخال رمز الغرفة المكون من 5 خانات');
      return;
    }

    setIsSubmitting(true);
    isCheckingCloudJoinRef.current = true;
    const verified = await ensureVerifiedOnlineSession();
    const currentPlayer = getPlayerPayload(verified.username);
    let completed = false;

    const guestPlayer: OnlineRoomPlayer = {
      ...currentPlayer,
      isHost: false,
      score: 0,
      totalScore: 0,
      wordsFound: [],
      streak: 0,
      roundWins: 0,
      color: ONLINE_PLAYER_COLORS[1],
      isReady: true,
      connected: true,
      lastActive: Date.now(),
      lastPing: Date.now()
    };

    const mergeGuestIntoRoom = (baseRoom: OnlineRoom): { room: OnlineRoom | null; error?: string } => {
      const existingPlayers = baseRoom.players || {};
      const maxAllowed = Number(baseRoom.maxPlayers) >= 2 ? Math.min(4, Number(baseRoom.maxPlayers)) : 2;
      let guestId = currentPlayer.id;
      if (guestId === baseRoom.hostId) {
        let slotIdx = 2;
        while (existingPlayers[`${currentPlayer.id}_p${slotIdx}`]) {
          slotIdx++;
        }
        guestId = `${currentPlayer.id}_p${slotIdx}`;
        tabPlayerIdRef.current = guestId;
        sessionStorage.setItem('fatteshha_online_tab_id', guestId);
      }

      const alreadyJoined = Boolean(existingPlayers[guestId]);
      if (!alreadyJoined && Object.keys(existingPlayers).length >= maxAllowed) {
        return {
          room: null,
          error: `الغرفة ممتلئة باللاعبين (الحد الأقصى ${maxAllowed} لاعبين)`
        };
      }

      const otherPlayers = Object.values(existingPlayers).filter(p => p.id !== guestId);
      const existingNames = new Set(otherPlayers.map(p => p.displayName));
      let safeName = guestPlayer.displayName;
      if (existingNames.has(safeName)) {
        let suffix = otherPlayers.length + 1;
        while (existingNames.has(`${guestPlayer.displayName} (${suffix})`)) {
          suffix++;
        }
        safeName = `${guestPlayer.displayName} (${suffix})`;
      }

      const seatColor =
        existingPlayers[guestId]?.color || assignSeatColor(existingPlayers, false);

      return {
        room: {
          ...baseRoom,
          players: {
            ...existingPlayers,
            [guestId]: {
              ...guestPlayer,
              id: guestId,
              displayName: safeName,
              color: seatColor
            }
          }
        }
      };
    };

    // A. Send via WebSocket if open
    const socket = getWebSocket(verified);
    const sendJoin = () => {
      try {
        socket.send(
          JSON.stringify({
            type: 'ROOM_JOIN',
            authToken: verified.token || undefined,
            payload: {
              code: cleanCode,
              player: currentPlayer
            }
          })
        );
      } catch {
        // Handled by REST / Cloud fallback
      }
    };
    if (socket.readyState === WebSocket.OPEN) {
      sendJoin();
    } else {
      socket.addEventListener('open', sendJoin, { once: true });
    }

    // B. Subscribe to real-time Supabase Broadcast channel for this room code
    await realtimeSync.subscribeToRoom(cleanCode, (msg) => {
      const { type, payload } = msg;
      if (type === 'ROOM_UPDATED' && payload?.room) {
        completed = true;
        setActiveRoom(payload.room);
        saveRoomLocally(payload.room);
        setErrorMsg('');
        setIsSubmitting(false);
      } else if (type === 'GAME_STARTED' && payload?.room) {
        if (!hasStartedGameRef.current) {
          hasStartedGameRef.current = true;
          sounds.playVictory();
          const ws = getWebSocket();
          onStartOnlineGame(payload.room, ws, false, tabPlayerIdRef.current);
        }
      }
    });

    // Publish JOIN_REQUEST and PING_ROOM over Supabase Realtime Broadcast to the host
    void realtimeSync.publishToRoom(cleanCode, 'JOIN_REQUEST', { player: guestPlayer }, currentPlayer.id);
    void realtimeSync.publishToRoom(cleanCode, 'PING_ROOM', {}, currentPlayer.id);

    // C. REST fallback (if Express backend is reachable)
    try {
      const joinHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (verified.token) {
        joinHeaders['Authorization'] = `Bearer ${verified.token}`;
        joinHeaders['x-auth-token'] = verified.token;
      }
      const res = await fetch('/api/rooms/join', {
        method: 'POST',
        headers: joinHeaders,
        body: JSON.stringify({
          code: cleanCode,
          player: currentPlayer
        })
      });
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        if (res.ok && data.success && data.room) {
          completed = true;
          const matchedMember = (
            Object.values(data.room.players || {}) as Array<{ id?: string; username?: string }>
          ).find(
            p =>
              p.id === currentPlayer.id ||
              (verified.username &&
                String(p.username || '').toLowerCase() === verified.username.toLowerCase())
          );
          const resolvedId =
            (typeof data.playerId === 'string' && data.playerId) || matchedMember?.id;
          if (resolvedId) {
            tabPlayerIdRef.current = resolvedId;
            try {
              sessionStorage.setItem('fatteshha_online_tab_id', resolvedId);
            } catch {
              // ignore storage errors
            }
          }
          setActiveRoom(data.room);
          saveRoomLocally(data.room);
          void realtimeSync.publishToRoom(cleanCode, 'ROOM_UPDATED', { room: data.room }, resolvedId || currentPlayer.id);
          setErrorMsg('');
          setIsSubmitting(false);
          return;
        }
        if (res.status === 400 || res.status === 403) {
          isCheckingCloudJoinRef.current = false;
          setIsSubmitting(false);
          sounds.playError();
          setErrorMsg(data.message || data.error || 'تعذر الانضمام إلى الغرفة');
          return;
        }
      }
    } catch {
      // Static host / Vercel fallback below
    }

    // D. Check locally stored room (if running on same browser)
    const localRoom = getRoomLocally(cleanCode);
    if (localRoom) {
      const mergeRes = mergeGuestIntoRoom(localRoom);
      if (!mergeRes.room) {
        isCheckingCloudJoinRef.current = false;
        setIsSubmitting(false);
        sounds.playError();
        setErrorMsg(mergeRes.error || 'الغرفة ممتلئة باللاعبين');
        return;
      }
      const updatedLocal = mergeRes.room;
      saveRoomLocally(updatedLocal);
      void realtimeSync.publishToRoom(cleanCode, 'ROOM_UPDATED', { room: updatedLocal }, tabPlayerIdRef.current);
      completed = true;
      setActiveRoom(updatedLocal);
      setErrorMsg('');
      setIsSubmitting(false);
      return;
    }

    // E. Check Supabase Cloud Room Snapshot store (works across different phones/TVs on ftsh1.vercel.app even if Host is in WhatsApp!)
    const cloudRoom = await realtimeSync.fetchCloudRoomSnapshot(cleanCode);
    if (cloudRoom) {
      const mergeRes = mergeGuestIntoRoom(cloudRoom);
      if (!mergeRes.room) {
        isCheckingCloudJoinRef.current = false;
        setIsSubmitting(false);
        sounds.playError();
        setErrorMsg(mergeRes.error || 'الغرفة ممتلئة باللاعبين');
        return;
      }
      const updatedCloud = mergeRes.room;
      await saveRoomLocally(updatedCloud);
      void realtimeSync.publishToRoom(cleanCode, 'JOIN_REQUEST', { player: updatedCloud.players[tabPlayerIdRef.current] || guestPlayer }, tabPlayerIdRef.current);
      void realtimeSync.publishToRoom(cleanCode, 'ROOM_UPDATED', { room: updatedCloud }, tabPlayerIdRef.current);
      completed = true;
      isCheckingCloudJoinRef.current = false;
      setActiveRoom(updatedCloud);
      setErrorMsg('');
      setIsSubmitting(false);
      if (updatedCloud.state === 'PLAYING' && Array.isArray(updatedCloud.grid) && updatedCloud.grid.length > 0) {
        if (!hasStartedGameRef.current) {
          hasStartedGameRef.current = true;
          sounds.playVictory();
          onStartOnlineGame(updatedCloud, socket, false, tabPlayerIdRef.current);
        }
      }
      return;
    }

    // F. Second broadcast retry after 1.2s in case host just finished opening the room
    setTimeout(() => {
      if (!completed && !activeRoomRef.current) {
        void realtimeSync.publishToRoom(cleanCode, 'JOIN_REQUEST', { player: guestPlayer }, currentPlayer.id);
        void realtimeSync.publishToRoom(cleanCode, 'PING_ROOM', {}, currentPlayer.id);
      }
    }, 1200);

    // If host hasn't responded within 4.2s, do one final cloud snapshot check before showing error
    setTimeout(async () => {
      isCheckingCloudJoinRef.current = false;
      if (!completed && !activeRoomRef.current) {
        const retryCloud = await realtimeSync.fetchCloudRoomSnapshot(cleanCode);
        if (retryCloud && !completed && !activeRoomRef.current) {
          const mergeRes = mergeGuestIntoRoom(retryCloud);
          if (!mergeRes.room) {
            setIsSubmitting(false);
            sounds.playError();
            setErrorMsg(mergeRes.error || 'الغرفة ممتلئة باللاعبين');
            return;
          }
          const updatedCloud = mergeRes.room;
          await saveRoomLocally(updatedCloud);
          void realtimeSync.publishToRoom(cleanCode, 'ROOM_UPDATED', { room: updatedCloud }, tabPlayerIdRef.current);
          completed = true;
          setActiveRoom(updatedCloud);
          setErrorMsg('');
          setIsSubmitting(false);
          return;
        }
        setIsSubmitting(false);
        setErrorMsg(`لم يتم العثور على الغرفة (${cleanCode}) — تأكد من الرمز أو أن المضيف لا يزال داخل الغرفة.`);
      }
    }, 4200);
  };

  // Instant creation of a room (server generates code)
  const handleCreateRoomWithCode = async (customCode: string) => {
    const cleanCode = (customCode || '').trim().toUpperCase() || generateFiveCharCode('KWT');
    sounds.playTap();
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const verified = await ensureVerifiedOnlineSession();
      const createHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (verified.token) {
        createHeaders['Authorization'] = `Bearer ${verified.token}`;
        createHeaders['x-auth-token'] = verified.token;
      }
      const res = await fetch('/api/rooms/create', {
        method: 'POST',
        headers: createHeaders,
        body: JSON.stringify({
          roomName: `غرفة ${defaultFirstName}`,
          player: getPlayerPayload(verified.username),
          categoryId: selectedCategory,
          levelNumber: 1,
          stagesCount,
          difficulty,
          maxPlayers,
          isPublic: true
        })
      });
      const data = await res.json();
      if (data.success && data.room) {
        saveRoomLocally(data.room);
        setActiveRoom(data.room);
        setIsSubmitting(false);
        return;
      }
    } catch {
      // Server unreachable: fall through to the error below
    }

    // Never create a local-only room: other players could not join a code the server does not know
    setErrorMsg('تعذر إنشاء الغرفة الآن. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.');
    setIsSubmitting(false);
  };

  // 5-Box OTP-style handlers for Join Room Code
  const handleCodeCharChange = (index: number, value: string) => {
    const cleaned = value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (!cleaned) {
      const next = [...codeChars];
      next[index] = '';
      setCodeChars(next);
      return;
    }

    // If user pasted or typed multiple characters
    if (cleaned.length > 1) {
      const next = [...codeChars];
      for (let i = 0; i < cleaned.length && index + i < 5; i++) {
        next[index + i] = cleaned[i];
      }
      setCodeChars(next);
      const nextFocusIdx = Math.min(4, index + cleaned.length);
      codeInputsRef.current[nextFocusIdx]?.focus();
      return;
    }

    const next = [...codeChars];
    next[index] = cleaned[0];
    setCodeChars(next);

    if (index < 4) {
      codeInputsRef.current[index + 1]?.focus();
    }
  };

  const handleCodeKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (!codeChars[index] && index > 0) {
        const next = [...codeChars];
        next[index - 1] = '';
        setCodeChars(next);
        codeInputsRef.current[index - 1]?.focus();
      } else {
        const next = [...codeChars];
        next[index] = '';
        setCodeChars(next);
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      codeInputsRef.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 4) {
      codeInputsRef.current[index + 1]?.focus();
    } else if (e.key === 'Enter') {
      joinRoomByCode(codeChars.join(''));
    }
  };

  const handleCodePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData
      .getData('text')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 5);
    if (pasted) {
      const next = ['', '', '', '', ''];
      for (let i = 0; i < 5; i++) {
        next[i] = pasted[i] || '';
      }
      setCodeChars(next);
      const focusIdx = Math.min(4, pasted.length);
      codeInputsRef.current[focusIdx]?.focus();
    }
  };

  const handleQuickMatchAccept = () => {
    if (!activeRoom) return;
    sounds.playTap();
    try {
      wsRef.current?.send(
        JSON.stringify({
          type: 'QUICK_MATCH_RESPOND',
          authToken: getVerifiedSessionAuth().token || undefined,
          payload: { code: activeRoom.code, accept: true }
        })
      );
    } catch {
      // The server auto-starts after a few seconds anyway
    }
  };

  const handleLeaveWaitingRoom = async () => {
    sounds.playTap();
    const currentCode = activeRoom?.code;
    const myId = getPlayerPayload().id;
    if (currentCode) {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(
            JSON.stringify({
              type: 'ROOM_LEAVE',
              authToken: getVerifiedSessionAuth().token || undefined,
              payload: {
                code: currentCode,
                playerId: myId
              }
            })
          );
        } catch {
          // REST will handle
        }
      }
      fetch('/api/rooms/leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: currentCode, playerId: myId })
      }).catch(() => {});
    }
    setActiveRoom(null);
    setIsQuickMatchWaiting(false);
  };

  const handleStartGame = async () => {
    if (!activeRoom) return;
    if (isStartingMatchRef.current || hasStartedGameRef.current) return;
    const playersCount = Object.keys(activeRoom.players).length;

    if (playersCount < 2) {
      sounds.playError();
      setErrorMsg('يجب انتظار انضمام لاعب ثانٍ على الأقل أو الضغط على «إدخال منافس مباشر الآن»');
      return;
    }

    isStartingMatchRef.current = true;
    setIsSubmitting(true);
    sounds.playTap();
    const verified = await ensureVerifiedOnlineSession();
    const socket = getWebSocket(verified);
    const myId = getPlayerPayload(verified.username).id;

    try {
      const startHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (verified.token) {
        startHeaders['Authorization'] = `Bearer ${verified.token}`;
        startHeaders['x-auth-token'] = verified.token;
      }
      const res = await fetch('/api/rooms/start', {
        method: 'POST',
        headers: startHeaders,
        body: JSON.stringify({
          code: activeRoom.code,
          username: verified.username || userRef.current?.username,
          playerId: myId
        })
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (data.success && data.room) {
          if (!hasStartedGameRef.current) {
            hasStartedGameRef.current = true;
            sounds.playVictory();
            saveRoomLocally(data.room);
            void realtimeSync.publishToRoom(activeRoom.code, 'GAME_STARTED', { room: data.room }, myId);
            onStartOnlineGame(data.room, socket, data.room.hostId === myId, myId);
          }
          return;
        } else {
          isStartingMatchRef.current = false;
          setIsSubmitting(false);
          sounds.playError();
          setErrorMsg(data.message || data.error || 'فشل بدء المباراة');
          return;
        }
      }
    } catch {
      // Fall through to Vercel/static host match start below
    }

    // Vercel/Netlify static fallback: start match with authoritative host board and sync via Supabase Cloud + Realtime
    if (hasStartedGameRef.current) return;
    hasStartedGameRef.current = true;
    const diffCfg = getOnlineDifficultyConfig(activeRoom.difficulty);
    const prevUsed = activeRoom.usedWords || [];
    const words = getRandomCategoryWords(activeRoom.categoryId, diffCfg.wordCount, prevUsed);
    const board = generateWordSearchGrid(words, diffCfg.gridSize, diffCfg.allowedDirections);
    const now = Date.now();
    const orderedPids = [
      activeRoom.hostId,
      ...Object.keys(activeRoom.players).filter(pid => pid !== activeRoom.hostId)
    ].filter(pid => Boolean(activeRoom.players[pid]));
    const firstTurnPid = orderedPids[0] || myId;
    const speedDeadlines: Record<string, number> | undefined =
      activeRoom.gameMode === 'SPEED_REVEAL_20S'
        ? { [firstTurnPid]: now + 20_000 }
        : undefined;
    const updatedRoom: OnlineRoom = {
      ...activeRoom,
      state: 'PLAYING',
      startedAt: now,
      usedWords: [...prevUsed, ...words],
      speedTurnSeconds: activeRoom.gameMode === 'SPEED_REVEAL_20S' ? 20 : activeRoom.speedTurnSeconds,
      playerDeadlines: speedDeadlines,
      grid: board.grid,
      gridSize: board.gridSize,
      words: words,
      wordPlacements: board.wordPlacements
    };
    saveRoomLocally(updatedRoom);
    void realtimeSync.publishToRoom(activeRoom.code, 'GAME_STARTED', { room: updatedRoom }, myId);
    sounds.playVictory();
    onStartOnlineGame(updatedRoom, socket, activeRoom.hostId === myId, myId);
  };

  const handleAddLiveRival = async () => {
    if (!activeRoom) return;
    if (isStartingMatchRef.current || hasStartedGameRef.current) return;
    isStartingMatchRef.current = true;
    setIsSubmitting(true);
    sounds.playTap();
    const verified = await ensureVerifiedOnlineSession();
    const socket = getWebSocket(verified);
    const myId = getPlayerPayload(verified.username).id;

    try {
      const rivalHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (verified.token) {
        rivalHeaders['Authorization'] = `Bearer ${verified.token}`;
        rivalHeaders['x-auth-token'] = verified.token;
      }
      const res = await fetch('/api/rooms/add-rival', {
        method: 'POST',
        headers: rivalHeaders,
        body: JSON.stringify({
          code: activeRoom.code,
          username: verified.username || userRef.current?.username
        })
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (data.success && data.room) {
          if (!hasStartedGameRef.current) {
            hasStartedGameRef.current = true;
            sounds.playVictory();
            saveRoomLocally(data.room);
            onStartOnlineGame(data.room, socket, data.room.hostId === myId, myId);
          }
          return;
        } else {
          isStartingMatchRef.current = false;
          setIsSubmitting(false);
          sounds.playError();
          setErrorMsg(data.message || data.error || 'فشل إضافة المنافس');
          return;
        }
      }
    } catch {
      // Fall through to Vercel/static host bot rival below
    }

    // Vercel/Netlify static fallback: add live rival bot and start match immediately
    if (hasStartedGameRef.current) return;
    hasStartedGameRef.current = true;
    const botId = `bot_rival_${Date.now()}`;
    const diffCfg = getOnlineDifficultyConfig(activeRoom.difficulty);
    const prevUsed = activeRoom.usedWords || [];
    const words = getRandomCategoryWords(activeRoom.categoryId, diffCfg.wordCount, prevUsed);
    const board = generateWordSearchGrid(words, diffCfg.gridSize, diffCfg.allowedDirections);
    const now = Date.now();
    const nextPlayers = {
      ...activeRoom.players,
      [botId]: {
        id: botId,
        username: 'kuwait_rival',
        displayName: 'ضاري المطيري',
        avatar: '/assets/images/avatar_kuwaiti_boy_1794404782928.jpg',
        isHost: false,
        score: 0,
        totalScore: 0,
        wordsFound: [],
        streak: 0,
        roundWins: 0,
        color: assignSeatColor(activeRoom.players, false),
        isReady: true,
        connected: true,
        lastActive: now,
        lastPing: now
      }
    };
    const firstRivalTurnPid = activeRoom.hostId || myId;
    const speedDeadlines: Record<string, number> | undefined =
      activeRoom.gameMode === 'SPEED_REVEAL_20S'
        ? { [firstRivalTurnPid]: now + 20_000 }
        : undefined;
    const updatedRoom: OnlineRoom = {
      ...activeRoom,
      state: 'PLAYING',
      startedAt: now,
      usedWords: [...prevUsed, ...words],
      speedTurnSeconds: activeRoom.gameMode === 'SPEED_REVEAL_20S' ? 20 : activeRoom.speedTurnSeconds,
      playerDeadlines: speedDeadlines,
      grid: board.grid,
      gridSize: board.gridSize,
      words: words,
      wordPlacements: board.wordPlacements,
      players: nextPlayers
    };
    saveRoomLocally(updatedRoom);
    sounds.playVictory();
    onStartOnlineGame(updatedRoom, socket, true, myId);
  };

  // Real-time room synchronization across Incognito, mobile phones, and Vercel/Netlify static hosting
  useEffect(() => {
    if (!activeRoom?.code) return;

    const roomCode = activeRoom.code;
    const myId = getPlayerPayload().id;
    const isHost = activeRoom.hostId === myId;

    // Connect to real-time Supabase Broadcast channel
    void realtimeSync.subscribeToRoom(roomCode, (msg) => {
      const { type, payload, senderId } = msg;
      if (senderId === myId) return; // ignore self-messages

      if (type === 'JOIN_REQUEST' && isHost) {
        // A challenger (2nd, 3rd, or 4th player) joined our room over the cloud!
        const guest: OnlineRoomPlayer = payload.player;
        setActiveRoom((cur) => {
          if (!cur || cur.code !== roomCode) return cur;
          const maxAllowed = Number(cur.maxPlayers) >= 2 ? Math.min(4, Number(cur.maxPlayers)) : 2;
          let guestId = guest.id === cur.hostId ? `${guest.id}_p2` : guest.id;
          const alreadyExists = Boolean(cur.players[guestId]);
          if (!alreadyExists && Object.keys(cur.players).length >= maxAllowed) {
            void realtimeSync.publishToRoom(roomCode, 'ROOM_UPDATED', { room: cur }, myId);
            return cur;
          }
          const existingNames = new Set(
            Object.values(cur.players)
              .filter(p => p.id !== guestId)
              .map(p => p.displayName)
          );
          let safeDisplayName = guest.displayName;
          if (existingNames.has(safeDisplayName)) {
            let suffix = Object.keys(cur.players).length + 1;
            while (existingNames.has(`${guest.displayName} (${suffix})`)) {
              suffix++;
            }
            safeDisplayName = `${guest.displayName} (${suffix})`;
          }
          const seatColor = cur.players[guestId]?.color || assignSeatColor(cur.players, false);
          const nextPlayers = {
            ...cur.players,
            [guestId]: {
              ...guest,
              id: guestId,
              displayName: safeDisplayName,
              color: seatColor,
              isHost: false,
              isReady: true,
              connected: true,
              lastActive: Date.now(),
              lastPing: Date.now()
            }
          };
          const nextRoom: OnlineRoom = {
            ...cur,
            players: nextPlayers
          };
          saveRoomLocally(nextRoom);
          // Broadcast the full updated room back to all guests
          void realtimeSync.publishToRoom(roomCode, 'ROOM_UPDATED', { room: nextRoom }, myId);
          sounds.playTap();
          return nextRoom;
        });
      } else if (type === 'PING_ROOM' && isHost) {
        const latestRoom = activeRoomRef.current;
        if (latestRoom && latestRoom.code === roomCode) {
          void realtimeSync.publishToRoom(roomCode, 'ROOM_UPDATED', { room: latestRoom }, myId);
        }
      } else if (type === 'ROOM_UPDATED' && payload?.room) {
        setActiveRoom(payload.room);
        saveRoomLocally(payload.room);
        if (
          payload.room.state === 'PLAYING' &&
          Array.isArray(payload.room.grid) &&
          payload.room.grid.length > 0 &&
          !hasStartedGameRef.current
        ) {
          hasStartedGameRef.current = true;
          sounds.playVictory();
          const socket = getWebSocket();
          onStartOnlineGame(payload.room, socket, payload.room.hostId === myId, myId);
        }
      } else if (type === 'GAME_STARTED' && payload?.room) {
        if (!hasStartedGameRef.current) {
          hasStartedGameRef.current = true;
          sounds.playVictory();
          const socket = getWebSocket();
          onStartOnlineGame(payload.room, socket, payload.room.hostId === myId, myId);
        }
      }
    });

    const syncWaitingRoomState = async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}`);
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success && data.room) {
            const remoteRoom: OnlineRoom = data.room;
            setActiveRoom(remoteRoom);
            if (remoteRoom.state === 'PLAYING' && !hasStartedGameRef.current) {
              hasStartedGameRef.current = true;
              sounds.playVictory();
              const socket = getWebSocket();
              onStartOnlineGame(remoteRoom, socket, remoteRoom.hostId === myId, myId);
            }
            return;
          }
        }
      } catch {
        // Static host fallback below
      }

      // Cloud snapshot poll (crucial when Host returns from WhatsApp after sending the room code!)
      const cloudSnap = await realtimeSync.fetchCloudRoomSnapshot(roomCode);
      if (cloudSnap && cloudSnap.code === roomCode) {
        const curPlayerKeys = Object.keys(activeRoomRef.current?.players || {}).sort().join(',');
        const snapPlayerKeys = Object.keys(cloudSnap.players || {}).sort().join(',');
        if (snapPlayerKeys !== curPlayerKeys || cloudSnap.state === 'PLAYING') {
          setActiveRoom(cloudSnap);
        }
        if (
          cloudSnap.state === 'PLAYING' &&
          Array.isArray(cloudSnap.grid) &&
          cloudSnap.grid.length > 0 &&
          !hasStartedGameRef.current
        ) {
          hasStartedGameRef.current = true;
          sounds.playVictory();
          const socket = getWebSocket();
          onStartOnlineGame(cloudSnap, socket, cloudSnap.hostId === myId, myId);
        }
      }
    };

    const interval = setInterval(syncWaitingRoomState, 2000);
    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void syncWaitingRoomState();
      }
    };
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    };
  }, [activeRoom?.code, activeRoom?.hostId]);

  const copyRoomCode = () => {
    if (activeRoom) {
      sounds.playTap();
      navigator.clipboard.writeText(activeRoom.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const getCategoryName = (catId: string) => {
    return findCategoryById(catId)?.name || 'الكويت';
  };

  // ============================================================================
  // 1. WAITING ROOM VIEW (AFTER CREATING OR JOINING A ROOM)
  // ============================================================================
  if (activeRoom) {
    const myId = getPlayerPayload().id;
    const isHost = activeRoom.hostId === myId;
    const playerList = Object.values(activeRoom.players);
    const hostPlayer = activeRoom.players[activeRoom.hostId] || playerList.find(p => p.isHost) || playerList[0];
    const guestPlayers = playerList.filter(p => p.id !== hostPlayer?.id);
    const orderedPlayers = hostPlayer ? [hostPlayer, ...guestPlayers] : playerList;
    const roomMaxPlayers = Math.min(4, Math.max(2, activeRoom.maxPlayers || Math.max(2, orderedPlayers.length)));
    const canStartGame = orderedPlayers.length >= 2;
    const isRoomFull = orderedPlayers.length >= roomMaxPlayers;
    const roomCategoryName = getCategoryName(activeRoom.categoryId);

    return (
      <div
        className="safe-screen min-h-dvh w-full flex flex-col items-center justify-start sm:justify-center relative overflow-x-hidden select-none"
        style={{
          background: 'radial-gradient(circle at 50% 18%, #092c44 0%, #041522 55%, #020b13 100%)'
        }}
        dir="rtl"
      >
        {/* ===================================================================== */}
        {/* TOP FLOATING BAR: ROOM PRIVACY PILL | BRAND & SKYLINE | SHARE PILL    */}
        {/* ===================================================================== */}
        <FitToScreen>
      <div className="w-full flex-1 flex flex-col items-center justify-start sm:justify-center p-3 sm:p-6 relative">
      <div className="w-full max-w-xl z-20 mb-3 sm:mb-4">
          <div className="flex items-center justify-between gap-2 px-1">
            {/* Left Pill: Private Room + Game Mode indicator */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#082438]/95 border border-cyan-500/40 text-xs sm:text-sm font-bold text-slate-200 shadow-[0_0_12px_rgba(56,189,248,0.25)] backdrop-blur-md">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399] animate-pulse" />
                <span>{activeRoom.isPublic ? 'غرفة عامة 🌐' : 'غرفة خاصة 🔒'}</span>
              </div>
              {activeRoom.gameMode === 'SPEED_REVEAL_20S' && (
                <div className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-amber-500/20 border border-amber-400/60 text-amber-200 text-xs font-black shadow-[0_0_12px_rgba(245,158,11,0.3)]">
                  <Timer className="w-3.5 h-3.5 text-amber-300" />
                  <span>التحدي الخاطف (20ث) ⚡</span>
                </div>
              )}
            </div>

            {/* Right Pill: Create & Share button */}
            <button
              onClick={() => {
                sounds.playTap();
                copyRoomCode();
                setShowFriendsModal(true);
              }}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#082438]/95 border border-cyan-500/40 text-xs sm:text-sm font-bold text-slate-200 hover:text-white shadow-[0_0_12px_rgba(56,189,248,0.25)] backdrop-blur-md cursor-pointer transition-colors active:scale-95"
            >
              <ChevronLeft className="w-4 h-4 text-cyan-400" />
              <span>إنشاء ومشاركة</span>
              <Share2 className="w-4 h-4 text-cyan-400" />
            </button>
          </div>

          {/* Central Header with Kuwait Skyline & Flag Ribbons */}
          <div className="relative flex flex-col items-center justify-center mt-2 pt-2">
            {/* SVG Skyline + Kuwait Flag Ribbons */}
            <div className="pointer-events-none absolute inset-x-0 -top-2 h-28 flex items-center justify-center overflow-visible z-0 opacity-90">
              <svg viewBox="0 0 520 120" className="w-full h-full max-w-lg" preserveAspectRatio="xMidYMid meet">
                <defs>
                  <linearGradient id="flagCyanGlow" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#7dd3fc" stopOpacity="0.9" />
                    <stop offset="100%" stopColor="#0284c7" stopOpacity="0.4" />
                  </linearGradient>
                </defs>

                {/* Kuwait City Skyline Silhouette in glowing cyan */}
                <g fill="url(#flagCyanGlow)" opacity="0.75">
                  <rect x="180" y="55" width="8" height="45" />
                  <rect x="192" y="42" width="12" height="58" />
                  <polygon points="210,35 214,20 218,35 218,100 210,100" />
                  <rect x="222" y="48" width="10" height="52" />
                  {/* Kuwait Main Towers Silhouette */}
                  <line x1="330" y1="15" x2="330" y2="100" stroke="#38bdf8" strokeWidth="2.5" />
                  <circle cx="330" cy="40" r="10" fill="#0284c7" stroke="#7dd3fc" strokeWidth="1.5" />
                  <circle cx="330" cy="65" r="7" fill="#0284c7" stroke="#7dd3fc" strokeWidth="1.5" />
                  <line x1="346" y1="30" x2="346" y2="100" stroke="#38bdf8" strokeWidth="2" />
                  <circle cx="346" cy="50" r="8" fill="#0284c7" stroke="#7dd3fc" strokeWidth="1.5" />
                  <line x1="318" y1="45" x2="318" y2="100" stroke="#38bdf8" strokeWidth="1.5" />
                </g>

                {/* Left Kuwait Flag Ribbon */}
                <g transform="translate(45, 20)">
                  <path d="M0,20 Q35,5 75,22 Q115,40 140,25 L140,42 Q115,57 75,39 Q35,22 0,37 Z" fill="#16a34a" />
                  <path d="M0,37 Q35,22 75,39 Q115,57 140,42 L140,59 Q115,74 75,56 Q35,39 0,54 Z" fill="#ffffff" />
                  <path d="M0,54 Q35,39 75,56 Q115,74 140,59 L140,76 Q115,91 75,73 Q35,56 0,71 Z" fill="#dc2626" />
                  <polygon points="0,20 30,45 0,71" fill="#0f172a" />
                </g>

                {/* Right Kuwait Flag Ribbon */}
                <g transform="translate(335, 20)">
                  <path d="M140,20 Q105,5 65,22 Q25,40 0,25 L0,42 Q25,57 65,39 Q105,22 140,37 Z" fill="#16a34a" />
                  <path d="M140,37 Q105,22 65,39 Q25,57 0,42 L0,59 Q25,74 65,56 Q105,39 140,54 Z" fill="#ffffff" />
                  <path d="M140,54 Q105,39 65,56 Q25,74 0,59 L0,76 Q25,91 65,73 Q105,56 140,71 Z" fill="#dc2626" />
                  <polygon points="140,20 110,45 140,71" fill="#0f172a" />
                </g>
              </svg>
            </div>

            {/* Typography */}
            <div className="relative z-10 text-center">
              <div className="flex items-center justify-center gap-1.5 text-white font-black text-lg sm:text-xl drop-shadow-[0_0_12px_rgba(255,255,255,0.7)]">
                <span>فتشها</span>
                <span className="text-xl">🔍</span>
              </div>
              <h2 className="text-3xl sm:text-4xl font-black text-[#fffdf2] drop-shadow-[0_2px_16px_rgba(254,240,138,0.65)] tracking-wide mt-0.5">
                {activeRoom.roomName || 'غرفة ضيف'}
              </h2>
            </div>

            {/* ================================================================= */}
            {/* THE STRIP / RIBBON (اخضر نيون بدل ازرق - NEON GREEN RIBBON)       */}
            {/* ================================================================= */}
            <div className="relative z-10 mt-3 inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#04281a]/95 border-2 border-[#10b981] text-[#6ee7b7] text-xs sm:text-sm font-black shadow-[0_0_24px_rgba(16,185,129,0.55)] backdrop-blur-md">
              <Zap className="w-4 h-4 text-[#34d399] fill-[#34d399] shrink-0 animate-pulse" />
              <span>
                عدد المراحل: {activeRoom.stagesCount || 50} • الصعوبة: {getOnlineDifficultyConfig(activeRoom.difficulty).label} • {roomCategoryName}
              </span>
            </div>
          </div>
        </div>

        {/* ===================================================================== */}
        {/* MAIN NEON GLASS CARD CONTAINER                                        */}
        {/* ===================================================================== */}
        <div
          className="w-full max-w-xl rounded-[34px] p-5 sm:p-7 shadow-2xl border-2 backdrop-blur-md text-center relative z-10 overflow-hidden space-y-4"
          style={{
            background: 'linear-gradient(180deg, rgba(6, 26, 42, 0.96) 0%, rgba(3, 14, 24, 0.98) 100%)',
            borderColor: '#38bdf8',
            boxShadow: '0 0 38px rgba(56, 189, 248, 0.38)'
          }}
        >
          {/* 1. ROOM CODE DISPLAY BOX (5 CYAN TILES + COPY BUTTON) */}
          <div className="p-4 sm:p-5 rounded-3xl bg-[#061e31]/85 border border-cyan-500/40 shadow-inner">
            <span className="text-xs sm:text-sm text-sky-200/90 font-bold block mb-3">
              شارك رمز الغرفة (5 خانات) مع أصدقائك للانضمام:
            </span>
            <div className="flex items-center justify-center gap-2 sm:gap-3 mb-3.5" dir="ltr">
              {activeRoom.code.toUpperCase().padEnd(5, '-').slice(0, 5).split('').map((ch, idx) => (
                <div
                  key={idx}
                  className="w-12 h-14 sm:w-14 sm:h-16 rounded-2xl bg-[#08263c] border-2 border-[#38bdf8] shadow-[0_0_16px_rgba(56,189,248,0.55)] flex items-center justify-center text-2xl sm:text-3xl font-black font-mono text-white tracking-widest"
                >
                  {ch}
                </div>
              ))}
            </div>
            <button
              onClick={copyRoomCode}
              className="px-6 py-2 rounded-full bg-[#0d3b59] hover:bg-[#114b73] border border-cyan-400/50 text-white transition-all inline-flex items-center gap-2 text-xs sm:text-sm font-bold shadow-[0_0_12px_rgba(56,189,248,0.25)] cursor-pointer active:scale-95"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-400" />
                  <span className="text-emerald-300 font-black">تم نسخ الرمز ({activeRoom.code})</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-cyan-400" />
                  <span>نسخ رمز الغرفة</span>
                </>
              )}
            </button>
          </div>

          {/* 2. PLAYERS IN ROOM (UP TO 4 PLAYERS WITH DISTINCT SEAT COLORS) */}
          <div className="text-right">
            <div className="flex items-center justify-between mb-2.5 px-1">
              <span className="text-xs sm:text-sm font-bold text-slate-300 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-sky-400" />
                <span>اللاعبون في الغرفة ({orderedPlayers.length} من {roomMaxPlayers}):</span>
              </span>
              <button
                onClick={handleLeaveWaitingRoom}
                className="text-[11px] text-slate-400 hover:text-rose-300 transition-colors flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 rotate-180" />
                <span>مغادرة الغرفة</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Array.from({ length: roomMaxPlayers }).map((_, slotIndex) => {
                const slotPlayer = orderedPlayers[slotIndex];
                const seatColor = slotPlayer?.color || ONLINE_PLAYER_COLORS[slotIndex % ONLINE_PLAYER_COLORS.length];
                const isSlotHost = slotPlayer && slotPlayer.id === hostPlayer?.id;

                if (!slotPlayer) {
                  return (
                    <div
                      key={`empty-seat-${slotIndex}`}
                      className="rounded-2xl bg-[#061b2b]/80 border border-dashed p-3 sm:p-3.5 flex items-center justify-center gap-3 min-h-[82px] text-center"
                      style={{ borderColor: `${seatColor}66` }}
                    >
                      <div className="text-right">
                        <div className="text-xs sm:text-sm font-bold text-sky-200">
                          بانتظار دخول اللاعب {slotIndex + 1}...
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {orderedPlayers.length >= 2 ? 'مقعد اختياري مفتوح للانضمام' : 'مطلوب للانطلاق'}
                        </div>
                      </div>
                      <div className="relative">
                        <Users className="w-7 h-7 animate-pulse" style={{ color: seatColor }} />
                        <Wifi className="w-3.5 h-3.5 text-cyan-300 absolute -top-1 -right-1" />
                      </div>
                    </div>
                  );
                }

                const canModerateThisPlayer =
                  slotPlayer.id !== myId &&
                  Boolean(user?.username && slotPlayer.username) &&
                  !slotPlayer.id.startsWith('bot_') &&
                  (isHost || isSlotHost);

                return (
                  <div
                    key={slotPlayer.id}
                    className="rounded-2xl bg-[#061b2b] border p-3 sm:p-3.5 flex items-center justify-between"
                    style={{ borderColor: `${seatColor}88` }}
                  >
                    {/* Left (RTL): Badge + Status Dot */}
                    <div className="flex flex-col items-start gap-2">
                      {isSlotHost ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-400/40 text-[10px] font-black">
                          <Crown className="w-3 h-3 text-amber-300" />
                          <span>المضيف</span>
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black border"
                          style={{
                            backgroundColor: `${seatColor}26`,
                            borderColor: `${seatColor}66`,
                            color: '#f8fafc'
                          }}
                        >
                          <span>لاعب {slotIndex + 1} ⚡</span>
                        </span>
                      )}
                      <span
                        className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]"
                        title="متصل"
                      />
                    </div>

                    {/* Right (RTL): Info + Avatar */}
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <div className="text-sm sm:text-base font-black text-white">
                          {slotPlayer.displayName || 'ضيف فتشها'}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400" dir="ltr">
                          #{slotPlayer.username || activeRoom.code.slice(-3) || '981'}
                        </div>
                        {isSlotHost ? (
                          <div className="text-[11px] font-bold text-amber-300 flex items-center gap-1 justify-end mt-0.5">
                            <span>رئيس الغرفة</span>
                            <Zap className="w-3 h-3 fill-amber-400 text-amber-400" />
                          </div>
                        ) : (
                          <div className="text-[11px] font-bold text-emerald-400 flex items-center gap-1 justify-end mt-0.5">
                            <span>جاهز للمنافسة!</span>
                            <Check className="w-3 h-3" />
                          </div>
                        )}
                        {canModerateThisPlayer && (
                          <div className="flex items-center gap-1 justify-end mt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setReportTarget({
                                  username: slotPlayer.username,
                                  displayName: slotPlayer.displayName || `لاعب ${slotIndex + 1}`,
                                  roomCode: activeRoom.code,
                                  context: 'ONLINE_LOBBY'
                                })
                              }
                              className="p-1 rounded-lg bg-slate-900 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-slate-800 cursor-pointer"
                              title="إبلاغ"
                            >
                              <Flag className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleBlockPlayerFromLobby(
                                  slotPlayer.username,
                                  slotPlayer.displayName || `لاعب ${slotIndex + 1}`
                                )
                              }
                              className="p-1 rounded-lg bg-slate-900 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-slate-800 cursor-pointer"
                              title="حظر"
                            >
                              <Ban className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                      <img
                        src={slotPlayer.avatar || '/assets/images/avatar_kuwaiti_boy_1794404782928.jpg'}
                        alt={slotPlayer.displayName}
                        className="w-13 h-13 sm:w-14 sm:h-14 rounded-full object-cover border-2"
                        style={{
                          borderColor: seatColor,
                          boxShadow: `0 0 14px ${seatColor}99`
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. ROOM TYPE AND PLAYERS LIST MANAGEMENT BOX */}
          <div className="rounded-2xl bg-[#061e31]/80 border border-cyan-500/40 p-3 sm:p-3.5 text-right">
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  setShowFriendsModal(true);
                }}
                className="px-3 sm:px-4 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Users className="w-4 h-4 text-cyan-300" />
                <span>إدارة قائمة دخول اللاعبين</span>
              </button>

              <div className="h-6 w-px bg-cyan-500/30 hidden sm:block" />

              <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-white">
                <Lock className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>
                  {activeRoom.isPublic
                    ? `غرفة عامة (${roomMaxPlayers} لاعبين) • #${activeRoom.code}`
                    : `خاصة برمز (${activeRoom.code}) • ${roomMaxPlayers} لاعبين`}
                </span>
              </div>
            </div>
            <div className="text-[11px] sm:text-xs text-sky-200/70 mt-2 text-right">
              {activeRoom.isPublic
                ? `غرفة عامة تسع حتى ${roomMaxPlayers} لاعبين — يمكنك البدء عند وجود لاعبين أو انتظار اكتمال المقاعد.`
                : `شارك الرمز مع أصدقائك (حتى ${roomMaxPlayers} لاعبين) — يمكنك بدء السباق بمجرد انضمام لاعب ثانٍ أو انتظار البقية.`}
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold text-center">
              {errorMsg}
            </div>
          )}

          {activeRoom?.quickMatchPending && (
            isHost ? (
              <div
                data-testid="quick-match-found"
                className="p-3.5 rounded-2xl bg-emerald-500/15 border-2 border-emerald-400/60 text-emerald-100 text-center space-y-2.5"
              >
                <div className="text-sm font-black">
                  🎮 لقينا لاعب: {activeRoom.quickMatchFoundName || 'لاعب'} — تبي تلعب؟
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    data-testid="quick-match-accept"
                    onClick={handleQuickMatchAccept}
                    className="flex-1 py-2.5 rounded-full bg-lime-400 text-slate-950 font-black text-sm cursor-pointer active:scale-95"
                  >
                    ابدأ
                  </button>
                  <button
                    type="button"
                    data-testid="quick-match-decline"
                    onClick={() => void handleLeaveWaitingRoom()}
                    className="flex-1 py-2.5 rounded-full bg-slate-800 border border-slate-600 text-slate-200 font-black text-sm cursor-pointer active:scale-95"
                  >
                    اطلع
                  </button>
                </div>
              </div>
            ) : (
              <div
                data-testid="quick-match-found-wait"
                className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-100 text-xs font-bold text-center animate-pulse"
              >
                ✅ لقينا لاعب! بانتظار تأكيده…
              </div>
            )
          )}

          {isQuickMatchWaiting && !activeRoom?.quickMatchPending && orderedPlayers.length < 2 && (
            <div
              data-testid="quick-match-searching"
              className="p-3 rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-100 text-xs font-bold text-center animate-pulse"
            >
              🔍 نبحث لك عن لاعب... إذا ما لقينا أحد خلال ثواني ينضم روبوت 🤖 وتبدأ اللعبة تلقائياً.
            </div>
          )}

          {/* 4. ACTION BUTTONS */}
          <div className="space-y-3 pt-1">
            {isHost ? (
              <>
                {/* Button 1: Host Waiting / Start Button */}
                <button
                  onClick={handleStartGame}
                  disabled={!canStartGame || isSubmitting}
                  className={`w-full py-3.5 sm:py-4 rounded-full font-black text-sm sm:text-base flex items-center justify-center gap-2.5 transition-all ${
                    canStartGame && !isSubmitting
                      ? 'bg-gradient-to-r from-lime-400 via-emerald-400 to-lime-500 text-slate-950 shadow-xl shadow-lime-500/30 active:scale-98 cursor-pointer'
                      : 'bg-slate-800/80 border border-slate-700/60 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <Play className="w-5 h-5 fill-current" />
                  <span>
                    {isSubmitting
                      ? 'جارِ إطلاق المباراة...'
                      : isRoomFull
                      ? `انطلاق سباق الكلمات (${orderedPlayers.length} لاعبين)! 🔥`
                      : canStartGame
                      ? `انطلاق السباق الآن (${orderedPlayers.length} من ${roomMaxPlayers} لاعبين) 🔥`
                      : 'بانتظار انضمام لاعب ثانٍ على الأقل...'}
                  </span>
                </button>

                {/* Button 2: Bright Neon Cyan/Green Instant Race with Bot */}
                {!isRoomFull && (
                  <button
                    onClick={handleAddLiveRival}
                    disabled={isSubmitting}
                    className="w-full py-3.5 sm:py-4 rounded-full bg-gradient-to-r from-[#00f2fe] via-[#4facfe] to-[#00f2fe] hover:brightness-110 text-slate-950 font-black text-sm sm:text-base flex items-center justify-center gap-2 shadow-[0_0_25px_rgba(79,172,254,0.65)] active:scale-98 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Shuffle className="w-5 h-5 text-slate-950" />
                    <span>
                      {orderedPlayers.length < 2
                        ? 'خلط تنافسي مباشر الآن (بدء فوري 1 ضد 1)'
                        : 'إضافة منافس آلي والانطلاق فوراً ⚡'}
                    </span>
                    <Zap className="w-4 h-4 text-amber-600 fill-amber-500" />
                  </button>
                )}
              </>
            ) : (
              /* Guest View (Player 2..4) */
              <div className="w-full py-4 px-6 rounded-full bg-[#082338] border-2 border-cyan-400/50 text-cyan-200 font-black text-sm sm:text-base flex items-center justify-center gap-2.5 shadow-[0_0_16px_rgba(56,189,248,0.3)]">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399] animate-pulse" />
                <span>
                  تم الانضمام للغرفة بنجاح ({orderedPlayers.length}/{roomMaxPlayers})! بانتظار أن يبدأ المضيف اللعبة... ⚡
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
      </FitToScreen>


        {/* Friends Modal inside Waiting Room */}
        <FriendsModal
          isOpen={showFriendsModal}
          onClose={() => {
            setShowFriendsModal(false);
            fetchFriendsList();
          }}
          currentUser={user}
          activeRoomCode={activeRoom.code}
          activeRoomName={activeRoom.roomName}
          activeCategoryId={activeRoom.categoryId}
          activeStagesCount={activeRoom.stagesCount}
          onJoinRoomCode={(code) => {
            handleLeaveWaitingRoom();
            joinRoomByCode(code);
          }}
          onUpdateUser={onUpdateUser}
        />

        {reportTarget && (
          <ReportPlayerModal
            isOpen={true}
            onClose={() => setReportTarget(null)}
            currentUser={user}
            targetUsername={reportTarget.username}
            targetDisplayName={reportTarget.displayName}
            roomCode={reportTarget.roomCode}
            context={reportTarget.context || 'ONLINE_LOBBY'}
            onReported={(updatedUser) => {
              if (updatedUser && onUpdateUser) onUpdateUser(updatedUser);
            }}
          />
        )}
      </div>
    );
  }

  const handleEntryCodeSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = entryRoomCode.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 5);
    if (cleaned.length < 3) {
      sounds.playError();
      setErrorMsg('يرجى إدخال رمز الغرفة (مثلاً KWT55)');
      entryCodeInputRef.current?.focus();
      return;
    }
    const padded = cleaned.split('');
    while (padded.length < 5) padded.push('');
    setCodeChars(padded);
    void joinRoomByCode(cleaned);
  };

  // ============================================================================
  // 1B. PLAY ONLINE ENTRY SCREEN (MATCHING REFERENCE SCREENSHOT)
  // ============================================================================
  if (mode === 'ENTRY') {
    const playerDisplayName =
      user?.displayName && user.displayName !== 'لاعب كويتي'
        ? user.displayName
        : defaultFirstName;
    const playerLevel = user?.level ?? 1;
    const onlineFriendsCount = friendsList.filter(f => f.onlineStatus !== 'OFFLINE').length;
    const openPublicRoomsCount = visiblePublicRooms.length;
    const rivalStatusLabel =
      openPublicRoomsCount > 0
        ? `${openPublicRoomsCount} ${openPublicRoomsCount === 1 ? 'غرفة عامة متاحة' : 'غرف عامة متاحة'}`
        : onlineFriendsCount > 0
        ? `${onlineFriendsCount} أصدقاء متصلون`
        : 'منافس أونلاين';
    const userHasCustomAvatar =
      Boolean(user?.avatar) &&
      !user!.avatar.includes('avatar_kuwaiti_boy') &&
      !user!.avatar.includes('login_kuwaiti_mascot') &&
      !user!.avatar.includes('dicebear');

    return (
      <div
        className="safe-screen min-h-dvh w-full relative overflow-x-hidden flex flex-col items-center justify-center bg-[#020f1b] select-none"
        dir="rtl"
      >
        {/* Ambient blurred skyline backdrop for wider desktop/tablet screens */}
        <div
          aria-hidden="true"
          className="hidden sm:block fixed inset-0 bg-cover bg-center scale-110 blur-2xl opacity-35 pointer-events-none"
          style={{ backgroundImage: `url('/assets/aistudio/00_clean_background_9f043cbc.png')` }}
        />
        <div
          aria-hidden="true"
          className="hidden sm:block fixed inset-0 bg-gradient-to-b from-[#021220]/70 via-[#031320]/80 to-[#010b13]/95 pointer-events-none"
        />

        {/* Reference Screen Surface */}
        <FitToScreen>
      <div className="w-full flex-1 flex flex-col items-center justify-center sm:p-6 relative">
      <div className="relative z-10 w-full max-w-[440px] sm:max-w-[460px] flex-1 sm:min-h-[690px] sm:rounded-[34px] overflow-hidden flex flex-col justify-between px-6 pt-5 pb-8 sm:border sm:border-sky-300/20 sm:shadow-[0_24px_80px_rgba(0,0,0,0.75)] bg-[#031320]">
          {/* Exact Provided Background Artwork (slightly overscanned to crop 2px rounded corner artifact cleanly) */}
          <img
            src="/assets/aistudio/00_clean_background_9f043cbc.png"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 w-full h-full object-cover object-top scale-[1.03]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-[#031320]/25 to-[#020e18]/85"
          />

          {/* Top Bar: Back Arrow on Top-Left + Centered Title «اللعب أونلاين» */}
          <div className="relative z-10 w-full flex items-center justify-center pt-1" dir="ltr">
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                setErrorMsg('');
                onNavigate('HOME');
              }}
              aria-label="رجوع"
              title="رجوع"
              className="absolute left-0 top-0 w-11 h-11 rounded-full flex items-center justify-center text-white shadow-[0_4px_14px_rgba(0,0,0,0.45),inset_0_1px_2px_rgba(255,255,255,0.28)] hover:brightness-110 active:scale-95 transition-all cursor-pointer"
              style={{
                background: 'linear-gradient(180deg, #1b4e68 0%, #0d2b3c 100%)',
                border: '1.5px solid rgba(103, 213, 240, 0.45)'
              }}
            >
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 12H5" />
                <path d="M11 18l-6-6 6-6" />
              </svg>
            </button>

            <h1 className="text-[28px] sm:text-[32px] font-black text-white tracking-tight drop-shadow-[0_3px_12px_rgba(0,0,0,0.75)]">
              اللعب أونلاين
            </h1>
          </div>

          {/* Center-Top Hero: Left Player Avatar — VS — Right Player Avatar */}
          <div className="relative z-10 flex items-center justify-center gap-2 sm:gap-3 my-auto py-4" dir="ltr">
            {/* Left Player Circle (Your Real Profile) */}
            <div className="flex flex-col items-center gap-2">
              <div className="w-[126px] h-[126px] sm:w-[138px] sm:h-[138px] rounded-full p-[3px] bg-gradient-to-b from-[#6fd2f7]/80 via-[#3889aa]/70 to-[#0e2d3f] shadow-[0_10px_28px_rgba(0,0,0,0.65)]">
                <div className="w-full h-full rounded-full overflow-hidden bg-[#061f30]">
                  <img
                    src={userHasCustomAvatar ? user!.avatar : '/assets/aistudio/03_left_player_avatar_8b9783de.png'}
                    onError={(e) => {
                      e.currentTarget.src = '/assets/aistudio/03_left_player_avatar_8b9783de.png';
                    }}
                    alt={playerDisplayName}
                    className="w-full h-full object-cover scale-[1.04]"
                  />
                </div>
              </div>
              <div className="text-center max-w-[132px]" dir="rtl">
                <div className="text-xs sm:text-sm font-black text-white truncate drop-shadow">
                  {playerDisplayName}
                </div>
                <div className="text-[11px] font-bold text-sky-200/80">
                  المستوى {playerLevel}
                </div>
              </div>
            </div>

            {/* Center Neon Lime VS Emblem */}
            <div className="shrink-0 -mx-1 pb-9 flex items-center justify-center">
              <svg viewBox="0 0 92 68" className="w-[62px] sm:w-[70px] h-auto drop-shadow-[0_6px_14px_rgba(163,230,53,0.4)]">
                <defs>
                  <linearGradient id="vsNeonLimeGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#d9ff3b" />
                    <stop offset="55%" stopColor="#a3f212" />
                    <stop offset="100%" stopColor="#65b800" />
                  </linearGradient>
                </defs>
                <text
                  x="46"
                  y="51"
                  textAnchor="middle"
                  fill="url(#vsNeonLimeGrad)"
                  stroke="#051c28"
                  strokeWidth="5"
                  paintOrder="stroke fill"
                  style={{
                    fontFamily: 'system-ui, -apple-system, sans-serif',
                    fontWeight: 900,
                    fontStyle: 'italic',
                    fontSize: '46px',
                    letterSpacing: '-1px'
                  }}
                >
                  VS
                </text>
              </svg>
            </div>

            {/* Right Player Circle (Real Live Opponent / Public Arena Status) */}
            <div className="flex flex-col items-center gap-2">
              <div className="w-[126px] h-[126px] sm:w-[138px] sm:h-[138px] rounded-full p-[3px] bg-gradient-to-b from-[#6fd2f7]/80 via-[#3889aa]/70 to-[#0e2d3f] shadow-[0_10px_28px_rgba(0,0,0,0.65)]">
                <div className="w-full h-full rounded-full overflow-hidden bg-[#061f30]">
                  <img
                    src="/assets/aistudio/05_right_player_avatar_38502f0a.png"
                    alt="المنافس"
                    className="w-full h-full object-cover scale-[1.04]"
                  />
                </div>
              </div>
              <div className="text-center max-w-[138px]" dir="rtl">
                <div className="text-xs sm:text-sm font-black text-lime-300 truncate drop-shadow">
                  {openPublicRoomsCount > 0
                    ? visiblePublicRooms[0].hostName || 'غرفة مفتوحة'
                    : 'تحدي مباشر'}
                </div>
                <div className="text-[11px] font-bold text-slate-300/90 truncate">
                  {rivalStatusLabel}
                </div>
              </div>
            </div>
          </div>

          {/* Lower Action Buttons Stack matching Reference Composition */}
          <div className="relative z-10 w-full space-y-4 pb-1" dir="rtl">
            {/* 1. Primary Lime Pill Button: «+ إنشاء غرفة» */}
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                setErrorMsg('');
                setIsPublicRoom(false);
                setMode('CREATE');
              }}
              className="w-full h-[60px] sm:h-[64px] rounded-full relative flex items-center justify-center px-6 text-[#061822] font-black text-[20px] sm:text-[22px] hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer"
              style={{
                background: 'linear-gradient(180deg, #c6ff2b 0%, #a5f60d 55%, #84db07 100%)',
                border: '2px solid #051621',
                boxShadow:
                  'inset 0 2px 3px rgba(255, 255, 255, 0.68), 0 8px 24px rgba(132, 204, 22, 0.25)'
              }}
            >
              <svg
                viewBox="0 0 24 24"
                className="w-7 h-7 absolute right-7 text-[#061822]"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.4"
                strokeLinecap="round"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>إنشاء غرفة</span>
            </button>

            {/* 2. Secondary Slate-Blue Pill Button: «الانضمام إلى غرفة» */}
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                setErrorMsg('');
                void fetchPublicRooms();
                const ws = getWebSocket();
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ type: 'GET_PUBLIC_ROOMS', payload: {} }));
                }
                setMode('JOIN');
              }}
              className="w-full h-[60px] sm:h-[64px] rounded-full relative flex items-center justify-center px-6 text-white font-black text-[20px] sm:text-[22px] hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer"
              style={{
                background: 'linear-gradient(180deg, #274359 0%, #1d3345 55%, #142534 100%)',
                border: '1.5px solid rgba(93, 134, 166, 0.65)',
                boxShadow:
                  'inset 0 1px 2px rgba(255, 255, 255, 0.18), 0 8px 22px rgba(0, 0, 0, 0.45)'
              }}
            >
              {/* Join Room Door/Box SVG matching reference icon */}
              <svg
                viewBox="0 0 36 26"
                className="w-8 h-6 absolute right-6 text-white"
                fill="none"
              >
                <rect
                  x="2"
                  y="2"
                  width="32"
                  height="22"
                  rx="6"
                  stroke="currentColor"
                  strokeWidth="2.4"
                />
                <path
                  d="M24 13H14M17 9l-4 4 4 4"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="9.5" cy="13" r="1.8" fill="currentColor" />
              </svg>
              <span>الانضمام إلى غرفة</span>
              {openPublicRoomsCount > 0 && (
                <span className="absolute left-5 px-2.5 py-0.5 rounded-full bg-lime-400 text-slate-950 text-xs font-black tabular-nums shadow">
                  {openPublicRoomsCount}
                </span>
              )}
            </button>

            {/* Find a player: pairs with another searching player, or a labelled robot after ~10 s */}
            <button
              type="button"
              data-testid="find-player-button"
              onClick={() => void handleQuickMatchSearch()}
              disabled={isSubmitting}
              className="w-full h-[60px] sm:h-[64px] rounded-full relative flex items-center justify-center gap-2 px-6 text-white font-black text-[20px] sm:text-[22px] hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-70 disabled:cursor-wait"
              style={{
                background: 'linear-gradient(180deg, #0e7490 0%, #0b5e75 55%, #084c5f 100%)',
                border: '1.5px solid rgba(103, 232, 249, 0.55)',
                boxShadow: 'inset 0 1px 2px rgba(255, 255, 255, 0.2), 0 8px 22px rgba(0, 0, 0, 0.45)'
              }}
            >
              <span>🎯</span>
              <span>{isSubmitting ? 'جارٍ البحث…' : 'ابحث عن لاعب'}</span>
            </button>

            {/* 3. Real Room Code Input Field + Lime Circular Arrow Submit Button */}
            <form
              onSubmit={handleEntryCodeSubmit}
              className="w-full h-[60px] sm:h-[64px] rounded-full relative flex items-center transition-all"
              style={{
                background: 'linear-gradient(180deg, #091d2c 0%, #061420 100%)',
                border: '2px solid #2b475e',
                boxShadow:
                  'inset 0 2px 8px rgba(0, 0, 0, 0.55), 0 6px 20px rgba(0, 0, 0, 0.4)'
              }}
            >
              <input
                ref={entryCodeInputRef}
                type="text"
                inputMode="text"
                maxLength={5}
                value={entryRoomCode}
                dir={entryRoomCode ? 'ltr' : 'rtl'}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 5);
                  setEntryRoomCode(cleaned);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="أدخل رمز الغرفة"
                aria-label="أدخل رمز الغرفة"
                className={`w-full h-full bg-transparent pr-[72px] pl-6 text-center focus:outline-none placeholder:text-[#98b2c5] placeholder:font-bold placeholder:text-[18px] sm:placeholder:text-[20px] placeholder:tracking-normal ${
                  entryRoomCode
                    ? 'text-white font-mono font-black text-xl sm:text-2xl tracking-[0.25em] uppercase'
                    : 'text-white font-bold text-[18px] sm:text-[20px]'
                }`}
              />

              <button
                type="submit"
                disabled={isSubmitting}
                aria-label="دخول الغرفة بالرمز"
                title="دخول الغرفة بالرمز"
                className="absolute right-[-1px] top-1/2 -translate-y-1/2 w-[62px] h-[62px] sm:w-[66px] sm:h-[66px] rounded-full flex items-center justify-center text-[#051822] hover:brightness-105 active:scale-95 transition-all cursor-pointer disabled:opacity-85 disabled:cursor-wait"
                style={{
                  background: 'linear-gradient(180deg, #c6ff2b 0%, #a5f60d 55%, #84db07 100%)',
                  border: '2px solid #051621',
                  boxShadow:
                    'inset 0 2px 3px rgba(255, 255, 255, 0.72), 0 6px 20px rgba(163, 230, 53, 0.4)'
                }}
              >
                {isSubmitting ? (
                  <div className="w-6 h-6 border-3 border-[#051822] border-t-transparent rounded-full animate-spin" />
                ) : (
                  <svg
                    viewBox="0 0 24 24"
                    className="w-7 h-7"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M5 12h14" />
                    <path d="M13 6l6 6-6 6" />
                  </svg>
                )}
              </button>
            </form>

            {errorMsg && (
              <div
                role="alert"
                className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/45 text-rose-200 text-xs sm:text-sm font-bold text-center"
              >
                {errorMsg}
              </div>
            )}
          </div>
        </div>
      </div>
      </FitToScreen>

      </div>
    );
  }

  // ============================================================================
  // 2. CREATE ROOM & JOIN ROOM VIEWS (MATCHING انشاء غرفه.png & دخول الغرفه .png)
  // ============================================================================
  return (
    <div
      className="safe-screen min-h-dvh w-full relative overflow-x-hidden flex flex-col justify-between select-none"
      style={{
        background: 'radial-gradient(circle at 50% 15%, #092c44 0%, #041522 55%, #020b13 100%)'
      }}
      dir="rtl"
    >
      {/* ===================================================================== */}
      {/* TOP SKYLINE & KUWAIT FLAG BACKDROP                                    */}
      {/* ===================================================================== */}
      <FitToScreen>
      <div className="w-full flex-1 flex flex-col justify-between relative">
      <div className="pointer-events-none absolute top-0 inset-x-0 h-56 z-0 overflow-hidden">
        <svg viewBox="0 0 500 220" className="w-full h-full object-cover" preserveAspectRatio="none">
          <defs>
            <linearGradient id="lobbyTowerLit" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7dd3fc" stopOpacity="0.95" />
              <stop offset="65%" stopColor="#0284c7" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#fef08a" stopOpacity="0.85" />
            </linearGradient>
          </defs>

          {/* Left City Silhouette */}
          <g fill="#0c3b59" opacity="0.65">
            <rect x="18" y="95" width="18" height="75" />
            <rect x="42" y="80" width="22" height="90" />
            <polygon points="75,65 82,45 89,65 89,170 75,170" />
            <rect x="96" y="88" width="24" height="82" />
            <rect x="126" y="105" width="18" height="65" />
          </g>

          {/* Waving Kuwait Flag on Top-Left when in JOIN mode */}
          {mode === 'JOIN' && (
            <g opacity="0.95">
              <path d="M-10,55 Q75,28 155,70 L145,95 Q70,55 -10,82 Z" fill="#007A3D" />
              <path d="M-10,82 Q70,55 145,95 L135,120 Q65,80 -10,108 Z" fill="#FFFFFF" />
              <path d="M-10,108 Q65,80 135,120 L125,145 Q60,105 -10,135 Z" fill="#CE1126" />
              <polygon points="-10,55 32,72 25,112 -10,135" fill="#000000" />
            </g>
          )}

          {/* Right Glowing Kuwait Towers */}
          <g>
            <rect x="375" y="105" width="16" height="65" fill="#0a3550" opacity="0.7" />
            <rect x="396" y="92" width="18" height="78" fill="#0d4263" opacity="0.8" />
            {/* Needle Tower */}
            <polygon points="418,52 421,52 423,170 416,170" fill="url(#lobbyTowerLit)" />
            {/* Middle Tower */}
            <polygon points="438,34 442,34 445,170 435,170" fill="url(#lobbyTowerLit)" />
            <circle cx="440" cy="88" r="11" fill="#38bdf8" stroke="#bae6fd" strokeWidth="1.2" />
            {/* Main Tower */}
            <polygon points="466,8 471,8 475,170 462,170" fill="url(#lobbyTowerLit)" />
            <circle cx="468.5" cy="70" r="16" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="1.5" />
            <circle cx="468.5" cy="40" r="10" fill="#7dd3fc" stroke="#ffffff" strokeWidth="1.2" />
          </g>

          {/* Horizon Curve */}
          <path d="M0,168 Q250,145 500,168 L500,220 L0,220 Z" fill="#041522" />
        </svg>
      </div>

      {/* ===================================================================== */}
      {/* TOP BAR: BACK BUTTON ON LEFT + MODE SWITCHER PILL ON RIGHT            */}
      {/* ===================================================================== */}
      <div className="relative z-20 w-full max-w-xl mx-auto px-4 pt-4 flex items-center justify-between" dir="ltr">
        {/* Top-Left Back Button returning to the Online Play Entry Screen */}
        <button
          type="button"
          onClick={() => {
            sounds.playTap();
            setErrorMsg('');
            setMode('ENTRY');
          }}
          className="w-12 h-12 rounded-full flex items-center justify-center text-white shadow-lg active:scale-95 transition-transform cursor-pointer"
          style={{
            background: 'linear-gradient(180deg, #123854 0%, #092032 100%)',
            border: '1.5px solid rgba(125, 211, 252, 0.45)'
          }}
          title="رجوع لشاشة اللعب أونلاين"
        >
          <ArrowLeft className="w-6 h-6 stroke-[2.5]" />
        </button>

        {/* Quick Mode Switcher Pill + Friends Button + Live Server Badge */}
        <div className="flex items-center gap-2 flex-wrap justify-end" dir="rtl">
          {/* Live Server Indicator */}
          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#051826]/90 border border-cyan-400/40 text-[11px] font-black text-slate-200 shadow">
            <span
              className={`w-2 h-2 rounded-full ${
                isConnected ? 'bg-lime-400 shadow-[0_0_8px_#a3e635] animate-pulse' : 'bg-amber-400'
              }`}
            />
            <span>{isConnected ? 'الخادم متصل ⚡' : 'جاهز للعب 🌐'}</span>
          </div>

          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setShowFriendsModal(true);
            }}
            className="h-10 px-3.5 rounded-full bg-[#072235]/95 hover:bg-[#0c314b] border border-sky-400/50 text-white text-xs font-black flex items-center gap-1.5 shadow-lg active:scale-95 transition-all cursor-pointer"
            title="قائمة الأصدقاء والدعوات المباشرة"
          >
            <Users className="w-4 h-4 text-sky-400" />
            <span>الأصدقاء ({friendsList.length})</span>
            {friendsList.some(f => f.onlineStatus !== 'OFFLINE') && (
              <span className="w-2 h-2 rounded-full bg-lime-400 animate-pulse" />
            )}
          </button>

          <div
            className="p-1 rounded-full flex items-center gap-1 border border-cyan-400/40 bg-[#051826]/90 backdrop-blur-md shadow-lg"
            dir="rtl"
          >
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                setMode('CREATE');
                setErrorMsg('');
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-black transition-all cursor-pointer ${
                mode === 'CREATE'
                  ? 'bg-gradient-to-r from-[#a3e635] to-[#65a30d] text-slate-950 shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              إنشاء غرفة 🎮
            </button>
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                setMode('JOIN');
                setErrorMsg('');
                void fetchPublicRooms();
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                mode === 'JOIN'
                  ? 'bg-gradient-to-r from-[#38bdf8] to-[#10b981] text-slate-950 shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <span>انضمام والغرف العامة #</span>
              {visiblePublicRooms.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black leading-none">
                  {visiblePublicRooms.length}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* MODE A: CREATE ROOM VIEW (انشاء غرفه.png)                             */}
      {/* ===================================================================== */}
      {mode === 'CREATE' ? (
        <div className="relative z-10 w-full max-w-xl mx-auto px-4 pb-16 pt-1 flex flex-col items-center my-auto">
          {/* Top 3D White Gamepad Icon + Sparks */}
          <div className="relative flex flex-col items-center -mb-4 z-20">
            <svg viewBox="0 0 180 95" className="w-36 sm:w-40 h-20 sm:h-22 drop-shadow-[0_8px_18px_rgba(0,0,0,0.75)]">
              {/* Golden Spark Rays */}
              <line x1="26" y1="22" x2="42" y2="32" stroke="#facc15" strokeWidth="4.5" strokeLinecap="round" />
              <line x1="18" y1="44" x2="36" y2="46" stroke="#fde047" strokeWidth="4.5" strokeLinecap="round" />
              <line x1="154" y1="20" x2="138" y2="30" stroke="#facc15" strokeWidth="4.5" strokeLinecap="round" />
              <line x1="162" y1="42" x2="144" y2="45" stroke="#fde047" strokeWidth="4.5" strokeLinecap="round" />
              {/* Cyan Wire Loop */}
              <path d="M90,26 C95,10 122,12 126,28" fill="none" stroke="#38bdf8" strokeWidth="3.5" />
              {/* White 3D Controller Body */}
              <path
                d="M58,26 H122 C136,26 145,38 147,54 L149,70 C150,82 140,90 130,90 C122,90 116,84 110,74 H70 C64,84 58,90 50,90 C40,90 30,82 31,70 L33,54 C35,38 44,26 58,26 Z"
                fill="#f1f5f9"
                stroke="#94a3b8"
                strokeWidth="2.5"
              />
              {/* Dark D-Pad */}
              <rect x="52" y="47" width="18" height="6" rx="2" fill="#1e293b" />
              <rect x="58" y="41" width="6" height="18" rx="2" fill="#1e293b" />
              {/* Colored Action Buttons */}
              <circle cx="120" cy="42" r="4" fill="#3b82f6" />
              <circle cx="128" cy="50" r="4" fill="#ef4444" />
              <circle cx="112" cy="50" r="4" fill="#22c55e" />
              <circle cx="120" cy="58" r="4" fill="#f59e0b" />
            </svg>
          </div>

          {/* Glowing Title Capsule: «إنشاء غرفة» */}
          <div
            className="px-10 sm:px-14 py-2.5 rounded-full border-2 border-[#38bdf8] shadow-[0_0_25px_rgba(56,189,248,0.45)] z-10 mb-3"
            style={{
              background: 'linear-gradient(180deg, #09263a 0%, #041421 100%)'
            }}
          >
            <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
              إنشاء غرفة
            </h1>
          </div>

          {/* Subtitle */}
          <p className="text-sm sm:text-base font-bold text-slate-200 text-center max-w-md mb-4 leading-relaxed">
            أنشئ غرفة خاصة أو عامة وادعُ حتى 4 لاعبين للعب أونلاين معاً
          </p>

          {/* Live Banner when Open Public Rooms Exist */}
          {visiblePublicRooms.length > 0 && (
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                setMode('JOIN');
                setErrorMsg('');
                void fetchPublicRooms();
              }}
              className="w-full mb-4 px-4 py-3 rounded-2xl border-2 border-emerald-400/70 bg-gradient-to-r from-emerald-950/90 via-teal-900/85 to-cyan-950/90 text-right flex items-center justify-between gap-3 shadow-[0_0_24px_rgba(16,185,129,0.3)] hover:brightness-110 active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-3 h-3 rounded-full bg-lime-400 animate-ping shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-black text-white truncate">
                    🌐 توجد حالياً ({visiblePublicRooms.length}) غرف عامة مفتوحة بانتظار لاعبين!
                  </div>
                  <div className="text-[11px] font-bold text-emerald-200/90">
                    اضغط هنا لاستعراض قائمة الغرف العامة والانضمام الفوري ⚡
                  </div>
                </div>
              </div>
              <span className="px-3 py-1.5 rounded-xl bg-lime-400 text-slate-950 text-xs font-black shrink-0 shadow">
                عرض الغرف العامة
              </span>
            </button>
          )}

          {/* Main Glowing Cyan Form Card */}
          <div
            className="w-full rounded-[32px] p-5 sm:p-7 pb-10 relative space-y-5"
            style={{
              background: 'linear-gradient(180deg, rgba(8, 36, 54, 0.94) 0%, rgba(4, 20, 32, 0.97) 100%)',
              border: '2px solid rgba(56, 189, 248, 0.7)',
              boxShadow:
                '0 0 38px rgba(56, 189, 248, 0.28), inset 0 0 24px rgba(56, 189, 248, 0.14)'
            }}
          >
            {/* FIELD 1: اسم الغرفة */}
            <div>
              <label className="flex items-center justify-start gap-2 text-base sm:text-lg font-black text-white mb-2">
                <Pencil className="w-5 h-5 text-slate-200" />
                <span>اسم الغرفة</span>
              </label>
              <div
                className="w-full h-13 sm:h-14 rounded-full px-5 flex items-center justify-between gap-3"
                style={{
                  background: 'linear-gradient(180deg, #0c2b40 0%, #071c2b 100%)',
                  border: '1.5px solid rgba(125, 211, 252, 0.5)',
                  boxShadow: 'inset 0 2px 6px rgba(0, 0, 0, 0.45)'
                }}
              >
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder={`غرفة ${defaultFirstName}`}
                  maxLength={28}
                  className="flex-1 bg-transparent text-white font-black text-base sm:text-lg text-right focus:outline-none placeholder:text-slate-400"
                />
                <Users className="w-6 h-6 text-slate-300 shrink-0" />
              </div>
            </div>

            {/* FIELD 2: الفئة */}
            <div className="relative">
              <label className="flex items-center justify-start gap-2 text-base sm:text-lg font-black text-white mb-2">
                {/* Green Stacked Layers Icon */}
                <svg viewBox="0 0 24 24" className="w-6 h-6 shrink-0">
                  <polygon points="12,2 22,7 12,12 2,7" fill="#34d399" />
                  <polyline points="2,12 12,17 22,12" fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" />
                  <polyline points="2,17 12,22 22,17" fill="none" stroke="#059669" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
                <span>الفئة</span>
              </label>

              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  setCategoryDropdownOpen(prev => !prev);
                }}
                className="w-full h-13 sm:h-14 rounded-full px-5 flex items-center justify-between gap-3 cursor-pointer hover:brightness-110 transition-all"
                style={{
                  background: 'linear-gradient(180deg, #0c2b40 0%, #071c2b 100%)',
                  border: '1.5px solid rgba(125, 211, 252, 0.5)',
                  boxShadow: 'inset 0 2px 6px rgba(0, 0, 0, 0.45)'
                }}
              >
                <div className="flex items-center gap-2.5">
                  <LayoutGrid className="w-5 h-5 text-sky-300" />
                  <span className="text-white font-black text-base sm:text-lg">
                    اختر الفئة ({getCategoryName(selectedCategory)})
                  </span>
                </div>
                <ChevronDown
                  className={`w-6 h-6 text-white transition-transform ${
                    categoryDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {/* Dropdown Menu of Categories */}
              {categoryDropdownOpen && (
                <div
                  className="mt-2 p-2.5 rounded-2xl border border-cyan-400/60 bg-[#051826]/98 shadow-2xl grid grid-cols-3 gap-2 z-30 relative"
                >
                  {[
                    ...CATEGORIES,
                    ...PREMIUM_CATEGORIES.filter(pc => (user?.unlockedCategories || []).includes(pc.id))
                  ].map((cat) => {
                    const isSelected = selectedCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          sounds.playTap();
                          setSelectedCategory(cat.id);
                          setCategoryDropdownOpen(false);
                        }}
                        className={`py-2.5 px-2 rounded-xl text-xs sm:text-sm font-black transition-all border truncate cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-500/25 text-white border-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.4)]'
                            : 'bg-slate-900/90 text-slate-300 border-slate-800 hover:border-cyan-400/40'
                        }`}
                      >
                        {cat.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* FIELD 3: عدد المراحل (5 مراحل | 10 مراحل | 20 مرحلة | 50 مرحلة) */}
            <div>
              <label className="flex items-center justify-start gap-2 text-base sm:text-lg font-black text-white mb-2.5">
                <Trophy className="w-5 h-5 text-amber-400 fill-amber-400" />
                <span>عدد المراحل</span>
              </label>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                {([
                  { count: 5 as const, label: '5 مراحل' },
                  { count: 10 as const, label: '10 مراحل' },
                  { count: 20 as const, label: '20 مرحلة' },
                  { count: 50 as const, label: '50 مرحلة' }
                ]).map((opt) => {
                  const active = stagesCount === opt.count;
                  return (
                    <button
                      key={opt.count}
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        setStagesCount(opt.count);
                      }}
                      className="h-12 sm:h-13 rounded-full px-3 flex items-center justify-center gap-2 font-black text-sm sm:text-base text-white transition-all cursor-pointer active:scale-95"
                      style={
                        active
                          ? {
                              background:
                                'linear-gradient(180deg, rgba(16, 185, 129, 0.32) 0%, rgba(5, 102, 72, 0.5) 100%)',
                              border: '2px solid #10b981',
                              boxShadow: '0 0 20px rgba(16, 185, 129, 0.55)'
                            }
                          : {
                              background: 'linear-gradient(180deg, #0c2b40 0%, #071c2b 100%)',
                              border: '1.5px solid rgba(125, 211, 252, 0.35)'
                            }
                      }
                    >
                      {active && (
                        <span className="w-5 h-5 rounded-full bg-[#10b981] text-slate-950 flex items-center justify-center shrink-0">
                          <Check className="w-3.5 h-3.5 stroke-[3.5]" />
                        </span>
                      )}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* FIELD 3.5: مستوى الصعوبة (سهل | متوسط | صعب) */}
            <div>
              <label className="flex items-center justify-start gap-2 text-base sm:text-lg font-black text-white mb-2.5">
                <Sparkles className="w-5 h-5 text-cyan-400" />
                <span>مستوى صعوبة اللعب</span>
              </label>

              <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
                {(['EASY', 'MEDIUM', 'HARD'] as const).map((diffKey) => {
                  const cfg = ONLINE_DIFFICULTY_CONFIGS[diffKey];
                  const active = difficulty === diffKey;
                  const toneBorder =
                    diffKey === 'EASY'
                      ? '#22c55e'
                      : diffKey === 'MEDIUM'
                      ? '#38bdf8'
                      : '#f43f5e';
                  const toneShadow =
                    diffKey === 'EASY'
                      ? '0 0 20px rgba(34, 197, 94, 0.45)'
                      : diffKey === 'MEDIUM'
                      ? '0 0 20px rgba(56, 189, 248, 0.45)'
                      : '0 0 20px rgba(244, 63, 94, 0.45)';
                  const toneBg =
                    diffKey === 'EASY'
                      ? 'linear-gradient(180deg, rgba(34, 197, 94, 0.3) 0%, rgba(21, 128, 61, 0.48) 100%)'
                      : diffKey === 'MEDIUM'
                      ? 'linear-gradient(180deg, rgba(56, 189, 248, 0.3) 0%, rgba(3, 105, 161, 0.48) 100%)'
                      : 'linear-gradient(180deg, rgba(244, 63, 94, 0.3) 0%, rgba(159, 18, 57, 0.48) 100%)';

                  return (
                    <button
                      key={diffKey}
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        setDifficulty(diffKey);
                      }}
                      className="rounded-2xl px-2.5 py-2.5 flex flex-col items-center justify-center gap-0.5 text-white transition-all cursor-pointer active:scale-95"
                      style={
                        active
                          ? {
                              background: toneBg,
                              border: `2px solid ${toneBorder}`,
                              boxShadow: toneShadow
                            }
                          : {
                              background: 'linear-gradient(180deg, #0c2b40 0%, #071c2b 100%)',
                              border: '1.5px solid rgba(125, 211, 252, 0.35)'
                            }
                      }
                    >
                      <div className="flex items-center gap-1.5 font-black text-sm sm:text-base">
                        <span>{diffKey === 'EASY' ? '🟢' : diffKey === 'MEDIUM' ? '🔵' : '🔴'}</span>
                        <span>{cfg.label}</span>
                      </div>
                      <span className="text-[10px] font-bold text-slate-300">
                        {cfg.gridSize}×{cfg.gridSize} • {cfg.wordCount} كلمات
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* FIELD 4: نوع الغرفة (عامة | خاصة) */}
            <div>
              <label className="flex items-center justify-start gap-2 text-base sm:text-lg font-black text-white mb-2.5">
                <Lock className="w-5 h-5 text-amber-400 fill-amber-400" />
                <span>نوع الغرفة</span>
              </label>

              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                {/* Option 1: عامة */}
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setIsPublicRoom(true);
                  }}
                  className="h-13 sm:h-14 rounded-full px-4 flex items-center justify-center gap-2.5 font-black text-base sm:text-lg text-white transition-all cursor-pointer active:scale-95"
                  style={
                    isPublicRoom
                      ? {
                          background:
                            'linear-gradient(180deg, rgba(16, 185, 129, 0.32) 0%, rgba(5, 102, 72, 0.5) 100%)',
                          border: '2px solid #10b981',
                          boxShadow: '0 0 22px rgba(16, 185, 129, 0.55)'
                        }
                      : {
                          background: 'linear-gradient(180deg, #0c2b40 0%, #071c2b 100%)',
                          border: '1.5px solid rgba(125, 211, 252, 0.35)'
                        }
                  }
                >
                  {isPublicRoom && (
                    <span className="w-6 h-6 rounded-full bg-[#10b981] text-slate-950 flex items-center justify-center shrink-0">
                      <Check className="w-4 h-4 stroke-[3.5]" />
                    </span>
                  )}
                  <Users className="w-5 h-5 text-sky-300" />
                  <span>عامة</span>
                </button>

                {/* Option 2: خاصة */}
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setIsPublicRoom(false);
                  }}
                  className="h-13 sm:h-14 rounded-full px-4 flex items-center justify-center gap-2.5 font-black text-base sm:text-lg text-white transition-all cursor-pointer active:scale-95"
                  style={
                    !isPublicRoom
                      ? {
                          background:
                            'linear-gradient(180deg, rgba(16, 185, 129, 0.32) 0%, rgba(5, 102, 72, 0.5) 100%)',
                          border: '2px solid #10b981',
                          boxShadow: '0 0 22px rgba(16, 185, 129, 0.55)'
                        }
                      : {
                          background: 'linear-gradient(180deg, #0c2b40 0%, #071c2b 100%)',
                          border: '1.5px solid rgba(125, 211, 252, 0.35)'
                        }
                  }
                >
                  {!isPublicRoom && (
                    <span className="w-6 h-6 rounded-full bg-[#10b981] text-slate-950 flex items-center justify-center shrink-0">
                      <Check className="w-4 h-4 stroke-[3.5]" />
                    </span>
                  )}
                  <Lock className="w-5 h-5 text-emerald-300" />
                  <span>خاصة</span>
                </button>
              </div>

              {/* Where Public vs Private room appears explanation */}
              <div className="mt-2.5 px-3.5 py-2.5 rounded-2xl bg-slate-950/65 border border-cyan-400/25 text-xs font-bold text-sky-200/90 flex items-center justify-between gap-2">
                <span>
                  {isPublicRoom
                    ? '🌐 الغرفة العامة تظهر تلقائياً لجميع اللاعبين في قسم «الغرف العامة المفتوحة» داخل تبويب "انضمام والغرف العامة #" ليدخل إليها أي لاعب فوراً بدون رمز.'
                    : '🔒 الغرفة الخاصة لا تظهر في القائمة العامة؛ يدخل إليها أصدقاؤك فقط عبر رمز الغرفة أو دعوة مباشرة.'}
                </span>
                {isPublicRoom && (
                  <button
                    type="button"
                    onClick={() => {
                      sounds.playTap();
                      setMode('JOIN');
                      void fetchPublicRooms();
                    }}
                    className="px-2.5 py-1 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-[11px] font-black shrink-0 cursor-pointer"
                  >
                    عرض القائمة
                  </button>
                )}
              </div>
            </div>

            {/* FIELD 4.5: الحد الأقصى للاعبين (2 | 3 | 4 لاعبين) */}
            <div>
              <label className="flex items-center justify-between gap-2 text-base sm:text-lg font-black text-white mb-2.5">
                <span className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-cyan-400" />
                  <span>عدد اللاعبين الأونلاين</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 text-[11px] font-black">
                  من 2 إلى 4 لاعبين
                </span>
              </label>

              <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
                {([
                  { count: 2 as const, label: 'لاعبان (1×1)', badge: 'ثنائي' },
                  { count: 3 as const, label: '3 لاعبين', badge: 'ثلاثي' },
                  { count: 4 as const, label: '4 لاعبين', badge: 'رباعي 🔥' }
                ]).map((opt) => {
                  const active = maxPlayers === opt.count;
                  return (
                    <button
                      key={opt.count}
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        setMaxPlayers(opt.count);
                      }}
                      className="rounded-2xl px-2.5 py-2.5 flex flex-col items-center justify-center gap-0.5 text-white transition-all cursor-pointer active:scale-95"
                      style={
                        active
                          ? {
                              background:
                                'linear-gradient(180deg, rgba(16, 185, 129, 0.32) 0%, rgba(5, 102, 72, 0.5) 100%)',
                              border: '2px solid #10b981',
                              boxShadow: '0 0 20px rgba(16, 185, 129, 0.5)'
                            }
                          : {
                              background: 'linear-gradient(180deg, #0c2b40 0%, #071c2b 100%)',
                              border: '1.5px solid rgba(125, 211, 252, 0.35)'
                            }
                      }
                    >
                      <span className="font-black text-sm sm:text-base">{opt.label}</span>
                      <span className="text-[10px] font-bold text-slate-300">{opt.badge}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* FIELD 5: نمط اللعب الأونلاين (سباق الكلمات | مود التحدي الخاطف 20ث يُفتح بالعملات) */}
            <div>
              <label className="flex items-center justify-between gap-2 text-base sm:text-lg font-black text-white mb-2.5">
                <span className="flex items-center gap-2">
                  <Timer className="w-5 h-5 text-cyan-400" />
                  <span>مود اللعب الأونلاين</span>
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Mode 1: Classic Word Race */}
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setSelectedGameMode('WORD_RACE');
                    setErrorMsg('');
                  }}
                  className="rounded-2xl p-3.5 text-right flex flex-col gap-1 transition-all cursor-pointer active:scale-98"
                  style={
                    selectedGameMode === 'WORD_RACE'
                      ? {
                          background:
                            'linear-gradient(180deg, rgba(16, 185, 129, 0.28) 0%, rgba(5, 102, 72, 0.45) 100%)',
                          border: '2px solid #10b981',
                          boxShadow: '0 0 18px rgba(16, 185, 129, 0.45)'
                        }
                      : {
                          background: 'linear-gradient(180deg, #0c2b40 0%, #071c2b 100%)',
                          border: '1.5px solid rgba(125, 211, 252, 0.35)'
                        }
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-black text-white flex items-center gap-1.5">
                      <span>⚡ سباق الكلمات الكلاسيكي</span>
                    </span>
                    {selectedGameMode === 'WORD_RACE' && (
                      <span className="w-5 h-5 rounded-full bg-[#10b981] text-slate-950 flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[3.5]" />
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-300 font-medium leading-relaxed">
                    السباق المعتاد: اللي يصيد الكلمة أول تنحسب له فوراً.
                  </p>
                </button>

                {/* Mode 2: Free 20s Speed Reveal Mode */}
                {(() => {
                  const speedMode = ONLINE_MODE_ITEMS[0];
                  const active = selectedGameMode === 'SPEED_REVEAL_20S';
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        if (!isSpeedModeUnlocked) {
                          // Bought once with coins: send the player to the store
                          setShowStoreModal(true);
                          return;
                        }
                        setSelectedGameMode('SPEED_REVEAL_20S');
                        setErrorMsg('');
                      }}
                      className="rounded-2xl p-3.5 text-right flex flex-col gap-1 transition-all cursor-pointer active:scale-98"
                      style={
                        active
                          ? {
                              background:
                                'linear-gradient(180deg, rgba(245, 158, 11, 0.28) 0%, rgba(180, 83, 9, 0.45) 100%)',
                              border: '2px solid #f59e0b',
                              boxShadow: '0 0 20px rgba(245, 158, 11, 0.45)'
                            }
                          : {
                              background: 'linear-gradient(180deg, #0c2b40 0%, #071c2b 100%)',
                              border: '1.5px solid rgba(251, 191, 36, 0.45)'
                            }
                      }
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-black text-amber-200 flex items-center gap-1.5">
                          <span>{speedMode?.icon || '⚡'} {speedMode?.name || 'التحدي الخاطف (20ث)'}</span>
                        </span>
                        {active ? (
                          <span className="w-5 h-5 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
                            <Check className="w-3.5 h-3.5 stroke-[3.5]" />
                          </span>
                        ) : (
                          isSpeedModeUnlocked ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-black shrink-0">
                              {speedTrialAvailable ? 'تجربة مجانية 🎁' : 'مفتوح ✓'}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 text-[10px] font-black shrink-0">
                              🔒 {speedMode?.coinPrice ?? 500} 🪙
                            </span>
                          )
                        )}
                      </div>
                      <p className="text-[11px] text-slate-300 font-medium leading-relaxed">
                        20 ثانية لكل كلمة: لو خلص وقتك ينكشف حرف سري عند خصمك فقط دون علمك!
                      </p>
                    </button>
                  );
                })()}
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold text-center">
                {errorMsg}
              </div>
            )}
          </div>

          {/* Giant Overlapping Lime-Green Pill Button: «🎮 إنشاء الغرفة» */}
          <button
            type="button"
            onClick={handleCreateRoomSubmit}
            disabled={isSubmitting}
            className="relative z-20 -mt-7 w-[82%] max-w-md h-16 sm:h-18 rounded-full font-black text-xl sm:text-2xl text-[#072210] flex items-center justify-center gap-3 shadow-[0_10px_30px_rgba(163,230,53,0.45),inset_0_2px_2px_rgba(255,255,255,0.65)] border-2 border-[#e2ff80] hover:brightness-105 active:scale-95 transition-all cursor-pointer disabled:opacity-85 disabled:cursor-wait"
            style={{
              background: 'linear-gradient(180deg, #dbff4d 0%, #a3e635 55%, #65a30d 100%)'
            }}
          >
            {isSubmitting ? (
              <>
                <div className="w-6 h-6 border-3 border-[#072210] border-t-transparent rounded-full animate-spin shrink-0" />
                <span>جاري إنشاء الغرفة...</span>
              </>
            ) : (
              <>
                {/* Dark Green Gamepad SVG */}
                <svg viewBox="0 0 56 40" className="w-10 h-8 shrink-0">
                  <path
                    d="M14,6 H42 C48,6 52,11 53,19 L54,28 C55,34 50,38 45,38 C41,38 38,35 35,30 H21 C18,35 15,38 11,38 C6,38 1,34 2,28 L3,19 C4,11 8,6 14,6 Z"
                    fill="#0b3b14"
                  />
                  <rect x="12" y="16" width="9" height="3" rx="1" fill="#d9ff43" />
                  <rect x="15" y="13" width="3" height="9" rx="1" fill="#d9ff43" />
                  <circle cx="40" cy="15" r="2" fill="#d9ff43" />
                  <circle cx="44" cy="19" r="2" fill="#d9ff43" />
                  <circle cx="36" cy="19" r="2" fill="#d9ff43" />
                  <circle cx="40" cy="23" r="2" fill="#d9ff43" />
                </svg>
                <span>إنشاء الغرفة</span>
              </>
            )}
          </button>
        </div>
      ) : (
        /* =================================================================== */
        /* MODE B: JOIN ROOM VIEW (دخول الغرفه .png)                            */
        /* =================================================================== */
        <div className="relative z-10 w-full max-w-xl mx-auto px-4 pb-16 pt-1 flex flex-col items-center my-auto">
          {/* Top 3 Colorful 3D Players Icon (Blue, Yellow Center, Pink) */}
          <div className="relative flex flex-col items-center -mb-3 z-20">
            <svg viewBox="0 0 180 95" className="w-40 sm:w-44 h-22 drop-shadow-[0_8px_18px_rgba(0,0,0,0.75)]">
              <defs>
                <radialGradient id="blueAvatarGrad" cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#7dd3fc" />
                  <stop offset="55%" stopColor="#0ea5e9" />
                  <stop offset="100%" stopColor="#0369a1" />
                </radialGradient>
                <radialGradient id="pinkAvatarGrad" cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#f9a8d4" />
                  <stop offset="55%" stopColor="#ec4899" />
                  <stop offset="100%" stopColor="#9d174d" />
                </radialGradient>
                <radialGradient id="goldAvatarGrad" cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#fef08a" />
                  <stop offset="55%" stopColor="#facc15" />
                  <stop offset="100%" stopColor="#ca8a04" />
                </radialGradient>
              </defs>
              {/* Left Blue Player */}
              <circle cx="52" cy="36" r="14" fill="url(#blueAvatarGrad)" />
              <path d="M24,84 C24,62 37,54 52,54 C67,54 78,62 78,84 Z" fill="url(#blueAvatarGrad)" />
              {/* Right Pink Player */}
              <circle cx="128" cy="36" r="14" fill="url(#pinkAvatarGrad)" />
              <path d="M102,84 C102,62 113,54 128,54 C143,54 156,62 156,84 Z" fill="url(#pinkAvatarGrad)" />
              {/* Center Large Gold Player */}
              <circle cx="90" cy="26" r="18" fill="url(#goldAvatarGrad)" />
              <path d="M54,88 C54,60 70,48 90,48 C110,48 126,60 126,88 Z" fill="url(#goldAvatarGrad)" />
            </svg>
          </div>

          {/* Glowing Title Capsule: «انضمام إلى غرفة» */}
          <div
            className="px-10 sm:px-14 py-2.5 rounded-full border-2 border-[#2dd4bf] shadow-[0_0_25px_rgba(45,212,191,0.45)] z-10 mb-3"
            style={{
              background: 'linear-gradient(180deg, #082836 0%, #041520 100%)'
            }}
          >
            <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
              انضمام إلى غرفة
            </h1>
          </div>

          {/* Subtitle */}
          <p className="text-sm sm:text-base font-bold text-slate-200 text-center max-w-md mb-4">
            اختر غرفة عامة مفتوحة للانضمام الفوري أو أدخل رمز غرفة خاصة
          </p>

          {/* ================================================================= */}
          {/* DEDICATED OPEN PUBLIC ROOMS SECTION (الغرف العامة المفتوحة حالياً)   */}
          {/* ================================================================= */}
          <div
            className="w-full rounded-[28px] p-4 sm:p-5 mb-5"
            style={{
              background: 'linear-gradient(180deg, rgba(6, 34, 48, 0.96) 0%, rgba(3, 18, 28, 0.98) 100%)',
              border: '2px solid rgba(16, 185, 129, 0.7)',
              boxShadow: '0 0 32px rgba(16, 185, 129, 0.22), inset 0 0 20px rgba(16, 185, 129, 0.1)'
            }}
          >
            <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-emerald-500/25">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-lime-400 animate-pulse shadow-[0_0_8px_#a3e635]" />
                <h2 className="text-base sm:text-lg font-black text-white">
                  🌐 الغرف العامة المفتوحة حالياً ({visiblePublicRooms.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  void fetchPublicRooms();
                  const ws = getWebSocket();
                  if (ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({ type: 'GET_PUBLIC_ROOMS', payload: {} }));
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>تحديث</span>
              </button>
            </div>

            {visiblePublicRooms.length === 0 ? (
              <div className="py-5 px-3 rounded-2xl bg-slate-950/60 border border-dashed border-slate-700/80 text-center space-y-3">
                <p className="text-xs sm:text-sm font-bold text-slate-300">
                  لا توجد غرف عامة مفتوحة في هذه اللحظة. يمكنك إنشاء غرفة عامة جديدة ليظهر اسمها هنا فوراً لجميع اللاعبين!
                </p>
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setIsPublicRoom(true);
                    setMode('CREATE');
                  }}
                  className="px-4 py-2 rounded-full bg-gradient-to-r from-emerald-400 to-lime-400 text-slate-950 text-xs sm:text-sm font-black inline-flex items-center gap-1.5 shadow hover:brightness-110 active:scale-95 transition-all cursor-pointer"
                >
                  <span>+ أنشئ غرفة عامة الآن 🌐</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-0.5">
                {visiblePublicRooms.map((r) => (
                  <div
                    key={r.code}
                    className="p-3 sm:p-3.5 rounded-2xl bg-[#071f30]/95 border border-emerald-400/45 flex items-center justify-between gap-3 hover:border-lime-400 transition-all shadow"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={r.hostAvatar || '/assets/images/avatar_kuwaiti_boy_1794404782928.jpg'}
                        alt={r.hostName}
                        className="w-11 h-11 rounded-2xl object-cover border-2 border-emerald-400/70 shrink-0 bg-slate-900"
                      />
                      <div className="min-w-0 text-right">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-black text-white text-sm sm:text-base truncate">
                            {r.roomName || `غرفة ${r.hostName}`}
                          </span>
                          <span className="px-2 py-0.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 font-mono text-xs font-black">
                            #{r.code}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap mt-1 text-[11px] font-bold text-slate-300">
                          <span>المضيف: {r.hostName}</span>
                          <span>•</span>
                          <span className="text-sky-300">{getCategoryName(r.categoryId)}</span>
                          <span>•</span>
                          <span className="text-amber-300">
                            {r.gameMode === 'SPEED_REVEAL_20S' ? '⚡ التحدي الخاطف 20ث' : '🏁 سباق الكلمات'}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 font-black">
                            {r.playerCount}/{r.maxPlayers || 2} لاعبين
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        setCodeChars(r.code.toUpperCase().split(''));
                        joinRoomByCode(r.code);
                      }}
                      disabled={isSubmitting}
                      className="px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-400 to-lime-400 text-slate-950 font-black text-xs sm:text-sm shrink-0 shadow-[0_0_15px_rgba(163,230,53,0.35)] hover:brightness-110 active:scale-95 transition-all cursor-pointer"
                    >
                      انضمام فوري ⚡
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Main Glowing Cyan Card */}
          <div
            className="w-full rounded-[32px] p-5 sm:p-7 mb-5"
            style={{
              background: 'linear-gradient(180deg, rgba(8, 36, 54, 0.94) 0%, rgba(4, 20, 32, 0.97) 100%)',
              border: '2px solid rgba(34, 211, 238, 0.75)',
              boxShadow:
                '0 0 38px rgba(34, 211, 238, 0.28), inset 0 0 24px rgba(34, 211, 238, 0.14)'
            }}
          >
            {/* Label: # رمز الغرفة */}
            <div className="flex items-center justify-start gap-2 text-lg sm:text-xl font-black text-white mb-4">
              <span className="text-2xl font-black text-white">#</span>
              <span>أو أدخل رمز الغرفة يدوياً</span>
            </div>

            {/* 5 Individual Glowing Cyan Character Boxes ([K] [W] [T] [5] [5]) */}
            <div className="flex items-center justify-center gap-2.5 sm:gap-3.5 mb-6" dir="ltr">
              {[0, 1, 2, 3, 4].map((idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    codeInputsRef.current[idx] = el;
                  }}
                  type="text"
                  inputMode="text"
                  maxLength={2}
                  value={codeChars[idx] || ''}
                  onChange={(e) => handleCodeCharChange(idx, e.target.value)}
                  onKeyDown={(e) => handleCodeKeyDown(idx, e)}
                  onPaste={handleCodePaste}
                  onFocus={(e) => e.target.select()}
                  className="w-13 h-14 sm:w-16 sm:h-17 rounded-2xl text-center text-2xl sm:text-3xl font-black font-mono text-white uppercase focus:outline-none focus:scale-105 transition-all"
                  style={{
                    background: 'linear-gradient(180deg, #09263a 0%, #051624 100%)',
                    border: '2px solid #22d3ee',
                    boxShadow:
                      '0 0 18px rgba(34, 211, 238, 0.45), inset 0 0 10px rgba(34, 211, 238, 0.2)'
                  }}
                />
              ))}
            </div>

            {errorMsg && (
              <div className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold text-center">
                <div>{errorMsg}</div>
                {errorMsg.includes('غير متوفرة') && (
                  <button
                    type="button"
                    onClick={() => handleCreateRoomWithCode(codeChars.join(''))}
                    className="mt-2.5 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 mx-auto hover:brightness-110 active:scale-95 transition-all cursor-pointer shadow"
                  >
                    <span>أنشئ غرفة بهذا الرمز ({codeChars.join('')}) فوراً 🎮</span>
                  </button>
                )}
              </div>
            )}

            {/* Glossy Lime-to-Mint Pill Button: «دخول الغرفة» */}
            <button
              type="button"
              onClick={() => joinRoomByCode(codeChars.join(''))}
              disabled={isSubmitting}
              className="w-full h-14 sm:h-16 rounded-full font-black text-xl sm:text-2xl text-[#052014] flex items-center justify-center gap-3 shadow-[0_8px_28px_rgba(52,211,153,0.45),inset_0_2px_2px_rgba(255,255,255,0.65)] border-2 border-[#a7f3d0] hover:brightness-105 active:scale-95 transition-all cursor-pointer disabled:opacity-85 disabled:cursor-wait"
              style={{
                background: 'linear-gradient(90deg, #2dd4bf 0%, #84f56b 50%, #d9ff43 100%)'
              }}
            >
              {isSubmitting ? (
                <>
                  <div className="w-6 h-6 border-3 border-[#052014] border-t-transparent rounded-full animate-spin shrink-0" />
                  <span>جاري الدخول للغرفة...</span>
                </>
              ) : (
                <>
                  {/* Enter Door Icon matching screenshot */}
                  <svg viewBox="0 0 32 32" className="w-7 h-7 shrink-0">
                    <path
                      d="M18,6 H25 C26.6,6 28,7.4 28,9 V23 C28,24.6 26.6,26 25,26 H18"
                      fill="none"
                      stroke="#052014"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                    <path
                      d="M6,16 H20 M15,10 L21,16 L15,22"
                      fill="none"
                      stroke="#052014"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>دخول الغرفة بالرمز</span>
                </>
              )}
            </button>
          </div>

          {/* Divider with «أو» */}
          <div className="w-full flex items-center gap-4 mb-4 px-2">
            <div className="flex-1 h-px bg-slate-700/80" />
            <span className="text-sm sm:text-base font-black text-white">أو</span>
            <div className="flex-1 h-px bg-slate-700/80" />
          </div>

          {/* Scan QR / Browse Open Rooms Pill Button: «مسح رمز QR» */}
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              const ws = getWebSocket();
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'GET_PUBLIC_ROOMS', payload: {} }));
              }
              setShowQrModal(true);
            }}
            className="w-full h-14 sm:h-15 rounded-full px-6 mb-4 flex items-center justify-center gap-3 text-white font-black text-base sm:text-lg hover:brightness-110 active:scale-95 transition-all cursor-pointer"
            style={{
              background: 'linear-gradient(180deg, #0b2638 0%, #061826 100%)',
              border: '1.5px solid rgba(125, 211, 252, 0.45)',
              boxShadow: '0 6px 20px rgba(0, 0, 0, 0.45)'
            }}
          >
            <QrCode className="w-6 h-6 text-white" />
            <span>مسح رمز QR</span>
          </button>

          {/* Info Box at Bottom */}
          <div
            className="w-full rounded-2xl p-4 flex items-center justify-between gap-3"
            style={{
              background: 'rgba(6, 24, 38, 0.88)',
              border: '1.5px solid rgba(56, 189, 248, 0.3)'
            }}
          >
            <div className="w-7 h-7 rounded-full border-2 border-cyan-400 text-cyan-300 flex items-center justify-center shrink-0">
              <Info className="w-4 h-4" />
            </div>
            <p className="text-xs sm:text-sm font-bold text-slate-300 text-right flex-1 leading-relaxed">
              يمكنك الحصول على رمز الغرفة من صاحب الغرفة (الذي أنشأها).
            </p>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* BOTTOM KUWAIT FLAG & GLOWING SKYLINE FOOTER                           */}
      {/* ===================================================================== */}
      <div className="pointer-events-none relative z-0 w-full h-24 -mt-12 overflow-hidden">
        <svg viewBox="0 0 500 110" className="w-full h-full object-cover" preserveAspectRatio="none">
          {/* Bottom-Left Waving Kuwait Flag */}
          <path d="M-10,30 Q90,55 210,95 L210,110 L-10,110 Z" fill="#007A3D" />
          <path d="M-10,50 Q90,72 210,103 L210,110 L-10,110 Z" fill="#FFFFFF" />
          <path d="M-10,70 Q90,90 210,109 L210,110 L-10,110 Z" fill="#CE1126" />
          <polygon points="-10,28 38,52 30,90 -10,98" fill="#000000" />

          {/* Bottom-Right Kuwait Towers Silhouette */}
          <g fill="#38bdf8" opacity="0.8">
            <polygon points="455,15 458,15 461,110 452,110" />
            <circle cx="456.5" cy="52" r="10" />
            <circle cx="456.5" cy="32" r="6" fill="#bae6fd" />
            <polygon points="435,32 438,32 440,110 433,110" />
            <circle cx="436.5" cy="64" r="7" />
            <polygon points="420,45 422,45 424,110 418,110" />
          </g>
        </svg>
      </div>
      </div>
      </FitToScreen>


      {/* ===================================================================== */}
      {/* QR SCANNER & LIVE AVAILABLE ROOMS MODAL                               */}
      {/* ===================================================================== */}
      {showQrModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm ios-modal-scroll"
          onClick={() => setShowQrModal(false)}
        >
          <div className="min-h-dvh w-full flex items-start sm:items-center justify-center px-3 pt-4 pb-[calc(env(safe-area-inset-bottom,0px)+5rem)] sm:p-5">
            <div
              className="w-full max-w-md rounded-3xl p-6 text-right border-2 border-cyan-400/70 shadow-2xl my-0 sm:my-auto"
              style={{
                background: 'linear-gradient(180deg, #0b283d 0%, #041320 100%)'
              }}
              onClick={(e) => e.stopPropagation()}
            >
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-800">
              <div className="flex items-center gap-2 text-white font-black text-base">
                <QrCode className="w-5 h-5 text-cyan-400" />
                <span>مسح رمز QR أو اختيار غرفة نشطة</span>
              </div>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Simulated QR Camera Frame */}
            <div className="p-5 rounded-2xl bg-slate-950/90 border border-cyan-500/40 text-center mb-4 relative overflow-hidden">
              <div className="w-28 h-28 mx-auto rounded-2xl border-2 border-dashed border-cyan-400 flex items-center justify-center relative mb-2">
                <QrCode className="w-14 h-14 text-cyan-400/80 animate-pulse" />
                <div className="absolute inset-x-2 top-1/2 h-0.5 bg-lime-400 shadow-[0_0_8px_#a3e635]" />
              </div>
              <p className="text-xs text-slate-300 font-bold">
                وجّه الكاميرا نحو رمز QR الخاص بصاحب الغرفة أو اختر من الغرف المتاحة بالأسفل:
              </p>
            </div>

            {/* Live Open Rooms List */}
            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-black text-cyan-300">
                  الغرف المتاحة للانضمام الفوري ({visiblePublicRooms.length}):
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const ws = getWebSocket();
                    if (ws.readyState === WebSocket.OPEN) {
                      ws.send(JSON.stringify({ type: 'GET_PUBLIC_ROOMS', payload: {} }));
                    }
                    fetchPublicRooms();
                  }}
                  className="text-xs text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>تحديث</span>
                </button>
              </div>

              {visiblePublicRooms.length === 0 ? (
                <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 text-xs text-slate-400 text-center">
                  لا توجد غرف عامة بالانتظار حالياً — يمكنك إنشاء غرفة جديدة ومشاركة رمزها!
                </div>
              ) : (
                <div className="space-y-2 max-h-44 overflow-y-auto">
                  {visiblePublicRooms.map((r) => (
                    <div
                      key={r.code}
                      className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div className="text-right">
                        <div className="text-xs font-black text-white">
                          {r.roomName || `غرفة ${r.hostName}`}
                        </div>
                        <div className="text-[11px] text-cyan-300">
                          الرمز: <span className="font-mono font-black">{r.code}</span> • {getCategoryName(r.categoryId)} • {r.playerCount}/{r.maxPlayers || 2} لاعبين
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {user?.username && r.hostUsername && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setShowQrModal(false);
                                setReportTarget({
                                  username: r.hostUsername!,
                                  displayName: r.hostName,
                                  roomCode: r.code,
                                  context: 'PUBLIC_ROOM'
                                });
                              }}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                              title="الإبلاغ عن الغرفة"
                            >
                              <Flag className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleBlockPlayerFromLobby(r.hostUsername!, r.hostName)}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                              title="حظر منشئ الغرفة"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setCodeChars(r.code.padEnd(5, '5').slice(0, 5).split(''));
                            setShowQrModal(false);
                            joinRoomByCode(r.code);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-lime-400 text-slate-950 font-black text-xs cursor-pointer"
                        >
                          دخول فوري
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowQrModal(false)}
              className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs cursor-pointer"
            >
              إغلاق
            </button>
          </div>
          </div>
        </div>
      )}

      {/* Friends & Direct Invites Modal */}
      <FriendsModal
        isOpen={showFriendsModal}
        onClose={() => {
          setShowFriendsModal(false);
          fetchFriendsList();
        }}
        currentUser={user}
        activeCategoryId={selectedCategory}
        activeStagesCount={stagesCount}
        onJoinRoomCode={(code) => {
          setCodeChars(code.padEnd(5, '5').slice(0, 5).split(''));
          setMode('JOIN');
          joinRoomByCode(code);
        }}
        onCreatePrivateRoomAndInvite={(friend) => {
          pendingAutoInviteRef.current = friend;
          setIsPublicRoom(false);
          void ensureVerifiedOnlineSession().then((verified) => {
            const socket = getWebSocket(verified);
            const currentPlayer = getPlayerPayload(verified.username);
            const cleanRoomName = roomName.trim() || `غرفة ${defaultFirstName}`;
            const sendCreate = () => {
              socket.send(
                JSON.stringify({
                  type: 'ROOM_CREATE',
                  authToken: verified.token || undefined,
                  payload: {
                    roomName: cleanRoomName,
                    player: currentPlayer,
                    categoryId: selectedCategory,
                    levelNumber: 1,
                    stagesCount,
                    difficulty,
                    maxPlayers,
                    isPublic: false,
                    gameMode: selectedGameMode
                  }
                })
              );
            };
            if (socket.readyState === WebSocket.OPEN) {
              sendCreate();
            } else {
              socket.addEventListener('open', sendCreate, { once: true });
            }
          });
        }}
        onUpdateUser={onUpdateUser}
      />

      {/* Store Modal for purchasing store-exclusive online game modes */}
      <StoreModal
        isOpen={showStoreModal}
        onClose={() => setShowStoreModal(false)}
        user={user}
        onUpdateUser={(updatedUser) => {
          onUpdateUser?.(updatedUser);
          if ((updatedUser.unlockedOnlineModes || []).includes('SPEED_REVEAL_20S')) {
            setSelectedGameMode('SPEED_REVEAL_20S');
            setErrorMsg('');
          }
        }}
        initialTab="CARDS"
      />

      {reportTarget && (
        <ReportPlayerModal
          isOpen={true}
          onClose={() => setReportTarget(null)}
          currentUser={user}
          targetUsername={reportTarget.username}
          targetDisplayName={reportTarget.displayName}
          roomCode={reportTarget.roomCode}
          context={reportTarget.context || 'ONLINE_LOBBY'}
          onReported={(updatedUser) => {
            if (updatedUser && onUpdateUser) onUpdateUser(updatedUser);
            fetchPublicRooms();
          }}
        />
      )}
    </div>
  );
};
