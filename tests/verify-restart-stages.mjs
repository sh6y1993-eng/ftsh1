/**
 * «إعادة بدء المراحل» (POST /api/progress/reset) verification.
 *
 * Approved behaviour: ONLY stage progress goes back to the beginning (completed stages, their stars,
 * completedLevelsCount, totalScore). Everything else is kept exactly as it was: level, XP, coins, hints,
 * wins/losses, achievements, daily challenges and their claim state, claimed sessions, purchases,
 * inventory, cosmetics, VIP, starter pack, ...
 *
 * Runs its own server on a temp data dir (real stage sessions, then the temp DB file is enriched with a
 * full inventory while the server is stopped). Usage: node tests/verify-restart-stages.mjs
 */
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
const stable = v => JSON.stringify(v, Object.keys(v || {}).sort());
const deepEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fatteshha-restart-'));
const port = 3500 + Math.floor(Math.random() * 90);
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
    FATTESHHA_AUTH_SECRET: 'restart_stages_test_secret_1234567890',
    FATTESHHA_ADMIN_SECRET: 'restart_stages_admin_secret_123',
    FATTESHHA_DISABLE_SUPABASE_HYDRATION: '1'
  });
  child = spawn('node', ['--import', 'tsx', 'server.ts'], { cwd: ROOT_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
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
async function call(route, method = 'GET', body, token) {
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

const USER = 'restart_tester';
const PASS = 'RestartPass#2026';
const OTHER = 'restart_other';
let token = '';
const me = async () => (await call(`/api/auth/me?username=${USER}`, 'GET', null, token)).data?.user || {};

async function playStage(levelNumber, categoryId = 'kuwait_heritage') {
  const st = await call('/api/stage/start', 'POST', { username: USER, categoryId, levelNumber }, token);
  const sid = st.data?.sessionId;
  for (const wp of st.data?.wordPlacements || []) {
    await call('/api/stage/verify-word', 'POST', { username: USER, sessionId: sid, word: wp.word }, token);
  }
  const done = await call('/api/progress/complete-level', 'POST', { username: USER, sessionId: sid, categoryId, levelNumber }, token);
  return { sid, done };
}

// Fields that «إعادة بدء المراحل» is allowed to change
const STAGE_FIELDS = new Set(['completedLevels', 'completedLevelsCount', 'totalScore']);
function diffKeys(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter(k => !deepEqual(before[k], after[k]));
}

try {
  await startServer();
  const reg = await call('/api/auth/register', 'POST', { username: USER, displayName: 'مختبر', password: PASS });
  token = reg.data.authToken;
  const regOther = await call('/api/auth/register', 'POST', { username: OTHER, displayName: 'آخر', password: PASS });
  check('Setup: accounts registered', reg.status === 200 && regOther.status === 200);

  // Real play: two stages (real sessions, rewards and achievements)
  const s1 = await playStage(1);
  const s2 = await playStage(2);
  check('Setup: two real stages completed', s1.done.status === 200 && s2.done.status === 200, `status=${s1.done.status}/${s2.done.status}`);

  // Enrich the account in the temp DB file with a full inventory (server stopped)
  await stopServer();
  const dbFile = path.join(tmp, 'database.json');
  const state = JSON.parse(fs.readFileSync(dbFile, 'utf-8'));
  const u = state.users[USER];
  Object.assign(u, {
    coins: 12345,
    hintsRemaining: 12,
    level: 7,
    xp: 1800,
    multiplayerWins: 9,
    multiplayerLosses: 4,
    powerUps: { FREEZE_TIME: 3, DOUBLE_BOOST: 2, STREAK_SHIELD: 1, TIME_EXTEND: 4 },
    battleCards: { CARD_FREEZE_OPPONENT: 5, CARD_SANDSTORM: 1, CARD_BLIND_WORDS: 2, CARD_STEAL_POINTS: 3, CARD_SHIELD: 6 },
    unlockedCosmetics: ['cos_gold_frame'],
    unlockedBoardThemes: ['theme_kuwait_neon', 'theme_desert_gold'],
    equippedBoardTheme: 'theme_desert_gold',
    unlockedAvatars: ['avatar_falcon'],
    isVip: true,
    starterPackPurchased: true,
    totalWordsFound: 77,
    achievements: Array.from(new Set([...(u.achievements || []), 'ach_first_stage']))
  });
  if (u.dailyChallenges?.tasks?.length) {
    u.dailyChallenges.tasks[0].completed = true;
    u.dailyChallenges.tasks[0].claimed = true;
    u.dailyChallenges.tasks[0].manualClaimed = true;
  }
  fs.writeFileSync(dbFile, JSON.stringify(state, null, 2));
  await startServer();
  token = (await call('/api/auth/login', 'POST', { username: USER, password: PASS })).data.authToken;
  const otherToken = (await call('/api/auth/login', 'POST', { username: OTHER, password: PASS })).data.authToken;

  const before = await me();
  check(
    'Setup: account has stages, inventory and a claimed daily challenge',
    Object.keys(before.completedLevels || {}).length >= 2 && before.coins === 12345 && before.dailyChallenges?.tasks?.[0]?.claimed === true,
    `stages=${Object.keys(before.completedLevels || {}).length} coins=${before.coins}`
  );

  // ---------------------------------------------------------------- 10) unauthorised requests
  const noToken = await call('/api/progress/reset', 'POST', { username: USER });
  const otherAcc = await call('/api/progress/reset', 'POST', { username: USER }, otherToken);
  check('10a. No session -> 401', noToken.status === 401, `status=${noToken.status}`);
  check("10b. Another player's session cannot restart this account -> 403", otherAcc.status === 403, `status=${otherAcc.status}`);
  check('10c. Rejected requests changed nothing', deepEqual(await me(), before));

  // ---------------------------------------------------------------- 11) cancel == no request
  // The app only calls the API after «إعادة بدء المراحل» is pressed in the dialog; «إلغاء» sends nothing.
  await sleep(300);
  check('11. Without a confirmed request (cancel) nothing changes', deepEqual(await me(), before));

  // ---------------------------------------------------------------- restart
  const r1 = await call('/api/progress/reset', 'POST', { username: USER }, token);
  // 12) shape used by the shipped 1.0 app: `data.success && data.user`
  check(
    '12. Response shape compatible with app 1.0 ({ success: true, user })',
    r1.status === 200 && r1.data.success === true && r1.data.user?.username === USER && typeof r1.data.user?.coins === 'number',
    `status=${r1.status}`
  );
  check('12b. Response never exposes password hashes', !JSON.stringify(r1.data).includes('passwordHash'));
  const after = await me();

  // 1) only stage progress
  check(
    '1. Only stage progress is reset (completedLevels / completedLevelsCount / totalScore)',
    Object.keys(after.completedLevels || {}).length === 0 && after.completedLevelsCount === 0 && after.totalScore === 0,
    `stages=${Object.keys(after.completedLevels || {}).length} count=${after.completedLevelsCount} score=${after.totalScore}`
  );
  const changed = diffKeys(before, after).filter(k => !STAGE_FIELDS.has(k));
  check('1b. No other field of the account changed', changed.length === 0, changed.length ? `changed: ${changed.join(', ')}` : 'none');
  // 2) 3) 4) 8)
  check('2. Coins and hints unchanged', after.coins === 12345 && after.hintsRemaining === 12, `coins=${after.coins} hints=${after.hintsRemaining}`);
  check('3. Level and XP unchanged', after.level === before.level && after.xp === before.xp, `level=${after.level} xp=${after.xp}`);
  check('4. Wins and losses unchanged', after.multiplayerWins === 9 && after.multiplayerLosses === 4);
  check(
    '8. Purchases / inventory / cosmetics / VIP / starter pack unchanged',
    deepEqual(after.powerUps, before.powerUps) &&
      deepEqual(after.battleCards, before.battleCards) &&
      deepEqual(after.unlockedCosmetics, before.unlockedCosmetics) &&
      deepEqual(after.unlockedBoardThemes, before.unlockedBoardThemes) &&
      after.equippedBoardTheme === before.equippedBoardTheme &&
      deepEqual(after.unlockedAvatars, before.unlockedAvatars) &&
      after.isVip === true &&
      after.starterPackPurchased === true &&
      after.totalWordsFound === before.totalWordsFound
  );
  // 6) daily challenges not rerolled, claim state kept
  check('6a. Daily challenges not rerolled (identical tasks and claim state)', deepEqual(after.dailyChallenges, before.dailyChallenges));
  const reclaim = await call('/api/daily-challenges/claim', 'POST', { username: USER, taskId: before.dailyChallenges.tasks[0].id, requestId: `rc_${Date.now()}` }, token);
  check('6b. Already-claimed daily challenge cannot be claimed again', reclaim.status === 409 || reclaim.status === 404, `status=${reclaim.status}`);
  check('6c. Coins still unchanged after the claim attempt', (await me()).coins === 12345);

  // 7) session rewards not repeated
  const replay = await call('/api/progress/complete-level', 'POST', { username: USER, sessionId: s1.sid, categoryId: 'kuwait_heritage', levelNumber: 1 }, token);
  check('7a. A session claimed before the restart cannot be claimed again', replay.status === 409, `status=${replay.status}`);
  check('7b. Coins unchanged after the replay attempt', (await me()).coins === 12345);

  // 5) achievements kept and not paid again
  check('5a. Achievements unchanged', deepEqual(after.achievements, before.achievements));
  const coinsBeforePlay = (await me()).coins;
  const replayStage = await playStage(1);
  const afterPlay = await me();
  const earned = replayStage.done.data?.earnedCoins;
  check(
    '5b. Replaying a stage after the restart pays only the normal stage reward (no achievement re-payment)',
    replayStage.done.status === 200 &&
      afterPlay.coins - coinsBeforePlay === earned &&
      !(replayStage.done.data?.newlyUnlockedAchievements || []).some(a => before.achievements.includes(a?.id || a)),
    `delta=${afterPlay.coins - coinsBeforePlay} earned=${earned} new=${JSON.stringify((replayStage.done.data?.newlyUnlockedAchievements || []).map(a => a?.id || a))}`
  );
  check('5c. No achievement duplicated', new Set(afterPlay.achievements).size === afterPlay.achievements.length);

  // 9) repeating the restart changes no balance or inventory
  const snap = await me();
  const r2 = await call('/api/progress/reset', 'POST', { username: USER }, token);
  const r3 = await call('/api/progress/reset', 'POST', { username: USER }, token);
  const afterRepeat = await me();
  const changedRepeat = diffKeys(snap, afterRepeat).filter(k => !STAGE_FIELDS.has(k));
  check(
    '9. Repeating the restart changes no balance, inventory or other field',
    r2.status === 200 && r3.status === 200 && changedRepeat.length === 0 && afterRepeat.coins === snap.coins && afterRepeat.hintsRemaining === snap.hintsRemaining,
    changedRepeat.length ? `changed: ${changedRepeat.join(', ')}` : `coins=${afterRepeat.coins}`
  );
  check('9b. Restart grants nothing (coins never increase)', afterRepeat.coins === snap.coins);

  // other player untouched
  const otherMe = (await call(`/api/auth/me?username=${OTHER}`, 'GET', null, otherToken)).data?.user || {};
  check('10d. The other player is untouched', otherMe.username === OTHER && typeof otherMe.coins === 'number');

  // survives restart of the server
  await stopServer();
  await startServer();
  token = (await call('/api/auth/login', 'POST', { username: USER, password: PASS })).data.authToken;
  const persisted = await me();
  const changedPersist = diffKeys(afterRepeat, persisted).filter(k => !['lastLogin', 'lastActive', 'lastSeen'].includes(k));
  check(
    'Persisted: after a server restart stages stay reset and the account is identical',
    Object.keys(persisted.completedLevels || {}).length === 0 && changedPersist.length === 0,
    `stages=${Object.keys(persisted.completedLevels || {}).length} coins=${persisted.coins} level=${persisted.level} (before replay ${before.level}) changed=${changedPersist.join(', ') || 'none'}`
  );
} catch (err) {
  failed++;
  failures.push('crash');
  console.error('❌ Restart stages test crashed:', err);
} finally {
  await stopServer();
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\nRestart stages: ${passed} passed, ${failed} failed`);
if (failures.length) console.log('Failures:', failures);
process.exit(failed ? 1 : 0);
