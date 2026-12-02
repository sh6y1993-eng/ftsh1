/**
 * App 1.2: when the server answers ACCOUNT_NOT_FOUND, the device forgets that account and returns to sign-in.
 * Other failures (network error, unrelated 404) must NOT wipe local data.
 *
 * Playwright + real app + real server on a temp data dir (fake data). Usage: node tests/verify-account-not-found-ui.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-anf-ui-'));
const port = 3100 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env };
for (const k of ['NODE_ENV', 'RENDER', 'RENDER_SERVICE_ID', 'RENDER_EXTERNAL_URL', 'PORT', 'SUPABASE_SERVICE_ROLE_KEY', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']) delete env[k];
Object.assign(env, {
  NODE_ENV: 'development',
  PORT: String(port),
  FATTESHHA_DATA_DIR: tmp,
  FATTESHHA_ALLOW_INITIAL_DATABASE_BOOT: '1',
  FATTESHHA_AUTH_SECRET: 'anf_ui_test_secret_1234567890',
  FATTESHHA_ADMIN_SECRET: 'anf_ui_admin_secret_123',
  FATTESHHA_DISABLE_SUPABASE_HYDRATION: '1'
});
const server = spawn('node', ['--import', 'tsx', 'server.ts'], { cwd: ROOT_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '';
server.stdout.on('data', d => (logs += d));
server.stderr.on('data', d => (logs += d));

async function call(route, method = 'GET', body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['x-auth-token'] = token;
  }
  const res = await fetch(`${base}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

async function openWithAccount(browser, user, token, routeHandler) {
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  if (routeHandler) await page.route('**/api/auth/**', routeHandler);
  await page.addInitScript(
    ([u, tok]) => {
      if (sessionStorage.getItem('__seeded')) return;
      sessionStorage.setItem('__seeded', '1');
      localStorage.setItem('fatteshha_users_db_v1', JSON.stringify({ [u.username]: { ...u, authToken: tok } }));
      localStorage.setItem('fatteshha_auth_tokens_v1', JSON.stringify({ [u.username]: tok }));
      localStorage.setItem('fatteshha_auth_passwords_v1', JSON.stringify({ [u.username]: 'fts_pw_0000000000000000' }));
      localStorage.setItem('fatteshha_active_user', u.username);
      localStorage.setItem('fatteshha_active_token', tok);
    },
    [user, token]
  );
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  // The splash «ابدأ اللعب الآن» button appears only on some boot paths; click it when present
  const start = page.getByText('ابدأ اللعب الآن');
  try {
    await start.waitFor({ timeout: 15000 });
    await start.click();
  } catch {
    // no splash button on this path
  }
  return page;
}
const localState = (page, username) =>
  page.evaluate(u => {
    const get = k => JSON.parse(localStorage.getItem(k) || '{}');
    return {
      inUsers: u in get('fatteshha_users_db_v1'),
      inTokens: u in get('fatteshha_auth_tokens_v1'),
      inPasswords: u in get('fatteshha_auth_passwords_v1'),
      active: localStorage.getItem('fatteshha_active_user')
    };
  }, username);

let browser;
try {
  let up = false;
  for (let i = 0; i < 120 && !up; i++) {
    try {
      up = (await fetch(`${base}/health`)).ok;
    } catch {
      // not up yet
    }
    if (!up) await sleep(250);
  }
  if (!up) throw new Error(`server did not start\n${logs.slice(-1500)}`);
  browser = await chromium.launch();

  // ---------------------------------------------------------------- A) deleted account on the device
  const reg = await call('/api/auth/register', 'POST', { username: 'ui_deleted', displayName: 'محذوف', password: 'UiDel#2026x' });
  const delUser = (await call('/api/auth/me?username=ui_deleted', 'GET', null, reg.data.authToken)).data.user;
  await call('/api/auth/delete-account', 'POST', { username: 'ui_deleted', confirmDelete: 'DELETE' }, reg.data.authToken);
  const pageA = await openWithAccount(browser, delUser, reg.data.authToken);
  let wiped = false;
  for (let i = 0; i < 40 && !wiped; i++) {
    await sleep(500);
    const st = await localState(pageA, 'ui_deleted');
    wiped = !st.inUsers && !st.inTokens && !st.inPasswords && st.active !== 'ui_deleted';
  }
  const stA = await localState(pageA, 'ui_deleted');
  check('A1. Local profile, token, cached password and active session of the deleted account are removed', wiped, JSON.stringify(stA));
  const bodyA = await pageA.locator('body').innerText();
  check('A2. The player is back on sign-in with the explanation', bodyA.includes('هذا الحساب لم يعد موجوداً'));
  check('A3. The deleted account is not re-created on the server', (await call('/api/auth/login', 'POST', { username: 'ui_deleted', password: 'UiDel#2026x' })).status === 404);
  await pageA.close();

  // ---------------------------------------------------------------- B) network failure must not wipe
  const regB = await call('/api/auth/register', 'POST', { username: 'ui_offline', displayName: 'غير متصل', password: 'UiOff#2026x' });
  const userB = (await call('/api/auth/me?username=ui_offline', 'GET', null, regB.data.authToken)).data.user;
  const pageB = await openWithAccount(browser, userB, regB.data.authToken, route => route.abort('failed'));
  await sleep(6000);
  const stB = await localState(pageB, 'ui_offline');
  check('B. Network error on /api/auth/* keeps the local account', stB.inUsers && stB.inTokens && stB.active === 'ui_offline', JSON.stringify(stB));
  await pageB.close();

  // ---------------------------------------------------------------- C) unrelated 404 must not wipe
  const pageC = await openWithAccount(browser, userB, regB.data.authToken, route =>
    route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'الغرفة غير موجودة' }) })
  );
  await sleep(6000);
  const stC = await localState(pageC, 'ui_offline');
  check('C. A 404 without ACCOUNT_NOT_FOUND keeps the local account', stC.inUsers && stC.inTokens && stC.active === 'ui_offline', JSON.stringify(stC));
  await pageC.close();

  // ---------------------------------------------------------------- D) valid account keeps working
  const pageD = await openWithAccount(browser, userB, regB.data.authToken);
  await sleep(6000);
  const stD = await localState(pageD, 'ui_offline');
  check('D. A valid account is not affected', stD.inUsers && stD.inTokens && stD.active === 'ui_offline', JSON.stringify(stD));
  await pageD.close();
} catch (err) {
  failed++;
  failures.push('crash');
  console.error('❌ UI test crashed:', err);
} finally {
  if (browser) await browser.close();
  server.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nAccount-not-found UI: ${passed} passed, ${failed} failed`);
if (failures.length) console.log('Failures:', failures);
process.exit(failed ? 1 : 0);
