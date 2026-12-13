import React, { useState } from 'react';
import { Link2, Mail, Apple, CheckCircle2, AlertTriangle } from 'lucide-react';
import { PlayerProfile } from '../types/game';
import { sounds } from '../utils/audio';
import { isNativeIOSApp } from '../utils/iosNative';
import { linkAccountWithEmail, linkAccountWithApple } from '../services/supabaseClient';

interface LinkAccountCardProps {
  user?: PlayerProfile | null;
  onUpdateUser?: (user: PlayerProfile) => void;
}

/** ربط الحساب بالإيميل أو بـ Apple (للضيوف ولأي حساب ينقصه طريقة دخول). */
export const LinkAccountCard: React.FC<LinkAccountCardProps> = ({ user, onUpdateUser }) => {
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  if (!user) return null;
  const isGuest = user.username.toLowerCase().startsWith('guest_');
  const hasEmail = Boolean(user.email) && !isGuest;
  const hasApple = Boolean(user.hasAppleLink);
  const canApple = isNativeIOSApp();

  const finish = (profile: PlayerProfile, message: string) => {
    sounds.playVictory();
    onUpdateUser?.(profile);
    setDone(message);
    setShowEmailForm(false);
    setPassword('');
    setError('');
  };

  const submitEmail = async () => {
    sounds.playTap();
    setError('');
    setDone('');
    if (isGuest && !/^[a-zA-Z0-9_]{3,20}$/.test(newUsername.trim())) {
      setError('اسم المستخدم من 3 إلى 20 حرف إنجليزي أو أرقام أو _');
      return;
    }
    if (!/^\S+@\S+\.\S{2,}$/.test(email.trim())) {
      setError('اكتب إيميل صحيح');
      return;
    }
    if (password.length < 6) {
      setError('كلمة المرور 6 خانات على الأقل');
      return;
    }
    setBusy(true);
    try {
      const profile = await linkAccountWithEmail({
        currentUsername: user.username,
        email: email.trim(),
        password,
        newUsername: isGuest ? newUsername.trim() : undefined
      });
      finish(profile, 'تم ربط حسابك بالإيميل. تقدر تدخل فيه من أي جهاز.');
    } catch (err: any) {
      sounds.playError();
      setError(err?.message || 'تعذر ربط الحساب');
    } finally {
      setBusy(false);
    }
  };

  const submitApple = async () => {
    sounds.playTap();
    setError('');
    setDone('');
    setBusy(true);
    try {
      const res = await linkAccountWithApple(user.username);
      if (res.profile) {
        finish(res.profile, 'تم ربط حسابك بـ Apple. تقدر تدخل فيه من أي جهاز.');
      } else if (!res.canceled) {
        sounds.playError();
        setError(res.error || 'تعذر الربط بـ Apple');
      }
    } finally {
      setBusy(false);
    }
  };

  const allLinked = !isGuest && hasEmail && (hasApple || !canApple);

  return (
    <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3" data-testid="link-account-card">
      <div className="text-right">
        <div className="flex items-center justify-end gap-2 text-sm font-bold text-white">
          <span>ربط الحساب</span>
          <Link2 className="w-4 h-4 text-sky-400" />
        </div>
        <p className="text-xs text-slate-400 mt-0.5">
          {isGuest
            ? 'أنت تلعب كضيف: تقدمك محفوظ على هذا الجهاز فقط. اربط حسابك بإيميل أو Apple عشان ما يضيع تقدمك وتقدر تدخل من أي جهاز.'
            : allLinked
            ? 'حسابك مربوط وجاهز للدخول من أي جهاز.'
            : 'أضف طريقة دخول ثانية لحسابك عشان تقدر تسترجعه بسهولة.'}
        </p>
      </div>

      {done && (
        <div className="flex items-center justify-end gap-2 text-xs font-bold text-emerald-300" data-testid="link-done">
          <span>{done}</span>
          <CheckCircle2 className="w-4 h-4" />
        </div>
      )}

      {!isGuest && (
        <div className="space-y-1 text-xs text-slate-300 text-right">
          {hasEmail && <div>✅ الإيميل: {user.email}</div>}
          {hasApple && <div>✅ حساب Apple مربوط</div>}
        </div>
      )}

      <div className="flex flex-col gap-2">
        {!hasEmail && !showEmailForm && (
          <button
            type="button"
            onClick={() => { sounds.playTap(); setShowEmailForm(true); setDone(''); setError(''); }}
            className="w-full py-2.5 rounded-xl bg-sky-500/15 border border-sky-400/50 text-sky-100 text-sm font-black flex items-center justify-center gap-2 cursor-pointer"
            data-testid="link-email-open"
          >
            <span>ربط بالإيميل</span>
            <Mail className="w-4 h-4" />
          </button>
        )}
        {!hasApple && canApple && (
          <button
            type="button"
            disabled={busy}
            onClick={submitApple}
            className="w-full py-2.5 rounded-xl bg-white text-black text-sm font-black flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            data-testid="link-apple"
          >
            <span>{busy ? 'جاري الربط...' : 'ربط بحساب Apple'}</span>
            <Apple className="w-4 h-4" />
          </button>
        )}
      </div>

      {showEmailForm && !hasEmail && (
        <div className="space-y-2" data-testid="link-email-form">
          {isGuest && (
            <input
              dir="ltr"
              value={newUsername}
              onChange={e => setNewUsername(e.target.value)}
              placeholder="اسم المستخدم (إنجليزي)"
              autoCapitalize="none"
              autoCorrect="off"
              className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-base outline-none focus:border-sky-400"
            />
          )}
          <input
            dir="ltr"
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="الإيميل"
            autoCapitalize="none"
            autoCorrect="off"
            className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-base outline-none focus:border-sky-400"
          />
          <input
            dir="ltr"
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="كلمة المرور (6 خانات على الأقل)"
            className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-base outline-none focus:border-sky-400"
          />
          <button
            type="button"
            disabled={busy}
            onClick={submitEmail}
            className="w-full py-2.5 rounded-xl bg-sky-500 text-slate-950 text-sm font-black cursor-pointer disabled:opacity-60"
            data-testid="link-email-submit"
          >
            {busy ? 'جاري الربط...' : 'تأكيد الربط'}
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-end gap-2 text-xs font-bold text-rose-300" data-testid="link-error">
          <span>{error}</span>
          <AlertTriangle className="w-4 h-4 shrink-0" />
        </div>
      )}
    </div>
  );
};
