import React, { useCallback, useState } from 'react';
import { apiFetch } from '../services/supabaseClient';

interface Item { username: string; userId: string; displayName: string; coins: number }

/** لوحة المشرف: حسابات «ضيف فتّشها» الفاضية (xp صفر، بدون مراحل) مع حذفها */
export function EmptyGuestsPanel({ adminToken }: { adminToken: string }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [count, setCount] = useState(0);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const headers = { 'Content-Type': 'application/json', 'x-admin-token': adminToken };

  const load = useCallback(async () => {
    setBusy(true);
    setMsg('');
    try {
      const res = await apiFetch('/api/admin/accounts/empty-guests', { headers });
      const data = await res.json().catch(() => null);
      if (data?.success) {
        setItems(data.items || []);
        setCount(data.count || 0);
      } else {
        setMsg(data?.error || 'تعذر جلب القائمة (تأكد أن السيرفر محدّث)');
      }
    } catch {
      setMsg('حدث خطأ أثناء الاتصال بالخادم');
    } finally {
      setBusy(false);
    }
  }, [adminToken]);

  const remove = async (usernames?: string[]) => {
    const label = usernames ? 'هذا الحساب' : `كل الحسابات (${count})`;
    if (!window.confirm(`حذف ${label} نهائياً؟ ما يمكن التراجع.`)) return;
    setBusy(true);
    try {
      const res = await apiFetch('/api/admin/accounts/empty-guests/delete', {
        method: 'POST',
        headers,
        body: JSON.stringify({ confirm: 'DELETE-EMPTY-GUESTS', usernames })
      });
      const data = await res.json().catch(() => null);
      setMsg(data?.success ? `تم حذف ${data.deleted} حساب` : (data?.error || 'تعذر الحذف'));
    } catch {
      setMsg('حدث خطأ أثناء الاتصال بالخادم');
    } finally {
      setBusy(false);
      void load();
    }
  };

  return (
    <section data-testid="empty-guests-panel" dir="rtl" className="space-y-3 rounded-2xl border border-slate-700 bg-slate-900/70 p-4">
      <h3 className="text-lg font-black text-amber-300">حسابات «ضيف فتّشها» الفاضية</h3>
      <p className="text-xs text-slate-400">اسمها الافتراضي وxp صفر وبدون مراحل أو إيميل أو Apple.</p>
      <button type="button" disabled={busy} onClick={load} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
        {items ? 'تحديث القائمة' : 'عرض القائمة'}
      </button>
      {msg && <p className="text-sm font-bold text-emerald-300">{msg}</p>}
      {items && (
        <>
          <p className="text-sm text-white">العدد: {count}</p>
          {count > 0 && (
            <button type="button" disabled={busy} onClick={() => remove()} className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
              حذف الكل ({count})
            </button>
          )}
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {items.map(it => (
              <li key={it.userId} className="flex items-center justify-between gap-2 rounded-lg bg-slate-800 px-3 py-2 text-sm text-white">
                <span className="truncate">{it.displayName} <span className="text-xs text-slate-400">({it.username})</span></span>
                <button type="button" disabled={busy} onClick={() => remove([it.username])} className="shrink-0 rounded-lg bg-rose-700 px-2 py-1 text-xs font-bold">حذف</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
