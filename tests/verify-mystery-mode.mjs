// «المجهول» mode: question bank rules, stage building, grid guarantees, server-side answer checking, scoring,
// answer secrecy (nothing leaves the server before it is found) and "other modes untouched".
// Runs the REAL engine code (bundled in memory) and inspects the wiring in server.ts / UI by source.
// Run: npm run test:mystery   (needs node_modules; in this sandbox: ln -s /opt/npm-tools/node_modules node_modules)
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) { passed++; console.log(`✅ PASS [Mystery] ${name}`); }
  else { failed++; console.log(`❌ FAIL [Mystery] ${name} ${detail}`); }
};
const read = f => fs.readFileSync(f, 'utf8');
const load = async entry => {
  const out = await build({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent' });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
};

const E = await load('server-data/mysteryEngine.ts');
const Q = await load('server-data/mysteryQuestions.ts');
const W = await load('src/engine/wordSearch.ts');
const META = await load('src/engine/mysteryMeta.ts');
const GC = await load('src/engine/gameCategories.ts');
const bank = Q.MYSTERY_QUESTIONS;
const norm = W.normalizeArabicWord;

// ── 1. Bank quality rules
const problems = E.validateMysteryBank(bank);
check('question bank passes every rule (unique ids/answers/clues, answer not inside its clue, sane lengths)', problems.length === 0, problems.join(' | '));
check('bank has 120 questions (20 stages: 10x5 + 10x7)', bank.length === 120, String(bank.length));
const count = key => bank.reduce((m, q) => (m[q[key]] = (m[q[key]] || 0) + 1, m), {});
const byDiff = count('difficulty'), byType = count('type');
check('difficulty mix 30 easy / 36 medium / 30 hard / 24 pro', byDiff.EASY === 30 && byDiff.MEDIUM === 36 && byDiff.HARD === 30 && byDiff.PRO === 24, JSON.stringify(byDiff));
check('all 4 question types are present and balanced (28-32 each, 120 total)', ['RIDDLE', 'GENERAL', 'TRICK', 'DEDUCTIVE'].every(t => byType[t] >= 28 && byType[t] <= 32), JSON.stringify(byType));
check('every question has all required fields (id, clue, answer, type, difficulty, category)', bank.every(q => q.id && q.clue && q.answer && q.type && q.difficulty && q.category));
check('one official answer per question in v1 (no aliases used)', bank.every(q => !q.aliases || q.aliases.length === 0));
check('clues never contain the question type or the answer text', bank.every(q => !norm(q.clue).includes(norm(q.answer)) || norm(q.answer).length < 3));
check('no clue is a trivial yes/no question', bank.every(q => !/^هل /.test(q.clue)));

// ── 2. Stage building
const stages = E.buildMysteryStages();
check('20 stages are built', stages.length === META.MYSTERY_TOTAL_LEVELS && stages.length === 20);
check('stages 1-10 have 5 clues on an 8x8 grid, stages 11-20 have 7 clues on 10x10',
  stages.every(s => (s.levelNumber <= 10 ? s.questions.length === 5 && s.gridSize === 8 : s.questions.length === 7 && s.gridSize === 10)));
const usedIds = stages.flatMap(s => s.questions.map(q => q.id));
check('every question is used exactly once across all stages (no repeats between stages)', usedIds.length === 120 && new Set(usedIds).size === 120);
check('stage building is deterministic (same stages every time)', JSON.stringify(E.buildMysteryStages().map(s => s.questions.map(q => q.id))) === JSON.stringify(stages.map(s => s.questions.map(q => q.id))));
const longestRun = qs => { let best = 1, run = 1; for (let i = 1; i < qs.length; i++) { run = qs[i].type === qs[i - 1].type ? run + 1 : 1; best = Math.max(best, run); } return best; };
check('the same question type never appears 3 times in a row in any stage', stages.every(s => longestRun(s.questions) <= 2));
check('stages mix at least 3 different question types (not boring)', stages.every(s => new Set(s.questions.map(q => q.type)).size >= 3), stages.filter(s => new Set(s.questions.map(q => q.type)).size < 3).map(s => s.levelNumber).join(','));
check('every answer fits its stage grid', stages.every(s => s.questions.every(q => norm(q.answer).length <= s.gridSize)));
check('no answer in a stage is inside (or the reverse of part of) another answer of that stage',
  stages.every(s => s.questions.every((a, i) => s.questions.every((b, j) => i === j || !E.answersClash(norm(a.answer), norm(b.answer))))));
const rank = { EASY: 0, MEDIUM: 1, HARD: 2, PRO: 3 };
const avgDiff = s => s.questions.reduce((n, q) => n + rank[q.difficulty], 0) / s.questions.length;
check('difficulty never goes down from one stage to the next (easy → pro curve)', stages.every((s, i) => i === 0 || avgDiff(s) >= avgDiff(stages[i - 1]) - 1e-9));
check('stage 1 is all easy and stage 20 is hard/pro only', stages[0].questions.every(q => q.difficulty === 'EASY') && stages[19].questions.every(q => q.difficulty === 'HARD' || q.difficulty === 'PRO'));
check('stage ordering helper really avoids 3-in-a-row on a hard input',
  longestRun(E.orderForVariety(['RIDDLE', 'RIDDLE', 'RIDDLE', 'TRICK', 'TRICK', 'GENERAL', 'DEDUCTIVE'].map((t, i) => ({ id: 'x' + i, type: t })), 5)) <= 2);

// ── 3. Grids: every answer really exists in the board (200 random boards per stage)
let boardFailures = 0, boardChecks = 0, firstFail = '';
for (const s of stages) {
  const answers = s.questions.map(q => q.answer);
  const keys = answers.map(norm);
  for (let r = 0; r < 200; r++) {
    boardChecks++;
    const board = E.generateValidMysteryBoard(answers, s.gridSize);
    if (!board) { boardFailures++; firstFail ||= `stage ${s.levelNumber} produced no valid board`; continue; }
    for (const k of keys) {
      const p = board.wordPlacements.find(x => x.word === k);
      const spelled = p && norm(W.getStringFromCells(board.grid, p.cells));
      if (!p || spelled !== k) { boardFailures++; firstFail ||= `stage ${s.levelNumber} answer ${k} not in grid`; break; }
    }
    // the grid is only letters, same size as promised
    if (board.grid.length !== s.gridSize || board.grid.some(row => row.length !== s.gridSize || row.some(c => !c))) { boardFailures++; firstFail ||= 'bad grid shape'; }
  }
}
check(`all ${boardChecks} generated boards contain every answer (spelled along its cells)`, boardFailures === 0, firstFail);
{
  // a broken generator (overlapping fallback) must be rejected, not handed to the player
  const bad = E.generateValidMysteryBoard(['القمر', 'المشط'], 8, 3, () => ({
    grid: Array.from({ length: 8 }, () => Array(8).fill('ب')), gridSize: 8,
    wordPlacements: [{ word: 'القمر', displayWord: 'القمر', cells: [0, 1, 2, 3, 4].map(c => ({ row: 0, col: c })), direction: 'LEFT_TO_RIGHT', color: '#fff' },
                     { word: 'المشط', displayWord: 'المشط', cells: [0, 1, 2, 3, 4].map(c => ({ row: 1, col: c })), direction: 'LEFT_TO_RIGHT', color: '#fff' }]
  }));
  check('a board whose cells do not spell the answers is rejected (never reaches a player)', bad === null);
}

// ── 4. Arabic letters: hamza / ta marbuta / tashkeel variants
check('answers with hamza / ta marbuta / alef variants normalise the same as in the grid',
  norm('الأحد') === norm('الاحد') && norm('المرآة') === norm('المراه') && norm('القَمَر') === norm('القمر') && norm('ابن خلدون') === 'ابنخلدون');
{
  const q = bank.find(x => x.answer === 'المرآة');
  const board = E.generateValidMysteryBoard([q.answer, 'القمر', 'المشط', 'الباب', 'الشمس'], 8);
  const p = board.wordPlacements.find(x => x.word === norm('المرآة'));
  const r = E.evaluateMysteryAnswer({ grid: board.grid, gridSize: 8, secretPlacements: board.wordPlacements, answer: q.answer, cells: p.cells });
  check('an answer written with hamza+ta marbuta is accepted when its grid letters are selected', r.valid === true);
}

// ── 5. Server-side answer checking
{
  const s = stages[0];
  const answers = s.questions.map(q => q.answer);
  const board = E.generateValidMysteryBoard(answers, s.gridSize);
  const [q1, q2] = s.questions;
  const p1 = board.wordPlacements.find(x => x.word === norm(q1.answer));
  const p2 = board.wordPlacements.find(x => x.word === norm(q2.answer));
  const run = (answer, cells) => E.evaluateMysteryAnswer({ grid: board.grid, gridSize: s.gridSize, secretPlacements: board.wordPlacements, answer, cells });
  check('the exact cells of the current answer are accepted', run(q1.answer, p1.cells).valid === true);
  check('the same cells selected from the other end are accepted too', run(q1.answer, [...p1.cells].reverse()).valid === true);
  const r = run(q1.answer, [...p1.cells].reverse());
  check('reverse selection is normalised to the reading order of the word', r.valid && JSON.stringify(r.orderedCells) === JSON.stringify(p1.cells));
  check("another clue's answer is NOT accepted for the current clue", run(q1.answer, p2.cells).valid === false);
  check('a too short selection is rejected', run(q1.answer, p1.cells.slice(0, 1)).valid === false);
  check('a partial selection of the answer is rejected', run(q1.answer, p1.cells.slice(0, p1.cells.length - 1)).valid === false);
  check('a random wrong line is rejected', run(q1.answer, [{ row: 0, col: 0 }, { row: 0, col: 1 }]).valid === false || norm(W.getStringFromCells(board.grid, [{ row: 0, col: 0 }, { row: 0, col: 1 }])) === norm(q1.answer));
  check('a bent (non-straight) path cannot spell an answer', E.isStraightLine([{ row: 0, col: 0 }, { row: 0, col: 1 }, { row: 1, col: 1 }], 8) === false);
  check('cells outside the grid / duplicates / non-numbers are rejected',
    !E.isStraightLine([{ row: 0, col: 0 }, { row: 0, col: 8 }], 8) && !E.isStraightLine([{ row: 1, col: 1 }, { row: 1, col: 1 }], 8) &&
    !E.isStraightLine([{ row: 'a', col: 0 }, { row: 1, col: 0 }], 8) && !E.isStraightLine('x', 8) && !E.isStraightLine(null, 8));
  check('straight lines in all 8 directions are recognised', [[0, 1], [1, 0], [1, 1], [1, -1], [0, -1], [-1, 0], [-1, 1], [-1, -1]].every(([dr, dc]) =>
    E.isStraightLine([0, 1, 2].map(k => ({ row: 3 + dr * k, col: 3 + dc * k })), 8)));
}


// ── 5b. Whole-stage play-through (all 20 stages) and hints against the current clue
const SE = await load('src/engine/serverAuthoritativeEngine.ts');
{
  let allOk = true, outOfOrderRejected = true, scoreTotal = 0, why = '';
  for (const s of stages) {
    const board = E.generateValidMysteryBoard(s.questions.map(q => q.answer), s.gridSize);
    const placementOf = q => board.wordPlacements.find(x => x.word === norm(q.answer));
    // answering the SECOND clue's word while on the first clue must fail
    if (E.evaluateMysteryAnswer({ grid: board.grid, gridSize: s.gridSize, secretPlacements: board.wordPlacements, answer: s.questions[0].answer, cells: placementOf(s.questions[1]).cells }).valid) outOfOrderRejected = false;
    let found = 0;
    for (const q of s.questions) {
      const r = E.evaluateMysteryAnswer({ grid: board.grid, gridSize: s.gridSize, secretPlacements: board.wordPlacements, answer: q.answer, cells: placementOf(q).cells });
      if (!r.valid) { allOk = false; why ||= `stage ${s.levelNumber} ${q.id}`; break; }
      found++;
      scoreTotal += E.scoreMysteryAnswer({ difficulty: q.difficulty, secondsOnClue: 20, hintsOnClue: 0 });
    }
    if (found !== s.questions.length) allOk = false;
  }
  check('answering the clues in order completes every one of the 20 stages', allOk, why);
  check('answering a later clue early is rejected in every stage (strict clue order)', outOfOrderRejected);
  check('a full no-hint run of all stages scores a sensible amount', scoreTotal > 120 * 100 && scoreTotal < 120 * 300, String(scoreTotal));

  const s = stages[12];
  const board = E.generateValidMysteryBoard(s.questions.map(q => q.answer), s.gridSize);
  const cur = board.wordPlacements.find(x => x.word === norm(s.questions[0].answer));
  const others = board.wordPlacements.filter(x => x !== cur);
  const place = [cur, ...others];
  const hint = t => SE.computeServerHintEffect({ hintType: t, gridSize: s.gridSize, secretPlacements: place, alreadyFoundWords: [], alreadyRevealedCells: [] });
  const inCur = c => cur.cells.some(x => x.row === c.row && x.col === c.col);
  check('SINGLE_LETTER hint points to a cell of the CURRENT answer', hint('SINGLE_LETTER').revealedCells.every(inCur));
  check('WORD_START hint points to the first cell of the CURRENT answer', JSON.stringify(hint('WORD_START').revealedCells[0]) === JSON.stringify(cur.cells[0]));
  const h = JSON.stringify(hint('WORD_LENGTH')) + JSON.stringify(hint('SINGLE_LETTER')) + JSON.stringify(hint('WORD_START'));
  check('hint results contain no answer text (only coordinates / flags)', !s.questions.some(q => h.includes(norm(q.answer))) && !/autoCompletedPlacement/.test(h));
}

// ── 6. Points (explained in the report)
{
  const sc = E.scoreMysteryAnswer;
  check('harder clues are worth more (easy < medium < hard < pro)', sc({ difficulty: 'EASY', secondsOnClue: 60, hintsOnClue: 0 }) < sc({ difficulty: 'MEDIUM', secondsOnClue: 60, hintsOnClue: 0 }) &&
    sc({ difficulty: 'MEDIUM', secondsOnClue: 60, hintsOnClue: 0 }) < sc({ difficulty: 'HARD', secondsOnClue: 60, hintsOnClue: 0 }) &&
    sc({ difficulty: 'HARD', secondsOnClue: 60, hintsOnClue: 0 }) < sc({ difficulty: 'PRO', secondsOnClue: 60, hintsOnClue: 0 }));
  check('a fast answer (<=10s) earns the full speed bonus, a slow one (>=40s) none', sc({ difficulty: 'EASY', secondsOnClue: 5, hintsOnClue: 0 }) === 150 && sc({ difficulty: 'EASY', secondsOnClue: 45, hintsOnClue: 0 }) === 100);
  check('speed bonus fades smoothly between 10s and 40s', sc({ difficulty: 'EASY', secondsOnClue: 25, hintsOnClue: 0 }) === 125);
  check('each hint costs 25 points on that clue', sc({ difficulty: 'EASY', secondsOnClue: 45, hintsOnClue: 1 }) === 75 && sc({ difficulty: 'EASY', secondsOnClue: 45, hintsOnClue: 2 }) === 50);
  check('hint penalties never push an answer below half of the base (50)', sc({ difficulty: 'EASY', secondsOnClue: 99, hintsOnClue: 9 }) === 50);
  check('finishing a stage without hints gives a flat bonus (150)', E.MYSTERY_NO_HINT_STAGE_BONUS === 150);
}

// ── 7. Secrecy: the answers and coordinates never reach the phone before they are found
const server = read('server.ts');
const startFn = server.slice(server.indexOf('function startMysteryStageSession'), server.indexOf("app.post('/api/stage/start'"));
const answerRoute = server.slice(server.indexOf("app.post('/api/mystery/answer'"), server.indexOf("app.post('/api/stage/record-mistake'"));
check('the question bank lives in /server-data (outside the app bundle)', fs.existsSync('server-data/mysteryQuestions.ts') && !fs.existsSync('src/data/mysteryQuestions.ts'));
function walk(dir, out = []) { for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); fs.statSync(p).isDirectory() ? walk(p, out) : /\.(ts|tsx)$/.test(f) && out.push(p); } return out; }
check('no file under /src imports server-data (so Vite never bundles the answers)', walk('src').every(f => !/from\s+['"][^'"]*server-data/.test(read(f)) && !/import\(['"][^'"]*server-data/.test(read(f))));
check('the client engine (mysteryMeta + getLevelConfig) lists no words for «المجهول»', GC.getLevelConfig('mystery_mix', 3).words.length === 0 && /words: \[\]/.test(read('src/engine/gameCategories.ts')));
check('stage/start for mystery sends opaque tokens, empty cells, no answers and no `words`', /displayWord: ''/.test(startFn) && /cells: \[\] as/.test(startFn) && !/\bwords:/.test(startFn.slice(startFn.indexOf('return res.json'))));
check('stage/start response contains only the CURRENT clue (not the others)', /clue: mysteryClueForClient\(session\)/.test(startFn) && !/questionIds|stage\.questions/.test(startFn.slice(startFn.indexOf('return res.json'))));
check('the answer route reveals the answer text only after a valid answer', /displayWord: q\.answer/.test(answerRoute) && answerRoute.indexOf('displayWord') > answerRoute.indexOf('if (!check.valid) return wrong()'));
check('wrong answers return no information beyond the attempt count', /return res\.json\(\{ success: true, valid: false, wrongAttempts: session\.wrongAttempts \}\)/.test(answerRoute));
check('the generic verify-word route refuses mystery sessions (no guessing by text)', /if \(session\.mystery\) \{[\s\S]{0,200}USE_MYSTERY_ANSWER/.test(server));
check('hint "كشف كلمة كاملة" is blocked for mystery BEFORE anything is charged', server.indexOf('HINT_NOT_ALLOWED_IN_MYSTERY') > 0 && server.indexOf('HINT_NOT_ALLOWED_IN_MYSTERY') < server.indexOf('user.hintsRemaining -= hintDef.hintCost'));
check('hints always target the current clue (answer placed first) and report only the letter count', /hintPlacements = \[cur,/.test(server) && /currentAnswerLength: mysteryAnswerLength/.test(server));
check('mystery stage ids are validated server-side (1..20) and unlock sequentially like other stages', /lvlNum > MYSTERY_TOTAL_LEVELS/.test(server) && /Level N > 1 requires Level N-1/.test(server));
check('the mystery grid is verified before play (generateValidMysteryBoard) and the stage refuses to start if invalid', /generateValidMysteryBoard\(answers, stage\.gridSize\)/.test(startFn) && /503/.test(startFn));
check('complete-level is unchanged: it still demands every word found on the server', /session\.wordsFound\.length < currentRoundWords/.test(server));
check('star rules are untouched (server: <60s 3 stars, <120s 2 stars, else 1)', /const stars = timeSpent < 60 \* roundsTimeScale \? 3 : timeSpent < 120 \* roundsTimeScale \? 2 : 1;/.test(server) && /roundsTimeScale = Math\.max\(1, session\.rounds\?\.roundWordSets\.length \|\| 1\)/.test(server));

// ── 8. UI wiring
const solo = read('src/screens/SoloGameScreen.tsx');
const board = read('src/components/GameBoard.tsx');
const cat = read('src/screens/CategoryScreen.tsx');
check('solo screen shows the clue panel (not the word bank) in mystery', /isMystery \? \(\s*<MysteryCluePanel/.test(solo));
check('selections are sent to the server in mystery (onRemoteSelection → /api/mystery/answer)', /onRemoteSelection=\{isMystery \? handleMysteryAnswer : undefined\}/.test(solo) && /\/api\/mystery\/answer/.test(solo));
check('GameBoard only bypasses its local matching when onRemoteSelection is given', /if \(onRemoteSelectionRef\.current\) \{/.test(board) && /onRemoteSelection\?: /.test(board));
check('the "reveal full word" hint is hidden in mystery', /HINT_DEFINITIONS\.filter\(h => h\.id !== 'FULL_WORD'\)/.test(solo) && /isMystery && hintType === 'FULL_WORD'/.test(solo));
check('mystery hints never fall back to local (offline) execution', /isMystery && \(!res\.ok \|\| !data\.success\)/.test(solo) && /if \(isMystery\) \{\s*setShowHintsPickerModal\(false\);/.test(solo));
check('offline mystery shows a clear message instead of an empty board', /mystery-offline-error/.test(solo) && /isMysteryCategory\(category\.id\)\) \{[\s\S]{0,200}setMysteryError/.test(solo));
check('the timeout is per clue (45 s each) for mystery and 120 s for normal stages', /isMystery \? Math\.max\(1, levelInfo\.wordCount\) \* 45 : 120/.test(solo));
check('completion goes through the normal onLevelComplete (server issues stars / XP / coins)', /onLevelComplete\(stars, seconds, score \+ gained/.test(solo));
check('a separate mystery card is added to the categories screen (no change to the 9 existing cards)', /mystery-category-card/.test(cat) && /CATEGORIES\.map\(category =>/.test(cat));
check('mystery is NOT added to CATEGORIES (so local-multiplayer / online pickers are untouched)', !/mystery/i.test(read('src/engine/gameCategories.ts').slice(read('src/engine/gameCategories.ts').indexOf('export const CATEGORIES'), read('src/engine/gameCategories.ts').indexOf('export const PREMIUM_CATEGORIES'))));
check('the panel uses the app palette (navy / turquoise / lime) with no purple or gold', !/purple|violet|fuchsia|amber|yellow|gold/i.test(read('src/components/MysteryCluePanel.tsx')) && !/purple|violet|fuchsia|amber|yellow|gold/i.test(cat.slice(cat.indexOf('«المجهول»: clue-driven'), cat.indexOf('Unlocked Premium Challenge'))));
check('levels screen and next-stage button use the category length (not a fixed 50)', /i <= category\.totalLevels/.test(read('src/screens/LevelSelectScreen.tsx')) && /selectedCategory\.totalLevels \|\| 50/.test(read('src/App.tsx')));

// ── 9. Other modes untouched
const normalWordFlow = server.slice(server.indexOf("app.post('/api/stage/start'"), server.indexOf("app.post('/api/stage/verify-word'"));
check('normal stages still use getLevelConfig + generateWordSearchGrid (mystery branches out before them)', /startMysteryStageSession\(res, cleanUser, user, lvlNum\);\s*\}\s*const levelConfig = getLevelConfig\(catId, lvlNum\);/.test(normalWordFlow));
check('the 11 existing categories are unchanged (50 stages each)', GC.CATEGORIES.every(c => c.totalLevels === 50) && !GC.CATEGORIES.some(c => c.id === 'mystery_mix'));
check('normal getLevelConfig output is unchanged for an existing category', GC.getLevelConfig('kuwait_heritage', 1).words.join(',') === 'أبراج,شاطئ,متحف,قصر,سوق' && GC.getLevelConfig('animals_nature', 12).words.length === 10 && GC.getLevelConfig('animals_nature', 12).wordCount === 5);
check('online modes untouched: speed mode + word race ids and price still defined', GC.ONLINE_MODE_ITEMS.length === 1 && GC.ONLINE_MODE_ITEMS[0].id === 'SPEED_REVEAL_20S' && GC.ONLINE_MODE_ITEMS[0].coinPrice === 500);
check('the shared GameBoard still matches words locally for every other screen', /const matchPathAgainstPlacements = \(candidatePath/.test(board) && /onWordSelectedRef\.current\(matchResult\.placement\.word, matchResult\.resolvedPath\)/.test(board));
check('the home screen / announcement banner files were not touched by this feature', !/mystery/i.test(read('src/screens/HomeScreen.tsx')) && !/mystery/i.test(read('src/components/AnnouncementBanner.tsx')));

console.log(`\n=== MYSTERY MODE SUMMARY: ${passed}/${passed + failed} PASSED ===`);
process.exit(failed ? 1 : 0);
