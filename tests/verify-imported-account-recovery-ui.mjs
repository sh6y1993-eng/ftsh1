/**
 * UI check for imported-account recovery (Playwright, real app + real server, temp data dir, mock Supabase).
 *
 * - Admin panel lists flagged accounts; issuing a recovery code and approving a held-back balance both need a note.
 * - A player whose imported password is untrusted sees the recovery panel (not "wrong password"), is NOT logged in,
 *   recovers with the support code, must choose a new password, and can then log in with it.
 *
 * Usage: node tests/verify-imported-account-recovery-ui.mjs   (needs the pre-installed Playwright Chromium)
 */
import http from 'node:http';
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

const mockRows = [
  { id: 'usr_ui_flagged', username: 'ui_flagged', password_hash: 'not-a-hash', coins: 500, hints_remaining: 4, xp: 210, level: 2 },
  { id: 'usr_ui_rich', username: 'ui_rich', password_hash: legacyClientHash('ui_rich', 'RichPass#2026'), coins: 45000, hints_remaining: 75, xp: 50, level: 1 }
];
const mock = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith('/rest/v1/profiles')) return res.writeHead(404).end('[]');
  if (req.method === 'GET') {
    let rows = mockRows;
    const u = url.searchParams.get('username');
    if (u && u.startsWith('eq.')) rows = rows.filter(r => r.username === u.slice(3));
    const off = Number(url.searchParams.get('offset') || 0);
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(rows.slice(off, off + 1000)));
  }
  req.resume();
  req.on('end', () => res.writeHead(201).end());
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-recovery-ui-'));
const dbFile = path.join(tmp, 'database.json');
const port = 3500 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
const ADMIN_SECRET = 'recovery_ui_admin_secret_123';
const env = { ...process.env };
for (const k of ['NODE_ENV', 'RENDER', 'RENDER_SERVICE_ID', 'RENDER_EXTERNAL_URL', 'PORT', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY', 'FATTESHHA_DISABLE_SUPABASE_HYDRATION']) delete env[k];
Object.assign(env, {
  NODE_ENV: 'development',
  PORT: String(port),
  FATTESHHA_DATA_DIR: tmp,
  FATTESHHA_ALLOW_INITIAL_DATABASE_BOOT: '1',
  FATTESHHA_AUTH_SECRET: 'recovery_ui_test_secret_1234567890',
  FATTESHHA_ADMIN_SECRET: ADMIN_SECRET,
  SUPABASE_URL: `http://127.0.0.1:${mock.address().port}`,
  SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role-key-for-tests'
});
const server = spawn('node', ['--import', 'tsx', 'server.ts'], { cwd: ROOT_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '';
server.stdout.on('data', d => (logs += d));
server.stderr.on('data', d => (logs += d));
const readDb = () => JSON.parse(fs.readFileSync(dbFile, 'utf-8'));

async function openLogin(page) {
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const start = page.getByText('ابدأ اللعب الآن');
  await start.waitFor({ timeout: 45000 });
  await start.click();
  const cred = page.getByText('متابعة بإسم المستخدم وكلمة المرور');
  await cred.waitFor({ timeout: 30000 });
  await cred.click();
}
async function submitLogin(page, username, password) {
  await page.getByPlaceholder('اسم المستخدم').fill(username);
  await page.getByPlaceholder('كلمة المرور').fill(password);
  await page.getByRole('button', { name: 'متابعة بالحساب' }).click();
}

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
  await sleep(2500); // startup hydration imports the mock rows
  check('Setup: flagged account imported', readDb().users.ui_flagged?.credentialReviewRequired === true);

  browser = await chromium.launch();

  // ---------------------------------------------------------------- admin panel
  const adminPage = await browser.newPage({ viewport: { width: 900, height: 1200 } });
  adminPage.on('dialog', d => d.accept());
  await adminPage.goto(`${base}/?admin=moderation`, { waitUntil: 'domcontentloaded' });
  await adminPage.getByPlaceholder('FATTESHHA_ADMIN_SECRET').fill(ADMIN_SECRET);
  await adminPage.locator('form button[type="submit"]').click();
  const panel = adminPage.getByTestId('imported-reviews-panel');
  await panel.waitFor({ timeout: 30000 });
  await adminPage.getByTestId('review-ui_flagged').waitFor({ timeout: 15000 });
  check('A1. Panel lists the flagged account and the held-back balance', (await adminPage.getByTestId('review-ui_rich').count()) === 1 && (await adminPage.getByTestId('review-ui_rich').innerText()).includes('45000'));

  const flaggedCard = adminPage.getByTestId('review-ui_flagged');
  await flaggedCard.getByRole('button', { name: 'إصدار رمز استعادة' }).click();
  await sleep(800);
  check('A2. Issuing without a note is blocked', (await adminPage.getByTestId('issued-code').count()) === 0 && !readDb().users.ui_flagged.activeRecoveryNonce);
  await flaggedCard.locator('textarea').fill('Ticket 55: owner verified with purchase receipt');
  await flaggedCard.getByRole('button', { name: 'إصدار رمز استعادة' }).click();
  await adminPage.getByTestId('issued-code').waitFor({ timeout: 10000 });
  const code = (await adminPage.getByTestId('issued-code').locator('code').innerText()).trim();
  check('A3. Code shown once to the admin', /^FTS-REC\./.test(code));
  check('A4. Issue audited without the code', (readDb().adminAuditLog || []).some(a => a.action === 'ISSUE_RECOVERY_CODE') && !JSON.stringify(readDb().adminAuditLog).includes(code));
  if (SHOT_DIR) await adminPage.screenshot({ path: path.join(SHOT_DIR, 'admin-imported-reviews.png'), fullPage: true });

  const richCard = adminPage.getByTestId('review-ui_rich');
  await richCard.locator('textarea').fill('Matched with purchase records');
  await richCard.getByRole('button', { name: 'موافقة على الرصيد المحجوز' }).click();
  await adminPage.getByText('تمت الموافقة').waitFor({ timeout: 10000 });
  const rich = readDb().users.ui_rich;
  check('A5. Approval from the panel adds only the held-back excess', rich.coins === 45000 && rich.hintsRemaining === 75, `coins=${rich.coins} hints=${rich.hintsRemaining}`);

  // ---------------------------------------------------------------- player: untrusted password → recovery
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();
  await openLogin(page);
  await submitLogin(page, 'ui_flagged', 'not-a-hash');
  const recPanel = page.getByTestId('recovery-required-panel');
  await recPanel.waitFor({ timeout: 15000 });
  check('P1. Untrusted password shows the recovery panel', (await recPanel.innerText()).includes('يحتاج استعادة موثقة'));
  const activeAfterFail = await page.evaluate(() => localStorage.getItem('fatteshha_active_user'));
  check('P2. Player is NOT logged in by the untrusted password', activeAfterFail !== 'ui_flagged', `active=${activeAfterFail}`);
  if (SHOT_DIR) await page.screenshot({ path: path.join(SHOT_DIR, 'recovery-required.png') });

  await page.getByTestId('recovery-code-input').fill('FTS-REC.bad.code');
  await page.getByTestId('recovery-code-submit').click();
  await page.waitForTimeout(1500);
  check('P3. A bad code shows an error and does not log in', (await recPanel.innerText()).includes('غير صالح') && (await page.evaluate(() => localStorage.getItem('fatteshha_active_user'))) !== 'ui_flagged');

  await page.getByTestId('recovery-code-input').fill(code);
  await page.getByTestId('recovery-code-submit').click();
  const pwDialog = page.getByRole('dialog', { name: 'اختر كلمة مرور جديدة' });
  await pwDialog.waitFor({ timeout: 20000 });
  check('P4. After the support code the player must choose a new password', true);
  if (SHOT_DIR) await page.screenshot({ path: path.join(SHOT_DIR, 'set-new-password.png') });

  await page.getByTestId('new-password').fill('Owner#2026ui');
  await page.getByTestId('confirm-password').fill('Different#1');
  await page.getByTestId('save-new-password').click();
  await page.waitForTimeout(500);
  check('P5. Mismatched confirmation is refused', (await pwDialog.innerText()).includes('غير متطابقتين') && readDb().users.ui_flagged.credentialReviewRequired === true);
  await page.getByTestId('confirm-password').fill('Owner#2026ui');
  await page.getByTestId('save-new-password').click();
  await page.waitForFunction(() => !document.querySelector('[aria-labelledby="set-new-password-title"]'), null, { timeout: 15000 });
  const flaggedNow = readDb().users.ui_flagged;
  check('P6. Password saved on the server; flag cleared; progress kept', !flaggedNow.credentialReviewRequired && flaggedNow.xp === 210, `xp=${flaggedNow.xp}`);
  check('P7. Code is single-use', (await (await fetch(`${base}/api/auth/recover`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recoveryCode: code }) })).status) === 409);

  // ---------------------------------------------------------------- new device: log in with the new password
  const ctx2 = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page2 = await ctx2.newPage();
  await openLogin(page2);
  await submitLogin(page2, 'ui_flagged', 'Owner#2026ui');
  await page2.waitForFunction(() => localStorage.getItem('fatteshha_active_user') === 'ui_flagged', null, { timeout: 20000 });
  await page2.waitForTimeout(1500);
  check('P8. New password logs in on another device, no password prompt', (await page2.locator('[aria-labelledby="set-new-password-title"]').count()) === 0);
} catch (err) {
  failed++;
  failures.push('crash');
  console.error('❌ UI test crashed:', err, logs.slice(-800));
} finally {
  if (browser) await browser.close();
  server.kill('SIGKILL');
  mock.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nImported account recovery UI: ${passed} passed, ${failed} failed`);
if (failures.length) console.log('Failures:', failures);
process.exit(failed ? 1 : 0);
