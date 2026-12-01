import React from 'react';
import { RotateCcw } from 'lucide-react';

export const RESTART_STAGES_LABEL = 'إعادة بدء المراحل';

/**
 * Confirmation for «إعادة بدء المراحل»: only stages and their stars go back to the beginning.
 * Everything else (account, level, XP, coins, hints, achievements, wins/losses, purchases) is kept,
 * which matches the server behaviour of POST /api/progress/reset.
 */
export const RestartStagesDialog: React.FC<{
  open: boolean;
  busy?: boolean;
  errorMessage?: string;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ open, busy = false, errorMessage, onConfirm, onCancel }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="restart-stages-title"
      dir="rtl"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-cyan-400/40 bg-slate-900 p-5 shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center gap-2 text-cyan-300">
          <RotateCcw className="h-5 w-5" />
          <h3 id="restart-stages-title" className="text-base font-black text-white">
            هل تريد إعادة بدء المراحل؟
          </h3>
        </div>
        <p className="text-sm leading-7 text-slate-300">
          ستعود المراحل والنجوم إلى البداية، بينما سيبقى حسابك ومستواك وخبرتك وعملاتك وتلميحاتك وإنجازاتك وانتصاراتك
          وخسائرك محفوظة كما هي.
        </p>
        <p className="mt-2 text-sm font-bold leading-7 text-emerald-300">لن تفقد أي مشتريات أو ممتلكات حصلت عليها.</p>
        {errorMessage && <p className="mt-3 text-xs font-bold text-rose-300">{errorMessage}</p>}
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="flex-1 rounded-xl bg-cyan-500 px-3 py-2.5 text-sm font-black text-slate-950 hover:bg-cyan-400 disabled:opacity-60"
          >
            {busy ? 'جارٍ التنفيذ…' : RESTART_STAGES_LABEL}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="flex-1 rounded-xl border border-slate-600 bg-slate-800 px-3 py-2.5 text-sm font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-60"
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
};
