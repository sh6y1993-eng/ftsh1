/**
 * Apple In-App Purchases (server side) with Apple's official verification library.
 *
 * A throw-away PKI with Apple's certificate OIDs is generated with openssl (root -> WWDR-like intermediate
 * -> App Store signing leaf); the server trusts ONLY that test root (APPLE_ROOT_CERTS_DIR). Signed
 * transactions / notifications are built exactly like the App Store does (ES256 JWS with x5c chain).
 * Fake data only. Requires the `openssl` CLI. Usage: node tests/verify-iap.mjs
 */
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CompactSign, importPKCS8 } from 'jose';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;
let failed = 0;
const failures = [];
const check = (name, ok, detail = '') => {
  if (ok) passed++;
  else {
    failed++;
    failures.push(name);
  }
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'} ${name}${detail ? ` -> ${detail}` : ''}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-iap-'));

// ------------------------------------------------------------------ test PKI (trusted) + a rogue PKI (untrusted)
function makePki(dir, label) {
  fs.mkdirSync(dir, { recursive: true });
  const o = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
  o('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', 'root.key');
  o('req', '-x509', '-new', '-key', 'root.key', '-subj', `/CN=${label} Root`, '-days', '3650', '-addext', 'basicConstraints=critical,CA:true', '-addext', 'keyUsage=critical,keyCertSign,cRLSign', '-out', 'root.pem');
  o('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', 'int.key');
  o('req', '-new', '-key', 'int.key', '-subj', `/CN=${label} WWDR`, '-out', 'int.csr');
  fs.writeFileSync(path.join(dir, 'int.ext'), 'basicConstraints=critical,CA:true\nkeyUsage=critical,keyCertSign,cRLSign\n1.2.840.113635.100.6.2.1=ASN1:NULL\n');
  o('x509', '-req', '-in', 'int.csr', '-CA', 'root.pem', '-CAkey', 'root.key', '-CAcreateserial', '-days', '3650', '-extfile', 'int.ext', '-out', 'int.pem');
  o('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', 'leaf.key');
  o('req', '-new', '-key', 'leaf.key', '-subj', `/CN=${label} Signing`, '-out', 'leaf.csr');
  fs.writeFileSync(path.join(dir, 'leaf.ext'), 'basicConstraints=critical,CA:false\n1.2.840.113635.100.6.11.1=ASN1:NULL\n');
  o('x509', '-req', '-in', 'leaf.csr', '-CA', 'int.pem', '-CAkey', 'int.key', '-CAcreateserial', '-days', '3650', '-extfile', 'leaf.ext', '-out', 'leaf.pem');
  o('pkcs8', '-topk8', '-nocrypt', '-in', 'leaf.key', '-out', 'leaf.p8');
  const der = f => new crypto.X509Certificate(fs.readFileSync(path.join(dir, f))).raw.toString('base64');
  return { x5c: [der('leaf.pem'), der('int.pem'), der('root.pem')], keyPem: fs.readFileSync(path.join(dir, 'leaf.p8'), 'utf-8'), rootDer: new crypto.X509Certificate(fs.readFileSync(path.join(dir, 'root.pem'))).raw };
}
const trusted = makePki(path.join(tmp, 'pki'), 'Test Apple');
const rogue = makePki(path.join(tmp, 'rogue'), 'Rogue');
const certsDir = path.join(tmp, 'certs');
fs.mkdirSync(certsDir);
fs.writeFileSync(path.join(certsDir, 'TestAppleRoot.cer'), trusted.rootDer);

async function sign(payload, pki = trusted) {
  const key = await importPKCS8(pki.keyPem, 'ES256');
  return new CompactSign(new TextEncoder().encode(JSON.stringify(payload))).setProtectedHeader({ alg: 'ES256', x5c: pki.x5c }).sign(key);
}
const BUNDLE = 'com.fatteshha.kuwaitgame';
let txCounter = 1000;
function txPayload(over = {}) {
  const id = String(++txCounter);
  return {
    transactionId: id,
    originalTransactionId: id,
    bundleId: BUNDLE,
    productId: 'com.fatteshha.coins500',
    purchaseDate: Date.now(),
    originalPurchaseDate: Date.now(),
    quantity: 1,
    type: 'Consumable',
    inAppOwnershipType: 'PURCHASED',
    signedDate: Date.now(),
    environment: 'Sandbox',
    transactionReason: 'PURCHASE',
    storefront: 'KWT',
    storefrontId: '143493',
    price: 1490,
    currency: 'KWD',
    ...over
  };
}
async function notificationPayload(type, signedTransactionInfo, over = {}) {
  return sign({
    notificationType: type,
    notificationUUID: crypto.randomUUID(),
    version: '2.0',
    signedDate: Date.now(),
    data: { bundleId: BUNDLE, environment: 'Sandbox', signedTransactionInfo },
    ...over
  });
}

