/**
 * Demo account lockdown: spawns a server on a temp data dir with FATTESHHA_DEMO_LOCKDOWN=apply and checks that
 * the built-in demo accounts (still on the public default password) cannot log in and are hidden everywhere.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'} ${name}${detail ? ` -> ${detail}` : ''}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-demo-'));
const port = 3800 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env };
for (const k of ['NODE_ENV', 'RENDER', 'RENDER_SERVICE_ID', 'RENDER_EXTERNAL_URL', 'PORT']) delete env[k];
Object.assign(env, {
  NODE_ENV: 'development',
  PORT: String(port),
  FATTESHHA_DATA_DIR: tmp,
  FATTESHHA_ALLOW_INITIAL_DATABASE_BOOT: '1',
  FATTESHHA_AUTH_SECRET: 'demo_lockdown_test_secret_only_1234567890',
  FATTESHHA_ADMIN_SECRET: 'demo_lockdown_admin_secret_only_123',
  FATTESHHA_DISABLE_SUPABASE_HYDRATION: '1',
  FATTESHHA_DEMO_LOCKDOWN: 'apply'
});
const child = spawn('node', ['--import', 'tsx', 'server.ts'], { cwd: ROOT_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '';
child.stdout.on('data', d => { logs += d; });
child.stderr.on('data', d => { logs += d; });

async function call(route, method = 'GET', body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = {};
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

try {
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    try { up = (await fetch(`${base}/health`)).ok; } catch {}
    if (!up) await sleep(300);
  }
  check('Server boots with demo lockdown applied', up && /\[DEMO LOCKDOWN\] 5 demo account/.test(logs));

  const login = await call('/api/auth/login', 'POST', { username: 'ahmad_kwt', password: '123456' });
  check('Demo account cannot log in with the default password', login.status === 403 && login.data.code === 'ACCOUNT_LOCKED', `status=${login.status}`);

  const users = await call('/api/users');
  const list = Array.isArray(users.data) ? users.data : Object.values(users.data.users || users.data || {});
  check('Demo accounts hidden from the public directory', !JSON.stringify(list).includes('ahmad_kwt'));

  const lb = await call('/api/leaderboard');
  check('Demo accounts hidden from the leaderboard', !JSON.stringify(lb.data).includes('ahmad_kwt'));

  const reg = await call('/api/auth/register', 'POST', { username: `real_${Date.now().toString(36)}`, displayName: 'لاعب', password: 'StrongPass#2026_x1' });
  const token = reg.data.authToken;
  check('Real players can still register', Boolean(token));
  const search = await call('/api/friends/search?q=ahmad_kwt', 'GET', null, token);
  check('Demo accounts hidden from friend search', search.status === 200 && !search.data.results?.some(r => r.username === 'ahmad_kwt'));
  const req = await call('/api/friends/request', 'POST', { username: reg.data.user?.username, friendUsername: 'ahmad_kwt' }, token);
  check('Friend requests to demo accounts are refused', req.status === 404, `status=${req.status}`);

  const dbFile = JSON.parse(fs.readFileSync(path.join(tmp, 'database.json'), 'utf-8'));
  check('Demo account data is kept (not deleted)', Boolean(dbFile.users?.ahmad_kwt));
} finally {
  child.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nDemo lockdown: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
