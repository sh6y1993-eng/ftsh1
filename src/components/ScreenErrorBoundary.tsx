import React from 'react';

interface Props {
  /** يتغير مع كل شاشة جديدة فيُمسح الخطأ تلقائياً عند التنقل */
  resetKey: string;
  onGoHome: () => void;
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
}

/**
 * يمنع «الشاشة الكحلية الفاضية»: لو انهارت أي شاشة بسبب بيانات غريبة، يظهر للاعب رسالة وزر رجوع
 * بدل ما يتعطل التطبيق كله.
 */
export class ScreenErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    try {
      console.error('Screen crashed:', error);
    } catch {
      /* ignore */
    }
  }

  componentDidUpdate(prev: Props) {
    if (this.state.hasError && prev.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-4 p-6 text-center" dir="rtl" data-testid="screen-error">
        <div className="text-4xl">⚠️</div>
        <h2 className="text-lg font-black text-white">صار خطأ بسيط في هذي الصفحة</h2>
        <p className="text-sm text-slate-300 max-w-xs">
          ما راح يتأثر حسابك ولا تقدمك. ارجع للرئيسية وجرّب مرة ثانية، ولو تكرر لا تنسى تبلغنا.
        </p>
        <button
          type="button"
          onClick={() => {
            this.setState({ hasError: false });
            this.props.onGoHome();
          }}
          className="px-6 py-3 rounded-full bg-lime-400 text-slate-950 font-black cursor-pointer"
        >
          الرجوع للرئيسية
        </button>
      </div>
    );
  }
}
