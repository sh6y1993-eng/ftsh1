/**
 * Sign in with Apple account-linking verification.
 *
 * Runs the real /api/auth/apple handler with tokens signed by a TEST key (the JWKS fetch is redirected by
 * tests/helpers/mock-apple-jwks.mjs). Checks that an Apple ID can only reach the account that belongs to it:
 *   - an Apple ID whose e-mail prefix equals another player's username does NOT get that account (takeover)
 *   - the same Apple ID always returns to its own account
 *   - an account whose e-mail equals the Apple-verified e-mail stays linked (continuity for existing players)
 *   - tokens for the wrong audience / bad signature are rejected
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'} ${name}${detail ? ` -> ${detail}` : ''}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'test-kid', alg: 'RS256', use: 'sig' };
const other = await generateKeyPair('RS256');

async function appleToken({ sub, email, aud = 'com.fatteshha.kuwaitgame', key = privateKey }) {
  return new SignJWT({ email, email_verified: true })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-kid' })
    .setIssuer('https://appleid.apple.com')
    .setAudience(aud)
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(key);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-apple-'));
const port = 3600 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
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
const child = spawn('node', ['--import', 'tsx', '--import', './tests/helpers/mock-apple-jwks.mjs', 'server.ts'], {
  cwd: ROOT_DIR,
  env,
  stdio: ['ignore', 'pipe', 'pipe']
});
let logs = '';
child.stdout.on('data', d => (logs += d));
child.stderr.on('data', d => (logs += d));

async function call(route, body) {
  const res = await fetch(`${base}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    // ignore
  }
  return { status: res.status, data };
}

try {
  let up = false;
  for (let i = 0; i < 80 && !up; i++) {
    try {
      up = (await fetch(`${base}/health`)).ok;
    } catch {
      // not up yet
    }
    if (!up) await sleep(250);
  }
  if (!up) throw new Error(`server did not start\n${logs.slice(-1500)}`);

  const victim = await call('/api/auth/register', { username: 'victim_apple', displayName: 'ضحية', password: 'VictimPass#2026' });
  check('Victim password account created', victim.status === 200, `status=${victim.status}`);
  const linked = await call('/api/auth/register', {
    username: 'linked_player',
    displayName: 'مرتبط',
    password: 'LinkedPass#2026',
    email: 'linked.player@icloud.com'
  });
  check('Player with an e-mail on file created', linked.status === 200, `status=${linked.status}`);

  // Attacker: Apple ID whose e-mail prefix equals the victim's username
  const attack = await call('/api/auth/apple', { identityToken: await appleToken({ sub: '000111.attacker.sub', email: 'victim_apple@attacker.test' }) });
  check('Apple sign-in with a different Apple ID succeeds', attack.status === 200, `status=${attack.status}`);
  check(
    'Takeover blocked: e-mail prefix does NOT give access to the account "victim_apple"',
    attack.data?.user?.username && attack.data.user.username !== 'victim_apple',
    `got=${attack.data?.user?.username}`
  );

  const again = await call('/api/auth/apple', { identityToken: await appleToken({ sub: '000111.attacker.sub', email: 'victim_apple@attacker.test' }) });
  check('Same Apple ID returns to its own account', again.data?.user?.username === attack.data?.user?.username, `got=${again.data?.user?.username}`);

  const cont = await call('/api/auth/apple', { identityToken: await appleToken({ sub: '000222.linked.sub', email: 'linked.player@icloud.com' }) });
  check('Account with the same Apple-verified e-mail stays linked', cont.data?.user?.username === 'linked_player', `got=${cont.data?.user?.username}`);
  const cont2 = await call('/api/auth/apple', { identityToken: await appleToken({ sub: '000222.linked.sub', email: 'relay@privaterelay.appleid.com' }) });
  check('Linked Apple ID keeps reaching the account even if the e-mail changes (appleSub)', cont2.data?.user?.username === 'linked_player', `got=${cont2.data?.user?.username}`);

  const badAud = await call('/api/auth/apple', { identityToken: await appleToken({ sub: 'x', email: 'a@b.c', aud: 'com.other.app' }) });
  check('Token for another app (audience) rejected', badAud.status === 401, `status=${badAud.status}`);
  const badSig = await call('/api/auth/apple', { identityToken: await appleToken({ sub: 'x', email: 'a@b.c', key: other.privateKey }) });
  check('Token with a forged signature rejected', badSig.status === 401, `status=${badSig.status}`);

  const victimLogin = await call('/api/auth/login', { username: 'victim_apple', password: 'VictimPass#2026' });
  check('Victim still owns and can log into their account', victimLogin.status === 200, `status=${victimLogin.status}`);
} catch (err) {
  failed++;
  console.error('❌ Apple linking test crashed:', err);
} finally {
  child.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nApple sign-in linking: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
