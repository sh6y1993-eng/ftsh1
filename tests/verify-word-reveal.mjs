// «طلّع الكلمة» – side-by-side scrolling letter columns: engine, data, geometry and integration checks.
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import {
  buildColumns, columnX, letterY, wordAtStrip, matchWord, initialIndexes, indexAfterDrag, clampDragRows, clampIndex,
  isCellSolved, pickHint, validateStage, splitAnswer, columnCount, STRIP_Y, ROW_PITCH
} from '../src/engine/wordReveal.ts';
import { executeServerStoreAction, getPromoCodes } from '../src/engine/serverAuthoritativeEngine.ts';
import { WORD_REVEAL_STAGES, getWordRevealStage } from '../src/data/wordRevealStages.ts';

let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; console.log(`✅ PASS [WordReveal] ${name}`); } else { fail++; console.log(`❌ FAIL [WordReveal] ${name}`); } };
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const sameSet = (a, b) => a.length === b.length && [...a].sort().join('') === [...b].sort().join('');

// ── code unlock (behaviour) ──
{
  const u = { username: 'tester', coins: 0, gems: 0, unlockedOnlineModes: [] };
  const r = executeServerStoreAction(u, 'REDEEM_CODE', { code: ' FTSH1 ' }, '2027-01-01');
  check('typing the code adds the mode to the account', r.ok && u.unlockedOnlineModes.includes('WORD_REVEAL') && /طلّع الكلمة/.test(r.message || ''));
  check('the same code cannot be used twice', executeServerStoreAction(u, 'REDEEM_CODE', { code: 'ftsh1' }, '2027-01-01').ok === false);
  const g = { username: 'guest_abc', unlockedOnlineModes: [] };
  check('guests cannot redeem it', executeServerStoreAction(g, 'REDEEM_CODE', { code: 'ftsh1' }, '2027-01-01').ok === false && !g.unlockedOnlineModes.length);
  process.env.FATTESHHA_PROMO_CODES = JSON.stringify({ mine: { unlockModes: ['WORD_REVEAL', 'HACK_MODE'] } });
  check('owner codes from env can unlock the mode, unknown modes are ignored', JSON.stringify(getPromoCodes().mine?.unlockModes) === JSON.stringify(['WORD_REVEAL']));
  delete process.env.FATTESHHA_PROMO_CODES;
}

// ── data ──
const s1 = getWordRevealStage(1);
check('stage 1 is the required trial stage (عسل / فيل / بوم / عدس with the given clues)',
  JSON.stringify(s1.clues.map(c => [c.clue, c.answer])) === JSON.stringify([['من النحلة','عسل'],['حيوان ضخم','فيل'],['طائر ليلي','بوم'],['من الحبوب','عدس']]));
