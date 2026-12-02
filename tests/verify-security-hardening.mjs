/**
 * Security hardening verification (Dec 2026 audit).
 *
 * Spawns the game server on a temp data dir against a MOCK Supabase REST endpoint that returns
 * attacker-controlled `profiles` rows (the production table was publicly writable), then checks:
 *   - the server mirror never receives password hashes or e-mails
 *   - existing server accounts are never modified from the mirror (progress / e-mail)
 *   - cloud-only imports get safely capped balances; over-limit source values are retained for server-side review
 *   - private import-review metadata is never returned to clients
 *   - pass-the-hash with a leaked `fts_pw_` hash is refused, the real password still works
 *   - rooms are never recreated from `room_cache_*` rows (room injection)
 *   - `/api/hints/use` ignores a client-reported hint balance
 *   - `/api/progress/reset` («إعادة بدء المراحل») never changes coins or hints
 */
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

// ------------------------------------------------------------------ mock Supabase REST
let mockRows = [];
const upserts = [];
const mock = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith('/rest/v1/profiles')) {
    res.writeHead(404).end('[]');
    return;
  }
  if (req.method === 'GET') {
    let rows = mockRows;
    const u = url.searchParams.get('username');
    const e = url.searchParams.get('email');
    if (u && u.startsWith('eq.')) rows = rows.filter(r => r.username === u.slice(3));
    if (e && e.startsWith('eq.')) rows = rows.filter(r => r.email === e.slice(3));
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(rows));
    return;
  }
  let body = '';
  req.on('data', d => (body += d));
  req.on('end', () => {
    try {
      upserts.push(JSON.parse(body));
    } catch {
      // ignore
    }
    res.writeHead(201).end();
  });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const mockUrl = `http://127.0.0.1:${mock.address().port}`;

// ------------------------------------------------------------------ game server helpers
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-sec-'));
const port = 3700 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
let child = null;

