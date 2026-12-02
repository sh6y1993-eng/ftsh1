/**
 * Account purge — failure & safety cases (fake data, temp server, mock Supabase).
 *
 *  1. Journal cannot be written  -> plan and every stage refuse to run (nothing changes).
 *  2. Excluded names that match nothing are reported (typo check).
 *  3. A name registered AFTER the plan is not tombstoned and its Supabase row is kept.
 *  4. A Supabase row whose username is not normalised (Mixed_Case) is really deleted.
 *  5. A delete that removes no row is reported as failed, not as success.
 *  6. A plan file edited on disk is refused; a validly re-signed but expired plan is refused.
 *  7. An opaque sb_secret_ service key is sent only as `apikey`, never as a bearer token.
 *  8. The protected account is byte-for-byte unchanged in the server DB and in Supabase.
 *
 * Usage: node tests/verify-account-purge-safety.mjs
 */
import http from 'node:http';
import crypto from 'node:crypto';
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
const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => ((o[k] = canon(v[k])), o), {}) : v);
const fp = v => crypto.createHash('sha256').update(JSON.stringify(canon(v))).digest('hex');

const AUTH_SECRET = 'purge_safety_secret_1234567890';
const SERVICE_KEY = 'sb_secret_mock_opaque_key_for_tests';

// ------------------------------------------------------------------ mock Supabase (PostgREST-like, case-sensitive eq)
let profiles = [];
const knobs = { swallowDeletesFor: new Set() };
const authHeaderSeen = [];
const mock = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  authHeaderSeen.push({ path: url.pathname, authorization: req.headers.authorization || null, apikey: req.headers.apikey || null });
  const send = (c, b) => res.writeHead(c, { 'Content-Type': 'application/json' }).end(b === undefined ? '' : JSON.stringify(b));
  if (url.pathname === '/rest/v1/profiles' && req.method === 'GET') {
    const off = Number(url.searchParams.get('offset') || 0);
    return send(200, profiles.slice(off, off + Number(url.searchParams.get('limit') || 1000)));
  }
  if (url.pathname === '/rest/v1/profiles' && req.method === 'DELETE') {
    const id = url.searchParams.get('id')?.replace(/^eq\./, '');
    const un = url.searchParams.get('username')?.replace(/^eq\./, '');
    if (knobs.swallowDeletesFor.has(id)) return send(200, []); // accepted but nothing deleted (e.g. RLS)
    const removed = profiles.filter(r => String(r.id) === id && r.username === un);
    profiles = profiles.filter(r => !(String(r.id) === id && r.username === un));
    return String(req.headers.prefer || '').includes('return=representation') ? send(200, removed) : send(204);
  }
  if (url.pathname === '/auth/v1/admin/users') return send(200, { users: [] });
  req.resume();
  req.on('end', () => send(201));
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const mockUrl = `http://127.0.0.1:${mock.address().port}`;

