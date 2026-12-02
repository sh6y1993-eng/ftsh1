/**
 * Imported-account recovery & balance review verification.
 *
 * Covers accounts imported from the (untrusted) Supabase mirror:
 *   1. Apple recovery reaches the account bound to that Apple subject and lets it set a new password.
 *   2. A different Apple subject is refused (gets its own new account, never the bound one).
 *   3. E-mail alone (exact or prefix) never recovers an account.
 *   4. Bad / expired / wrong-audience Apple tokens are refused and change nothing.
 *   5. No takeover of another account (Apple, session, recovery code).
 *   6. appleSub and the review fields never reach the client.
 *   7. Over-limit balances stay in the server review record; the excess is added only by an admin decision, once.
 *   8. An untrusted imported password never logs in; support recovery is admin-only, single-use, expiring, audited.
 *   9. Failed recovery attempts never lose the account or its data.
 *
 * Fake data only: temp data dir, mock Supabase, test Apple key (tests/helpers/mock-apple-jwks.mjs).
 * Usage: node tests/verify-imported-account-recovery.mjs
 */
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';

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
const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => ((o[k] = canon(v[k])), o), {}) : v);
const fingerprint = v => crypto.createHash('sha256').update(JSON.stringify(canon(v))).digest('hex');

// ------------------------------------------------------------------ test Apple keys
const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'test-kid', alg: 'RS256', use: 'sig' };
const rogue = await generateKeyPair('RS256');
async function appleToken({ sub, email, aud = 'com.fatteshha.kuwaitgame', key = privateKey, exp = '10m', iat }) {
  const claims = { email_verified: true };
  if (email) claims.email = email;
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'test-kid' })
    .setIssuer('https://appleid.apple.com')
    .setAudience(aud)
    .setSubject(sub)
    .setIssuedAt(iat ?? Math.floor(Date.now() / 1000) - 60)
    .setExpirationTime(exp)
    .sign(key);
}

