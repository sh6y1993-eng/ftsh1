import React, { useEffect, useState } from 'react';
import { PlayerProfile } from '../types/game';
import { useVoiceAccess } from '../hooks/useVoiceAccess';
import { acceptCall, getVoiceCallState, hangup, rejectCall, subscribeVoice, toggleMute } from '../services/voiceChat';

/** Incoming-call card and the in-call bar. Renders nothing at all for accounts without the feature. */
export const VoiceCallOverlay: React.FC<{ user: PlayerProfile | null }> = ({ user }) => {
  const { enabled } = useVoiceAccess(user?.username);
  const [call, setCall] = useState(getVoiceCallState());

  useEffect(() => subscribeVoice(() => setCall(getVoiceCallState())), []);

  // a revoked feature must also end a running call
  useEffect(() => {
    if (!enabled && getVoiceCallState().status !== 'idle') hangup();
  }, [enabled]);

  if (!enabled) return null;
  if (call.status === 'idle' && !call.error) return null;

  if (call.status === 'ringing') {
    return (
      <div data-testid="voice-incoming" dir="rtl" className="fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+12px)] z-[300] rounded-3xl border-2 border-lime-400 bg-slate-900/95 p-4 shadow-2xl">
        <div className="text-center text-white font-black text-lg">📞 {call.peer} يتصل بك</div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button type="button" onClick={() => void acceptCall()} className="rounded-2xl bg-lime-400 py-3 font-black text-slate-950">رد</button>
          <button type="button" onClick={rejectCall} className="rounded-2xl bg-rose-500 py-3 font-black text-white">رفض</button>
        </div>
      </div>
    );
  }

  if (call.status === 'idle') {
    return (
      <div dir="rtl" className="fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+12px)] z-[300] rounded-2xl bg-slate-900/95 border border-amber-400 p-3 text-center text-amber-200 text-sm font-bold" onClick={() => hangup()}>
        {call.error} (اضغط للإغلاق)
      </div>
    );
  }

  const label = call.status === 'calling' ? 'يتصل…' : call.status === 'connecting' ? 'جاري الاتصال…' : 'متصل 🎙️';
  return (
    <div data-testid="voice-active" dir="rtl" className="fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+12px)] z-[300] flex items-center gap-2 rounded-2xl border border-lime-400/70 bg-slate-900/95 p-2.5 shadow-xl">
      <div className="flex-1 min-w-0 pr-2">
        <div className="truncate text-white font-black text-sm">{call.peer}</div>
        <div className="text-lime-300 text-xs font-bold">{label}</div>
      </div>
      <button type="button" onClick={toggleMute} className={`rounded-xl px-3 py-2 text-sm font-black ${call.muted ? 'bg-amber-400 text-slate-950' : 'bg-slate-700 text-white'}`}>
        {call.muted ? 'كتم 🔇' : 'المايك 🎤'}
      </button>
      <button type="button" onClick={hangup} className="rounded-xl bg-rose-500 px-3 py-2 text-sm font-black text-white">إنهاء</button>
    </div>
  );
};
