/**
 * Sign in with Apple — account linking verification (V6).
 *
 * Approved rule: an Apple ID reaches an existing account ONLY through the Apple subject (`sub`) already bound
 * to it. The e-mail (prefix or exact match, verified or not) never links an account.
 *
 * Runs the real /api/auth/apple handler with tokens signed by a TEST key: the JWKS download is redirected by
 * tests/helpers/mock-apple-jwks.mjs (test-only preload, never loaded in production). Runs on a temp data dir.
 *
 * Usage: node tests/verify-apple-signin-linking.mjs
 */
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

// ------------------------------------------------------------------ test signing keys
const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'test-kid', alg: 'RS256', use: 'sig' };
const rogue = await generateKeyPair('RS256');

async function appleToken({
  sub,
  email,
  emailVerified = true,
  aud = 'com.fatteshha.kuwaitgame',
  iss = 'https://appleid.apple.com',
  key = privateKey,
  kid = 'test-kid',
  exp = '10m',
  nonce
}) {
  const claims = { email_verified: emailVerified };
  if (email) claims.email = email;
  if (nonce) claims.nonce = nonce;
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid })
    .setIssuer(iss)
    .setAudience(aud)
    .setSubject(sub)
    .setIssuedAt(Math.floor(Date.now() / 1000) - 60)
    .setExpirationTime(exp)
    .sign(key);
}

// ------------------------------------------------------------------ server lifecycle
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-apple-'));
const port = 3600 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
let child = null;

