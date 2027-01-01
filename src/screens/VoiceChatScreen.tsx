import React, { useEffect, useState } from 'react';
import { PlayerProfile, ScreenState } from '../types/game';
import { useVoiceAccess } from '../hooks/useVoiceAccess';
import { getVoiceCallState, startCall, subscribeVoice } from '../services/voiceChat';
import { sounds } from '../utils/audio';

interface Props {
  user: PlayerProfile | null;
  onNavigate: (screen: ScreenState) => void;
}

/** The people the owner linked with this account. Players cannot add anybody themselves. */
export const VoiceChatScreen: React.FC<Props> = ({ user, onNavigate }) => {
  const { enabled, peers } = useVoiceAccess(user?.username);
  const [call, setCall] = useState(getVoiceCallState());
  useEffect(() => subscribeVoice(() => setCall(getVoiceCallState())), []);

  // somebody without the feature never sees this screen
  useEffect(() => {
    if (user && !enabled) {
      const t = setTimeout(() => onNavigate('HOME'), 600);
      return () => clearTimeout(t);
    }
  }, [enabled, user, onNavigate]);

  if (!enabled) return null;
  const busy = call.status !== 'idle';

  return (
    <div data-testid="voice-chat-screen" dir="rtl" className="safe-screen min-h-dvh w-full bg-[#071925] text-white px-4 pt-20 pb-8">
      <div className="mx-auto max-w-md">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-black text-lime-300">🎙️ الشات الصوتي</h1>
          <button type="button" onClick={() => { sounds.playTap(); onNavigate('HOME'); }} className="rounded-xl bg-slate-800 px-4 py-2 font-black text-sm">رجوع</button>
        </div>
        <p className="mt-2 text-sm text-slate-300 font-bold">تقدر تكلّم بس الأشخاص اللي تم ربطك فيهم.</p>

        <div className="mt-5 space-y-3">
          {peers.length === 0 && (
            <div className="rounded-2xl border border-slate-700 bg-slate-900/70 p-5 text-center text-slate-300 font-bold">ما فيه أحد مربوط معك حالياً</div>
          )}
          {peers.map(name => (
            <div key={name} className="flex items-center justify-between rounded-2xl border border-slate-700 bg-slate-900/80 p-3">
              <div className="font-black text-lg">{name}</div>
              <button
                type="button"
                data-testid={`voice-call-${name}`}
                disabled={busy}
                onClick={() => { sounds.playTap(); void startCall(name); }}
                className="rounded-xl bg-lime-400 px-5 py-2.5 font-black text-slate-950 disabled:opacity-40"
              >
                📞 اتصال
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
