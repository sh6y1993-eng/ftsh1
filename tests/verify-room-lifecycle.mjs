/**
 * Room lifecycle verification for «فتّشها» online rooms.
 *
 * Part 1 (needs the local dev server on :3000, isolated test DB):
 *   - A WAITING room survives its host's socket closing (app backgrounded) and the host can rejoin.
 *   - ROOM_CREATE over WebSocket followed by the REST fallback returns the SAME room (no ghost rooms).
 *   - An explicit leave still removes the room immediately.
 *
 * Part 2 (spawns its own server on a temp data dir):
 *   - Rooms saved in <DATA_DIR>/active-rooms.json are restored after a restart (deploy),
 *     with players marked disconnected; stale / finished rooms are dropped.
 *   - SIGTERM writes the snapshot before the process exits.
 */
import WebSocket from 'ws';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = process.env.FATTESHHA_BASE_URL || 'http://localhost:3000';
const WS_URL = process.env.FATTESHHA_WS_URL || 'ws://localhost:3000/ws';

let passed = 0;
let failed = 0;
const failures = [];
function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`✅ PASS ${name}${detail ? ` -> ${detail}` : ''}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`❌ FAIL ${name}${detail ? ` -> ${detail}` : ''}`);
  }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function api(route, method = 'GET', body = null, token = null, base = BASE_URL, isolated = true) {
  const headers = { 'Content-Type': 'application/json' };
  if (isolated) headers['x-test-db-isolation'] = '1';
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['x-auth-token'] = token;
  }
  const opts = { method, headers };
  if (body !== null && method !== 'GET') opts.body = JSON.stringify(body);
  const res = await fetch(`${base}${route}`, opts);
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  return { status: res.status, data };
}

function connectWs(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
    const messages = [];
    ws.on('message', buf => {
      try {
        messages.push(JSON.parse(buf.toString()));
      } catch {
        // ignore
      }
    });
    ws.waitFor = (predicate, timeoutMs = 4000) =>
      new Promise((res, rej) => {
        const start = Date.now();
        const tick = () => {
          const found = messages.find(predicate);
          if (found) return res(found);
          if (Date.now() - start > timeoutMs) return rej(new Error('WS waitFor timeout'));
          setTimeout(tick, 25);
        };
        tick();
      });
    ws.waitForOrNull = (p, t) => ws.waitFor(p, t).catch(() => null);
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

async function register(username) {
  const res = await api('/api/auth/register', 'POST', {
    username,
    displayName: 'لاعب غرف',
    password: `StrongPass#2026_${username.slice(-4)}`
  });
  if (res.status !== 200 || !res.data?.authToken) throw new Error(`register ${username} failed: ${res.status}`);
  return res.data.authToken;
}

async function partOneLiveServer() {
  const ts = Date.now().toString(36);
  const A = `test_iso_rl_${ts}`;
  const tA = await register(A);
  const playerA = { id: `p_rl_${ts}`, username: A, displayName: 'لاعب غرف' };

  // ---- S1: host backgrounds the app right after creating the room
  const ws1 = await connectWs(tA);
  ws1.send(JSON.stringify({
    type: 'ROOM_CREATE',
    authToken: tA,
    payload: { roomName: 'غرفة اختبار', player: playerA, isPublic: false, stagesCount: 1 }
  }));
  const created = await ws1.waitForOrNull(m => m.type === 'ROOM_CREATED');
  const code = created?.payload?.room?.code;
  check('WS ROOM_CREATE returns a server room code', Boolean(code), code);

  // ---- S2: the client's REST fallback fires for the same create
  const restDup = await api('/api/rooms/create', 'POST', {
    roomName: 'غرفة اختبار', player: playerA, isPublic: false, stagesCount: 1
  }, tA);
  check(
    'REST create right after WS create returns the SAME room (no duplicate room)',
    restDup.status === 200 && restDup.data.room?.code === code && restDup.data.deduplicated === true,
    `rest=${restDup.data.room?.code}`
  );

  ws1.close();
  await sleep(800);
  const stillThere = await api(`/api/rooms/${code}`, 'GET', null, tA);
  check(
    'WAITING room survives the host socket closing (reconnect grace)',
    stillThere.status === 200 && stillThere.data.room?.code === code,
    `status=${stillThere.status}`
  );
  check(
    'Host is kept in the room but marked disconnected',
    stillThere.data.room?.players?.[playerA.id]?.connected === false
  );

  const ws2 = await connectWs(tA);
  ws2.send(JSON.stringify({ type: 'ROOM_REJOIN', authToken: tA, payload: { code, playerId: playerA.id, username: A } }));
  const rejoined = await ws2.waitForOrNull(m => m.type === 'ROOM_REJOINED');
  check(
    'Host rejoins the same room after reconnecting',
    rejoined?.payload?.room?.code === code && rejoined?.payload?.room?.players?.[playerA.id]?.connected === true
  );

  // ---- A second create after the window or in another mode is a new room
  // The speed mode is bought with coins: redeem the promo code, then unlock it for this host
  await api('/api/store/action', 'POST', { username: A, action: 'REDEEM_CODE', requestId: 'lc_redeem', payload: { code: 'ajm93' } }, tA);
  await api('/api/store/action', 'POST', { username: A, action: 'BUY_ONLINE_MODE', requestId: 'lc_mode', payload: { modeId: 'SPEED_REVEAL_20S' } }, tA);
  const otherMode = await api('/api/rooms/create', 'POST', {
    roomName: 'غرفة سرعة', player: playerA, isPublic: false, stagesCount: 1, gameMode: 'SPEED_REVEAL_20S'
  }, tA);
  check(
    'A create with different settings is not deduplicated',
    otherMode.status === 200 && otherMode.data.room?.code && otherMode.data.room.code !== code
  );

  // ---- Explicit leave still removes immediately
  await api('/api/rooms/leave', 'POST', { code, playerId: playerA.id, username: A }, tA);
  const gone = await api(`/api/rooms/${code}`, 'GET', null, tA);
  check('Explicit leave removes the room immediately', gone.status === 404, `status=${gone.status}`);
  await api('/api/rooms/leave', 'POST', { code: otherMode.data.room?.code, playerId: playerA.id, username: A }, tA);
  ws2.close();
}

