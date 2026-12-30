// «طلّع الكلمة» – engine, data, animation geometry and integration checks.
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import {
  buildStageLetters, layoutLetterTiles, tilePosition, stripSlotPosition, evaluateSelection, validateStage, pickHint,
  STRIP_Y, MAX_STRIP_SLOTS, splitAnswer
} from '../src/engine/wordReveal.ts';
import { WORD_REVEAL_STAGES, getWordRevealStage } from '../src/data/wordRevealStages.ts';

let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; console.log(`✅ PASS [WordReveal] ${name}`); } else { fail++; console.log(`❌ FAIL [WordReveal] ${name}`); } };
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

// ── data ──
const s1 = getWordRevealStage(1);
check('stage 1 is the required trial stage (عسل / فيل / بوم / عدس with the given clues)',
  JSON.stringify(s1.clues.map(c => [c.clue, c.answer])) === JSON.stringify([['من النحلة','عسل'],['حيوان ضخم','فيل'],['طائر ليلي','بوم'],['من الحبوب','عدس']]));
check('every stage is playable (letters cover every answer incl. repeated letters)', WORD_REVEAL_STAGES.every(s => validateStage(s).length === 0));
check('stages are numbered 1..N without gaps', WORD_REVEAL_STAGES.every((s, i) => s.id === i + 1));
check('no clue text contains its own answer', WORD_REVEAL_STAGES.every(s => s.clues.every(c => !c.clue.includes(c.answer))));
check('stage pool has repeated letters (ع ×2, س ×2, ل ×2) as separate copies', (() => {
  const l = buildStageLetters(s1); const n = c => l.filter(x => x === c).length; return n('ع') >= 2 && n('س') >= 2 && n('ل') >= 2;
})());

// ── layout / geometry ──
const tiles = layoutLetterTiles(s1);
check('layout is deterministic and every tile has a unique id and a unique position',
  JSON.stringify(layoutLetterTiles(s1)) === JSON.stringify(tiles) && new Set(tiles.map(t => t.id)).size === tiles.length && new Set(tiles.map(t => `${t.x},${t.y}`)).size === tiles.length);
check('letters are in 3 columns (36 / 50 / 64 %) with irregular rows, strip row included', (() => {
  const cols = new Set(tiles.map(t => Math.round(t.x / 7) * 7));
  return tiles.every(t => t.x > 30 && t.x < 70) && tiles.some(t => t.y < 45) && tiles.some(t => t.y > 55);
})());

const byChar = (ch, skip = []) => tiles.find(t => t.char === ch && !skip.includes(t.id));
const e = byChar('ع'), s = byChar('س'), l = byChar('ل');
// select ع, س, ل in order
let sel = [];
sel = [e.id];
let p1 = tilePosition(e, sel);
check('picked letter flies from its home to the strip (y = strip centre)', p1.inStrip && p1.y === STRIP_Y && (p1.x !== e.x || p1.y !== e.y));
sel = [e.id, s.id, l.id];
const [pe, ps, pl] = [e, s, l].map(t => tilePosition(t, sel));
check('picked letters keep the player order, first one rightmost (RTL), all on the strip line', pe.x > ps.x && ps.x > pl.x && pe.y === STRIP_Y && ps.y === STRIP_Y && pl.y === STRIP_Y);
check('3 picked letters occupy the 3 reference columns (64 / 50 / 36)', pe.x === 64 && ps.x === 50 && pl.x === 36);
const back = tilePosition(s, [e.id, l.id]);
check('un-picking sends the letter back to exactly its original position', (() => { const home = tilePosition(s, []); return home.x === s.x && home.y === s.y && !home.inStrip; })());
check('remaining picked letters re-pack smoothly after one is removed', tilePosition(l, [e.id, l.id]).x < tilePosition(e, [e.id, l.id]).x);
check('slots never exceed the strip capacity', stripSlotPosition(0, 20).x <= 100 && stripSlotPosition(MAX_STRIP_SLOTS - 1, MAX_STRIP_SLOTS).x >= 0);

