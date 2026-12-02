/**
 * UI check for «إعادة بدء المراحل» (Playwright, real app + real server on a temp data dir).
 *
 * - The button shows the new name; the old «تصفير» labels are gone.
 * - The confirmation dialog shows the approved text and the two buttons.
 * - «إلغاء» sends NO request and changes nothing.
 * - «إعادة بدء المراحل» sends exactly one request; stages reset, coins/hints/level/XP unchanged,
 *   and the stages do not come back on the device after a reload.
 *
 * Usage: node tests/verify-restart-stages-ui.mjs   (needs the pre-installed Playwright Chromium)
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
const SHOT_DIR = process.env.FATTESHHA_UI_SHOT_DIR || '';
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-restart-ui-'));
const port = 3400 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env };
for (const k of ['NODE_ENV', 'RENDER', 'RENDER_SERVICE_ID', 'RENDER_EXTERNAL_URL', 'PORT', 'SUPABASE_SERVICE_ROLE_KEY', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']) delete env[k];
Object.assign(env, {
  NODE_ENV: 'development',
  PORT: String(port),
  FATTESHHA_DATA_DIR: tmp,
  FATTESHHA_ALLOW_INITIAL_DATABASE_BOOT: '1',
  FATTESHHA_AUTH_SECRET: 'restart_ui_test_secret_1234567890',
  FATTESHHA_ADMIN_SECRET: 'restart_ui_admin_secret_123',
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

const USER = 'ui_restart_tester';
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

  const reg = await call('/api/auth/register', 'POST', { username: USER, displayName: 'لاعب الواجهة', password: 'UiPass#2026x' });
  const token = reg.data.authToken;
  for (const lvl of [1, 2]) {
    const st = await call('/api/stage/start', 'POST', { username: USER, categoryId: 'kuwait_heritage', levelNumber: lvl }, token);
    for (const wp of st.data?.wordPlacements || []) {
      await call('/api/stage/verify-word', 'POST', { username: USER, sessionId: st.data.sessionId, word: wp.word }, token);
    }
    await call('/api/progress/complete-level', 'POST', { username: USER, sessionId: st.data.sessionId, categoryId: 'kuwait_heritage', levelNumber: lvl }, token);
  }
  const before = (await call(`/api/auth/me?username=${USER}`, 'GET', null, token)).data.user;
  check('Setup: player with completed stages', Object.keys(before.completedLevels || {}).length === 2, `coins=${before.coins}`);

  browser = await require('playwright').chromium.launch();
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  const resetRequests = [];
  page.on('request', req => {
    if (req.url().includes('/api/progress/reset')) resetRequests.push(req.method());
  });
  await page.addInitScript(
    ([user, tok]) => {
      if (sessionStorage.getItem('__seeded')) return;
      sessionStorage.setItem('__seeded', '1');
      localStorage.setItem('fatteshha_users_db_v1', JSON.stringify({ [user.username]: { ...user, authToken: tok } }));
      localStorage.setItem('fatteshha_auth_tokens_v1', JSON.stringify({ [user.username]: tok }));
      localStorage.setItem('fatteshha_active_user', user.username);
      localStorage.setItem('fatteshha_active_token', tok);
    },
    [before, token]
  );
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const startBtn = page.getByText('ابدأ اللعب الآن');
  await startBtn.waitFor({ timeout: 45000 });
  await startBtn.click();
  try {
    await page.waitForSelector('[title^="اضغط لعرض الملف الشخصي"]', { timeout: 45000 });
  } catch (err) {
    if (SHOT_DIR) await page.screenshot({ path: path.join(SHOT_DIR, 'restart-stages-debug.png') });
    console.log('DEBUG body:', (await page.locator('body').innerText()).slice(0, 600));
    throw err;
  }
  await page.click('[title^="اضغط لعرض الملف الشخصي"]');

  // The button lives in the collapsible «إحصائيات اللعب التفصيلية» section of the profile
  const statsToggle = page.getByText('إحصائيات اللعب التفصيلية');
  await statsToggle.waitFor({ timeout: 20000 });
  await statsToggle.click();
  const openBtn = page.getByRole('button', { name: 'إعادة بدء المراحل' });
  await openBtn.first().waitFor({ timeout: 20000 });
  check('UI-1. Profile shows the button «إعادة بدء المراحل»', (await openBtn.count()) >= 1);
  const bodyText = await page.locator('body').innerText();
  check('UI-2. The old «تصفير» label is gone', !bodyText.includes('تصفير نجوم') && !/(^|\s)تصفير(\s|$)/.test(bodyText));

  // ---- open, then cancel
  await openBtn.first().click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ timeout: 5000 });
  const dialogText = (await dialog.innerText()).replace(/\s+/g, ' ').trim();
  check('UI-3. Dialog title', dialogText.includes('هل تريد إعادة بدء المراحل؟'));
  check(
    'UI-4. Dialog shows the approved text',
    dialogText.includes(
      'ستعود المراحل والنجوم إلى البداية، بينما سيبقى حسابك ومستواك وخبرتك وعملاتك وتلميحاتك وإنجازاتك وانتصاراتك وخسائرك محفوظة كما هي.'
    ) && dialogText.includes('لن تفقد أي مشتريات أو ممتلكات حصلت عليها.')
  );
  check(
    'UI-5. Dialog has the two buttons «إعادة بدء المراحل» and «إلغاء»',
    (await dialog.getByRole('button', { name: 'إعادة بدء المراحل' }).count()) === 1 &&
      (await dialog.getByRole('button', { name: 'إلغاء' }).count()) === 1
  );
  if (SHOT_DIR) await page.screenshot({ path: path.join(SHOT_DIR, 'restart-stages-dialog.png') });
  await dialog.getByRole('button', { name: 'إلغاء' }).click();
  await sleep(1200);
  check('UI-6. «إلغاء» closes the dialog', (await page.getByRole('dialog').count()) === 0);
  check('UI-7. «إلغاء» sends no request', resetRequests.length === 0, `requests=${resetRequests.length}`);
  const afterCancel = (await call(`/api/auth/me?username=${USER}`, 'GET', null, token)).data.user;
  check('UI-8. «إلغاء» changes nothing on the server', JSON.stringify(afterCancel) === JSON.stringify(before));

  // ---- open, then confirm
  await openBtn.first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'إعادة بدء المراحل' }).click();
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), null, { timeout: 10000 });
  await sleep(800);
  check('UI-9. Confirm sends exactly one request', resetRequests.length === 1, `requests=${resetRequests.length}`);
  const afterConfirm = (await call(`/api/auth/me?username=${USER}`, 'GET', null, token)).data.user;
  check(
    'UI-10. Server: stages reset, coins/hints/level/XP unchanged',
    Object.keys(afterConfirm.completedLevels || {}).length === 0 &&
      afterConfirm.coins === before.coins &&
      afterConfirm.hintsRemaining === before.hintsRemaining &&
      afterConfirm.level === before.level &&
      afterConfirm.xp === before.xp,
    `coins=${afterConfirm.coins} level=${afterConfirm.level}`
  );
  const local = await page.evaluate(u => JSON.parse(localStorage.getItem('fatteshha_users_db_v1') || '{}')[u], USER);
  check(
    'UI-11. Device copy: stages reset and balances kept (no stale merge)',
    local && Object.keys(local.completedLevels || {}).length === 0 && local.coins === before.coins,
    `localStages=${Object.keys(local?.completedLevels || {}).length} localCoins=${local?.coins}`
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByText('ابدأ اللعب الآن').waitFor({ timeout: 45000 });
  await page.getByText('ابدأ اللعب الآن').click();
  await sleep(5000);
  const localAfterReload = await page.evaluate(u => JSON.parse(localStorage.getItem('fatteshha_users_db_v1') || '{}')[u], USER);
  check('UI-12. Stages do not come back after reloading the app', Object.keys(localAfterReload?.completedLevels || {}).length === 0);
} catch (err) {
  failed++;
  failures.push('crash');
  console.error('❌ UI test crashed:', err);
} finally {
  if (browser) await browser.close();
  server.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nRestart stages UI: ${passed} passed, ${failed} failed`);
if (failures.length) console.log('Failures:', failures);
process.exit(failed ? 1 : 0);
