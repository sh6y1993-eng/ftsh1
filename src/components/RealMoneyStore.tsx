import React, { useEffect, useRef, useState } from 'react';
import { ShoppingBag, Loader2, LogIn } from 'lucide-react';
import type { PlayerProfile, ScreenState } from '../types/game';
import { saveUserToLocalMap } from '../services/supabaseClient';
import {
  fetchIapConfig,
  loadIapProducts,
  purchaseIapProduct,
  isIapSupportedOnDevice,
  PENDING_IAP_PRODUCT_KEY,
  type IapConfig,
  type IapStoreProduct
} from '../services/iapService';

/**
 * Real-money store (Apple In-App Purchases). Prices come from the App Store in the player's currency;
 * coins/hints are credited by the server after verifying Apple's signed transaction.
 * Guests can browse; buying requires an account, and the chosen product is resumed after sign-in.
 */
export const RealMoneyStore: React.FC<{
  user: PlayerProfile | null;
  onUpdateUser?: (user: PlayerProfile) => void;
  onNavigate?: (screen: ScreenState) => void;
  onClose: () => void;
}> = ({ user, onUpdateUser, onNavigate, onClose }) => {
  const [config, setConfig] = useState<IapConfig | null>(null);
  const [products, setProducts] = useState<IapStoreProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyProduct, setBusyProduct] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const resumed = useRef(false);
  const isGuest = !user || user.username.startsWith('guest_');

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!user) return setLoading(false);
      const cfg = await fetchIapConfig(user.username);
      if (!alive) return;
      setConfig(cfg);
      if (cfg?.enabled && isIapSupportedOnDevice()) {
        try {
          const list = await loadIapProducts(cfg);
          if (alive) setProducts(list);
        } catch {
          if (alive) setMessage({ text: 'تعذر تحميل أسعار المتجر من App Store حالياً.', ok: false });
        }
      }
      if (alive) setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [user?.username]);

  const buy = async (productId: string) => {
    if (!user || busyProduct) return;
    if (isGuest) {
      // Keep the chosen product and send the player to sign in / create an account first
      try {
        sessionStorage.setItem(PENDING_IAP_PRODUCT_KEY, productId);
      } catch {
        // ignore
      }
      setMessage({ text: 'سجّل الدخول أو أنشئ حساباً لإتمام الشراء، وسنعيدك لنفس المنتج.', ok: false });
      return;
    }
    if (!config?.appAccountToken) return;
    setBusyProduct(productId);
    setMessage(null);
    const outcome = await purchaseIapProduct(user.username, productId, config.appAccountToken);
    setBusyProduct(null);
    if (outcome.status === 'granted') {
      if (outcome.user) onUpdateUser?.(saveUserToLocalMap(outcome.user));
      setMessage({ text: 'تمت عملية الشراء وأضيف الرصيد إلى حسابك. شكراً لك!', ok: true });
    } else if (outcome.status === 'pending') {
      setMessage({ text: 'عملية الشراء بانتظار الموافقة، وسيُضاف الرصيد تلقائياً عند اكتمالها.', ok: true });
    } else if (outcome.status === 'failed') {
      setMessage({ text: outcome.message, ok: false });
    }
  };

  // Resume the product chosen before sign-in
  useEffect(() => {
    if (resumed.current || isGuest || !config?.enabled || products.length === 0) return;
    let pending: string | null = null;
    try {
      pending = sessionStorage.getItem(PENDING_IAP_PRODUCT_KEY);
      sessionStorage.removeItem(PENDING_IAP_PRODUCT_KEY);
    } catch {
      // ignore
    }
    resumed.current = true;
    if (pending && products.some(p => p.productId === pending)) void buy(pending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGuest, config?.enabled, products.length]);

  if (!user || loading || !config?.enabled) return null;

  if (!isIapSupportedOnDevice()) {
    return (
      <div className="p-3 rounded-2xl bg-[#061c2c] border border-cyan-400/30 text-xs text-slate-300">
        شراء العملات والتلميحات متاح من تطبيق «فتّشها» على iPhone.
      </div>
    );
  }

  return (
    <div className="p-3.5 rounded-2xl bg-[#061c2c] border border-amber-400/40 space-y-2.5" dir="rtl">
      <div className="flex items-center gap-2 text-amber-300 font-black text-sm">
        <ShoppingBag className="w-4 h-4" />
        <span>متجر العملات والجواهر والتلميحات</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {products.map(p => (
          <button
            key={p.productId}
            type="button"
            disabled={Boolean(busyProduct)}
            onClick={() => buy(p.productId)}
            className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#0b2a44] border border-cyan-400/40 hover:border-amber-400 text-white disabled:opacity-60"
          >
            <span className="text-right">
              <span className="block text-sm font-black">{p.titleAr}</span>
              {p.bonusCoins > 0 && <span className="block text-[11px] text-emerald-300">تشمل {p.bonusCoins} عملة إضافية</span>}
              {(p.gems || 0) > 0 && <span className="block text-[11px] text-pink-300">💎 تفتح الوقت الإضافي والمساعدات</span>}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-amber-400 text-slate-950 text-xs font-black shrink-0">
              {busyProduct === p.productId ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : p.displayPrice}
            </span>
          </button>
        ))}
      </div>
      {isGuest && (
        <button
          type="button"
          onClick={() => {
            onClose();
            onNavigate?.('AUTH');
          }}
          className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-black"
        >
          <LogIn className="w-3.5 h-3.5" />
          <span>تسجيل الدخول أو إنشاء حساب للشراء</span>
        </button>
      )}
      {message && <p className={`text-xs font-bold ${message.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{message.text}</p>}
      <p className="text-[10px] text-slate-400 leading-5">
        الدفع يتم عبر Apple بحساب App Store الخاص بك. العملات والتلميحات تُضاف إلى حسابك في اللعبة ولا تنتهي صلاحيتها.
      </p>
    </div>
  );
};
