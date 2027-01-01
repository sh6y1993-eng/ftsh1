import React, { useState, useCallback, useEffect } from 'react';
import { PlayerReport, ReportStatus } from '../types/game';
import { apiFetch } from '../services/supabaseClient';
import { ImportedAccountReviewsPanel } from '../components/ImportedAccountReviewsPanel';
import { EmptyGuestsPanel } from '../components/EmptyGuestsPanel';
import {
  ShieldCheck,
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  Clock,
  XCircle,
  Search,
  Lock,
  LogOut,
  FileText
} from 'lucide-react';

interface AdminModerationScreenProps {
  onBack: () => void;
}

interface AdminAuditEntry {
  id: string;
  reportId?: string;
  targetUsername?: string;
  action: string;
  note?: string;
  at?: string;
  createdAt?: number;
}

const ADMIN_TOKEN_STORAGE_KEY = 'fatteshha_admin_moderation_token';

const STATUS_LABELS: Record<ReportStatus, string> = {
  PENDING: 'قيد الانتظار',
  REVIEWING: 'قيد المراجعة',
  RESOLVED: 'تمت المعالجة',
  DISMISSED: 'مرفوض / لا مخالفة'
};

export const AdminModerationScreen: React.FC<AdminModerationScreenProps> = ({ onBack }) => {
  const [adminToken, setAdminToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [secretInput, setSecretInput] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [reports, setReports] = useState<PlayerReport[]>([]);
  const [auditLog, setAuditLog] = useState<AdminAuditEntry[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [filterStatus, setFilterStatus] = useState<ReportStatus | 'ALL'>('ALL');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState('');
  const [grant, setGrant] = useState({ username: '', userId: '', categoryId: 'kuwait_heritage', fromLevel: '1', toLevel: '10', stars: '3', note: '' });
  const [ann, setAnn] = useState({ emoji: '🎮', title: '', body: '', startInDays: '0', durationDays: '7' });
  const [annList, setAnnList] = useState<any[]>([]);
  const loadAnn = useCallback(async () => {
    if (!adminToken) return;
    try {
      const res = await apiFetch('/api/admin/announcements', { headers: { 'x-admin-token': adminToken } });
      const data = await res.json().catch(() => null);
      if (data?.success) setAnnList(data.announcements || []);
    } catch {
      // ignore
    }
  }, [adminToken]);
  useEffect(() => { void loadAnn(); }, [loadAnn]);
  const handleAddAnn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    try {
      const res = await apiFetch('/api/admin/announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
        body: JSON.stringify({ ...ann, startInDays: Number(ann.startInDays), durationDays: Number(ann.durationDays) })
      });
      const data = await res.json().catch(() => null);
      setActionMsg(data?.success ? 'تم نشر الإعلان' : (data?.error || 'تعذر نشر الإعلان'));
      if (data?.success) { setAnn(a => ({ ...a, title: '', body: '' })); void loadAnn(); }
    } catch {
      setActionMsg('حدث خطأ أثناء الاتصال بالخادم');
    }
  };
  const handleDeleteAnn = async (id: string) => {
    if (!adminToken) return;
    await apiFetch(`/api/admin/announcements/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'x-admin-token': adminToken } }).catch(() => null);
    void loadAnn();
  };
  const handleLookup = async () => {
    if (!adminToken || !grant.username.trim()) return;
    setActionMsg('');
    try {
      const res = await apiFetch(`/api/admin/accounts/lookup?username=${encodeURIComponent(grant.username.trim())}`, {
        headers: { 'x-admin-token': adminToken }
      });
      const data = await res.json().catch(() => null);
      if (data?.success) {
        setGrant(g => ({ ...g, userId: data.userId }));
        setActionMsg(`وُجد الحساب: ${data.displayName || data.username} — مستوى ${data.level}، مراحل مكتملة ${data.completedLevelsCount}. تم تعبئة المعرّف.`);
      } else {
        setActionMsg(data?.error || 'الحساب غير موجود');
      }
    } catch {
      setActionMsg('حدث خطأ أثناء الاتصال بالخادم');
    }
  };
  const [resetForm, setResetForm] = useState({ username: '', password: '' });
  const [voiceForm, setVoiceForm] = useState({ username: '', a: '', b: '' });
  const callVoiceAdmin = async (path: string, body: Record<string, unknown>, okText: string) => {
    if (!adminToken) return;
    setActionMsg('');
    try {
      const res = await apiFetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => null);
      setActionMsg(data?.success ? okText : (data?.error || 'تعذر التنفيذ'));
    } catch {
      setActionMsg('حدث خطأ أثناء الاتصال بالخادم');
    }
  };
  const handleGrantLevels = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setActionMsg('');
    try {
      const res = await apiFetch('/api/admin/accounts/grant-levels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
        body: JSON.stringify({
          username: grant.username.trim(),
          userId: grant.userId.trim(),
          categoryId: grant.categoryId.trim(),
          fromLevel: Number(grant.fromLevel),
          toLevel: Number(grant.toLevel),
          stars: Number(grant.stars),
          note: grant.note
        })
      });
      const data = await res.json().catch(() => null);
      setActionMsg(data?.success ? `تمت إضافة ${data.added} مرحلة (الإجمالي ${data.completedLevelsCount})` : (data?.error || 'تعذرت إضافة المراحل'));
    } catch {
      setActionMsg('حدث خطأ أثناء الاتصال بالخادم');
    }
  };

  const fetchReports = useCallback(async (tokenToUse: string) => {
    if (!tokenToUse) return;
    setLoadingReports(true);
    try {
      const res = await apiFetch('/api/admin/reports', {
        headers: { 'x-admin-token': tokenToUse }
      });
      if (res.status === 401 || res.status === 403) {
        try {
          sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
        } catch {
          // ignore
        }
        setAdminToken('');
        setLoginError('انتهت جلسة الإشراف أو أن الرمز غير صالح');
        return;
      }
      const data = await res.json().catch(() => null);
      if (data?.success) {
        setReports(Array.isArray(data.reports) ? data.reports : []);
        setAuditLog(Array.isArray(data.auditLog) ? data.auditLog : []);
      }
    } catch {
      setActionMsg('تعذر تحميل قائمة البلاغات من الخادم');
    } finally {
      setLoadingReports(false);
    }
  }, []);

  useEffect(() => {
    if (adminToken) {
      fetchReports(adminToken);
    }
  }, [adminToken, fetchReports]);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretInput.trim()) return;
    setLoginLoading(true);
    setLoginError('');
    try {
      const res = await apiFetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: secretInput.trim() })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data?.adminToken) {
        setLoginError(data?.error || 'مفتاح الإدارة غير صحيح');
        return;
      }
      try {
        sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, data.adminToken);
      } catch {
        // ignore
      }
      setSecretInput('');
      setAdminToken(data.adminToken);
    } catch {
      setLoginError('تعذر الاتصال بخادم الإشراف');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleUpdateStatus = async (reportId: string, nextStatus: ReportStatus) => {
    if (!adminToken) return;
    setUpdatingId(reportId);
    setActionMsg('');
    try {
      const res = await apiFetch(`/api/admin/reports/${encodeURIComponent(reportId)}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-token': adminToken
        },
        body: JSON.stringify({
          status: nextStatus,
          actionNote: (noteDrafts[reportId] ?? '').trim()
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setActionMsg(data?.error || 'تعذر تحديث حالة البلاغ');
        return;
      }
      setActionMsg(`تم تحديث البلاغ ${reportId} إلى «${STATUS_LABELS[nextStatus]}»`);
      await fetchReports(adminToken);
    } catch {
      setActionMsg('حدث خطأ أثناء الاتصال بالخادم');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleAdminLogout = () => {
    try {
      sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
    } catch {
      // ignore
    }
    setAdminToken('');
    setReports([]);
    setAuditLog([]);
  };

  const filteredReports =
    filterStatus === 'ALL' ? reports : reports.filter(r => r.status === filterStatus);

  return (
    <div dir="rtl" className="safe-screen min-h-dvh w-full max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="text-xs text-slate-300 hover:text-white flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة للعبة</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 text-xs font-black flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" />
            <span>لوحة مراجعة بلاغات المحتوى (UGC Moderation)</span>
          </span>
          {adminToken && (
            <button
              type="button"
              onClick={handleAdminLogout}
              className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>خروج المشرف</span>
            </button>
          )}
        </div>
      </div>

      {!adminToken ? (
        <div className="max-w-md mx-auto mt-10 p-6 rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl space-y-4">
          <div className="flex items-center gap-2.5 text-white">
            <Lock className="w-6 h-6 text-cyan-400" />
            <h2 className="text-lg font-black">تسجيل دخول المشرفين</h2>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            هذه البوابة مخصصة لفريق إشراف «فتّشها» لمراجعة بلاغات اللاعبين خلال 24 ساعة وفق متطلبات الأمان. يتطلب الدخول مفتاح الإدارة المعتمد على الخادم.
          </p>

          <form onSubmit={handleAdminLogin} className="space-y-3">
            <input
              type="password"
              dir="ltr"
              value={secretInput}
              onChange={e => setSecretInput(e.target.value)}
              placeholder="FATTESHHA_ADMIN_SECRET"
              required
              className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 focus:border-cyan-400 text-white text-sm font-mono focus:outline-none"
            />
            {loginError && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-bold">
                {loginError}
              </div>
            )}
            <button
              type="submit"
              disabled={loginLoading}
              className="w-full py-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-sm cursor-pointer disabled:opacity-60"
            >
              {loginLoading ? 'جارٍ التحقق...' : 'فتح لوحة المراجعة'}
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Toolbar */}
          <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(['ALL', 'PENDING', 'REVIEWING', 'RESOLVED', 'DISMISSED'] as const).map(st => {
                const count =
                  st === 'ALL' ? reports.length : reports.filter(r => r.status === st).length;
                const active = filterStatus === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setFilterStatus(st)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black border cursor-pointer transition-all ${
                      active
                        ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-cyan-500/40'
                    }`}
                  >
                    {st === 'ALL' ? 'الكل' : STATUS_LABELS[st]} ({count})
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => fetchReports(adminToken)}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingReports ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
          </div>

          {actionMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/50 text-emerald-200 text-xs font-bold">
              {actionMsg}
            </div>
          )}

          <form onSubmit={handleGrantLevels} data-testid="grant-levels-form" className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
            <div className="text-sm font-black text-white">إضافة مراحل مكتملة للاعب</div>
            {([
              ['username', 'اسم المستخدم (username)'],
              ['userId', 'معرّف الحساب (id)'],
              ['categoryId', 'القسم (مثل animals_nature)'],
              ['fromLevel', 'من مرحلة'],
              ['toLevel', 'إلى مرحلة'],
              ['stars', 'النجوم (1-3)'],
              ['note', 'سبب الإضافة (10 أحرف على الأقل)']
            ] as const).map(([k, ph]) => (
              <input
                key={k}
                dir="ltr"
                value={(grant as any)[k]}
                onChange={ev => setGrant(g => ({ ...g, [k]: ev.target.value }))}
                placeholder={ph}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm"
              />
            ))}
            <button type="button" onClick={handleLookup} data-testid="lookup-account" className="w-full py-2.5 rounded-xl bg-slate-700 text-white font-black text-sm cursor-pointer">بحث عن الحساب وتعبئة المعرّف</button>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-cyan-500 text-slate-950 font-black text-sm cursor-pointer">إضافة المراحل</button>
          </form>

          <div data-testid="admin-reset-password" className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
            <div className="text-sm font-black text-white">إعادة تعيين كلمة مرور حساب</div>
            <input dir="ltr" value={resetForm.username} onChange={e => setResetForm(f => ({ ...f, username: e.target.value }))} placeholder="اسم المستخدم" autoCapitalize="none" autoCorrect="off" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm" />
            <input dir="ltr" value={resetForm.password} onChange={e => setResetForm(f => ({ ...f, password: e.target.value }))} placeholder="كلمة السر الجديدة (6 أحرف أو أكثر)" autoCapitalize="none" autoCorrect="off" autoComplete="off" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm" />
            <button
              type="button"
              onClick={async () => {
                await callVoiceAdmin('/api/admin/accounts/reset-password', { username: resetForm.username.trim(), newPassword: resetForm.password }, 'تم تغيير كلمة السر، ادخل بها الحين');
                setResetForm(f => ({ ...f, password: '' }));
              }}
              className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 font-black text-sm cursor-pointer"
            >
              تغيير كلمة السر
            </button>
          </div>

          <div data-testid="voice-admin" className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
            <div className="text-sm font-black text-white">الشات الصوتي (سري)</div>
            <input dir="ltr" value={voiceForm.username} onChange={e => setVoiceForm(f => ({ ...f, username: e.target.value }))} placeholder="اسم المستخدم لتفعيل الميزة" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => callVoiceAdmin('/api/admin/voice/grant', { username: voiceForm.username.trim(), enabled: true }, 'تم تفعيل الشات الصوتي للحساب')} className="py-2.5 rounded-xl bg-lime-400 text-slate-950 font-black text-sm cursor-pointer">تفعيل</button>
              <button type="button" onClick={() => callVoiceAdmin('/api/admin/voice/grant', { username: voiceForm.username.trim(), enabled: false }, 'تم إيقاف الشات الصوتي للحساب')} className="py-2.5 rounded-xl bg-rose-500 text-white font-black text-sm cursor-pointer">إيقاف</button>
            </div>
            <div className="text-xs font-bold text-slate-400 pt-1">ربط شخصين ببعض (يقدرون يتكلمون صوت مع بعض فقط)</div>
            <input dir="ltr" value={voiceForm.a} onChange={e => setVoiceForm(f => ({ ...f, a: e.target.value }))} placeholder="الحساب الأول" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm" />
            <input dir="ltr" value={voiceForm.b} onChange={e => setVoiceForm(f => ({ ...f, b: e.target.value }))} placeholder="الحساب الثاني" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => callVoiceAdmin('/api/admin/voice/link', { a: voiceForm.a.trim(), b: voiceForm.b.trim(), link: true }, 'تم ربط الحسابين')} className="py-2.5 rounded-xl bg-cyan-500 text-slate-950 font-black text-sm cursor-pointer">ربط</button>
              <button type="button" onClick={() => callVoiceAdmin('/api/admin/voice/link', { a: voiceForm.a.trim(), b: voiceForm.b.trim(), link: false }, 'تم فك الربط')} className="py-2.5 rounded-xl bg-slate-700 text-white font-black text-sm cursor-pointer">فك الربط</button>
            </div>
          </div>

          <form onSubmit={handleAddAnn} data-testid="announcement-form" className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
            <div className="text-sm font-black text-white">إعلان نمط لعب في الصفحة الرئيسية</div>
            <input value={ann.emoji} onChange={e => setAnn(a => ({ ...a, emoji: e.target.value }))} placeholder="إيموجي" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm" />
            <input value={ann.title} onChange={e => setAnn(a => ({ ...a, title: e.target.value }))} placeholder="العنوان (مثال: نمط الأرواح الثلاث قادم!)" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm" />
            <input value={ann.body} onChange={e => setAnn(a => ({ ...a, body: e.target.value }))} placeholder="النص القصير" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm" />
            <input dir="ltr" value={ann.startInDays} onChange={e => setAnn(a => ({ ...a, startInDays: e.target.value }))} placeholder="يبدأ بعد كم يوم (0 = الآن)" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm" />
            <input dir="ltr" value={ann.durationDays} onChange={e => setAnn(a => ({ ...a, durationDays: e.target.value }))} placeholder="مدة العرض بالأيام" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm" />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 font-black text-sm cursor-pointer">نشر الإعلان</button>
            {annList.map(a => (
              <div key={a.id} className="flex items-center justify-between gap-2 text-xs text-slate-300 border-t border-slate-800 pt-2">
                <span className="truncate">{a.emoji} {a.title} — حتى {new Date(a.endsAt).toLocaleDateString('ar-KW')}</span>
                <button type="button" onClick={() => handleDeleteAnn(a.id)} className="px-2 py-1 rounded-lg bg-rose-500/20 text-rose-200 cursor-pointer">حذف</button>
              </div>
            ))}
          </form>

          {/* Reports List */}
          <div className="space-y-3">
            {filteredReports.length === 0 ? (
              <div className="p-8 rounded-2xl bg-slate-900/70 border border-dashed border-slate-800 text-center text-xs text-slate-400">
                لا توجد بلاغات ضمن هذا التصنيف حالياً
              </div>
            ) : (
              filteredReports.map(rep => (
                <div
                  key={rep.id}
                  className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-black">
                          {rep.reason}
                        </span>
                        <span className="text-sm font-black text-white">
                          المُبلَّغ عنه: {rep.targetDisplayName} (@{rep.targetUsername})
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-bold">
                        المُبلِّغ: @{rep.reporterUsername} • السياق: {rep.context || 'ONLINE_GAME'}
                        {rep.roomCode ? ` • غرفة #${rep.roomCode}` : ''} •{' '}
                        {new Date(rep.createdAt).toLocaleString('ar-KW')}
                      </div>
                      {rep.details && (
                        <p className="text-xs text-slate-200 bg-slate-950 p-2.5 rounded-xl border border-slate-800 mt-1">
                          {rep.details}
                        </p>
                      )}
                    </div>

                    <span
                      className={`px-3 py-1 rounded-full text-xs font-black border shrink-0 ${
                        rep.status === 'PENDING'
                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                          : rep.status === 'REVIEWING'
                          ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                          : rep.status === 'RESOLVED'
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      {STATUS_LABELS[rep.status]}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-slate-800">
                    <input
                      type="text"
                      value={noteDrafts[rep.id] ?? rep.actionNote ?? ''}
                      onChange={e =>
                        setNoteDrafts(prev => ({ ...prev, [rep.id]: e.target.value }))
                      }
                      placeholder="ملاحظة الإشراف / الإجراء المتخذ..."
                      className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-cyan-400"
                    />
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        disabled={updatingId === rep.id}
                        onClick={() => handleUpdateStatus(rep.id, 'REVIEWING')}
                        className="px-3 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 text-sky-200 text-xs font-black flex items-center gap-1 cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5" />
                        <span>قيد المراجعة</span>
                      </button>
                      <button
                        type="button"
                        disabled={updatingId === rep.id}
                        onClick={() => handleUpdateStatus(rep.id, 'RESOLVED')}
                        className="px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-200 text-xs font-black flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>اعتماد المعالجة</span>
                      </button>
                      <button
                        type="button"
                        disabled={updatingId === rep.id}
                        onClick={() => handleUpdateStatus(rep.id, 'DISMISSED')}
                        className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-black flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>إغلاق</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <ImportedAccountReviewsPanel adminToken={adminToken} onAction={() => fetchReports(adminToken)} />
          <EmptyGuestsPanel adminToken={adminToken} />

          {/* Audit Log */}
          {auditLog.length > 0 && (
            <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
              <div className="flex items-center gap-2 text-xs font-black text-slate-300">
                <FileText className="w-4 h-4 text-cyan-400" />
                <span>سجل تدقيق إجراءات المشرفين ({auditLog.length})</span>
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {auditLog.map(entry => (
                  <div
                    key={entry.id}
                    className="text-[11px] text-slate-400 flex items-center justify-between gap-2 bg-slate-950 px-3 py-2 rounded-xl border border-slate-800/80"
                  >
                    <span className="font-mono text-slate-300">
                      [{entry.action}] {entry.reportId || entry.targetUsername}
                      {entry.note ? ` — ${entry.note}` : ''}
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      <Clock className="w-3 h-3" />
                      {new Date(entry.at || entry.createdAt || Date.now()).toLocaleString('ar-KW')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
