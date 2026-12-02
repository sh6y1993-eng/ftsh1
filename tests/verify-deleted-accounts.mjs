/**
 * Deleted accounts never come back, and a new account with the same name inherits nothing.
 *
 * Runs its own server on a temp data dir, against a MOCK Supabase that still holds rows for the deleted
 * accounts, and with test-signed Apple tokens (tests/helpers/mock-apple-jwks.mjs). Fake data only.
 *
 * Usage: node tests/verify-deleted-accounts.mjs
 */
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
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

// ------------------------------------------------------------------ mock Supabase (still has deleted rows)
let mockRows = [];
const mock = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'GET') {
    let rows = mockRows;
    const u = url.searchParams.get('username');
    if (u?.startsWith('eq.')) rows = rows.filter(r => r.username === u.slice(3));
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(rows));
    return;
  }
  req.resume();
  req.on('end', () => res.writeHead(204).end());
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const mockUrl = `http://127.0.0.1:${mock.address().port}`;

// ------------------------------------------------------------------ Apple test keys
const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'test-kid', alg: 'RS256', use: 'sig' };
const appleToken = sub =>
  new SignJWT({ email: `${sub.slice(0, 6)}@privaterelay.appleid.com`, email_verified: true })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-kid' })
    .setIssuer('https://appleid.apple.com')
    .setAudience('com.fatteshha.kuwaitgame')
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(privateKey);

