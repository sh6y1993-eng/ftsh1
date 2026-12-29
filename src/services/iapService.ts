/**
 * Apple In-App Purchases on the device (StoreKit 2 through the NativeStoreKit Capacitor plugin).
 *
 * The device never credits coins or hints: it hands Apple's signed transaction to the game server
 * (/api/iap/verify) and finishes the transaction only after the server confirmed it. Anything left
 * unfinished (app closed, network lost, Ask to Buy) is reported again on the next launch or sign-in.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PlayerProfile } from '../types/game';
import { apiFetch } from './supabaseClient';

interface NativeTransaction {
  jws: string;
  transactionId: string;
  productId: string;
  locallyVerified?: boolean;
}
interface NativeStoreKitPlugin {
  getProducts(options: { productIds: string[] }): Promise<{
    products: { productId: string; displayName: string; description: string; displayPrice: string; currencyCode: string }[];
  }>;
  purchase(options: { productId: string; appAccountToken: string }): Promise<
    { status: 'success' } & NativeTransaction | { status: 'pending' | 'cancelled' | 'unknown' }
  >;
  finish(options: { transactionId: string }): Promise<{ finished: boolean }>;
  listUnfinished(): Promise<{ transactions: NativeTransaction[] }>;
  startListening(): Promise<{ listening: boolean }>;
  addListener(event: 'transactionUpdated', cb: (tx: NativeTransaction) => void): Promise<{ remove: () => void }>;
}

const NativeStoreKit = registerPlugin<NativeStoreKitPlugin>('NativeStoreKit');
export const PENDING_IAP_PRODUCT_KEY = 'fatteshha_pending_iap_product';

export interface IapStoreProduct {
  productId: string;
  titleAr: string;
  coins: number;
  bonusCoins: number;
  hints: number;
  gems?: number;
  displayPrice?: string;
}
export interface IapConfig {
  enabled: boolean;
  requiresAccount?: boolean;
  appAccountToken?: string;
  products: IapStoreProduct[];
}

export function isIapSupportedOnDevice(): boolean {
  return Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('NativeStoreKit');
}

export async function fetchIapConfig(username: string): Promise<IapConfig | null> {
  try {
    const res = await apiFetch(`/api/iap/config?username=${encodeURIComponent(username)}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data?.success ? (data as IapConfig) : null;
  } catch {
    return null;
  }
}

/** Server catalogue + localised App Store prices. Products App Store does not return are hidden. */
export async function loadIapProducts(config: IapConfig): Promise<IapStoreProduct[]> {
  if (!isIapSupportedOnDevice()) return [];
  const { products } = await NativeStoreKit.getProducts({ productIds: config.products.map(p => p.productId) });
  return config.products
    .map(p => ({ ...p, displayPrice: products.find(sp => sp.productId === p.productId)?.displayPrice }))
    .filter(p => Boolean(p.displayPrice));
}

type ReportResult =
  | { ok: true; user?: PlayerProfile; alreadyGranted: boolean }
  | { ok: false; code: string; retryable: boolean; message?: string };

async function reportTransaction(username: string, tx: NativeTransaction): Promise<ReportResult> {
  try {
    const res = await apiFetch('/api/iap/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, signedTransaction: tx.jws })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      // Confirmed by the server: only now is the transaction finished
      await NativeStoreKit.finish({ transactionId: tx.transactionId }).catch(() => undefined);
      return { ok: true, user: data.user, alreadyGranted: Boolean(data.alreadyGranted) };
    }
    const code = String(data?.code || res.status);
    // Not finished: an account mismatch is delivered when the owning account signs in; server/network
    // errors are retried on the next launch. Nothing is lost.
    return { ok: false, code, retryable: res.status >= 500 || code === 'IN_PROGRESS', message: data?.error };
  } catch {
    return { ok: false, code: 'NETWORK', retryable: true };
  }
}

export type PurchaseOutcome =
  | { status: 'granted'; user?: PlayerProfile }
  | { status: 'pending' | 'cancelled' }
  | { status: 'failed'; message: string };

export async function purchaseIapProduct(username: string, productId: string, appAccountToken: string): Promise<PurchaseOutcome> {
  try {
    const result = await NativeStoreKit.purchase({ productId, appAccountToken });
    if (result.status === 'cancelled') return { status: 'cancelled' };
    if (result.status !== 'success') return { status: 'pending' };
    const report = await reportTransaction(username, result as NativeTransaction);
    if (report.ok) return { status: 'granted', user: report.user };
    return {
      status: 'failed',
      message: report.retryable
        ? 'تم الدفع وسيُضاف رصيدك تلقائياً فور عودة الاتصال بالخادم.'
        : report.message || 'تعذر تأكيد عملية الشراء.'
    };
  } catch (err: any) {
    return { status: 'failed', message: err?.message || 'تعذر إتمام الشراء' };
  }
}

/** Reports every unfinished transaction for the signed-in player (call after launch and after sign-in). */
export async function processUnfinishedIapTransactions(username: string): Promise<PlayerProfile | null> {
  if (!isIapSupportedOnDevice() || !username || username.startsWith('guest_')) return null;
  let latest: PlayerProfile | null = null;
  try {
    const { transactions } = await NativeStoreKit.listUnfinished();
    for (const tx of transactions) {
      const r = await reportTransaction(username, tx);
      if (r.ok && r.user) latest = r.user;
    }
  } catch {
    // retried next time
  }
  return latest;
}

let listenerStarted = false;
/** Delivers purchases that complete later (Ask to Buy, interrupted purchases, other devices). */
export async function startIapTransactionListener(getUsername: () => string | null, onUser: (user: PlayerProfile) => void) {
  if (listenerStarted || !isIapSupportedOnDevice()) return;
  listenerStarted = true;
  await NativeStoreKit.addListener('transactionUpdated', async tx => {
    const username = getUsername();
    if (!username || username.startsWith('guest_')) return;
    const r = await reportTransaction(username, tx);
    if (r.ok && r.user) onUser(r.user);
  });
  await NativeStoreKit.startListening().catch(() => undefined);
}