check('every stage is valid (equal answer length, letters in the columns, no clue gives its answer away)', WORD_REVEAL_STAGES.every(s => validateStage(s).length === 0));
check('there are 100 stages, numbered 1..N, getting harder (3 → 4 → 5 → 6 letters, never easier)', WORD_REVEAL_STAGES.length === 100 && WORD_REVEAL_STAGES.every((s, i) => s.id === i + 1) && columnCount(WORD_REVEAL_STAGES[0]) === 3 && columnCount(WORD_REVEAL_STAGES.at(-1)) === 6 && WORD_REVEAL_STAGES.every((s, i) => i === 0 || columnCount(s) >= columnCount(WORD_REVEAL_STAGES[i - 1])));
check('no answer repeats anywhere in the 100 stages (400 different words)', new Set(WORD_REVEAL_STAGES.flatMap(s => s.clues.map(c => c.answer))).size === 400);
check('later stages get more decoy letters per column than early ones', buildColumns(WORD_REVEAL_STAGES[99]).every(c => c.length >= 6) && buildColumns(WORD_REVEAL_STAGES[0]).map(c => c.length).join() === '3,4,3');
check('the mode is unlocked only by a code: server routes refuse accounts without WORD_REVEAL', /function wordRevealUnlocked[\s\S]{0,200}WORD_REVEAL/.test(read('server.ts')) && /app\.post\('\/api\/word-reveal\/start'[\s\S]{0,400}wordRevealGuard/.test(read('server.ts')));
check('home banner only for accounts that redeemed the code', /unlockedOnlineModes\?\.includes\('WORD_REVEAL'\)/.test(read('src/screens/HomeScreen.tsx')));
check('promo codes can unlock WORD_REVEAL (built-in code ftsh1 + env unlockModes whitelist)', /WORD_REVEAL/.test(read('src/engine/serverAuthoritativeEngine.ts')) && /ALLOWED_UNLOCK_MODES/.test(read('src/engine/serverAuthoritativeEngine.ts')));

// ── columns exactly like the reference ──
const cols = buildColumns(s1);
check('stage 1 has 3 columns side by side: [ع ف ب] | [س ي د و] | [ل م س] (same as the reference screens)',
  cols.length === 3 && sameSet(cols[0], ['ع','ف','ب']) && sameSet(cols[1], ['س','ي','د','و']) && sameSet(cols[2], ['ل','م','س']));
check('columns sit at x = 64 / 50 / 36 %, the first letter column on the right', columnX(0, 3) === 64 && columnX(1, 3) === 50 && columnX(2, 3) === 36);

// ── scrolling geometry ──
check('the letter whose index is current sits exactly on the white strip; the next ones follow below', letterY(2, 2) === STRIP_Y && letterY(3, 2) === STRIP_Y + ROW_PITCH && letterY(1, 2) === STRIP_Y - ROW_PITCH);
check('dragging a column down by 2 rows brings the 1st letter to the strip (like the reference: ع, ب, ف → ع on the strip)', indexAfterDrag(2, 2, 0, 3) === 0 && letterY(0, 0) === STRIP_Y);
check('dragging up moves a later letter to the strip', indexAfterDrag(0, -2, 0, 4) === 2);
check('a column can not scroll past its first / last letter', indexAfterDrag(0, 5, 0, 3) === 0 && indexAfterDrag(2, -9, 0, 3) === 2 && clampIndex(99, 4) === 3);
check('the finger can only stretch a little past the ends while dragging', clampDragRows(0, 3, 3) <= 0.45 && clampDragRows(2, -9, 3) >= 2 - (2 + 0.45) - 1e-9);
check('a quick flick adds inertia', indexAfterDrag(0, -1, -10, 6) > indexAfterDrag(0, -1, 0, 6));

// ── word on the strip ──
const idxFor = (ans) => splitAnswer(ans).map((ch, c) => cols[c].indexOf(ch));
check('the strip word is read from the right column to the left (عسل)', wordAtStrip(cols, idxFor('عسل')).join('') === 'عسل');
const answers = s1.clues.map(c => c.answer);
check('a correct combination is accepted', answers.every(a => matchWord(wordAtStrip(cols, idxFor(a)), answers) !== -1));
check('a wrong combination is not accepted (عيل / لسع)', matchWord(['ع','ي','ل'], answers) === -1 && matchWord(['ل','س','ع'], answers) === -1);
check('solved answers are not matched again', matchWord(['ع','س','ل'], ['فيل','بوم','عدس']) === -1);
check('letters are reusable by different words (ل ends both عسل and فيل, one copy)', cols[2].filter(l => l === 'ل').length === 1 && idxFor('عسل')[2] === idxFor('فيل')[2]);
check('the game never starts on a ready-made answer, for every stage', WORD_REVEAL_STAGES.every(s => {
  const c = buildColumns(s); return matchWord(wordAtStrip(c, initialIndexes(s, c)), s.clues.map(x => x.answer)) === -1;
}));
check('starting scroll positions are deterministic', JSON.stringify(initialIndexes(s1, cols)) === JSON.stringify(initialIndexes(s1, buildColumns(s1))));

// ── solved letters turn green ──
check('letters of a solved word are marked (ع س ل), others stay free (د, 2nd س in column 3)',
  isCellSolved(s1, [true, false, false, false], 0, 'ع') && isCellSolved(s1, [true, false, false, false], 1, 'س') && isCellSolved(s1, [true, false, false, false], 2, 'ل')
  && !isCellSolved(s1, [true, false, false, false], 1, 'د') && !isCellSolved(s1, [true, false, false, false], 2, 'س'));

// ── full play-through of every stage by scrolling the columns ──
function play(stage) {
  const c = buildColumns(stage); let idx = initialIndexes(stage, c); const solved = stage.clues.map(() => false);
  for (const k of stage.clues.map((_, i) => i)) {
    const unsolved = stage.clues.map((_, i) => i).filter(i => !solved[i]);
    // scroll the columns one by one, like the player (using the lamp's own target logic as the "player")
    for (let guard = 0; guard < 10; guard++) {
      const m = matchWord(wordAtStrip(c, idx), unsolved.map(i => stage.clues[i].answer));
      if (m !== -1) { solved[unsolved[m]] = true; break; }
      const h = pickHint(stage, c, idx, solved);
      if (!h) return false;
      idx = idx.map((v, i) => (i === h.column ? h.targetIndex : v));
    }
  }
  return solved.every(Boolean);
}
check('every stage can be completed by scrolling the columns', WORD_REVEAL_STAGES.every(play));

// lamp
const h = pickHint(s1, cols, [0, 0, 0], [false, false, false, false]);
check('lamp points at the first column that does not show the right letter of the first unsolved clue', h && h.clueIndex === 0 && cols[h.column][h.targetIndex] === splitAnswer('عسل')[h.column]);
check('lamp skips solved clues', pickHint(s1, cols, idxFor('عسل'), [true, false, false, false]).clueIndex === 1);

// ── integration (existing modes untouched) ──
const cwd = new URL('..', import.meta.url).pathname;
const changed = execSync('git diff --name-only main', { cwd }).toString().split('\n').filter(Boolean).concat(execSync('git ls-files --others --exclude-standard', { cwd }).toString().split('\n').filter(Boolean));
const forbidden = ['src/screens/SoloGameScreen.tsx', 'src/screens/OnlineGameScreen.tsx', 'src/screens/OnlineLobbyScreen.tsx', 'src/screens/DailyChallengeScreen.tsx', 'src/screens/LocalMultiGameScreen.tsx', 'src/components/GameBoard.tsx', 'src/engine/wordSearch.ts'];
check('existing game screens/engine files are not modified', forbidden.every(f => !changed.includes(f)));
check('mode is registered: ScreenState + App route + Home entry', /'WORD_REVEAL'/.test(read('src/types/game.ts')) && /currentScreen === 'WORD_REVEAL'/.test(read('src/App.tsx')) && /home-word-reveal/.test(read('src/screens/HomeScreen.tsx')));
const scr = read('src/screens/WordRevealScreen.tsx');
check('columns are touch-draggable and do not scroll the page (pointer events + touch-action none)', /onPointerDown=\{onColumnPointerDown/.test(scr) && /onPointerMove=\{onColumnPointerMove/.test(scr) && /touchAction: 'none'/.test(scr));
check('letters glide (top transition) and follow the finger while dragging', /transition: dragging/.test(scr) && /top \$\{SNAP_MS\}ms/.test(scr));
check('the glowing capsule strip sits in the middle of the letters area and covers every column', /data-testid="word-reveal-strip"/.test(scr) && /STRIP_Y - STRIP_HALF_HEIGHT/.test(scr) && /stripWidth/.test(scr));
const ART_FILES = ['bg', 'board', 'back', 'settings', 'hint'];
check('design artwork from the supplied sheet is bundled (public/assets/word-reveal) and wired into the screen', ART_FILES.every(n => fs.existsSync(new URL(`../public/assets/word-reveal/${n}.webp`, import.meta.url)) && scr.includes(`/assets/word-reveal/${n}.webp`)));
check('artwork stays small for the app size (all word-reveal images < 150 KB)', ART_FILES.every(n => fs.statSync(new URL(`../public/assets/word-reveal/${n}.webp`, import.meta.url)).size < 150 * 1024));
check('header like the design: back + lamp (with live hint count) on the left, stage pill in the middle, settings on the right', /dir="ltr"/.test(scr) && /word-reveal-hint-count/.test(scr) && /word-reveal-settings/.test(scr) && /onNavigate\('SETTINGS'\)/.test(scr));
check('page is a fixed picture: no vertical page scroll or bounce', /fixed inset-0/.test(scr) && /overflow-hidden/.test(scr) && /overscrollBehavior: 'none'/.test(scr) && !/min-h-dvh/.test(scr));
check('clue board is the parchment artwork with a check box and a lime answer capsule per clue', /ART\.board/.test(scr) && /BOARD_ROWS_Y/.test(scr) && /TILE_STYLE/.test(scr));
check('answers are only rendered after the clue is solved', /isSolved \? \(/.test(scr) && /\{c\.answer\}/.test(scr));
check('stage start/complete/lamp go through the server (energy 2 per game, progress, hints)', /api\/word-reveal\/start/.test(scr) && /api\/word-reveal\/complete/.test(scr) && /api\/word-reveal\/hint/.test(scr));
const srv = read('server.ts');
check('server: stage unlock order, one-time reward, energy charge, hint balance', /stageNum > done \+ 1/.test(srv) && /stageNum !== done \+ 1/.test(srv) && /api\/word-reveal\/start[\s\S]{0,1300}spendGameEnergy/.test(srv) && /api\/word-reveal\/hint[\s\S]{0,700}hintsRemaining/.test(srv));

console.log(`\n=== WORD REVEAL SUMMARY: ${pass}/${pass + fail} PASSED ===`);
process.exit(fail ? 1 : 0);
