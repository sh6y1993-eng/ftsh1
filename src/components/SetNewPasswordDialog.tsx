import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { PlayerProfile } from '../types/game';
import { setNewPasswordAfterRecovery } from '../services/supabaseClient';

/**
 * Shown after an imported account was recovered (Apple or a support code) and still has no trusted password.
 * The server decides whether a password may be set; this dialog only collects it.
 */
export const SetNewPasswordDialog: React.FC<{
  username: string;
  onDone: (user: PlayerProfile) => void;
  onLater: () => void;
}> = ({ username, onDone, onLater }) => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    if (password.trim().length < 6) {
      setError('كلمة المرور يجب ألا تقل عن 6 خانات.');
      return;
    }
    if (password !== confirm) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }
    setBusy(true);
    try {
      const user = await setNewPasswordAfterRecovery(username, password);
      onDone(user);
    } catch (err: any) {
      setError(err?.message || 'تعذر حفظ كلمة المرور الجديدة.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[220] flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="set-new-password-title"
      dir="rtl"
    >
      <div className="w-full max-w-sm rounded-2xl border border-amber-400/40 bg-slate-900 p-5 shadow-2xl">
        <div className="mb-3 flex items-center gap-2 text-amber-300">
          <KeyRound className="h-5 w-5" />
          <h3 id="set-new-password-title" className="text-base font-black text-white">
            اختر كلمة مرور جديدة
          </h3>
        </div>
        <p className="text-sm leading-7 text-slate-300">
          تمت استعادة حسابك. كلمة المرور القديمة لم تعد صالحة، اختر كلمة مرور جديدة لتتمكن من الدخول بها لاحقاً.
        </p>
        <input
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          placeholder="كلمة المرور الجديدة"
          className="mt-4 w-full rounded-xl border border-slate-600 bg-slate-800 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-400"
          disabled={busy}
          data-testid="new-password"
        />
        <input
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={e => setConfirm(e.target.value)}
          placeholder="تأكيد كلمة المرور"
          className="mt-2 w-full rounded-xl border border-slate-600 bg-slate-800 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-400"
          disabled={busy}
          data-testid="confirm-password"
        />
        {error && <p className="mt-3 text-xs font-bold text-rose-300">{error}</p>}
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={submit}
            className="flex-1 rounded-xl bg-amber-400 px-3 py-2.5 text-sm font-black text-slate-950 hover:bg-amber-300 disabled:opacity-60"
            data-testid="save-new-password"
          >
            {busy ? 'جارٍ الحفظ…' : 'حفظ كلمة المرور'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onLater}
            className="rounded-xl border border-slate-600 bg-slate-800 px-3 py-2.5 text-sm font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-60"
          >
            لاحقاً
          </button>
        </div>
      </div>
    </div>
  );
};