function startIsolatedServer(dataDir, port) {
  const env = { ...process.env };
  for (const k of ['NODE_ENV', 'RENDER', 'RENDER_SERVICE_ID', 'RENDER_EXTERNAL_URL', 'PORT']) delete env[k];
  Object.assign(env, {
    NODE_ENV: 'development',
    PORT: String(port),
    FATTESHHA_DATA_DIR: dataDir,
    FATTESHHA_ALLOW_INITIAL_DATABASE_BOOT: '1',
    FATTESHHA_AUTH_SECRET: 'room_lifecycle_test_secret_only_1234567890',
    FATTESHHA_ADMIN_SECRET: 'room_lifecycle_admin_secret_only_123',
    FATTESHHA_DISABLE_SUPABASE_HYDRATION: '1'
  });
  const child = spawn('node', ['--import', 'tsx', 'server.ts'], { cwd: ROOT_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stdout.on('data', d => { logs += d.toString(); });
  child.stderr.on('data', d => { logs += d.toString(); });
  const exited = new Promise(res => child.on('exit', code => res(code)));
  return { child, exited, getLogs: () => logs };
}

async function waitHealthy(base, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await sleep(300);
  }
  return false;
}

async function partTwoRestore() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-rooms-'));
  const port = 3900 + Math.floor(Math.random() * 90);
  const base = `http://127.0.0.1:${port}`;
  const now = Date.now();
  const baseRoom = (code, state, createdAt) => ({
    code,
    roomName: 'غرفة محفوظة',
    hostId: 'p_saved_host',
    isPublic: false,
    maxPlayers: 4,
    gameMode: 'WORD_RACE',
    difficulty: 'MEDIUM',
    usedWords: [],
    roundNumber: 1,
    stagesCount: 1,
    categoryId: 'animals',
    levelNumber: 1,
    gridSize: 8,
    words: [],
    grid: [],
    wordPlacements: [],
    players: {
      p_saved_host: {
        id: 'p_saved_host', username: 'saved_host', displayName: 'مضيف', isHost: true, score: 0, totalScore: 0,
        wordsFound: [], streak: 0, roundWins: 0, color: '#fff', isReady: true, connected: true,
        lastActive: now, lastPing: now
      }
    },
    state,
    createdAt,
    chatMessages: []
  });
  fs.writeFileSync(path.join(tmp, 'active-rooms.json'), JSON.stringify({
    version: 1,
    savedAt: now - 5000,
    rooms: [
      baseRoom('KWTAAA1', 'WAITING', now - 60000),
      baseRoom('KWTOLD1', 'WAITING', now - 7 * 60 * 60 * 1000),
      baseRoom('KWTFIN1', 'FINISHED', now - 60000)
    ]
  }));

  const srv = startIsolatedServer(tmp, port);
  try {
    const healthy = await waitHealthy(base);
    check('Restore: temp server boots with an active-rooms snapshot present', healthy, healthy ? '' : srv.getLogs().slice(-800));
    if (!healthy) return;
    const restored = await api('/api/rooms/KWTAAA1', 'GET', null, null, base, false);
    check('Restore: a live WAITING room is back after restart', restored.status === 200 && restored.data.room?.code === 'KWTAAA1');
    check(
      'Restore: restored players are marked disconnected until they rejoin',
      restored.data.room?.players?.p_saved_host?.connected === false
    );
    const old = await api('/api/rooms/KWTOLD1', 'GET', null, null, base, false);
    const fin = await api('/api/rooms/KWTFIN1', 'GET', null, null, base, false);
    check('Restore: rooms older than the max age are dropped', old.status === 404);
    check('Restore: FINISHED rooms are not restored', fin.status === 404);

    fs.rmSync(path.join(tmp, 'active-rooms.json'));
    srv.child.kill('SIGTERM');
    const code = await Promise.race([srv.exited, sleep(8000).then(() => 'timeout')]);
    check('Shutdown: server exits cleanly on SIGTERM', code === 0, `exit=${code}`);
    let saved = null;
    try {
      saved = JSON.parse(fs.readFileSync(path.join(tmp, 'active-rooms.json'), 'utf-8'));
    } catch {
      saved = null;
    }
    check(
      'Shutdown: SIGTERM writes the live rooms snapshot to the data dir',
      Array.isArray(saved?.rooms) && saved.rooms.some(r => r.code === 'KWTAAA1') && !saved.rooms.some(r => r.code === 'KWT55')
    );
  } finally {
    try { srv.child.kill('SIGKILL'); } catch {}
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function main() {
  const reset = await api('/api/test/reset-isolated-db', 'POST', {});
  if (reset.status !== 200) throw new Error('Failed to reset isolated test DB (is the dev server on :3000?)');
  await partOneLiveServer();
  await partTwoRestore();
  console.log(`\nRoom lifecycle: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log('Failures:', failures);
    process.exit(1);
  }
  process.exit(0);
}

main().catch(err => {
  console.error('Room lifecycle test crashed:', err);
  process.exit(1);
});
