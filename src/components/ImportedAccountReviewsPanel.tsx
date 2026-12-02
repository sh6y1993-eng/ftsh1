import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, UserCheck, Copy } from 'lucide-react';
import { apiFetch } from '../services/supabaseClient';

/**
 * Admin panel for accounts imported from the Supabase mirror:
 *  - untrusted password → issue a single-use recovery code AFTER ownership was proven outside the app;
 *  - over-limit balance → approve (adds only the held-back excess, once) or reject.
 * Every action needs a written note and is recorded in the admin audit log by the server.
 */
interface ReviewAccount {
  username: string;
  userId: string;
  importedFromCloudAt?: string;
  credentialReviewRequired: boolean;
  hasAppleLink: boolean;
  coins: number;
  hintsRemaining: number;
  balanceReview: { reportedCoins?: number; reportedHints?: number; flaggedAt?: string } | null;
}

export const ImportedAccountReviewsPanel: React.FC<{
  adminToken: string;
  onAction?: () => void;
}> = ({ adminToken, onAction }) => {
  const [accounts, setAccounts] = useState<ReviewAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [issued, setIssued] = useState<{ username: string; code: string; expiresAt: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/accounts/reviews', { headers: { 'x-admin-token': adminToken } });
      const data = await res.json().catch(() => null);
      if (data?.success && Array.isArray(data.accounts)) setAccounts(data.accounts);
      else setMessage(data?.error || 'تعذر تحميل الحسابات المستوردة');
    } catch {
      setMessage('تعذر الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    load();
  }, [load]);

  const post = async (route: string, account: ReviewAccount, extra: Record<string, string>, key: string) => {
    const note = (notes[account.username] || '').trim();
    if (note.length < 10) {
      setMessage('اكتب ملاحظة توضح دليل الملكية أو سبب القرار (10 أحرف على الأقل).');
      return null;
    }
    setBusyKey(key);
    setMessage('');
    try {
      const res = await apiFetch(route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
        body: JSON.stringify({ username: account.username, userId: account.userId, note, ...extra })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setMessage(data?.error || 'تعذر تنفيذ الإجراء');
        return null;
      }
      setNotes(prev => ({ ...prev, [account.username]: '' }));
      onAction?.();
      await load();
      return data;
    } catch {
      setMessage('تعذر الاتصال بالخادم');
      return null;
    } finally {
      setBusyKey(null);
    }
  };

  const issueCode = async (account: ReviewAccount) => {
    if (!window.confirm(`إصدار رمز استعادة للحساب ${account.username}؟ تأكد أنك تحققت من ملكيته خارج التطبيق.`)) return;
    const data = await post('/api/admin/accounts/recovery-code', account, {}, `code:${account.username}`);
    if (data?.recoveryCode) setIssued({ username: account.username, code: data.recoveryCode, expiresAt: data.expiresAt });
  };

  const decide = async (account: ReviewAccount, decision: 'approve' | 'reject') => {
    const label = decision === 'approve' ? 'الموافقة على إضافة الرصيد المحجوز' : 'رفض الرصيد المحجوز';
    if (!window.confirm(`${label} للحساب ${account.username}؟ لا يمكن التراجع عن القرار.`)) return;
    const data = await post('/api/admin/accounts/balance-review', account, { decision }, `${decision}:${account.username}`);
    if (data) {
      setMessage(
        decision === 'approve'
          ? `تمت الموافقة: أضيف ${data.coinsAdded} عملة و${data.hintsAdded} تلميح.`
          : 'تم رفض الرصيد المحجوز، وبقي الرصيد كما هو.'
      );
    }
  };

  return (
    <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3" data-testid="imported-reviews-panel">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-black text-slate-200">
          <UserCheck className="w-4 h-4 text-amber-300" />
          <span>مراجعة الحسابات المستوردة ({accounts.length})</span>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="p-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 disabled:opacity-60"
          aria-label="تحديث"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      <p className="text-[11px] leading-6 text-slate-400">
        لا تُصدر رمز استعادة إلا بعد التحقق من الملكية بدليل مستقل (لا يكفي البريد الإلكتروني وحده). كل إجراء يُسجّل في سجل
        التدقيق.
      </p>

      {issued && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/40 text-xs text-emerald-100 space-y-2" data-testid="issued-code">
          <p className="font-bold">
            رمز الاستعادة للحساب {issued.username} (لمرة واحدة، ينتهي {new Date(issued.expiresAt).toLocaleString('ar-KW')}). أرسله لصاحب
            الحساب فقط عبر قناة الدعم، ولن يظهر مرة أخرى:
          </p>
          <div className="flex items-center gap-2">
            <code dir="ltr" className="flex-1 break-all rounded-lg bg-slate-950 px-2 py-1.5 text-[10px] text-emerald-200">
              {issued.code}
            </code>
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(issued.code).catch(() => undefined)}
              className="p-2 rounded-lg bg-slate-800 border border-slate-700"
              aria-label="نسخ الرمز"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
          <button type="button" onClick={() => setIssued(null)} className="text-[11px] underline text-emerald-300">
            إخفاء الرمز
          </button>
        </div>
      )}

      {message && <p className="text-xs font-bold text-amber-200">{message}</p>}

      {accounts.length === 0 && !loading && <p className="text-xs text-slate-500">لا توجد حسابات بانتظار المراجعة.</p>}

      {accounts.map(account => (
        <div key={account.userId} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2" data-testid={`review-${account.username}`}>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-black text-white">{account.username}</span>
            <span dir="ltr" className="font-mono text-[10px] text-slate-500">{account.userId}</span>
            {account.credentialReviewRequired && (
              <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[10px] font-bold">
                كلمة المرور غير موثوقة
              </span>
            )}
            {account.hasAppleLink && (
              <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/40 text-sky-200 text-[10px] font-bold">
                مربوط بـ Apple
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400">
            الرصيد الحالي: {account.coins} عملة / {account.hintsRemaining} تلميح
            {account.balanceReview &&
              ` — المبلّغ عنه عند الاستيراد: ${account.balanceReview.reportedCoins ?? '—'} عملة / ${account.balanceReview.reportedHints ?? '—'} تلميح`}
          </p>
          <textarea
            value={notes[account.username] || ''}
            onChange={e => setNotes(prev => ({ ...prev, [account.username]: e.target.value }))}
            placeholder="ملاحظة: دليل الملكية أو سبب القرار (مثال: رقم التذكرة + إيصال شراء)"
            rows={2}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white outline-none focus:border-amber-400"
          />
          <div className="flex flex-wrap gap-2">
            {account.credentialReviewRequired && (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => issueCode(account)}
                className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 text-xs font-black disabled:opacity-60"
              >
                إصدار رمز استعادة
              </button>
            )}
            {account.balanceReview && (
              <>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => decide(account, 'approve')}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-black disabled:opacity-60"
                >
                  موافقة على الرصيد المحجوز
                </button>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => decide(account, 'reject')}
                  className="px-3 py-1.5 rounded-lg bg-slate-700 text-slate-100 text-xs font-bold disabled:opacity-60"
                >
                  رفض
                </button>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};
