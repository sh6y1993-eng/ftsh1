import React, { useState } from 'react';
import { changeDisplayName } from '../services/supabaseClient';
import type { PlayerProfile } from '../types/game';

interface Props {
  user: PlayerProfile;
  onUpdated: (profile: PlayerProfile) => void;
}

/** نافذة إجبارية: لاعب اسمه «ضيف فتّشها» لازم يختار اسم لاعب حقيقي قبل ما يكمل. */
export function GuestNamePrompt({ user, onUpdated }: Props) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.replace(/\s+/g, ' ').trim();
    if (clean.length < 2 || clean.length > 20) {
      setError('الاسم لازم يكون من حرفين إلى 20 حرف');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const updated = await changeDisplayName(user.username, clean);
      onUpdated(updated);
    } catch (err: any) {
      setError(err?.message || 'تعذر حفظ الاسم، حاول مرة أخرى');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="guest-name-prompt"
      dir="rtl"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <form
        onSubmit={submit}
        className="w-full max-w-sm space-y-4 rounded-2xl border border-amber-400/40 bg-slate-900 p-5 text-right shadow-2xl"
      >
        <h2 className="text-xl font-black text-amber-300">اختر اسمك في اللعبة 👋</h2>
        <p className="text-sm leading-relaxed text-slate-200">
          اسمك الحالي «{user.displayName}». غيّره واختر اسم لاعب حقيقي عشان أصدقاءك وخصومك يعرفونك.
        </p>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={20}
          autoFocus
          placeholder="اكتب اسمك هنا"
          className="w-full rounded-xl border border-slate-600 bg-slate-800 px-4 py-3 text-base text-white outline-none focus:border-amber-400"
        />
        {error && <p className="text-sm font-bold text-rose-400">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-amber-400 py-3 text-base font-black text-slate-900 disabled:opacity-60"
        >
          {busy ? 'جارٍ الحفظ...' : 'حفظ الاسم'}
        </button>
      </form>
    </div>
  );
}