// Same algorithm as the legacy client hash (src/services/supabaseClient.ts hashPassword)
function legacyClientHash(usernameKey, rawPassword) {
  const normalized = `${usernameKey.trim().toLowerCase()}::${rawPassword}`;
  let h1 = 0xdeadbeef ^ normalized.length;
  let h2 = 0x41c6ce57 ^ normalized.length;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `fts_pw_${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

// ------------------------------------------------------------------ mock Supabase mirror (imported rows)
const SUB_BOUND = '000777.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.0001'; // legacy Apple account in the mirror
const SUB_OTHER = '000777.bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.0002';
const SUB_VICTIM = '000777.cccccccccccccccccccccccccccccccc.0003';
const APPLE_LEGACY_ID = `usr_apple_${SUB_BOUND.slice(0, 16)}`;
const mockRows = [
  // untrusted password (not a hash) + legacy Apple id: recoverable via Apple only
  { id: APPLE_LEGACY_ID, username: 'cloud_apple_legacy', password_hash: 'plaintext-apple', coins: 900, hints_remaining: 9, xp: 120, level: 2, email: 'apple.legacy@privaterelay.test' },
  // untrusted password, no Apple link: support recovery path
  { id: 'usr_cloud_untrusted', username: 'cloud_untrusted', password_hash: 'not-a-hash', coins: 3000, hints_remaining: 7, xp: 450, level: 3, email: 'cloud_untrusted@icloud.com' },
  { id: 'usr_cloud_expire', username: 'cloud_expire', password_hash: 'x', coins: 100, hints_remaining: 1, xp: 10, level: 1 },
  { id: 'usr_cloud_reused', username: 'cloud_reused', password_hash: 'y', coins: 100, hints_remaining: 1, xp: 10, level: 1 },
  // over-limit balances, trusted legacy hash (logs in normally)
  { id: 'usr_cloud_rich', username: 'cloud_rich', password_hash: legacyClientHash('cloud_rich', 'RichPass#2026'), coins: 45000, hints_remaining: 75, xp: 800, level: 4 },
  { id: 'usr_cloud_rich2', username: 'cloud_rich2', password_hash: legacyClientHash('cloud_rich2', 'RichPass#2026'), coins: 60000, hints_remaining: 10, xp: 800, level: 4 }
];
const mock = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith('/rest/v1/profiles')) return res.writeHead(404).end('[]');
  if (req.method === 'GET') {
    let rows = mockRows;
    const u = url.searchParams.get('username');
    const e = url.searchParams.get('email');
    if (u && u.startsWith('eq.')) rows = rows.filter(r => r.username === u.slice(3));
    if (e && e.startsWith('eq.')) rows = rows.filter(r => r.email === e.slice(3));
    const off = Number(url.searchParams.get('offset') || 0);
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(rows.slice(off, off + Number(url.searchParams.get('limit') || 1000))));
  }
  req.resume();
  req.on('end', () => res.writeHead(201).end());
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const mockUrl = `http://127.0.0.1:${mock.address().port}`;

// ------------------------------------------------------------------ game server lifecycle
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-recovery-'));
const dbFile = path.join(tmp, 'database.json');
const port = 3800 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
const ADMIN_SECRET = 'recovery_test_admin_secret_123';
let child = null;

async function startServer() {
  const env = { ...process.env };
  for (const k of ['NODE_ENV', 'RENDER', 'RENDER_SERVICE_ID', 'RENDER_EXTERNAL_URL', 'PORT', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY', 'FATTESHHA_DISABLE_SUPABASE_HYDRATION']) delete env[k];
  Object.assign(env, {
    NODE_ENV: 'development',
    PORT: String(port),
    FATTESHHA_DATA_DIR: tmp,
    FATTESHHA_ALLOW_INITIAL_DATABASE_BOOT: '1',
    FATTESHHA_AUTH_SECRET: 'recovery_test_secret_1234567890abcdef',
    FATTESHHA_ADMIN_SECRET: ADMIN_SECRET,
    SUPABASE_URL: mockUrl,
    SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role-key-for-tests',
    FATTESHHA_TEST_APPLE_JWKS: JSON.stringify({ keys: [jwk] })
  });
  child = spawn('node', ['--import', 'tsx', '--import', './tests/helpers/mock-apple-jwks.mjs', 'server.ts'], { cwd: ROOT_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stdout.on('data', d => (logs += d));
  child.stderr.on('data', d => (logs += d));
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/health`)).ok) return;
    } catch {
      // not up yet
    }
    await sleep(250);
  }
  throw new Error(`server did not start\n${logs.slice(-1500)}`);
}
async function stopServer() {
  if (!child) return;
  const exited = new Promise(r => child.once('exit', r));
  child.kill('SIGTERM');
  await Promise.race([exited, sleep(6000)]);
  child = null;
}
const rawBodies = [];
async function call(route, method = 'POST', body, { token, admin } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['x-auth-token'] = token;
  }
  if (admin) headers['x-admin-token'] = admin;
  const res = await fetch(`${base}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  rawBodies.push({ route, text });
  let data = {};
  try {
    data = JSON.parse(text);
  } catch {
    // ignore
  }
  return { status: res.status, data, text };
}
const readDb = () => JSON.parse(fs.readFileSync(dbFile, 'utf-8'));
const apple = async opts => call('/api/auth/apple', 'POST', { identityToken: await appleToken(opts) });
const adminLogin = async () => (await call('/api/admin/login', 'POST', { secret: ADMIN_SECRET })).data.adminToken;
// Record fields that a failed attempt must never change (everything except the recovery bookkeeping)
const stable = u => {
  if (!u) return null;
  const { activeRecoveryNonce, activeRecoveryExpiresAt, usedRecoveryNonces, ...rest } = u;
  return fingerprint(rest);
};

try {
  await startServer();
  await sleep(2500); // startup hydration imports the mirror rows

  // A protected server account (stand-in for a real account that must never be touched)
  const prot = await call('/api/auth/register', 'POST', { username: 'protected_owner', displayName: 'محمي', password: 'Protected#2026' });
  const protFp = fingerprint(readDb().users.protected_owner);
  // A server-native Apple account owned by someone else
  const victimApple = await apple({ sub: SUB_VICTIM, email: 'victim@icloud.com' });
  const victimUsername = victimApple.data?.user?.username;

  let db0 = readDb();
  check('Setup: mirror accounts imported', ['cloud_apple_legacy', 'cloud_untrusted', 'cloud_rich'].every(u => db0.users[u]), Object.keys(db0.users).join(','));
  check('Setup: untrusted imported passwords are flagged', db0.users.cloud_untrusted?.credentialReviewRequired === true && db0.users.cloud_apple_legacy?.credentialReviewRequired === true);
  check('Setup: protected account registered', prot.status === 200 && Boolean(victimUsername));

  // ---------------------------------------------------------------- 4) bad Apple tokens change nothing
  const before4 = stable(readDb().users.cloud_apple_legacy);
  const usersBefore4 = Object.keys(readDb().users).length;
  const rogueTok = await call('/api/auth/apple', 'POST', { identityToken: await appleToken({ sub: SUB_BOUND, key: rogue.privateKey }) });
  const expiredTok = await call('/api/auth/apple', 'POST', {
    identityToken: await appleToken({ sub: SUB_BOUND, exp: Math.floor(Date.now() / 1000) - 3600, iat: Math.floor(Date.now() / 1000) - 7200 })
  });
  const wrongAud = await call('/api/auth/apple', 'POST', { identityToken: await appleToken({ sub: SUB_BOUND, aud: 'com.attacker.app' }) });
  const garbage = await call('/api/auth/apple', 'POST', { identityToken: 'not.a.jwt' });
  check('4a. Token signed by an unknown key is refused', rogueTok.status === 401 && !rogueTok.data.authToken, `status=${rogueTok.status}`);
  check('4b. Expired token is refused', expiredTok.status === 401 && !expiredTok.data.authToken, `status=${expiredTok.status}`);
  check('4c. Token for another app (aud) is refused', wrongAud.status === 401 && !wrongAud.data.authToken, `status=${wrongAud.status}`);
  check('4d. Malformed token is refused', garbage.status >= 400 && !garbage.data.authToken, `status=${garbage.status}`);
  check('4e. Refused tokens created/changed nothing', stable(readDb().users.cloud_apple_legacy) === before4 && Object.keys(readDb().users).length === usersBefore4);

  // ---------------------------------------------------------------- 3) e-mail alone never recovers
  const byExactEmail = await apple({ sub: '000777.dddddddddddddddddddddddddddddddd.0004', email: 'cloud_untrusted@icloud.com' });
  check('3a. Apple ID with the same e-mail does NOT reach the imported account', byExactEmail.status === 200 && byExactEmail.data?.user?.username !== 'cloud_untrusted', `got=${byExactEmail.data?.user?.username}`);
  const byPrefix = await apple({ sub: '000777.eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.0005', email: 'cloud_apple_legacy@evil.test' });
  check('3b. E-mail prefix equal to a username does NOT reach it', byPrefix.data?.user?.username !== 'cloud_apple_legacy', `got=${byPrefix.data?.user?.username}`);
  check('3c. No recovery route accepts an e-mail', (await call('/api/auth/recover', 'POST', { email: 'cloud_untrusted@icloud.com', expectedUsername: 'cloud_untrusted' })).status === 401);
  check('3d. Flagged account still flagged after e-mail attempts', readDb().users.cloud_untrusted.credentialReviewRequired === true);

  // ---------------------------------------------------------------- 2) a different sub is refused
  const otherSub = await apple({ sub: SUB_OTHER, email: 'apple.legacy@privaterelay.test' });
  check('2a. Different Apple sub (same e-mail) does NOT reach the bound account', otherSub.data?.user?.username !== 'cloud_apple_legacy' && otherSub.data?.user?.id !== APPLE_LEGACY_ID, `got=${otherSub.data?.user?.username}`);
  check('2b. Bound account untouched by the other sub', stable(readDb().users.cloud_apple_legacy) === before4);

  // ---------------------------------------------------------------- 1) Apple recovery with the bound sub
  const rec1 = await apple({ sub: SUB_BOUND });
  check('1a. Bound Apple sub reaches the imported account', rec1.status === 200 && rec1.data?.user?.username === 'cloud_apple_legacy', `status=${rec1.status} got=${rec1.data?.user?.username}`);
  check('1b. Response asks the owner to set a new password', rec1.data?.mustSetPassword === true);
  check('1c. Progress kept (xp, level)', rec1.data?.user?.xp === 120 && rec1.data?.user?.level === 2, `xp=${rec1.data?.user?.xp}`);
  check('1d. Sub is now bound server-side', readDb().users.cloud_apple_legacy.appleSub === SUB_BOUND);
  const setPw = await call('/api/auth/set-password', 'POST', { username: 'cloud_apple_legacy', newPassword: 'AppleOwner#2026' }, { token: rec1.data?.authToken });
  check('1e. Owner sets a new password after Apple recovery', setPw.status === 200, `status=${setPw.status}`);
  const pwLogin1 = await call('/api/auth/login', 'POST', { username: 'cloud_apple_legacy', password: 'AppleOwner#2026' });
  check('1f. New password logs in; flag cleared', pwLogin1.status === 200 && !readDb().users.cloud_apple_legacy.credentialReviewRequired, `status=${pwLogin1.status}`);
  check('1g. set-password is not a general password-change route', (await call('/api/auth/set-password', 'POST', { username: 'cloud_apple_legacy', newPassword: 'Again#2026x' }, { token: pwLogin1.data?.authToken })).status === 409);

  // ---------------------------------------------------------------- 5) no takeover of another account
  const victimBefore = stable(readDb().users[victimUsername]);
  const otherApple = await apple({ sub: SUB_OTHER });
  check('5a. Attacker Apple sub never reaches the victim Apple account', otherApple.data?.user?.username !== victimUsername);
  const crossSet = await call('/api/auth/set-password', 'POST', { username: 'cloud_untrusted', newPassword: 'Hijack#2026x' }, { token: otherApple.data?.authToken });
  check('5b. Another account’s session cannot set the flagged account’s password', crossSet.status === 403 || crossSet.status === 401, `status=${crossSet.status}`);
  const noSession = await call('/api/auth/set-password', 'POST', { username: 'cloud_untrusted', newPassword: 'Hijack#2026x' });
  check('5c. set-password without a session is refused', noSession.status === 401, `status=${noSession.status}`);
  const playerAdmin = await call('/api/admin/accounts/recovery-code', 'POST', { username: 'cloud_untrusted', userId: 'usr_cloud_untrusted', note: 'player trying admin route' }, { token: otherApple.data?.authToken });
  check('5d. Player session cannot use the admin recovery route', playerAdmin.status === 401, `status=${playerAdmin.status}`);
  check('5e. Victim Apple account unchanged', stable(readDb().users[victimUsername]) === victimBefore);

  // ---------------------------------------------------------------- 8) untrusted imported password never logs in
  const untrustedFp = stable(readDb().users.cloud_untrusted);
  const badLogin = await call('/api/auth/login', 'POST', { username: 'cloud_untrusted', password: 'not-a-hash' });
  check('8a. Untrusted mirror "password" cannot log in', badLogin.status === 403 && badLogin.data?.code === 'ACCOUNT_RECOVERY_REQUIRED' && !badLogin.data?.authToken, `status=${badLogin.status} code=${badLogin.data?.code}`);
  const badSync = await call('/api/auth/sync-account', 'POST', { username: 'cloud_untrusted', password: 'not-a-hash', displayName: 'x' });
  check('8b. Nor via sync-account', badSync.status === 401 && !badSync.data?.authToken, `status=${badSync.status}`);
  const admin = await adminLogin();
  check('8c. Admin recovery refused for an account that is not flagged', (await call('/api/admin/accounts/recovery-code', 'POST', { username: 'protected_owner', userId: prot.data?.user?.id, note: 'should never be allowed' }, { admin })).status === 409);
  check('8d. Admin recovery needs the exact account id', (await call('/api/admin/accounts/recovery-code', 'POST', { username: 'cloud_untrusted', userId: 'usr_wrong', note: 'ownership verified by support' }, { admin })).status === 404);
  check('8e. Admin recovery needs an evidence note', (await call('/api/admin/accounts/recovery-code', 'POST', { username: 'cloud_untrusted', userId: 'usr_cloud_untrusted', note: 'ok' }, { admin })).status === 400);
  const issued = await call('/api/admin/accounts/recovery-code', 'POST', { username: 'cloud_untrusted', userId: 'usr_cloud_untrusted', note: 'Ticket 123: purchase receipt + device match' }, { admin });
  check('8f. Admin issues a recovery code with an expiry', issued.status === 200 && /^FTS-REC\./.test(issued.data?.recoveryCode || '') && Boolean(issued.data?.expiresAt), `status=${issued.status}`);
  const audit = readDb().adminAuditLog || [];
  const auditEntry = audit.find(a => a.action === 'ISSUE_RECOVERY_CODE' && a.targetUsername === 'cloud_untrusted');
  check('8g. Issue is audited, without the code', Boolean(auditEntry) && !JSON.stringify(audit).includes(issued.data?.recoveryCode || '§'));
  const wrongExpected = await call('/api/auth/recover', 'POST', { recoveryCode: issued.data?.recoveryCode, expectedUsername: 'protected_owner' });
  check('8h. Code cannot be redirected to another account', wrongExpected.status === 403, `status=${wrongExpected.status}`);
  const recovered = await call('/api/auth/recover', 'POST', { recoveryCode: issued.data?.recoveryCode, expectedUsername: 'cloud_untrusted' });
  check('8i. Code recovers the account and asks for a new password', recovered.status === 200 && recovered.data?.mustSetPassword === true && recovered.data?.user?.xp === 450, `status=${recovered.status}`);
  check('8j. Code is single-use', (await call('/api/auth/recover', 'POST', { recoveryCode: issued.data?.recoveryCode })).status === 409);
  const hashAsPw = await call('/api/auth/set-password', 'POST', { username: 'cloud_untrusted', newPassword: 'fts_pw_0123456789abcdef' }, { token: recovered.data?.authToken });
  check('8l. A leaked fts_pw_-shaped value cannot be set as the password', hashAsPw.status === 400, `status=${hashAsPw.status}`);
  const setPw8 = await call('/api/auth/set-password', 'POST', { username: 'cloud_untrusted', newPassword: 'Owner#2026xyz' }, { token: recovered.data?.authToken });
  const login8 = await call('/api/auth/login', 'POST', { username: 'cloud_untrusted', password: 'Owner#2026xyz' });
  check('8k. New password set and works; old mirror value still refused', setPw8.status === 200 && login8.status === 200 && (await call('/api/auth/login', 'POST', { username: 'cloud_untrusted', password: 'not-a-hash' })).status === 401);
  check('8m. A session cannot set another flagged account\u2019s password', (await call('/api/auth/set-password', 'POST', { username: 'cloud_expire', newPassword: 'Hijack#2026xyz' }, { token: recovered.data?.authToken })).status === 403);

  // ---------------------------------------------------------------- 7) over-limit balances: review record + admin decision
  const richLogin = await call('/api/auth/login', 'POST', { username: 'cloud_rich', password: 'RichPass#2026' });
  check('7-. Over-limit account with a trusted legacy hash logs in normally', richLogin.status === 200, `status=${richLogin.status}`);
  const rich = readDb().users.cloud_rich;
  check('7a. Spendable balance capped (20,000 coins / 50 hints)', rich.coins === 20000 && rich.hintsRemaining === 50, `coins=${rich.coins} hints=${rich.hintsRemaining}`);
  check('7b. Reported figures kept server-side for review', rich.importedBalanceReview?.reportedCoins === 45000 && rich.importedBalanceReview?.reportedHints === 75);
  check('7c. Excess not applied automatically', !rich.importedBalanceReview?.resolution && !JSON.stringify(richLogin.data).includes('45000'));
  const list = await call('/api/admin/accounts/reviews', 'GET', null, { admin });
  check('7d. Admin review list shows pending accounts', list.status === 200 && list.data.accounts?.some(a => a.username === 'cloud_rich' && a.balanceReview?.reportedCoins === 45000));
  check('7e. Review list needs an admin session', (await call('/api/admin/accounts/reviews', 'GET')).status === 401);
  check('7f. Decision needs approve/reject', (await call('/api/admin/accounts/balance-review', 'POST', { username: 'cloud_rich', userId: 'usr_cloud_rich', decision: 'grant', note: 'verified with backup' }, { admin })).status === 400);
  check('7g. Decision needs the exact account id', (await call('/api/admin/accounts/balance-review', 'POST', { username: 'cloud_rich', userId: 'usr_other', decision: 'approve', note: 'verified with backup' }, { admin })).status === 404);
  const approve = await call('/api/admin/accounts/balance-review', 'POST', { username: 'cloud_rich', userId: 'usr_cloud_rich', decision: 'approve', note: 'Matched with purchase records' }, { admin });
  const richAfter = readDb().users.cloud_rich;
  check('7h. Approval adds only the held-back excess', approve.status === 200 && richAfter.coins === 45000 && richAfter.hintsRemaining === 75, `coins=${richAfter.coins} hints=${richAfter.hintsRemaining}`);
  check('7i. Approval cannot be applied twice', (await call('/api/admin/accounts/balance-review', 'POST', { username: 'cloud_rich', userId: 'usr_cloud_rich', decision: 'approve', note: 'Matched with purchase records' }, { admin })).status === 409 && readDb().users.cloud_rich.coins === 45000);
  const reject = await call('/api/admin/accounts/balance-review', 'POST', { username: 'cloud_rich2', userId: 'usr_cloud_rich2', decision: 'reject', note: 'No trusted record of this balance' }, { admin });
  const rich2 = readDb().users.cloud_rich2;
  check('7j. Rejection keeps the capped balance', reject.status === 200 && rich2.coins === 20000 && rich2.importedBalanceReview?.resolution?.decision === 'rejected');
  check('7k. Decisions audited', ['APPROVE_IMPORTED_BALANCE', 'REJECT_IMPORTED_BALANCE'].every(a => (readDb().adminAuditLog || []).some(e => e.action === a)));

  // ---------------------------------------------------------------- 9) failed recovery attempts keep the account intact
  const expireFp = stable(readDb().users.cloud_expire);
  const reusedFp = stable(readDb().users.cloud_reused);
  const expCode = (await call('/api/admin/accounts/recovery-code', 'POST', { username: 'cloud_expire', userId: 'usr_cloud_expire', note: 'Ticket 200: verified owner' }, { admin })).data?.recoveryCode;
  const reusedCode = (await call('/api/admin/accounts/recovery-code', 'POST', { username: 'cloud_reused', userId: 'usr_cloud_reused', note: 'Ticket 201: verified owner' }, { admin })).data?.recoveryCode;
  await stopServer();
  const edited = readDb();
  edited.users.cloud_expire.activeRecoveryExpiresAt = Date.now() - 1000; // the 72h window has passed
  edited.users.cloud_reused.id = 'usr_cloud_reused_NEW'; // the name now belongs to a different account
  fs.writeFileSync(dbFile, JSON.stringify(edited, null, 2));
  await startServer();
  const expired = await call('/api/auth/recover', 'POST', { recoveryCode: expCode });
  check('9a. Expired admin code refused', expired.status === 410 && !expired.data?.authToken, `status=${expired.status}`);
  const reusedTry = await call('/api/auth/recover', 'POST', { recoveryCode: reusedCode });
  check('9b. Code for an old account id never reaches a different account with that name', reusedTry.status === 403 && !reusedTry.data?.authToken, `status=${reusedTry.status}`);
  const tampered = (expCode || '').replace(/\.[^.]+$/, '.AAAA');
  check('9c. Tampered code refused', (await call('/api/auth/recover', 'POST', { recoveryCode: tampered })).status === 401);
  const after9 = readDb();
  check('9d. Account still exists with the same data after failed attempts', stable(after9.users.cloud_expire) === expireFp && after9.users.cloud_expire.credentialReviewRequired === true);
  const reusedNow = { ...after9.users.cloud_reused, id: 'usr_cloud_reused' };
  check('9e. Other account untouched by the refused code', stable(reusedNow) === reusedFp);
  const relogin = await call('/api/auth/login', 'POST', { username: 'cloud_untrusted', password: 'Owner#2026xyz' });
  check('9f. Recovered account survives a restart', relogin.status === 200 && relogin.data?.user?.xp === 450);

  // ---------------------------------------------------------------- 6) private fields never reach the client
  const FORBIDDEN = ['appleSub', 'importedBalanceReview', 'credentialReviewRequired', 'activeRecoveryNonce', 'activeRecoveryExpiresAt', 'usedRecoveryNonces', 'passwordHash', SUB_BOUND, SUB_OTHER, SUB_VICTIM];
  await call('/api/auth/me?username=cloud_rich', 'GET', null, { token: richLogin.data?.authToken });
  await call('/api/auth/me?username=cloud_apple_legacy', 'GET', null, { token: pwLogin1.data?.authToken });
  const leaks = rawBodies
    .filter(b => !b.route.startsWith('/api/admin/'))
    .flatMap(b => FORBIDDEN.filter(f => b.text.includes(f)).map(f => `${b.route}: ${f.startsWith('000777') ? 'apple sub' : f}`));
  check('6a. No player-facing response contains appleSub, review or recovery fields', leaks.length === 0, leaks.slice(0, 5).join(' | '));
  check('6b. Reported balance (45000) never sent before approval', !rawBodies.filter(b => !b.route.startsWith('/api/admin/')).some(b => b.text.includes('"reportedCoins"')));

  // ---------------------------------------------------------------- protected account never touched
  check('Protected account unchanged by every step above', fingerprint(readDb().users.protected_owner) === protFp);
} catch (err) {
  failed++;
  failures.push('crash');
  console.error('❌ Recovery test crashed:', err);
} finally {
  await stopServer();
  mock.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\nImported account recovery: ${passed} passed, ${failed} failed`);
if (failed) {
  console.log('Failures:', failures.join(' | '));
  process.exit(1);
}
