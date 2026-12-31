import React, { useEffect, useState } from 'react';
import { PlayerProfile, ScreenState } from '../types/game';
import { useVoiceAccess } from '../hooks/useVoiceAccess';
import { acceptCall, getVoiceCallState, hangup, rejectCall, startCall, subscribeVoice, toggleMute } from '../services/voiceChat';

/** Incoming-call card and the in-call bar. Renders nothing at all for accounts without the feature. */
export const VoiceCallOverlay: React.FC<{ user: PlayerProfile | null; currentScreen?: ScreenState }> = ({ user, currentScreen }) => {
  const { enabled, peers } = useVoiceAccess(user?.username);
  const [panelOpen, setPanelOpen] = useState(false);
  const [call, setCall] = useState(getVoiceCallState());

  useEffect(() => subscribeVoice(() => setCall(getVoiceCallState())), []);

  // a revoked feature must also end a running call
  useEffect(() => {
    if (!enabled && getVoiceCallState().status !== 'idle') hangup();
  }, [enabled]);

  if (!enabled) return null;

  // Quick access in every mode (solo, online, rooms): a small mic button that lists ONLY the people the owner linked.
  // The audio goes straight to that one person, nobody else in the room hears anything.
  if (call.status === 'idle' && !call.error) {
    const hidden = !currentScreen || ['SPLASH', 'AUTH', 'PROFILES', 'VOICE_CHAT'].includes(currentScreen) || peers.length === 0;
    if (hidden) return null;
    return (
      <div dir="rtl" className="fixed left-2 bottom-[calc(env(safe-area-inset-bottom,0px)+88px)] z-[250] flex flex-col items-start gap-2">
        {panelOpen && (
          <div data-testid="voice-quick-panel" className="rounded-2xl border border-lime-400/60 bg-slate-900/95 p-2 shadow-xl space-y-1.5 min-w-[9rem]">
            {peers.map(name => (
              <button key={name} type="button" onClick={() => { setPanelOpen(false); void startCall(name); }} className="w-full flex items-center justify-between gap-3 rounded-xl bg-slate-800 px-3 py-2 text-white text-sm font-black">
                <span className="truncate">{name}</span><span>📞</span>
              </button>
            ))}
          </div>
        )}
        <button type="button" data-testid="voice-quick-button" onClick={() => setPanelOpen(v => !v)} className="h-11 w-11 rounded-full border border-lime-400/70 bg-slate-900/90 text-xl shadow-lg opacity-90">🎙️</button>
      </div>
    );
  }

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
    <div data-testid="voice-active" dir="rtl" className="fixed right-2 top-[calc(env(safe-area-inset-top,0px)+6px)] z-[300] flex max-w-[78%] items-center gap-1.5 rounded-2xl border border-lime-400/70 bg-slate-900/90 p-1.5 shadow-xl">
      <div className="flex-1 min-w-0 pr-2">
        <div className="truncate text-white font-black text-sm">{call.peer}</div>
        <div className="text-lime-300 text-xs font-bold">{label}</div>
      </div>
      <button type="button" onClick={toggleMute} className={`rounded-xl px-2.5 py-1.5 text-xs font-black ${call.muted ? 'bg-amber-400 text-slate-950' : 'bg-slate-700 text-white'}`}>
        {call.muted ? '🔇' : '🎤'}
      </button>
      <button type="button" onClick={hangup} className="rounded-xl bg-rose-500 px-2.5 py-1.5 text-xs font-black text-white">إنهاء</button>
    </div>
  );
};