// ------------------------------------------------------------------ server
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-deleted-'));
const port = 3200 + Math.floor(Math.random() * 90);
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
    FATTESHHA_AUTH_SECRET: 'deleted_accounts_test_secret_1234567890',
    FATTESHHA_ADMIN_SECRET: 'deleted_accounts_admin_secret_123',
    SUPABASE_URL: mockUrl,
    SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role-key',
    FATTESHHA_TEST_APPLE_JWKS: JSON.stringify({ keys: [jwk] })
  });
  child = spawn('node', ['--import', 'tsx', '--import', './tests/helpers/mock-apple-jwks.mjs', 'server.ts'], {
    cwd: ROOT_DIR,
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let logs = '';
  child.stdout.on('data', d => (logs += d));
  child.stderr.on('data', d => (logs += d));
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/health`)).ok) {
        await sleep(1200); // let startup hydration finish
        return;
      }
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
async function call(route, method = 'GET', body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['x-auth-token'] = token;
  }
  const res = await fetch(`${base}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const dbUsers = () => JSON.parse(fs.readFileSync(path.join(tmp, 'database.json'), 'utf-8')).users;
const tombstones = () => JSON.parse(fs.readFileSync(path.join(tmp, 'database.json'), 'utf-8')).deletedUsernames || [];
const notFound = r => r.status === 401 && r.data?.code === 'ACCOUNT_NOT_FOUND';

function wsPresence(token, username) {
  return new Promise(resolve => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
    const msgs = [];
    ws.on('message', b => {
      try {
        msgs.push(JSON.parse(b.toString()));
      } catch {
        // ignore
      }
    });
    ws.on('open', () => ws.send(JSON.stringify({ type: 'REGISTER_PRESENCE', authToken: token, payload: { username } })));
    ws.on('error', () => resolve({ accepted: false, msgs }));
    setTimeout(() => {
      const accepted = msgs.some(m => m.type === 'FRIENDS_PRESENCE_UPDATED');
      ws.close();
      resolve({ accepted, msgs });
    }, 1500);
  });
}

const PW = 'DeletedPass#2026';
try {
  await startServer();

  // ---------------------------------------------------------------- setup
  const alice = await call('/api/auth/register', 'POST', { username: 'alice_del', displayName: 'أليس', password: PW });
  const bob = await call('/api/auth/register', 'POST', { username: 'bob_keep', displayName: 'بوب', password: PW });
  const oldAliceToken = alice.data.authToken;
  const bobToken = bob.data.authToken;
  const oldAliceId = alice.data.user?.id;
  // friendship + progress on the old account
  await call('/api/friends/request', 'POST', { username: 'bob_keep', friendUsername: 'alice_del' }, bobToken);
  await call('/api/friends/requests/accept', 'POST', { username: 'alice_del', fromUsername: 'bob_keep' }, oldAliceToken);
  const st = await call('/api/stage/start', 'POST', { username: 'alice_del', categoryId: 'kuwait_heritage', levelNumber: 1 }, oldAliceToken);
  for (const wp of st.data?.wordPlacements || []) {
    await call('/api/stage/verify-word', 'POST', { username: 'alice_del', sessionId: st.data.sessionId, word: wp.word }, oldAliceToken);
  }
  await call('/api/progress/complete-level', 'POST', { username: 'alice_del', sessionId: st.data.sessionId, categoryId: 'kuwait_heritage', levelNumber: 1 }, oldAliceToken);
  const aliceBefore = (await call('/api/auth/me?username=alice_del', 'GET', null, oldAliceToken)).data.user;
  check(
    'Setup: old account has progress and a friend',
    Object.keys(aliceBefore?.completedLevels || {}).length === 1 && (aliceBefore?.friends || []).includes('bob_keep'),
    `id=${oldAliceId} stages=${Object.keys(aliceBefore?.completedLevels || {}).length} friends=${JSON.stringify(aliceBefore?.friends)}`
  );

  // Supabase still has a row for the account (e.g. never cleaned)
  mockRows = [
    { id: oldAliceId, username: 'alice_del', coins: 77777, hints_remaining: 40, level: 9, xp: 5000, password_hash: legacyClientHash('alice_del', PW), completed_levels: { kuwait_heritage_1: { stars: 3, score: 900 } } }
  ];

  // ---------------------------------------------------------------- delete
  const del = await call('/api/auth/delete-account', 'POST', { username: 'alice_del', confirmDelete: 'DELETE' }, oldAliceToken);
  check('Delete: account deleted and tombstoned', del.status === 200 && !dbUsers().alice_del && tombstones().includes('alice_del'), `status=${del.status}`);

  // 1) sessions are bound to the account id
  check('1a. Old token on /api/auth/me -> 401 ACCOUNT_NOT_FOUND', notFound(await call('/api/auth/me?username=alice_del', 'GET', null, oldAliceToken)));
  check('1b. Old token on a game endpoint -> ACCOUNT_NOT_FOUND', notFound(await call('/api/hints/use', 'POST', { username: 'alice_del', hintType: 'SINGLE_LETTER', requestId: 'h1' }, oldAliceToken)));
  check('1c. Old token rejected on the presence WebSocket', !(await wsPresence(oldAliceToken, 'alice_del')).accepted);

  // 2) old devices cannot re-create the account
  const devSync = await call('/api/auth/sync-account', 'POST', {
    username: 'alice_del', displayName: 'أليس', id: oldAliceId, coins: 99999, hintsRemaining: 99, xp: 9999, completedLevels: aliceBefore.completedLevels, authToken: oldAliceToken
  }, oldAliceToken);
  check('2a. Old device sync with its old session -> ACCOUNT_NOT_FOUND, not re-created', notFound(devSync) && !dbUsers().alice_del, `status=${devSync.status} code=${devSync.data?.code}`);
  const devSyncNoTok = await call('/api/auth/sync-account', 'POST', { username: 'alice_del', displayName: 'أليس', id: oldAliceId, passwordHash: legacyClientHash('alice_del', PW) });
  check('2b. Old device sync without session (client hash) -> not re-created', notFound(devSyncNoTok) && !dbUsers().alice_del, `status=${devSyncNoTok.status}`);
  const devSyncPw = await call('/api/auth/sync-account', 'POST', { username: 'alice_del', displayName: 'أليس', password: PW });
  check('2c. Sync with the old password -> not re-created', notFound(devSyncPw) && !dbUsers().alice_del, `status=${devSyncPw.status}`);

  // 3) never re-imported from Supabase
  const login = await call('/api/auth/login', 'POST', { username: 'alice_del', password: PW });
  check('3a. Login with the old password is refused (Supabase row ignored)', login.status === 404 && !dbUsers().alice_del, `status=${login.status}`);
  await stopServer();
  await startServer();
  check('3b. Server restart (startup import from Supabase) does not bring it back', !dbUsers().alice_del && tombstones().includes('alice_del'));
  check('3c. Old token still refused after restart', notFound(await call('/api/auth/me?username=alice_del', 'GET', null, oldAliceToken)));
  const bobAfterRestart = await call('/api/auth/me?username=bob_keep', 'GET', null, bobToken);
  check('3d. Untouched accounts keep their sessions', bobAfterRestart.status === 200 && !(bobAfterRestart.data.user?.friends || []).includes('alice_del'));

  // 4) the name can be registered again, as a NEW account
  const reReg = await call('/api/auth/register', 'POST', { username: 'alice_del', displayName: 'أليس الجديدة', password: 'BrandNew#2026' });
  const newAlice = reReg.data.user || {};
  check('4a. The name can be registered again', reReg.status === 200 && Boolean(reReg.data.authToken), `status=${reReg.status}`);
  check('4b. New account has a new id', newAlice.id && newAlice.id !== oldAliceId, `old=${oldAliceId} new=${newAlice.id}`);
  check(
    '4c. New account inherits no data (stages, friends, Supabase coins/XP)',
    Object.keys(newAlice.completedLevels || {}).length === 0 &&
      (newAlice.friends || []).length === 0 &&
      newAlice.coins !== 77777 &&
      newAlice.xp === 0,
    `coins=${newAlice.coins} xp=${newAlice.xp}`
  );
  check('4d. Old token refused on the new account (/me)', notFound(await call('/api/auth/me?username=alice_del', 'GET', null, oldAliceToken)));
  check('4e. Old token cannot sync into the new account', notFound(await call('/api/auth/sync-account', 'POST', { username: 'alice_del', displayName: 'x', coins: 99999 }, oldAliceToken)));
  check('4f. Old token cannot change the new account profile', notFound(await call('/api/profile/update', 'POST', { username: 'alice_del', displayName: 'مسروق' }, oldAliceToken)));
  check('4g. Old token rejected on the WebSocket for the new account', !(await wsPresence(oldAliceToken, 'alice_del')).accepted);
  check('4h. New account session works', (await call('/api/auth/me?username=alice_del', 'GET', null, reReg.data.authToken)).status === 200);
  check('4i. Old password does not open the new account', (await call('/api/auth/login', 'POST', { username: 'alice_del', password: PW })).status === 401);
  const bobFriends = (await call('/api/auth/me?username=bob_keep', 'GET', null, bobToken)).data.user?.friends || [];
  check('4j. Old friendships do not attach to the new account', !bobFriends.includes('alice_del'));

  // 5) guest accounts
  const g1 = await call('/api/auth/guest', 'POST', { guestId: 'guest_device123', displayName: 'ضيف' });
  const gUser = g1.data.user?.username;
  const gTok = g1.data.authToken;
  await call('/api/auth/delete-account', 'POST', { username: gUser, confirmDelete: 'DELETE' }, gTok);
  const g2 = await call('/api/auth/guest', 'POST', { guestId: 'guest_device123', displayName: 'ضيف' }, gTok);
  check('5a. Device with a deleted guest id gets a NEW guest account', g2.status === 200 && g2.data.user?.username && g2.data.user.username !== gUser, `old=${gUser} new=${g2.data.user?.username}`);
  check('5b. Deleted guest session refused', notFound(await call(`/api/auth/me?username=${gUser}`, 'GET', null, gTok)));

  // 6) Apple accounts
  const SUB = '000777.deleteddeleteddeleteddeleted.0001';
  const a1 = await call('/api/auth/apple', 'POST', { identityToken: await appleToken(SUB) });
  const a1Tok = a1.data.authToken;
  await call('/api/auth/delete-account', 'POST', { username: a1.data.user?.username, confirmDelete: 'DELETE' }, a1Tok);
  const a2 = await call('/api/auth/apple', 'POST', { identityToken: await appleToken(SUB) });
  check('6a. Same Apple ID after deletion gets a fresh account with a new id', a2.status === 200 && a2.data.user?.id !== a1.data.user?.id, `old=${a1.data.user?.id} new=${a2.data.user?.id}`);
  check('6b. Session of the deleted Apple account refused', notFound(await call(`/api/auth/me?username=${a2.data.user?.username}`, 'GET', null, a1Tok)));
  check('6c. New Apple account session works', (await call(`/api/auth/me?username=${a2.data.user?.username}`, 'GET', null, a2.data.authToken)).status === 200);
} catch (err) {
  failed++;
  failures.push('crash');
  console.error('❌ Deleted accounts test crashed:', err);
} finally {
  await stopServer();
  mock.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nDeleted accounts: ${passed} passed, ${failed} failed`);
if (failures.length) console.log('Failures:', failures);
process.exit(failed ? 1 : 0);