async function startServer() {
  const env = { ...process.env };
  for (const k of ['NODE_ENV', 'RENDER', 'RENDER_SERVICE_ID', 'RENDER_EXTERNAL_URL', 'PORT', 'SUPABASE_SERVICE_ROLE_KEY']) delete env[k];
  Object.assign(env, {
    NODE_ENV: 'development',
    PORT: String(port),
    FATTESHHA_DATA_DIR: tmp,
    FATTESHHA_ALLOW_INITIAL_DATABASE_BOOT: '1',
    FATTESHHA_AUTH_SECRET: 'apple_linking_test_secret_1234567890',
    FATTESHHA_ADMIN_SECRET: 'apple_linking_admin_secret_123',
    FATTESHHA_DISABLE_SUPABASE_HYDRATION: '1',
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
  await Promise.race([exited, sleep(6000)]);
  child = null;
}
async function call(route, body, method = 'POST', token) {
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
const apple = async opts => call('/api/auth/apple', { identityToken: await appleToken(opts), ...(opts.extra || {}) });
const userOf = r => r.data?.user?.username;

try {
  await startServer();

  // ---------------------------------------------------------------- existing (old) password accounts
  const victim = await call('/api/auth/register', { username: 'victim_apple', displayName: 'ضحية', password: 'VictimPass#2026' });
  const old = await call('/api/auth/register', {
    username: 'old_player',
    displayName: 'لاعب قديم',
    password: 'OldPass#2026',
    email: 'old.player@icloud.com'
  });
  check('Setup: two existing password accounts created', victim.status === 200 && old.status === 200);

  // ---------------------------------------------------------------- 1) pre-linked Apple ID -> correct account
  const SUB_A = '000111.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.0001';
  const firstA = await apple({ sub: SUB_A, email: 'a.user@icloud.com' });
  check('1a. First Apple sign-in creates a new account bound to its sub', firstA.status === 200 && Boolean(userOf(firstA)), `user=${userOf(firstA)}`);
  const againA = await apple({ sub: SUB_A, email: 'a.user@icloud.com' });
  check('1b. Pre-linked Apple ID returns to the same account', userOf(againA) === userOf(firstA), `got=${userOf(againA)}`);
  check('1c. Same account id on repeat sign-in', againA.data?.user?.id === firstA.data?.user?.id);

  // ---------------------------------------------------------------- 2) e-mail changes, sub stays
  const relay = await apple({ sub: SUB_A, email: 'xyz123@privaterelay.appleid.com' });
  check('2a. Changed Apple e-mail (relay) keeps the same account', userOf(relay) === userOf(firstA), `got=${userOf(relay)}`);
  const noEmail = await apple({ sub: SUB_A, email: undefined });
  check('2b. Token without e-mail keeps the same account', userOf(noEmail) === userOf(firstA), `got=${userOf(noEmail)}`);

  // ---------------------------------------------------------------- 3) Apple e-mail == old account e-mail -> NO link
  const SUB_B = '000222.bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.0002';
  const sameEmail = await apple({ sub: SUB_B, email: 'old.player@icloud.com', emailVerified: true });
  check(
    '3a. Verified Apple e-mail equal to an old account e-mail does NOT give that account',
    sameEmail.status === 200 && userOf(sameEmail) !== 'old_player',
    `got=${userOf(sameEmail)}`
  );
  const sameEmailUpper = await apple({ sub: '000222.bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.0003', email: 'OLD.Player@iCloud.com' });
  check('3b. Case/format variants of the e-mail do NOT link either', userOf(sameEmailUpper) !== 'old_player', `got=${userOf(sameEmailUpper)}`);
  const oldLogin = await call('/api/auth/login', { username: 'old_player', password: 'OldPass#2026' });
  check(
    '3c. Old account untouched: still logs in, no Apple sub bound, e-mail unchanged',
    oldLogin.status === 200 && !oldLogin.data?.user?.appleSub && oldLogin.data?.user?.email === 'old.player@icloud.com',
    `status=${oldLogin.status} appleSub=${oldLogin.data?.user?.appleSub || '-'}`
  );

  // ---------------------------------------------------------------- 4) non-matching e-mail -> no link
  const SUB_C = '000333.cccccccccccccccccccccccccccccccc.0004';
  const other = await apple({ sub: SUB_C, email: 'someone.else@gmail.com' });
  check('4. Non-matching e-mail creates its own account, links nothing', other.status === 200 && !['old_player', 'victim_apple'].includes(userOf(other)), `got=${userOf(other)}`);

  // ---------------------------------------------------------------- 5) new sub never auto-links to an old account
  const SUB_D = '000444.dddddddddddddddddddddddddddddddd.0005';
  const prefix = await apple({ sub: SUB_D, email: 'victim_apple@attacker.test' });
  check('5a. E-mail prefix equal to a username does NOT give that account (takeover)', userOf(prefix) !== 'victim_apple', `got=${userOf(prefix)}`);
  const prefix2 = await apple({ sub: '000444.dddddddddddddddddddddddddddddddd.0006', email: 'old_player@gmail.com' });
  check('5b. Prefix match against a second account also blocked', userOf(prefix2) !== 'old_player', `got=${userOf(prefix2)}`);
  // sub sharing the first 16 characters of SUB_A (legacy id = usr_apple_<first 16 chars>)
  const collide = await apple({ sub: '000111.aaaaaaaaaZZZZZZZZZZZZZZZZZZZZZZZ.0099', email: 'a.user@icloud.com' });
  check('5c. A different sub with the same id prefix does NOT reach the account of SUB_A', userOf(collide) !== userOf(firstA), `got=${userOf(collide)}`);
  const victimLogin = await call('/api/auth/login', { username: 'victim_apple', password: 'VictimPass#2026' });
  check('5d. Victim still owns their account (password login works)', victimLogin.status === 200);

  // ---------------------------------------------------------------- 6) invalid tokens rejected
  const forged = await apple({ sub: SUB_A, email: 'a.user@icloud.com', key: rogue.privateKey });
  check('6a. Token signed with a foreign key rejected', forged.status === 401, `status=${forged.status}`);
  const badAud = await apple({ sub: SUB_A, aud: 'com.other.app' });
  check('6b. Token for another app (audience) rejected', badAud.status === 401, `status=${badAud.status}`);
  const badIss = await apple({ sub: SUB_A, iss: 'https://evil.example.com' });
  check('6c. Token from another issuer rejected', badIss.status === 401, `status=${badIss.status}`);
  const expired = await apple({ sub: SUB_A, exp: Math.floor(Date.now() / 1000) - 30 });
  check('6d. Expired token rejected', expired.status === 401, `status=${expired.status}`);
  const unknownKid = await apple({ sub: SUB_A, kid: 'unknown-kid' });
  check('6e. Token with an unknown key id rejected', unknownKid.status === 401, `status=${unknownKid.status}`);
  const rawNonce = 'nonce-' + crypto.randomBytes(8).toString('hex');
  const nonceHash = crypto.createHash('sha256').update(rawNonce).digest('hex');
  const nonceBad = await call('/api/auth/apple', { identityToken: await appleToken({ sub: SUB_A, nonce: nonceHash }), nonce: 'different-nonce' });
  check('6f. Nonce mismatch rejected', nonceBad.status === 401, `status=${nonceBad.status}`);
  const nonceOk = await call('/api/auth/apple', { identityToken: await appleToken({ sub: SUB_A, nonce: nonceHash }), nonce: rawNonce });
  check('6g. Matching nonce accepted (same account)', nonceOk.status === 200 && userOf(nonceOk) === userOf(firstA), `status=${nonceOk.status}`);
  const garbage = await call('/api/auth/apple', { identityToken: 'not.a.jwt' });
  check('6h. Malformed token rejected', garbage.status === 401 || garbage.status === 400, `status=${garbage.status}`);
  const tampered = (await appleToken({ sub: SUB_A })).split('.');
  const payload = JSON.parse(Buffer.from(tampered[1], 'base64url').toString());
  payload.sub = SUB_B;
  tampered[1] = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const tamp = await call('/api/auth/apple', { identityToken: tampered.join('.') });
  check('6i. Token with a modified payload (signature mismatch) rejected', tamp.status === 401, `status=${tamp.status}`);

  // ---------------------------------------------------------------- 7) ownership-proof linking
  for (const route of ['/api/auth/link-apple', '/api/auth/apple/link', '/api/auth/link']) {
    const r = await call(route, { identityToken: await appleToken({ sub: SUB_B }), username: 'old_player', password: 'OldPass#2026' });
    check(`7. No linking endpoint exists (${route} -> 404)`, r.status === 404, `status=${r.status}`);
  }

  // ---------------------------------------------------------------- 8) no alternative e-mail paths
  const byEmailNoPw = await call('/api/auth/login', { username: 'old.player@icloud.com' });
  check('8a. Login by e-mail without password refused', byEmailNoPw.status === 400 || byEmailNoPw.status === 401, `status=${byEmailNoPw.status}`);
  const byEmailWrongPw = await call('/api/auth/login', { username: 'old.player@icloud.com', password: 'WrongPass#1' });
  check('8b. Login by e-mail with a wrong password refused', byEmailWrongPw.status === 401, `status=${byEmailWrongPw.status}`);
  const appleTokenForOld = sameEmail.data?.authToken;
  const crossMe = await call('/api/auth/me?username=old_player', null, 'GET', appleTokenForOld);
  check('8c. Session of the Apple account cannot read the old account', crossMe.status === 401 || crossMe.status === 403, `status=${crossMe.status}`);
  const syncSteal = await call('/api/auth/sync-account', { username: 'old_player', displayName: 'x', email: 'old.player@icloud.com' }, 'POST', appleTokenForOld);
  check('8d. sync-account with the matching e-mail cannot claim the old account', syncSteal.status === 401 || syncSteal.status === 403, `status=${syncSteal.status}`);
  const updSteal = await call('/api/profile/update', { username: 'old_player', displayName: 'مسروق' }, 'POST', appleTokenForOld);
  check('8e. Profile update of the old account with the Apple session refused', updSteal.status === 401 || updSteal.status === 403, `status=${updSteal.status}`);

  // ---------------------------------------------------------------- 9) username collision never overwrites an account
  const SUB_E = '000555.eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.0007';
  const expectedUsername = `apple_${SUB_E.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 18)}`.toLowerCase();
  const squat = await call('/api/auth/register', { username: expectedUsername, displayName: 'حاجز', password: 'SquatPass#2026' });
  const collideNew = await apple({ sub: SUB_E, email: 'e.user@icloud.com' });
  const squatLogin = await call('/api/auth/login', { username: expectedUsername, password: 'SquatPass#2026' });
  check(
    '9. New Apple account never overwrites an existing account with the same username',
    squat.status === 200 && collideNew.status === 200 && userOf(collideNew) !== expectedUsername && squatLogin.status === 200,
    `squat=${squat.status} apple=${userOf(collideNew)} squatLogin=${squatLogin.status}`
  );

  // ---------------------------------------------------------------- 10) legacy Apple account (created before appleSub existed)
  const SUB_L = '000666.ffffffffffffffffffffffffffffffff.0008';
  const legacyFirst = await apple({ sub: SUB_L, email: 'legacy@icloud.com' });
  await stopServer();
  const dbFile = path.join(tmp, 'database.json');
  const dbState = JSON.parse(fs.readFileSync(dbFile, 'utf-8'));
  // simulate an account created by the old code: no stored appleSub and the old id format usr_apple_<first 16 chars of sub>
  delete dbState.users[userOf(legacyFirst)].appleSub;
  dbState.users[userOf(legacyFirst)].id = `usr_apple_${SUB_L.slice(0, 16)}`;
  fs.writeFileSync(dbFile, JSON.stringify(dbState, null, 2));
  await startServer();
  const legacyAgain = await apple({ sub: SUB_L, email: 'changed@icloud.com' });
  check('10a. Legacy Apple account (no stored sub) still reached by its own sub', userOf(legacyAgain) === userOf(legacyFirst), `got=${userOf(legacyAgain)}`);
  // appleSub is server-only (never sent to the client), so read it from the server's database file
  const storedSub = JSON.parse(fs.readFileSync(dbFile, 'utf-8')).users[userOf(legacyFirst)]?.appleSub;
  check('10b. Its sub is now stored (appleSub backfilled)', storedSub === SUB_L);
  check('10b2. appleSub is not sent to the client', !('appleSub' in (legacyAgain.data?.user || {})));
  const afterRestart = await apple({ sub: SUB_A, email: 'a.user@icloud.com' });
  check('10c. Bindings survive a server restart', userOf(afterRestart) === userOf(firstA), `got=${userOf(afterRestart)}`);
} catch (err) {
  failed++;
  failures.push('crash');
  console.error('❌ Apple linking test crashed:', err);
} finally {
  await stopServer();
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\nApple sign-in linking: ${passed} passed, ${failed} failed`);
if (failures.length) console.log('Failures:', failures);
process.exit(failed ? 1 : 0);
