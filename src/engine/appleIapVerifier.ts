/**
 * Verification of App Store signed data (StoreKit 2 JWS transactions and Server Notifications V2) with
 * Apple's official library. Nothing from the app is trusted until its signature chains up to an Apple root
 * certificate and the bundle id / environment match.
 *
 * Root certificates:
 *  - APPLE_ROOT_CERTS_DIR: directory with Apple root certificates (.cer / .der), used as-is, OR
 *  - otherwise Apple Root CA - G3 is downloaded from apple.com at start-up and accepted ONLY if its SHA-256
 *    fingerprint matches the pinned value below. If neither works, purchases stay disabled (fail-closed).
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { SignedDataVerifier, Environment } from '@apple/app-store-server-library';

export const APPLE_ROOT_CA_G3_URL = 'https://www.apple.com/certificateauthority/AppleRootCA-G3.cer';
// SHA-256 fingerprint of "Apple Root CA - G3" published by Apple (https://www.apple.com/certificateauthority/)
export const APPLE_ROOT_CA_G3_SHA256 = '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179';

export interface DecodedIapTransaction {
  transactionId: string;
  originalTransactionId?: string;
  bundleId?: string;
  productId?: string;
  purchaseDate?: number;
  type?: string;
  appAccountToken?: string;
  environment?: string;
  revocationDate?: number;
  quantity?: number;
}
export interface DecodedIapNotification {
  notificationType?: string;
  subtype?: string;
  notificationUUID?: string;
  environment?: string;
  signedTransactionInfo?: string;
}

interface VerifierSet {
  production: SignedDataVerifier | null;
  sandbox: SignedDataVerifier;
  xcode: SignedDataVerifier | null;
}

let verifiers: VerifierSet | null = null;
let verifierError = 'not initialised';

function loadRootCertsFromDir(dir: string): Buffer[] {
  return fs
    .readdirSync(dir)
    .filter(f => /\.(cer|der|crt|pem)$/i.test(f))
    .map(f => fs.readFileSync(path.join(dir, f)));
}

async function downloadPinnedAppleRoot(cacheDir: string): Promise<Buffer[]> {
  const cacheFile = path.join(cacheDir, 'AppleRootCA-G3.cer');
  const pinned = (buf: Buffer) => crypto.createHash('sha256').update(buf).digest('hex') === APPLE_ROOT_CA_G3_SHA256;
  if (fs.existsSync(cacheFile)) {
    const cached = fs.readFileSync(cacheFile);
    if (pinned(cached)) return [cached];
  }
  const res = await fetch(APPLE_ROOT_CA_G3_URL);
  if (!res.ok) throw new Error(`download failed (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!pinned(buf)) throw new Error('downloaded Apple root certificate does not match the pinned fingerprint');
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cacheFile, buf);
  } catch {
    // cache is optional
  }
  return [buf];
}

/** Initialises the verifiers. Returns false (purchases stay disabled) if it cannot be done safely. */
export async function initAppleIapVerifier(options: {
  bundleId: string;
  appAppleId?: number;
  rootCertsDir?: string;
  cacheDir: string;
  allowXcode?: boolean;
  /** Online revocation (OCSP) checks for production certificates. Default on; only tests turn it off. */
  onlineChecks?: boolean;
}): Promise<boolean> {
  try {
    const roots = options.rootCertsDir ? loadRootCertsFromDir(options.rootCertsDir) : await downloadPinnedAppleRoot(options.cacheDir);
    if (roots.length === 0) throw new Error('no Apple root certificates available');
    verifiers = {
      // Production verification requires the numeric Apple ID of the app (App Store Connect > App Information)
      production: options.appAppleId
        ? new SignedDataVerifier(roots, options.onlineChecks !== false, Environment.PRODUCTION, options.bundleId, options.appAppleId)
        : null,
      // Sandbox is required: App Review and TestFlight purchases are sandbox purchases against the live server
      sandbox: new SignedDataVerifier(roots, false, Environment.SANDBOX, options.bundleId),
      xcode: options.allowXcode ? new SignedDataVerifier(roots, false, Environment.XCODE, options.bundleId) : null
    };
    verifierError = options.appAppleId ? '' : 'APPLE_APP_APPLE_ID is not set: production purchases cannot be verified';
    return true;
  } catch (err) {
    verifiers = null;
    verifierError = (err as Error).message;
    return false;
  }
}

export function appleIapVerifierStatus(): { ready: boolean; productionReady: boolean; error: string } {
  return { ready: Boolean(verifiers), productionReady: Boolean(verifiers?.production), error: verifierError };
}

function candidateVerifiers(): SignedDataVerifier[] {
  if (!verifiers) return [];
  return [verifiers.production, verifiers.sandbox, verifiers.xcode].filter(Boolean) as SignedDataVerifier[];
}

/** Verifies a StoreKit 2 signed transaction (JWS). Throws if no verifier accepts it. */
export async function verifySignedTransaction(jws: string): Promise<DecodedIapTransaction> {
  let lastError: unknown = new Error('purchase verification is not available');
  for (const v of candidateVerifiers()) {
    try {
      const decoded: any = await v.verifyAndDecodeTransaction(jws);
      return { ...decoded, transactionId: String(decoded.transactionId) };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/** Verifies an App Store Server Notification V2 and its embedded signed transaction. */
export async function verifySignedNotification(signedPayload: string): Promise<{ notification: DecodedIapNotification; transaction: DecodedIapTransaction | null }> {
  let lastError: unknown = new Error('notification verification is not available');
  for (const v of candidateVerifiers()) {
    try {
      const n: any = await v.verifyAndDecodeNotification(signedPayload);
      const notification: DecodedIapNotification = {
        notificationType: n.notificationType,
        subtype: n.subtype,
        notificationUUID: n.notificationUUID,
        environment: n.data?.environment,
        signedTransactionInfo: n.data?.signedTransactionInfo
      };
      let transaction: DecodedIapTransaction | null = null;
      if (notification.signedTransactionInfo) {
        const t: any = await v.verifyAndDecodeTransaction(notification.signedTransactionInfo);
        transaction = { ...t, transactionId: String(t.transactionId) };
      }
      return { notification, transaction };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}
