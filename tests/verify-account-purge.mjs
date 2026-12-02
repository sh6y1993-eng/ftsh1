/**
 * Bulk account purge: keeps the protected account (by username AND id) and every record that contains its
 * data; deletes all other players from the game server, Supabase profiles and (with the full id chain)
 * Supabase Auth. Runs its own server on a temp data dir against a MOCK Supabase (REST + Auth admin API).
 * Fake data only. Usage: node tests/verify-account-purge.mjs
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

// ------------------------------------------------------------------ mock Supabase
let profiles = [];
let authUsers = [];
const sbDeletes = [];
const authDeletes = [];
const mock = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, body) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(body === undefined ? '' : JSON.stringify(body));
  if (url.pathname === '/rest/v1/profiles' && req.method === 'GET') {
    let rows = profiles;
    const u = url.searchParams.get('username');
    if (u?.startsWith('eq.')) rows = rows.filter(r => r.username === u.slice(3));
    const off = Number(url.searchParams.get('offset') || 0);
    const lim = Number(url.searchParams.get('limit') || 1000);
    return send(200, rows.slice(off, off + lim));
  }
  if (url.pathname === '/rest/v1/profiles' && req.method === 'DELETE') {
    const id = url.searchParams.get('id')?.replace(/^eq\./, '');
    const un = url.searchParams.get('username')?.replace(/^eq\./, '');
    sbDeletes.push({ id, username: un });
    // PostgREST semantics: eq is case-sensitive; with Prefer: return=representation the deleted rows come back
    const removed = profiles.filter(r => String(r.id) === id && r.username === un);
    profiles = profiles.filter(r => !(String(r.id) === id && r.username === un));
    return String(req.headers.prefer || '').includes('return=representation') ? send(200, removed) : send(204);
  }
  if (url.pathname === '/rest/v1/profiles') {
    req.resume();
    return req.on('end', () => send(201));
  }
  if (url.pathname === '/auth/v1/admin/users' && req.method === 'GET') return send(200, { users: authUsers });
  if (url.pathname.startsWith('/auth/v1/admin/users/') && req.method === 'DELETE') {
    const id = decodeURIComponent(url.pathname.split('/').pop());
    authDeletes.push(id);
    authUsers = authUsers.filter(u => u.id !== id);
    return send(200, {});
  }
  send(404, {});
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const mockUrl = `http://127.0.0.1:${mock.address().port}`;

// ------------------------------------------------------------------ server
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-purge-'));
const port = 3800 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
const ADMIN = 'purge_admin_secret_for_tests_123';
let child = null;
async function startServer() {
  const env = { ...process.env };
  for (const k of ['NODE_ENV', 'RENDER', 'RENDER_SERVICE_ID', 'RENDER_EXTERNAL_URL', 'PORT', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY']) delete env[k];
  Object.assign(env, {
    NODE_ENV: 'development',
    PORT: String(port),
    FATTESHHA_DATA_DIR: tmp,
    FATTESHHA_ALLOW_INITIAL_DATABASE_BOOT: '1',
    FATTESHHA_AUTH_SECRET: 'purge_test_secret_1234567890',
    FATTESHHA_ADMIN_SECRET: ADMIN,
    FATTESHHA_DISABLE_SUPABASE_HYDRATION: '1',
    SUPABASE_URL: mockUrl,
    SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role-key'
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
async function call(route, method = 'GET', body, token, admin) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['x-auth-token'] = token;
  }
  if (admin) headers['x-admin-token'] = admin;
  const res = await fetch(`${base}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const readDb = () => JSON.parse(fs.readFileSync(path.join(tmp, 'database.json'), 'utf-8'));

const PW = 'PurgePass#2026';
try {
  await startServer();
  // ---------------------------------------------------------------- fake players
  const reg = {};
  for (const u of ['hodini', 'alice_p', 'bob_p', 'carol_p', 'seham', 'uuid_player']) {
    reg[u] = await call('/api/auth/register', 'POST', { username: u, displayName: u, password: PW });
  }
  // hodini befriends alice (relationship stored in both records), alice sent hodini... etc.
  await call('/api/friends/request', 'POST', { username: 'alice_p', friendUsername: 'hodini' }, reg.alice_p.data.authToken);
  await call('/api/friends/requests/accept', 'POST', { username: 'hodini', fromUsername: 'alice_p' }, reg.hodini.data.authToken);
  await call('/api/friends/request', 'POST', { username: 'bob_p', friendUsername: 'hodini' }, reg.bob_p.data.authToken); // pending request to hodini
  await stopServer();
  // make uuid_player look like an account created through Supabase Auth (id = auth uid)
  const s0 = readDb();
  const AUTH_UUID = '11111111-2222-4333-8444-555555555555';
  s0.users.uuid_player.id = AUTH_UUID;
  fs.writeFileSync(path.join(tmp, 'database.json'), JSON.stringify(s0, null, 2));
  const HODINI_ID = s0.users.hodini.id;
  const hodiniBefore = fp(s0.users.hodini);
  // every account except hodini (protected) and seham (excluded) must be targeted, incl. the local demo accounts
  const expectedTargets = Object.keys(s0.users).filter(n => n !== 'hodini' && n !== 'seham').sort();
  const usersBeforeCount = Object.keys(s0.users).length;

  profiles = [
    { id: HODINI_ID, username: 'hodini', coins: 27383, email: 'h@example.com', completed_levels: {} },
    { id: 'social_cache_hodini', username: 'social_cache_hodini', completed_levels: { __social: { friends: ['alice_p'] } } },
    { id: 'social_cache_ahmad', username: 'social_cache_ahmad', completed_levels: { __social: { friends: ['hodini'] } } },
    { id: 'room_cache_gm4lx', username: 'room_cache_gm4lx', completed_levels: { __room: { players: { p1: { username: 'hodini' } } } } },
    { id: 'room_cache_kwt55', username: 'room_cache_kwt55', completed_levels: { __room: {} } },
    { id: 'room_cache_old1', username: 'room_cache_old1', completed_levels: { __room: { players: { p1: { username: 'bob_p' } } } } },
    { id: 's_alice', username: 'alice_p', coins: 5 },
    { id: 's_bob', username: 'bob_p', coins: 6 },
    { id: 'usr_cloud_only', username: 'cloud_only_player', coins: 7 },
    { id: 's_seham', username: 'seham', coins: 8 },
    { id: AUTH_UUID, username: 'uuid_player', coins: 9 }
  ];
  const sbHodiniBefore = fp(profiles[0]);
  authUsers = [
    { id: AUTH_UUID }, // full chain: auth.id = profiles.id = server account id -> deletable
    { id: '99999999-0000-4000-8000-000000000001' }, // no linked profile -> manual
    { id: 's_alice' } // linked to a profile, but alice's server id differs -> manual
  ];

  await startServer();
  const admin = (await call('/api/admin/login', 'POST', { secret: ADMIN })).data.adminToken;
  check('Setup: admin session', Boolean(admin));

  // ---------------------------------------------------------------- guards
  const noAdmin = await call('/api/admin/accounts/purge/plan', 'POST', { protected: [{ username: 'hodini', id: HODINI_ID }] });
  check('Guard: plan requires an admin session', noAdmin.status === 401);
  const userTok = await call('/api/admin/accounts/purge/plan', 'POST', { protected: [{ username: 'hodini', id: HODINI_ID }] }, reg.alice_p.data.authToken);
  check('Guard: a player session cannot run it', userTok.status === 401);
  const wrongId = await call('/api/admin/accounts/purge/plan', 'POST', { protected: [{ username: 'hodini', id: 'usr_wrong' }] }, null, admin);
  check('Stop: protected account with a wrong id -> refused', wrongId.status === 409, wrongId.data.error);
  const nameOnly = await call('/api/admin/accounts/purge/plan', 'POST', { protected: [{ username: 'hodini' }] }, null, admin);
  check('Stop: protection without an id -> refused', nameOnly.status === 400);

  // ---------------------------------------------------------------- plan (read-only)
  const dbBeforePlan = fs.readFileSync(path.join(tmp, 'database.json'), 'utf-8');
  const planRes = await call('/api/admin/accounts/purge/plan', 'POST', { protected: [{ username: 'hodini', id: HODINI_ID }], excluded: ['seham'] }, null, admin);
  const plan = planRes.data.plan;
  check('Plan: created', planRes.status === 200 && /^[0-9a-f]{64}$/.test(plan?.planId || ''), JSON.stringify(plan?.counts));
  check('Plan: read-only (database unchanged, nothing deleted in Supabase)', fs.readFileSync(path.join(tmp, 'database.json'), 'utf-8') === dbBeforePlan && sbDeletes.length === 0 && authDeletes.length === 0);
  const sd = (plan.server.delete || []).map(t => t.username).sort();
  check('Plan: server deletes every other player (and nothing else)', JSON.stringify(sd) === JSON.stringify(expectedTargets) && sd.includes('alice_p') && sd.includes('uuid_player'), sd.join(','));
  check('Plan: hodini protected, seham excluded for review', plan.server.keep.some(k => k.username === 'hodini' && k.reason === 'protected') && plan.server.keep.some(k => k.username === 'seham' && k.reason === 'excluded_for_review'));
  const keepRows = Object.fromEntries(plan.supabase.keep.map(k => [k.username, k.reason]));
  check(
    'Plan: Supabase keeps hodini + every row with its data + KWT55 + seham',
    keepRows.hodini === 'protected' && keepRows.social_cache_hodini && keepRows.social_cache_ahmad === 'contains_protected_data' &&
      keepRows.room_cache_gm4lx === 'contains_protected_data' && keepRows.room_cache_kwt55 && keepRows.seham === 'excluded_for_review',
    JSON.stringify(keepRows)
  );
  const delRows = plan.supabase.delete.map(r => r.username).sort();
  check('Plan: Supabase deletes the others incl. cloud-only and unrelated caches', JSON.stringify(delRows) === JSON.stringify(['alice_p', 'bob_p', 'cloud_only_player', 'room_cache_old1', 'uuid_player']), delRows.join(','));
  check('Plan: Auth deletes only the full id chain', plan.auth.delete.length === 1 && plan.auth.delete[0].id === AUTH_UUID && plan.auth.manual.length === 2);
  check('Plan: tombstones include the cloud-only player', plan.tombstones.includes('cloud_only_player') && !plan.tombstones.includes('hodini') && !plan.tombstones.includes('seham'));

  // stage order
  const sbFirst = await call('/api/admin/accounts/purge/execute', 'POST', { planId: plan.planId, stage: 'supabase', confirm: 'PURGE-SUPABASE' }, null, admin);
  check('Order: Supabase stage refused before the server stage', sbFirst.status === 409);
  const badConfirm = await call('/api/admin/accounts/purge/execute', 'POST', { planId: plan.planId, stage: 'server', confirm: 'yes' }, null, admin);
  check('Guard: wrong confirmation word refused', badConfirm.status === 400);

  // ---------------------------------------------------------------- id changed after the plan -> stop
  await stopServer();
  const sx = readDb();
  const carolOrigId = sx.users.carol_p.id;
  sx.users.carol_p.id = 'usr_reregistered_new';
  fs.writeFileSync(path.join(tmp, 'database.json'), JSON.stringify(sx, null, 2));
  await startServer();
  const admin2 = (await call('/api/admin/login', 'POST', { secret: ADMIN })).data.adminToken;
  const mismatch = await call('/api/admin/accounts/purge/execute', 'POST', { planId: plan.planId, stage: 'server', confirm: 'PURGE-SERVER' }, null, admin2);
  const afterMismatch = readDb();
  check('Stop: a target whose id changed (name re-registered) aborts the whole stage', mismatch.status === 409 && Object.keys(afterMismatch.users).length === usersBeforeCount, mismatch.data.error);
  await stopServer();
  const sy = readDb();
  sy.users.carol_p.id = carolOrigId;
  fs.writeFileSync(path.join(tmp, 'database.json'), JSON.stringify(sy, null, 2));
  await startServer();
  const admin3 = (await call('/api/admin/login', 'POST', { secret: ADMIN })).data.adminToken;

  // ---------------------------------------------------------------- server stage
  const srv = await call('/api/admin/accounts/purge/execute', 'POST', { planId: plan.planId, stage: 'server', confirm: 'PURGE-SERVER' }, null, admin3);
  const afterSrv = readDb();
  check('Server: every planned account deleted', srv.status === 200 && srv.data.deleted === expectedTargets.length, JSON.stringify(srv.data));
  check('Server: only hodini and seham remain', JSON.stringify(Object.keys(afterSrv.users).sort()) === JSON.stringify(['hodini', 'seham']));
  check('Server: hodini record byte-for-byte unchanged (friends and requests included)', fp(afterSrv.users.hodini) === hodiniBefore);
  check(
    'Server: tombstones + permanent identity record for every deleted account (incl. cloud-only)',
    [...expectedTargets, 'cloud_only_player'].every(n => afterSrv.deletedUsernames.includes(n)) &&
      afterSrv.deletedIdentities.length === expectedTargets.length
  );
  const srvAgain = await call('/api/admin/accounts/purge/execute', 'POST', { planId: plan.planId, stage: 'server', confirm: 'PURGE-SERVER' }, null, admin3);
  check('Server: re-running the stage is safe (nothing more deleted)', srvAgain.status === 200 && srvAgain.data.deleted === 0 && fp(readDb().users.hodini) === hodiniBefore);

  // hodini still works; deleted friend not shown; old sessions dead
  const hodiniTok = (await call('/api/auth/login', 'POST', { username: 'hodini', password: PW })).data.authToken;
  const fr = await call('/api/friends?username=hodini', 'GET', null, hodiniTok);
  check('hodini: logs in and the friends screen works (deleted friends not shown)', fr.status === 200 && (fr.data.friends || []).length === 0, `status=${fr.status}`);
  check('hodini: opening the friends screen does not modify the record', fp(readDb().users.hodini) === hodiniBefore);
  check('Deleted account session refused', (await call('/api/auth/me?username=alice_p', 'GET', null, reg.alice_p.data.authToken)).status === 401);

  // ---------------------------------------------------------------- Supabase stage
  const sb = await call('/api/admin/accounts/purge/execute', 'POST', { planId: plan.planId, stage: 'supabase', confirm: 'PURGE-SUPABASE' }, null, admin3);
  const left = profiles.map(r => r.username).sort();
  check('Supabase: 5 rows deleted, by id AND username', sb.status === 200 && sb.data.deleted === 5 && sbDeletes.every(d => d.id && d.username), JSON.stringify(sb.data));
  check(
    'Supabase: hodini, its shared rows, KWT55 and seham kept',
    JSON.stringify(left) === JSON.stringify(['hodini', 'room_cache_gm4lx', 'room_cache_kwt55', 'seham', 'social_cache_ahmad', 'social_cache_hodini']),
    left.join(',')
  );
  check('Supabase: hodini row unchanged', fp(profiles.find(r => r.username === 'hodini')) === sbHodiniBefore);

  // ---------------------------------------------------------------- Auth stage (separate confirmation)
  const authNoConfirm = await call('/api/admin/accounts/purge/execute', 'POST', { planId: plan.planId, stage: 'auth', confirm: 'PURGE-AUTH' }, null, admin3);
  check('Auth: requires the explicit irreversible confirmation', authNoConfirm.status === 400);
  const au = await call('/api/admin/accounts/purge/execute', 'POST', { planId: plan.planId, stage: 'auth', confirm: 'PURGE-AUTH-IRREVERSIBLE' }, null, admin3);
  check('Auth: only the chain-linked record deleted', au.status === 200 && authDeletes.length === 1 && authDeletes[0] === AUTH_UUID, JSON.stringify(au.data));

  // ---------------------------------------------------------------- nothing comes back
  await stopServer();
  await startServer();
  const back = readDb();
  check('After restart: still only hodini and seham', JSON.stringify(Object.keys(back.users).sort()) === JSON.stringify(['hodini', 'seham']) && fp(back.users.hodini) === hodiniBefore);
  const reSync = await call('/api/auth/sync-account', 'POST', { username: 'alice_p', displayName: 'x', password: PW }, reg.alice_p.data.authToken);
  check('Old device cannot re-create a deleted account', reSync.status === 401 && !readDb().users.alice_p);
  const journal = fs.readFileSync(path.join(tmp, 'purge', 'journal.jsonl'), 'utf-8').trim().split('\n');
  check('Journal: every stage recorded', ['plan', 'server', 'supabase', 'auth'].every(st => journal.some(l => JSON.parse(l).stage === st)), `${journal.length} entries`);
} catch (err) {
  failed++;
  failures.push('crash');
  console.error('❌ Purge test crashed:', err);
} finally {
  await stopServer();
  mock.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nAccount purge: ${passed} passed, ${failed} failed`);
if (failures.length) console.log('Failures:', failures);
process.exit(failed ? 1 : 0);
