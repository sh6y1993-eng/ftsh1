import React, { useCallback, useEffect, useState } from 'react';
import { Bell, X, Check, Play, Users } from 'lucide-react';
import type { FriendProfileSummary, FriendsSnapshot, PlayerProfile, RoomInviteNotification } from '../types/game';
import { apiFetch } from '../services/supabaseClient';
import {
  getLatestFriendsSnapshot,
  normalizeFriendsSnapshot,
  publishFriendsSnapshot,
  subscribeFriendsSnapshot
} from '../services/friendsEvents';
import { sounds } from '../utils/audio';

/**
 * Real notifications: friend requests waiting for an answer and private-room invitations,
 * straight from the server (same data as the friends panel). Nothing here is hard-coded text.
 */
export const NotificationsModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  currentUser: PlayerProfile | null;
  onJoinRoomCode: (code: string) => void;
  onOpenFriends: () => void;
}> = ({ isOpen, onClose, currentUser, onJoinRoomCode, onOpenFriends }) => {
  const me = (currentUser?.username || '').trim().toLowerCase();
  const isGuest = !me || me.startsWith('guest_');
  const [snapshot, setSnapshot] = useState<FriendsSnapshot | null>(() => (me ? getLatestFriendsSnapshot(me) : null));
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  const post = (url: string, body: Record<string, unknown>) =>
    apiFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).catch(() => null);

  const refresh = useCallback(async () => {
    if (!me || isGuest) return;
    try {
      const res = await apiFetch(`/api/friends?username=${encodeURIComponent(me)}`);
      if (!(res.headers.get('content-type') || '').includes('application/json')) return;
      const data = await res.json();
      if (res.ok && data?.success) {
        publishFriendsSnapshot(me, data);
        setSnapshot(normalizeFriendsSnapshot(data));
      }
    } catch {
      // offline: keep what we have
    }
  }, [me, isGuest]);

  useEffect(() => {
    if (!isOpen || isGuest) return;
    setMessage('');
    const cached = getLatestFriendsSnapshot(me);
    if (cached) setSnapshot(cached);
    void refresh();
    const unsubscribe = subscribeFriendsSnapshot(me, setSnapshot);
    const timer = setInterval(refresh, 15_000);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, [isOpen, me, isGuest, refresh]);

  if (!isOpen) return null;

  const requests: FriendProfileSummary[] = snapshot?.incomingRequests || [];
  const invites: RoomInviteNotification[] = snapshot?.pendingInvites || [];

  const respond = async (from: FriendProfileSummary, accept: boolean) => {
    if (busyKey) return;
    sounds.playTap();
    setBusyKey(`req:${from.username}`);
    const res = await post(accept ? '/api/friends/requests/accept' : '/api/friends/requests/decline', {
      username: me,
      fromUsername: from.username
    });
    const data = res && (res.headers.get('content-type') || '').includes('application/json') ? await res.json().catch(() => null) : null;
    setBusyKey(null);
    if (res?.ok && data?.success) {
      publishFriendsSnapshot(me, data);
      setSnapshot(normalizeFriendsSnapshot(data));
      if (accept) sounds.playVictory();
      setMessage(accept ? `🎉 أصبحت أنت و«${from.displayName}» أصدقاء!` : `تم رفض طلب «${from.displayName}»`);
    } else {
      sounds.playError();
      setMessage(data?.error || 'تعذر تنفيذ العملية، حاول مرة أخرى');
      void refresh();
    }
  };

  const dismissInvite = async (inv: RoomInviteNotification) => {
    const res = await post('/api/friends/invites/dismiss', { username: me, inviteId: inv.id, roomCode: inv.roomCode });
    const data = res && (res.headers.get('content-type') || '').includes('application/json') ? await res.json().catch(() => null) : null;
    if (res?.ok && data?.success && snapshot) {
      const next = { ...snapshot, pendingInvites: Array.isArray(data.pendingInvites) ? data.pendingInvites : [] };
      publishFriendsSnapshot(me, next);
      setSnapshot(next);
    } else {
      void refresh();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      dir="rtl"
      onClick={onClose}
      data-testid="notifications-modal"
    >
      <div
        className="bg-[#072233] border border-[#2d5b75] rounded-3xl p-5 max-w-sm w-full max-h-[85dvh] flex flex-col text-right shadow-2xl animate-in zoom-in-95 duration-150"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-800 shrink-0">
          <h3 className="text-base font-black text-white flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-400" />
            <span>الإشعارات</span>
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {message && (
          <div className="mb-3 p-2.5 rounded-xl bg-lime-500/15 border border-lime-400/40 text-lime-200 text-xs font-bold text-center shrink-0">
            {message}
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-2.5 mb-4 min-h-[80px]">
          {isGuest ? (
            <div className="p-4 rounded-2xl bg-[#041622] border border-[#25465c] text-xs text-slate-300 font-bold text-center leading-relaxed">
              سجّل حساباً لتصلك طلبات الصداقة ودعوات الغرف هنا.
            </div>
          ) : requests.length === 0 && invites.length === 0 ? (
            <div className="p-5 rounded-2xl bg-[#041622] border border-[#25465c] text-center" data-testid="notifications-empty">
              <div className="text-2xl mb-1">🎉</div>
              <div className="text-xs font-black text-slate-200">لا توجد إشعارات جديدة</div>
              <div className="text-[11px] text-slate-400 font-bold mt-1">طلبات الصداقة ودعوات الغرف تظهر هنا</div>
            </div>
          ) : (
            <>
              {invites.map(inv => (
                <div key={inv.id} className="p-3 rounded-2xl bg-[#041622] border border-amber-400/50 space-y-2" data-testid="notification-invite">
                  <div className="flex items-center gap-2.5">
                    <img src={inv.fromAvatar} alt="" className="w-10 h-10 rounded-full object-cover border-2 border-amber-400 shrink-0" />
                    <div className="leading-tight min-w-0">
                      <div className="text-xs font-black text-white truncate">{inv.fromDisplayName} يدعوك للعب 🎮</div>
                      <div className="text-[11px] text-slate-300 font-bold truncate">
                        «{inv.roomName}» • <span className="font-mono text-sky-300">#{inv.roomCode}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        sounds.playVictory();
                        await dismissInvite(inv);
                        onJoinRoomCode(inv.roomCode);
                      }}
                      className="flex-1 py-2 rounded-xl bg-gradient-to-b from-[#d9ff43] to-[#65a30d] text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>انضمام</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        void dismissInvite(inv);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
                    >
                      تجاهل
                    </button>
                  </div>
                </div>
              ))}

              {requests.map(from => (
                <div key={from.username} className="p-3 rounded-2xl bg-[#041622] border border-sky-400/50 space-y-2" data-testid="notification-friend-request">
                  <div className="flex items-center gap-2.5">
                    <img src={from.avatar} alt="" className="w-10 h-10 rounded-full object-cover border-2 border-sky-400 shrink-0" />
                    <div className="leading-tight min-w-0">
                      <div className="text-xs font-black text-white truncate">{from.displayName} أرسل لك طلب صداقة</div>
                      <div dir="ltr" className="text-[11px] font-mono text-sky-300 text-right truncate">@{from.username}</div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyKey === `req:${from.username}`}
                      onClick={() => void respond(from, true)}
                      className="flex-1 py-2 rounded-xl bg-lime-400 hover:bg-lime-300 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-60"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>قبول</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `req:${from.username}`}
                      onClick={() => void respond(from, false)}
                      className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      رفض
                    </button>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>

        <div className="flex gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onOpenFriends();
            }}
            className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            <span>الأصدقاء</span>
          </button>
          <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl bg-lime-400 text-slate-950 font-black text-xs cursor-pointer">
            حسناً
          </button>
        </div>
      </div>
    </div>
  );
};