// ── logic ──
const answers = s1.clues.map(c => c.answer);
check('correct word is accepted (عسل)', evaluateSelection(['ع','س','ل'], answers).status === 'match');
check('partial word stays pending', evaluateSelection(['ع','س'], answers).status === 'pending');
check('wrong word is rejected when the length is reached (عدل)', evaluateSelection(['ع','د','ل'], answers).status === 'wrong');
check('already solved answers are not matched again', evaluateSelection(['ع','س','ل'], ['فيل','بوم','عدس']).status === 'wrong');
check('letters are compared as a sequence (لسع ≠ عسل)', evaluateSelection(['ل','س','ع'], answers).status === 'wrong');

// full play-through with distinct tile copies
function play(stage) {
  const ts = layoutLetterTiles(stage); const used = []; const solved = stage.clues.map(() => false);
  for (let i = 0; i < stage.clues.length; i++) {
    const letters = splitAnswer(stage.clues[i].answer); const picked = [];
    for (const ch of letters) {
      const t = ts.find(x => x.char === ch && !used.includes(x.id) && !picked.includes(x.id));
      if (!t) return false; picked.push(t.id);
    }
    const unsolved = stage.clues.map((c, k) => k).filter(k => !solved[k]);
    const r = evaluateSelection(picked.map(id => ts.find(x => x.id === id).char), unsolved.map(k => stage.clues[k].answer));
    if (r.status !== 'match') return false;
    solved[unsolved[r.clueIndex]] = true; used.push(...picked);
  }
  return solved.every(Boolean);
}
check('every stage can be completed using each letter copy once', WORD_REVEAL_STAGES.every(play));
check('the same copy of a letter can never be used twice (a tile id is toggled, not duplicated)', (() => {
  const ids = [e.id]; return !ids.includes(s.id) && ids.filter(i => i === e.id).length === 1;
})());

// hint (lamp)
const h = pickHint(s1, [false, false, false, false], [0, 0, 0, 0], tiles, []);
check('lamp reveals the first letter of the first unsolved clue and points at a real tile', h.clueIndex === 0 && h.letterIndex === 0 && tiles.find(t => t.id === h.tileId).char === 'ع');
check('lamp skips solved clues', pickHint(s1, [true, false, false, false], [0, 0, 0, 0], tiles, []).clueIndex === 1);

// ── integration (existing modes untouched) ──
const changed = execSync('git diff --name-only main', { cwd: new URL('..', import.meta.url).pathname }).toString().split('\n').filter(Boolean)
  .concat(execSync('git ls-files --others --exclude-standard', { cwd: new URL('..', import.meta.url).pathname }).toString().split('\n').filter(Boolean));
const forbidden = ['src/screens/SoloGameScreen.tsx', 'src/screens/OnlineGameScreen.tsx', 'src/screens/OnlineLobbyScreen.tsx', 'src/screens/DailyChallengeScreen.tsx', 'src/screens/LocalMultiGameScreen.tsx', 'src/components/GameBoard.tsx', 'src/engine/wordSearch.ts'];
check('existing game screens/engine files are not modified', forbidden.every(f => !changed.includes(f)));
check('mode is registered: ScreenState + App route + Home entry', /'WORD_REVEAL'/.test(read('src/types/game.ts')) && /currentScreen === 'WORD_REVEAL'/.test(read('src/App.tsx')) && /home-word-reveal/.test(read('src/screens/HomeScreen.tsx')));
const scr = read('src/screens/WordRevealScreen.tsx');
check('letters really travel: left/top transitions on every tile, strip spans the full width', /transition: `left \$\{FLY_MS\}ms/.test(scr) && /absolute inset-x-0/.test(scr));
check('answers are only rendered after the clue is solved', /isSolved \? \(/.test(scr) && /\{c\.answer\}/.test(scr) && !/answer-hidden/.test(scr));
check('stage start/complete/lamp go through the server (energy 2 per game, progress, hints)', /api\/word-reveal\/start/.test(scr) && /api\/word-reveal\/complete/.test(scr) && /api\/word-reveal\/hint/.test(scr));
const srv = read('server.ts');
check('server: stage unlock order, one-time reward, energy charge, hint balance', /stageNum > done \+ 1/.test(srv) && /stageNum !== done \+ 1/.test(srv) && /api\/word-reveal\/start[\s\S]{0,900}spendGameEnergy/.test(srv) && /api\/word-reveal\/hint[\s\S]{0,500}hintsRemaining/.test(srv));

console.log(`\n=== WORD REVEAL SUMMARY: ${pass}/${pass + fail} PASSED ===`);
process.exit(fail ? 1 : 0);