// ------------------------------------------------------------------ server
const dataDir = path.join(tmp, 'data');
const port = 3700 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
let child = null;
let logs = '';
async function startServer(extraEnv = {}) {
  const env = { ...process.env };
  for (const k of ['NODE_ENV', 'RENDER', 'RENDER_SERVICE_ID', 'RENDER_EXTERNAL_URL', 'PORT', 'SUPABASE_SERVICE_ROLE_KEY', 'FATTESHHA_IAP_ENABLED', 'APPLE_APP_APPLE_ID', 'APPLE_IAP_ALLOW_XCODE']) delete env[k];
  Object.assign(env, {
    NODE_ENV: 'development',
    PORT: String(port),
    FATTESHHA_DATA_DIR: dataDir,
    FATTESHHA_ALLOW_INITIAL_DATABASE_BOOT: '1',
    FATTESHHA_AUTH_SECRET: 'iap_test_secret_1234567890',
    FATTESHHA_ADMIN_SECRET: 'iap_admin_secret_123',
    FATTESHHA_DISABLE_SUPABASE_HYDRATION: '1',
    FATTESHHA_IAP_ENABLED: '1',
    APPLE_ROOT_CERTS_DIR: certsDir,
    ...extraEnv
  });
  logs = '';
  child = spawn('node', ['--import', 'tsx', 'server.ts'], { cwd: ROOT_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', d => (logs += d));
  child.stderr.on('data', d => (logs += d));
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/health`)).ok) break;
    } catch {
      // not up yet
    }
    await sleep(250);
  }
  // the verifier also starts with the store switched off when purchases already exist (refunds keep working)
  const historyExists = fs.existsSync(path.join(dataDir, 'database.json')) && Object.keys(JSON.parse(fs.readFileSync(path.join(dataDir, 'database.json'), 'utf-8')).iapTransactions || {}).length > 0;
  for (let i = 0; i < 40 && !/\[IAP\]/.test(logs) && (env.FATTESHHA_IAP_ENABLED === '1' || historyExists); i++) await sleep(250);
}
async function stopServer() {
  if (!child) return;
  const exited = new Promise(r => child.once('exit', r));
  child.kill('SIGTERM');
  await Promise.race([exited, sleep(6000)]);
  child = null;
}
async function call(route, method = 'GET', body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['x-auth-token'] = token;
  }
  const res = await fetch(`${base}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const me = async (u, t) => (await call(`/api/auth/me?username=${u}`, 'GET', null, t)).data.user;
const readDb = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'database.json'), 'utf-8'));