async function startServer() {
  const env = { ...process.env };
  for (const k of ['NODE_ENV', 'RENDER', 'RENDER_SERVICE_ID', 'RENDER_EXTERNAL_URL', 'PORT', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY', 'FATTESHHA_DISABLE_SUPABASE_HYDRATION']) delete env[k];
  Object.assign(env, {
    NODE_ENV: 'development',
    PORT: String(port),
    FATTESHHA_DATA_DIR: tmp,
    FATTESHHA_ALLOW_INITIAL_DATABASE_BOOT: '1',
    FATTESHHA_AUTH_SECRET: 'security_hardening_test_secret_1234567890',
    FATTESHHA_ADMIN_SECRET: 'security_hardening_admin_secret_123',
    SUPABASE_URL: mockUrl,
    SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role-key-for-tests'
  });
  child = spawn('node', ['--import', 'tsx', 'server.ts'], { cwd: ROOT_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stdout.on('data', d => (logs += d));
  child.stderr.on('data', d => (logs += d));
  for (let i = 0; i < 80; i++) {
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
  await Promise.race([exited, sleep(5000)]);
  child = null;
}
async function call(route, method = 'GET', body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['x-auth-token'] = token;
  }
  const res = await fetch(`${base}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = {};
  try {
    data = await res.json();
  } catch {
    // ignore
  }
  return { status: res.status, data };
}

try {
  // ---------------------------------------------------------------- boot 1: real server account
  await startServer();
  const REAL = 'real_player_sec';
  const REAL_PW = 'RealPass#2026!x';
  const reg = await call('/api/auth/register', 'POST', { username: REAL, displayName: 'لاعب حقيقي', password: REAL_PW, email: 'real@example.com' });
  check('Register a real account', reg.status === 200 && Boolean(reg.data.authToken), `status=${reg.status}`);
  const realToken = reg.data.authToken;
  await sleep(1500);
  const mirrorWrites = upserts.filter(u => u && u.username === REAL);
  check(
    'Mirror upserts never contain password_hash or email',
    mirrorWrites.length > 0 && mirrorWrites.every(u => !('password_hash' in u) && !('email' in u)),
    `writes=${mirrorWrites.length}`
  );
  const meBefore = await call(`/api/auth/me?username=${REAL}`, 'GET', null, realToken);
  const xpBefore = meBefore.data?.user?.xp;
  await stopServer();

  // ---------------------------------------------------------------- tampered mirror rows
  const LEGACY = 'cloud_legacy_sec';
  const LEGACY_PW = 'LegacyPass#77';
  const legacyHash = legacyClientHash(LEGACY, LEGACY_PW);
  mockRows = [
    // attacker inflates an existing server account and plants an e-mail
    { id: 'usr_x', username: REAL, xp: 999999, level: 99, multiplayer_wins: 5000, achievements: ['hacked'], email: 'attacker@evil.test', completed_levels: { 'animals-1': { stars: 3, score: 99999 } } },
    // attacker-created cloud-only account with absurd balances and a non-hash "password"
    { id: 'usr_evil', username: 'cloud_evil_sec', coins: 999999, hints_remaining: 9999, password_hash: 'plaintext123', level: 1, xp: 0 },
    // a genuine legacy cloud-only account (old client hash)
    { id: 'usr_legacy', username: LEGACY, coins: 1500, hints_remaining: 12, password_hash: legacyHash, level: 2, xp: 300 },
    // over-limit balance: keep capped spendable values and retain source figures only for server review
    { id: 'usr_review', username: 'cloud_review_sec', coins: 45000, hints_remaining: 75, password_hash: legacyClientHash('cloud_review_sec', 'ReviewPass#77'), level: 2, xp: 300 },
    // injected room
    { id: 'room_cache_injct', username: 'room_cache_injct', completed_levels: { __room: { code: 'INJCT', state: 'PLAYING', players: { p1: { id: 'p1', username: REAL } }, words: ['قط'], wordPlacements: [] } } }
  ];

  // ---------------------------------------------------------------- boot 2: startup hydration runs
  await startServer();
  await sleep(2000);

  const realLogin = await call('/api/auth/login', 'POST', { username: REAL, password: REAL_PW });
  check('Real account still logs in with its password', realLogin.status === 200, `status=${realLogin.status}`);
  const realAfter = realLogin.data?.user || {};
  check(
    'Existing account progress NOT inflated from the mirror',
    realAfter.xp === xpBefore && (realAfter.multiplayerWins || 0) < 5000 && !(realAfter.achievements || []).includes('hacked'),
    `xp=${realAfter.xp} (before ${xpBefore}) wins=${realAfter.multiplayerWins}`
  );
  check('Existing account e-mail NOT replaced from the mirror', realAfter.email !== 'attacker@evil.test', `email=${realAfter.email}`);

  const evilLogin = await call('/api/auth/login', 'POST', { username: 'cloud_evil_sec', password: 'plaintext123' });
  check(
    'Malformed mirror password hash cannot be used to log in (account sent to verified recovery)',
    evilLogin.status === 403 && evilLogin.data?.code === 'ACCOUNT_RECOVERY_REQUIRED' && !evilLogin.data?.authToken,
    `status=${evilLogin.status} code=${evilLogin.data?.code}`
  );

  const pth = await call('/api/auth/login', 'POST', { username: LEGACY, password: legacyHash });
  check('Pass-the-hash with a leaked fts_pw_ hash is refused', pth.status === 401, `status=${pth.status}`);
  const pthSync = await call('/api/auth/sync-account', 'POST', { username: LEGACY, passwordHash: legacyHash, displayName: 'x' });
  check('Pass-the-hash via sync-account is refused', pthSync.status === 401, `status=${pthSync.status}`);
  const legacyLogin = await call('/api/auth/login', 'POST', { username: LEGACY, password: LEGACY_PW });
  check('Legacy account still logs in with its real password', legacyLogin.status === 200, `status=${legacyLogin.status}`);
  const legacyUser = legacyLogin.data?.user || {};
  check(
    'Legacy import keeps a sane balance (<= 20,000 coins, <= 50 hints)',
    typeof legacyUser.coins === 'number' && legacyUser.coins <= 20000 && legacyUser.hintsRemaining <= 50,
    `coins=${legacyUser.coins} hints=${legacyUser.hintsRemaining}`
  );
  const legacyRelogin = await call('/api/auth/login', 'POST', { username: LEGACY, password: LEGACY_PW });
  check('Legacy password upgraded transparently (second login works)', legacyRelogin.status === 200);

  const REVIEW_PW = 'ReviewPass#77';
  const reviewLogin = await call('/api/auth/login', 'POST', { username: 'cloud_review_sec', password: REVIEW_PW });
  const reviewUser = reviewLogin.data?.user || {};
  check(
    'Over-limit imported balances remain capped for spending',
    reviewLogin.status === 200 && reviewUser.coins === 20000 && reviewUser.hintsRemaining === 50,
    `status=${reviewLogin.status} coins=${reviewUser.coins} hints=${reviewUser.hintsRemaining}`
  );
  check(
    'Private balance/credential review metadata is never returned to clients',
    !JSON.stringify(reviewLogin.data).includes('45000') &&
      !JSON.stringify(reviewLogin.data).includes('reportedCoins') &&
      !JSON.stringify(reviewLogin.data).includes('credentialReviewRequired') &&
      !JSON.stringify(reviewLogin.data).includes('importedBalanceReview'),
    'response contains no review metadata'
  );

  // evil account balances (read through a fresh registration-independent path: the leaderboard/profile is public-safe)
  const pub = await call('/api/users');
  const pubList = Array.isArray(pub.data) ? pub.data : Object.values(pub.data?.users || pub.data || {});
  check('Public directory never exposes coins/e-mail', !JSON.stringify(pubList).includes('999999') && !JSON.stringify(pubList).includes('attacker@evil.test'));

  // ---------------------------------------------------------------- room injection
  const token = realLogin.data.authToken;
  const inj = await call('/api/rooms/claim-word', 'POST', { code: 'INJCT', word: 'قط', playerId: 'p1', username: REAL }, token);
  const injRoom = await call('/api/rooms/INJCT');
  check('Rooms are never recreated from room_cache rows', inj.status === 400 && injRoom.status === 404, `claim=${inj.status} room=${injRoom.status}`);

  // ---------------------------------------------------------------- hints & reset
  const me = await call(`/api/auth/me?username=${REAL}`, 'GET', null, token);
  let hints = me.data?.user?.hintsRemaining ?? 0;
  for (let i = 0; i < 10 && hints > 0; i++) {
    const r = await call('/api/hints/use', 'POST', { username: REAL, hintType: 'SINGLE_LETTER', requestId: `drain_${i}_${Date.now()}` }, token);
    hints = r.data?.hintsRemaining ?? hints;
  }
  check('Hint balance drained to 0 on the server', hints === 0, `hints=${hints}`);
  const coinsBefore = (await call(`/api/auth/me?username=${REAL}`, 'GET', null, token)).data?.user?.coins;
  const forged = await call('/api/hints/use', 'POST', { username: REAL, hintType: 'SINGLE_LETTER', clientHintsRemaining: 50, requestId: `forge_${Date.now()}` }, token);
  check(
    'clientHintsRemaining is ignored (hint paid with coins, balance not raised)',
    forged.status === 200 && forged.data?.hintsRemaining === 0 && forged.data?.coins === coinsBefore - 25,
    `hints=${forged.data?.hintsRemaining} coins=${coinsBefore}->${forged.data?.coins}`
  );

  const walletBefore = (await call(`/api/auth/me?username=${REAL}`, 'GET', null, token)).data?.user || {};
  const reset = await call('/api/progress/reset', 'POST', { username: REAL }, token);
  const afterReset = (await call(`/api/auth/me?username=${REAL}`, 'GET', null, token)).data?.user || {};
  check(
    'Restart stages («إعادة بدء المراحل») leaves coins and hints exactly as they were',
    reset.status === 200 && afterReset.hintsRemaining === walletBefore.hintsRemaining && afterReset.coins === walletBefore.coins,
    `status=${reset.status} hints=${walletBefore.hintsRemaining}->${afterReset.hintsRemaining} coins=${walletBefore.coins}->${afterReset.coins}`
  );
} catch (err) {
  failed++;
  console.error('❌ Security hardening test crashed:', err);
} finally {
  await stopServer();
  mock.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\nSecurity hardening: ${passed} passed, ${failed} failed`);
if (failures.length) console.log('Failures:', failures);
process.exit(failed ? 1 : 0);