// ------------------------------------------------------------------ server
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-purge-safety-'));
const purgeDir = path.join(tmp, 'purge');
const port = 3900 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
const ADMIN = 'purge_safety_admin_123';
let child = null;
async function startServer() {
  const env = { ...process.env };
  for (const k of ['NODE_ENV', 'RENDER', 'RENDER_SERVICE_ID', 'RENDER_EXTERNAL_URL', 'PORT', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY']) delete env[k];
  Object.assign(env, {
    NODE_ENV: 'development',
    PORT: String(port),
    FATTESHHA_DATA_DIR: tmp,
    FATTESHHA_ALLOW_INITIAL_DATABASE_BOOT: '1',
    FATTESHHA_AUTH_SECRET: AUTH_SECRET,
    FATTESHHA_ADMIN_SECRET: ADMIN,
    FATTESHHA_DISABLE_SUPABASE_HYDRATION: '1',
    SUPABASE_URL: mockUrl,
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY
  });
  child = spawn('node', ['--import', 'tsx', 'server.ts'], { cwd: ROOT_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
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
async function call(route, method = 'GET', body, admin) {
  const headers = { 'Content-Type': 'application/json' };
  if (admin) headers['x-admin-token'] = admin;
  const res = await fetch(`${base}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const readDb = () => JSON.parse(fs.readFileSync(path.join(tmp, 'database.json'), 'utf-8'));
const login = async () => (await call('/api/admin/login', 'POST', { secret: ADMIN })).data.adminToken;
const exec = (admin, planId, stage, confirm) => call('/api/admin/accounts/purge/execute', 'POST', { planId, stage, confirm }, admin);
const journalFile = path.join(purgeDir, 'journal.jsonl');
const breakJournal = () => {
  fs.rmSync(journalFile, { recursive: true, force: true });
  fs.mkdirSync(journalFile, { recursive: true }); // a directory where the journal file should be
};
const fixJournal = () => fs.rmSync(journalFile, { recursive: true, force: true });

try {
  await startServer();
  for (const u of ['hodini', 'p1', 'p2']) await call('/api/auth/register', 'POST', { username: u, displayName: u, password: 'SafetyPass#2026' });
  const H = readDb().users.hodini;
  const hodiniFp = fp(H);
  profiles = [
    { id: H.id, username: 'hodini', coins: 1 },
    { id: 'cloud_1', username: 'cloud_1' },
    { id: 'cloud_2', username: 'cloud_2' },
    { id: 'mixed_1', username: 'Mixed_Case_User' },
    { id: 'late_cloud', username: 'late_user' },
    { id: 'swallow_1', username: 'swallowed_row' }
  ];
  const sbHodiniFp = fp(profiles[0]);
  let admin = await login();
  const PROTECT = { protected: [{ username: 'hodini', id: H.id }], excluded: ['seham', 'typo_name_xyz'] };

  // ---------------------------------------------------------------- 1) journal unwritable at plan time
  breakJournal();
  const planBlocked = await call('/api/admin/accounts/purge/plan', 'POST', PROTECT, admin);
  check('1a. Plan refused when the journal cannot be written', planBlocked.status === 409 && !planBlocked.data.plan, `status=${planBlocked.status}`);
  fixJournal();
  const planRes = await call('/api/admin/accounts/purge/plan', 'POST', PROTECT, admin);
  const plan = planRes.data.plan;
  check('Setup: plan created once the journal works', planRes.status === 200 && Boolean(plan?.signature));

  // ---------------------------------------------------------------- 2) excluded names that match nothing
  check('2. Excluded names that match nothing are reported', JSON.stringify(plan.excludedNotFound?.sort()) === JSON.stringify(['seham', 'typo_name_xyz']), JSON.stringify(plan.excludedNotFound));

  // ---------------------------------------------------------------- 1b) journal unwritable at execution
  breakJournal();
  const usersBefore = Object.keys(readDb().users).sort().join(',');
  const srvBlocked = await exec(admin, plan.planId, 'server', 'PURGE-SERVER');
  check('1b. Server stage refused when the journal cannot be written; nothing changed', srvBlocked.status === 503 && Object.keys(readDb().users).sort().join(',') === usersBefore, `status=${srvBlocked.status}`);
  fixJournal();

  // ---------------------------------------------------------------- 3) name registered after the plan
  const late = await call('/api/auth/register', 'POST', { username: 'late_user', displayName: 'late', password: 'LatePass#2026' });
  check('Setup: late_user registered after the plan', late.status === 200);
  const srv = await exec(admin, plan.planId, 'server', 'PURGE-SERVER');
  check('Server stage ran', srv.status === 200 && srv.data.deleted === plan.server.delete.length && !plan.server.delete.some(t => t.username === 'hodini'), JSON.stringify({ status: srv.status, deleted: srv.data.deleted, live: srv.data.liveSincePlan }));
  const db1 = readDb();
  check('3a. late_user NOT tombstoned and reported', !db1.deletedUsernames.includes('late_user') && (srv.data.liveSincePlan || []).includes('late_user'));
  const lateLogin = await call('/api/auth/login', 'POST', { username: 'late_user', password: 'LatePass#2026' });
  check('3b. late_user can still log in', lateLogin.status === 200, `status=${lateLogin.status}`);
  check('8a. hodini unchanged after the server stage', fp(db1.users.hodini) === hodiniFp);

  // ---------------------------------------------------------------- 5) a delete that removes nothing is a failure
  knobs.swallowDeletesFor.add('swallow_1');
  const sb1 = await exec(admin, plan.planId, 'supabase', 'PURGE-SUPABASE');
  check('5. Delete that removed no row reported as failed (stage not marked done)', sb1.status === 409 && (sb1.data.failed || []).includes('swallowed_row'), JSON.stringify({ status: sb1.status, failed: sb1.data.failed }));
  check('4. Mixed-case Supabase row really deleted', !profiles.some(r => r.username === 'Mixed_Case_User'));
  check('3c. Supabase row of the live late_user kept and reported', profiles.some(r => r.username === 'late_user') && (sb1.data.liveAccountRows || []).includes('late_user'));
  knobs.swallowDeletesFor.clear();
  const sb2 = await exec(admin, plan.planId, 'supabase', 'PURGE-SUPABASE');
  check('5b. Re-run completes the remaining row', sb2.status === 200 && !profiles.some(r => r.username === 'swallowed_row'), JSON.stringify({ status: sb2.status, deleted: sb2.data.deleted }));
  check('8b. hodini Supabase row unchanged', fp(profiles.find(r => r.username === 'hodini')) === sbHodiniFp);

  // ---------------------------------------------------------------- 7) opaque key never sent as a bearer token
  const sbCalls = authHeaderSeen.filter(h => h.path.startsWith('/rest/v1/') || h.path.startsWith('/auth/v1/'));
  check('7. sb_secret key sent only as apikey (no Authorization bearer)', sbCalls.length > 0 && sbCalls.every(h => h.apikey === SERVICE_KEY && !h.authorization), `${sbCalls.length} calls`);

  // ---------------------------------------------------------------- 6) tampered and expired plans
  const planFile = path.join(purgeDir, `plan-${plan.planId}.json`);
  const original = fs.readFileSync(planFile, 'utf-8');
  const tampered = JSON.parse(original);
  tampered.excludedUsernames = [];
  fs.writeFileSync(planFile, JSON.stringify(tampered));
  const tamperedRun = await exec(admin, plan.planId, 'server', 'PURGE-SERVER');
  check('6a. Plan edited on disk is refused', tamperedRun.status === 409, `status=${tamperedRun.status}`);
  fs.writeFileSync(planFile, original);

  // re-sign an otherwise valid plan with an old date (only possible with the server secret, as here in a test)
  const { planId: _id, signature: _sig, ...body } = JSON.parse(original);
  body.createdAt = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
  const oldId = crypto.createHash('sha256').update(JSON.stringify(canon(body))).digest('hex');
  const oldSig = crypto.createHmac('sha256', AUTH_SECRET).update(`FTS-PURGE-PLAN.${oldId}`).digest('base64url');
  fs.writeFileSync(path.join(purgeDir, `plan-${oldId}.json`), JSON.stringify({ planId: oldId, signature: oldSig, ...body }));
  const expiredRun = await exec(admin, oldId, 'server', 'PURGE-SERVER');
  check('6b. Plan older than 24h is refused', expiredRun.status === 410, `status=${expiredRun.status}`);
  const forgedSig = { planId: oldId, signature: 'AAAA', ...body, createdAt: new Date().toISOString() };
  fs.writeFileSync(path.join(purgeDir, `plan-${oldId}.json`), JSON.stringify(forgedSig));
  check('6c. Plan with a bad signature is refused', (await exec(admin, oldId, 'server', 'PURGE-SERVER')).status === 409);

  // ---------------------------------------------------------------- final
  await stopServer();
  await startServer();
  check('8c. hodini unchanged after restart', fp(readDb().users.hodini) === hodiniFp && Boolean(readDb().users.late_user));
} catch (err) {
  failed++;
  failures.push('crash');
  console.error('❌ Purge safety test crashed:', err);
} finally {
  await stopServer();
  mock.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nAccount purge safety: ${passed} passed, ${failed} failed`);
if (failures.length) console.log('Failures:', failures);
process.exit(failed ? 1 : 0);