try {
  await startServer();
  check('Server: purchase verification initialised with the trusted root', /\[IAP\] purchase verification ready/.test(logs), (logs.match(/\[IAP\][^\n]*/) || [''])[0]);

  const a = await call('/api/auth/register', 'POST', { username: 'buyer_a', displayName: 'مشتري', password: 'BuyerPass#2026' });
  const b = await call('/api/auth/register', 'POST', { username: 'buyer_b', displayName: 'آخر', password: 'BuyerPass#2026' });
  const ta = a.data.authToken;
  const tb = b.data.authToken;
  const guest = await call('/api/auth/guest', 'POST', { guestId: 'guest_iap1', displayName: 'ضيف' });

  // ---------------------------------------------------------------- config
  const cfgA = await call('/api/iap/config?username=buyer_a', 'GET', null, ta);
  const cfgA2 = await call('/api/iap/config?username=buyer_a', 'GET', null, ta);
  const cfgB = await call('/api/iap/config?username=buyer_b', 'GET', null, tb);
  const tokA = cfgA.data.appAccountToken;
  check('Config: enabled with the 5 products', cfgA.data.enabled === true && cfgA.data.products.length === 5);
  check(
    'Config: product grants (100 / 550 / 1150 / 3000 coins, 15 hints)',
    JSON.stringify(cfgA.data.products.map(p => [p.productId.split('.').pop(), p.coins, p.hints])) ===
      JSON.stringify([['coins100', 100, 0], ['coins500', 550, 0], ['coins1000', 1150, 0], ['coins2500', 3000, 0], ['hints15', 0, 15]])
  );
  check('Config: stable per-account appAccountToken (UUID), different per account', /^[0-9a-f-]{36}$/.test(tokA) && cfgA2.data.appAccountToken === tokA && cfgB.data.appAccountToken !== tokA);
  const cfgGuest = await call(`/api/iap/config?username=${guest.data.user.username}`, 'GET', null, guest.data.authToken);
  check('Config: guests are told an account is required (no token)', cfgGuest.data.requiresAccount === true && !cfgGuest.data.appAccountToken);
  check('Config: requires a session', (await call('/api/iap/config')).status === 401);

  // ---------------------------------------------------------------- purchase coins500
  const coins0 = (await me('buyer_a', ta)).coins;
  const p1 = txPayload({ appAccountToken: tokA });
  const jws1 = await sign(p1);
  const v1 = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: jws1 }, ta);
  check('Purchase: coins500 grants 550 coins', v1.status === 200 && v1.data.granted?.coins === 550 && (await me('buyer_a', ta)).coins === coins0 + 550, JSON.stringify(v1.data.granted));
  const v1b = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: jws1 }, ta);
  check('Purchase: same transaction again -> alreadyGranted, no double grant', v1b.status === 200 && v1b.data.alreadyGranted === true && (await me('buyer_a', ta)).coins === coins0 + 550);
  const [r1, r2] = await Promise.all([
    call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: await sign(txPayload({ appAccountToken: tokA, transactionId: '777', originalTransactionId: '777' })) }, ta),
    call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: await sign(txPayload({ appAccountToken: tokA, transactionId: '777', originalTransactionId: '777' })) }, ta)
  ]);
  const grantedOnce = [r1, r2].filter(r => r.data.granted && !r.data.alreadyGranted).length;
  check('Purchase: two simultaneous submissions of one transaction grant once', grantedOnce === 1 && (await me('buyer_a', ta)).coins === coins0 + 1100, `statuses=${r1.status}/${r2.status}`);

  // hints15
  const hints0 = (await me('buyer_a', ta)).hintsRemaining;
  const vh = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: await sign(txPayload({ appAccountToken: tokA, productId: 'com.fatteshha.hints15' })) }, ta);
  check('Purchase: hints15 grants 15 hints', vh.status === 200 && (await me('buyer_a', ta)).hintsRemaining === hints0 + 15);

  // ---------------------------------------------------------------- rejections
  const coinsNow = (await me('buyer_a', ta)).coins;
  const otherAcct = await call('/api/iap/verify', 'POST', { username: 'buyer_b', signedTransaction: await sign(txPayload({ appAccountToken: tokA })) }, tb);
  check("Reject: a purchase bound to another account (B submits A's purchase)", otherAcct.status === 403 && otherAcct.data.code === 'ACCOUNT_MISMATCH');
  const steal = await call('/api/iap/verify', 'POST', { username: 'buyer_b', signedTransaction: jws1 }, tb);
  check("Reject: re-using A's already granted transaction from B", steal.status === 403);
  const noTok = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: await sign(txPayload({})) }, ta);
  check('Reject: purchase without appAccountToken', noTok.status === 403);
  const wrongBundle = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: await sign(txPayload({ appAccountToken: tokA, bundleId: 'com.other.app' })) }, ta);
  check('Reject: another app bundle id', wrongBundle.status === 400);
  const unknown = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: await sign(txPayload({ appAccountToken: tokA, productId: 'com.fatteshha.coins999999' })) }, ta);
  check('Reject: unknown product id', unknown.status === 400 && unknown.data.code === 'UNKNOWN_PRODUCT');
  const forged = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: await sign(txPayload({ appAccountToken: tokA }), rogue) }, ta);
  check('Reject: signature from an untrusted certificate chain', forged.status === 400 && forged.data.code === 'INVALID_SIGNATURE');
  const parts = (await sign(txPayload({ appAccountToken: tokA }))).split('.');
  const tamperedPayload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  tamperedPayload.productId = 'com.fatteshha.coins2500';
  parts[1] = Buffer.from(JSON.stringify(tamperedPayload)).toString('base64url');
  const tampered = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: parts.join('.') }, ta);
  check('Reject: modified transaction (signature mismatch)', tampered.status === 400);
  const prodEnv = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: await sign(txPayload({ appAccountToken: tokA, environment: 'Production' })) }, ta);
  check('Reject: Production transaction while APPLE_APP_APPLE_ID is not configured', prodEnv.status === 400);
  const xcode = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: await sign(txPayload({ appAccountToken: tokA, environment: 'Xcode' })) }, ta);
  check('Reject: unsigned-by-design Xcode environment is never accepted by default', xcode.status === 400);
  const revoked = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: await sign(txPayload({ appAccountToken: tokA, revocationDate: Date.now() })) }, ta);
  check('Reject: revoked transaction', revoked.status === 409);
  const guestBuy = await call('/api/iap/verify', 'POST', { username: guest.data.user.username, signedTransaction: jws1 }, guest.data.authToken);
  check('Reject: guests cannot purchase', guestBuy.status === 403 && guestBuy.data.code === 'ACCOUNT_REQUIRED');
  check('Reject: no session', (await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: jws1 })).status === 401);
  check('Rejections granted nothing', (await me('buyer_a', ta)).coins === coinsNow);

  // ---------------------------------------------------------------- refunds (Server Notifications V2)
  // spend almost everything, then refund the 550-coin purchase -> balance goes negative
  const beforeSpend = (await me('buyer_a', ta)).coins;
  const spendHints = Math.floor(beforeSpend / 25);
  await call('/api/hints/buy', 'POST', { username: 'buyer_a', amount: spendHints, requestId: `spend_${Date.now()}` }, ta);
  const afterSpend = (await me('buyer_a', ta)).coins;
  const refundNote = await notificationPayload('REFUND', await sign({ ...p1, revocationDate: Date.now(), revocationReason: 0 }));
  const nr = await call('/api/iap/notifications', 'POST', { signedPayload: refundNote });
  const afterRefund = (await me('buyer_a', ta)).coins;
  check('Refund: the full 550 coins are deducted', nr.status === 200 && afterRefund === afterSpend - 550, `${afterSpend} -> ${afterRefund}`);
  check('Refund: balance may be negative', afterRefund < 0, `coins=${afterRefund}`);
  const nrDup = await call('/api/iap/notifications', 'POST', { signedPayload: refundNote });
  check('Refund: the same notification twice deducts once', nrDup.status === 200 && (await me('buyer_a', ta)).coins === afterRefund);
  const blocked = await call('/api/hints/buy', 'POST', { username: 'buyer_a', amount: 1, requestId: `neg_${Date.now()}` }, ta);
  check('Negative balance: spending is refused', blocked.status !== 200 && (await me('buyer_a', ta)).coins === afterRefund, `status=${blocked.status}`);
  const reversed = await call('/api/iap/notifications', 'POST', { signedPayload: await notificationPayload('REFUND_REVERSED', await sign(p1)) });
  check('Refund reversed: the 550 coins come back', reversed.status === 200 && (await me('buyer_a', ta)).coins === afterRefund + 550);
  const forgedNote = await call('/api/iap/notifications', 'POST', { signedPayload: await sign({ notificationType: 'REFUND', notificationUUID: crypto.randomUUID(), version: '2.0', signedDate: Date.now(), data: { bundleId: BUNDLE, environment: 'Sandbox', signedTransactionInfo: await sign({ ...p1 }) } }, rogue) });
  check('Notifications: forged notification rejected', forgedNote.status === 400);

  // app closed before reporting: Apple notification grants to the bound account; the later app report is idempotent
  const pLate = txPayload({ appAccountToken: tokA, productId: 'com.fatteshha.coins100' });
  const cLate = (await me('buyer_a', ta)).coins;
  const late = await call('/api/iap/notifications', 'POST', { signedPayload: await notificationPayload('ONE_TIME_CHARGE', await sign(pLate)) });
  check('Recovery: ONE_TIME_CHARGE notification grants an unreported purchase', late.status === 200 && (await me('buyer_a', ta)).coins === cLate + 100);
  const lateApp = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: await sign(pLate) }, ta);
  check('Recovery: the app reporting it afterwards does not grant again', lateApp.data.alreadyGranted === true && (await me('buyer_a', ta)).coins === cLate + 100);

  // ---------------------------------------------------------------- ledger & persistence
  const st = readDb();
  check('Ledger: every grant/refund recorded with balanceAfter', Array.isArray(st.coinLedger) && st.coinLedger.some(e => e.kind === 'iap_refund' && e.delta === -550) && st.coinLedger.every(e => typeof e.balanceAfter === 'number'));
  check('Transactions: stored by transactionId', st.iapTransactions[p1.transactionId]?.status === 'granted' && st.iapTransactions[p1.transactionId]?.username === 'buyer_a');
  const persistedCoins = (await me('buyer_a', ta)).coins;
  await stopServer();
  await startServer();
  const again = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: jws1 }, ta);
  check('Persistence: after a restart the same transaction is still not granted twice', again.data.alreadyGranted === true && (await me('buyer_a', ta)).coins === persistedCoins);

  // ---------------------------------------------------------------- production verifier (APPLE_APP_APPLE_ID set)
  await stopServer();
  // test certificates have no OCSP responder: online revocation checks are disabled for this local run only
  await startServer({ APPLE_APP_APPLE_ID: '6700000001', APPLE_IAP_ONLINE_CHECKS: '0' });
  const cProd = (await me('buyer_a', ta)).coins;
  const prodOk = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: await sign(txPayload({ appAccountToken: tokA, environment: 'Production', productId: 'com.fatteshha.coins1000' })) }, ta);
  check('Production: with APPLE_APP_APPLE_ID set, a production purchase is verified (1,150 coins)', prodOk.status === 200 && (await me('buyer_a', ta)).coins === cProd + 1150, `status=${prodOk.status}`);
  const prodNote = await call('/api/iap/notifications', 'POST', {
    signedPayload: await sign({ notificationType: 'TEST', notificationUUID: crypto.randomUUID(), version: '2.0', signedDate: Date.now(), data: { bundleId: BUNDLE, environment: 'Production', appAppleId: 6700000999 } })
  });
  check('Production: notification for another app (appAppleId mismatch) rejected', prodNote.status === 400);

  // ---------------------------------------------------------------- kill switch
  await stopServer();
  await startServer({ FATTESHHA_IAP_ENABLED: '0' });
  const off = await call('/api/iap/config?username=buyer_a', 'GET', null, ta);
  const offBuy = await call('/api/iap/verify', 'POST', { username: 'buyer_a', signedTransaction: jws1 }, ta);
  check('Kill switch: FATTESHHA_IAP_ENABLED=0 hides the store and refuses purchases', off.data.enabled === false && offBuy.status === 503);
  // switching sales off must not lose refunds of purchases already made
  const cOff = (await me('buyer_a', ta)).coins;
  const offRefund = await call('/api/iap/notifications', 'POST', {
    signedPayload: await notificationPayload('REFUND', await sign({ ...p1, revocationDate: Date.now(), revocationReason: 0 }))
  });
  check('Kill switch: refund notifications are still applied while sales are off', offRefund.status === 200 && (await me('buyer_a', ta)).coins === cOff - 550, `status=${offRefund.status}`);
  const consumption = await call('/api/iap/notifications', 'POST', { signedPayload: await notificationPayload('CONSUMPTION_REQUEST', await sign(txPayload({ appAccountToken: tokA, productId: 'com.fatteshha.coins100' }))) });
  const reqs = readDb().iapConsumptionRequests || [];
  check('CONSUMPTION_REQUEST: refund request recorded (not silently dropped), balance untouched', consumption.status === 200 && reqs.length === 1 && (await me('buyer_a', ta)).coins === cOff - 550);

  // pinned Apple root fingerprint equals Apple's own copy shipped in @apple/app-store-server-library
  const libTest = fs.readFileSync(path.join(ROOT_DIR, 'node_modules/@apple/app-store-server-library/dist/tests/unit-tests/jws_verification.test.js'), 'utf-8');
  const g3 = [...libTest.matchAll(/[A-Za-z0-9+/=]{400,}/g)].map(m => m[0]).find(b => new crypto.X509Certificate(Buffer.from(b, 'base64')).subject.includes('CN=Apple Root CA - G3'));
  const pinnedSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/engine/appleIapVerifier.ts'), 'utf-8').match(/APPLE_ROOT_CA_G3_SHA256 = '([0-9a-f]{64})'/)?.[1];
  check('Pinned Apple Root CA G3 fingerprint matches Apple\u2019s library copy', Boolean(g3) && crypto.createHash('sha256').update(Buffer.from(g3, 'base64')).digest('hex') === pinnedSrc);
} catch (err) {
  failed++;
  failures.push('crash');
  console.error('❌ IAP test crashed:', err, logs.slice(-1500));
} finally {
  await stopServer();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nIn-App Purchases: ${passed} passed, ${failed} failed`);
if (failures.length) console.log('Failures:', failures);
process.exit(failed ? 1 : 0);
