// «المجهول» game logic — SERVER ONLY (uses the answer bank). Pure functions so they can be unit-tested.
import { generateWordSearchGrid, getStringFromCells, normalizeArabicWord, type GeneratedBoard } from '../src/engine/wordSearch.ts';
import type { WordPlacement } from '../src/types/game.ts';
import { getMysteryLevelShape, MYSTERY_TOTAL_LEVELS } from '../src/engine/mysteryMeta.ts';
import {
  MYSTERY_QUESTIONS,
  type MysteryDifficulty,
  type MysteryQuestion,
  type MysteryQuestionType
} from './mysteryQuestions.ts';

type DiffPlan = Partial<Record<MysteryDifficulty, number>>;

/**
 * Difficulty curve per stage (number of clues of each difficulty). Stages 1-10 have 5 clues, 11-20 have 7.
 * Easy → medium → hard → pro; every stage mixes at most two neighbouring difficulties so it never jumps.
 * Totals across the 20 stages: 30 easy, 36 medium, 30 hard, 24 pro = 120 distinct questions (each used once).
 */
export const MYSTERY_DIFFICULTY_PLAN: DiffPlan[] = [
  { EASY: 5 }, { EASY: 5 }, { EASY: 4, MEDIUM: 1 }, { EASY: 4, MEDIUM: 1 }, { EASY: 3, MEDIUM: 2 },
  { EASY: 3, MEDIUM: 2 }, { EASY: 2, MEDIUM: 3 }, { EASY: 2, MEDIUM: 3 }, { EASY: 1, MEDIUM: 4 }, { EASY: 1, MEDIUM: 4 },
  { MEDIUM: 5, HARD: 2 }, { MEDIUM: 4, HARD: 3 }, { MEDIUM: 4, HARD: 3 }, { MEDIUM: 3, HARD: 4 },
  { HARD: 4, PRO: 3 }, { HARD: 4, PRO: 3 }, { HARD: 3, PRO: 4 }, { HARD: 3, PRO: 4 }, { HARD: 2, PRO: 5 }, { HARD: 2, PRO: 5 }
];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle<T>(list: T[], seed: number): T[] {
  const rnd = mulberry32(seed);
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function mysteryAnswerKey(q: Pick<MysteryQuestion, 'answer'>): string {
  return normalizeArabicWord(q.answer);
}

const reverseStr = (s: string) => s.split('').reverse().join('');

/** Two answers clash if one is inside the other (forward or backward) → the grid could accept the wrong clue's word. */
export function answersClash(a: string, b: string): boolean {
  if (!a || !b) return false;
  return a.includes(b) || b.includes(a) || a.includes(reverseStr(b)) || b.includes(reverseStr(a));
}

/** Orders a stage's questions so the same type never appears 3 times in a row (and adjacent repeats are minimised). */
export function orderForVariety(questions: MysteryQuestion[], seed: number): MysteryQuestion[] {
  const n = questions.length;
  if (n <= 2) return [...questions];
  const base = seededShuffle(questions, seed);
  let best: MysteryQuestion[] | null = null;
  let bestScore = Infinity;
  const used = new Array(n).fill(false);
  const cur: MysteryQuestion[] = [];
  let visited = 0;
  const dfs = () => {
    if (visited > 60000) return;
    if (cur.length === n) {
      visited++;
      let score = 0;
      for (let i = 1; i < n; i++) if (cur[i].type === cur[i - 1].type) score++;
      if (score < bestScore) {
        bestScore = score;
        best = [...cur];
      }
      return;
    }
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      const q = base[i];
      const L = cur.length;
      if (L >= 2 && cur[L - 1].type === q.type && cur[L - 2].type === q.type) continue;
      used[i] = true;
      cur.push(q);
      dfs();
      cur.pop();
      used[i] = false;
      if (bestScore === 0) return;
    }
  };
  dfs();
  return best || base;
}

export interface MysteryStage {
  levelNumber: number;
  gridSize: number;
  questions: MysteryQuestion[];
}

let stageCache: MysteryStage[] | null = null;

/** Builds every stage once (deterministic, no repeated question across stages, balanced types). */
export function buildMysteryStages(bank: MysteryQuestion[] = MYSTERY_QUESTIONS, levels = MYSTERY_TOTAL_LEVELS): MysteryStage[] {
  const pools: Record<MysteryDifficulty, MysteryQuestion[]> = { EASY: [], MEDIUM: [], HARD: [], PRO: [] };
  seededShuffle(bank, 20260101).forEach(q => pools[q.difficulty].push(q));
  const stages: MysteryStage[] = [];

  for (let lvl = 1; lvl <= levels; lvl++) {
    const plan = MYSTERY_DIFFICULTY_PLAN[lvl - 1];
    if (!plan) throw new Error(`No difficulty plan for stage ${lvl}`);
    const { gridSize, wordCount } = getMysteryLevelShape(lvl);
    const typeCount: Record<MysteryQuestionType, number> = { RIDDLE: 0, GENERAL: 0, TRICK: 0, DEDUCTIVE: 0 };
    const picked: MysteryQuestion[] = [];

    (['EASY', 'MEDIUM', 'HARD', 'PRO'] as MysteryDifficulty[]).forEach(diff => {
      for (let k = 0; k < (plan[diff] || 0); k++) {
        const pool = pools[diff];
        // least-represented type first, skipping answers that clash with already picked ones or do not fit the grid
        const candidates = pool
          .map((q, idx) => ({ q, idx }))
          .filter(({ q }) => {
            const key = mysteryAnswerKey(q);
            return key.length <= gridSize && !picked.some(p => answersClash(mysteryAnswerKey(p), key));
          })
          .sort((a, b) => typeCount[a.q.type] - typeCount[b.q.type] || a.idx - b.idx);
        if (candidates.length === 0) {
          throw new Error(`Not enough ${diff} questions for stage ${lvl}`);
        }
        const chosen = candidates[0];
        pool.splice(chosen.idx, 1);
        picked.push(chosen.q);
        typeCount[chosen.q.type]++;
      }
    });

    if (picked.length !== wordCount) {
      throw new Error(`Stage ${lvl} has ${picked.length} clues, expected ${wordCount}`);
    }
    stages.push({ levelNumber: lvl, gridSize, questions: orderForVariety(picked, 7000 + lvl) });
  }
  return stages;
}

export function getMysteryStage(levelNumber: number): MysteryStage | null {
  if (!stageCache) stageCache = buildMysteryStages();
  return stageCache[levelNumber - 1] || null;
}

/** The cells must form one straight (row/column/diagonal) line inside the grid, without repeats. */
export function isStraightLine(cells: { row: number; col: number }[], gridSize: number): boolean {
  if (!Array.isArray(cells) || cells.length < 2 || cells.length > gridSize) return false;
  const norm = cells.map(c => ({ row: Number(c?.row), col: Number(c?.col) }));
  if (norm.some(c => !Number.isInteger(c.row) || !Number.isInteger(c.col) || c.row < 0 || c.col < 0 || c.row >= gridSize || c.col >= gridSize)) {
    return false;
  }
  const dr = norm[1].row - norm[0].row;
  const dc = norm[1].col - norm[0].col;
  if (Math.abs(dr) > 1 || Math.abs(dc) > 1 || (dr === 0 && dc === 0)) return false;
  for (let i = 1; i < norm.length; i++) {
    if (norm[i].row - norm[i - 1].row !== dr || norm[i].col - norm[i - 1].col !== dc) return false;
  }
  return true;
}

export const MYSTERY_BASE_POINTS = 100;
export const MYSTERY_DIFFICULTY_BONUS: Record<MysteryDifficulty, number> = { EASY: 0, MEDIUM: 30, HARD: 60, PRO: 100 };
export const MYSTERY_SPEED_BONUS_MAX = 50;
export const MYSTERY_SPEED_FULL_SECONDS = 10;
export const MYSTERY_SPEED_ZERO_SECONDS = 40;
export const MYSTERY_HINT_PENALTY = 25;
export const MYSTERY_NO_HINT_STAGE_BONUS = 150;

/**
 * In-game points for one correct answer:
 *   base 100 + difficulty bonus (0/30/60/100) + speed bonus (up to 50 if answered within 10 s, fading to 0 at 40 s)
 *   − 25 per hint used on THIS clue (never below half of the base).
 * Rationale: harder clues are worth more, quick thinking is rewarded, and each hint costs a quarter of a base answer
 * so using the 5 hint types is a real trade-off. Finishing a stage without any hint adds a flat 150 bonus.
 */
export function scoreMysteryAnswer(params: { difficulty: MysteryDifficulty; secondsOnClue: number; hintsOnClue: number }): number {
  const { difficulty, secondsOnClue, hintsOnClue } = params;
  const speedRatio = Math.max(
    0,
    Math.min(1, (MYSTERY_SPEED_ZERO_SECONDS - secondsOnClue) / (MYSTERY_SPEED_ZERO_SECONDS - MYSTERY_SPEED_FULL_SECONDS))
  );
  const speed = Math.round(MYSTERY_SPEED_BONUS_MAX * speedRatio);
  const raw = MYSTERY_BASE_POINTS + MYSTERY_DIFFICULTY_BONUS[difficulty] + speed - hintsOnClue * MYSTERY_HINT_PENALTY;
  return Math.max(MYSTERY_BASE_POINTS / 2, raw);
}

/** Checks the whole bank against every rule; returns a list of human-readable problems (empty = OK). */
export function validateMysteryBank(bank: MysteryQuestion[] = MYSTERY_QUESTIONS): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  const answers = new Map<string, string>();
  const clues = new Set<string>();
  for (const q of bank) {
    if (ids.has(q.id)) problems.push(`duplicate id ${q.id}`);
    ids.add(q.id);
    const key = mysteryAnswerKey(q);
    if (!key) problems.push(`${q.id}: empty answer`);
    if (answers.has(key)) problems.push(`${q.id}: duplicate answer ${q.answer} (also ${answers.get(key)})`);
    answers.set(key, q.id);
    if (clues.has(q.clue)) problems.push(`${q.id}: duplicate clue`);
    clues.add(q.clue);
    if (key.length < 2 || key.length > 10) problems.push(`${q.id}: answer length ${key.length} out of range`);
    const normClue = normalizeArabicWord(q.clue);
    if (key.length >= 3 && normClue.includes(key)) problems.push(`${q.id}: clue contains its answer`);
    if (q.clue.trim().length < 8) problems.push(`${q.id}: clue too short`);
  }
  return problems;
}


/**
 * Generates the stage grid and PROVES every answer is really in it (letters along the stored cells spell the answer,
 * each placement is a straight line). The random generator has a rarely-used fallback that can overlap words, so a bad
 * board is thrown away and regenerated instead of ever being handed to a player.
 */
export function generateValidMysteryBoard(
  answers: string[],
  gridSize: number,
  maxAttempts = 12,
  generator: typeof generateWordSearchGrid = generateWordSearchGrid
): GeneratedBoard | null {
  const keys = answers.map(a => normalizeArabicWord(a));
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const board = generator(answers, gridSize);
    if (board.wordPlacements.length !== keys.length) continue;
    const ok = keys.every(k => {
      const p = board.wordPlacements.find(pl => pl.word === k);
      if (!p || p.cells.length !== k.length || !isStraightLine(p.cells, gridSize)) return false;
      return normalizeArabicWord(getStringFromCells(board.grid, p.cells)) === k;
    });
    if (ok) return board;
  }
  return null;
}

export type MysteryAnswerCheck =
  | { valid: false }
  | { valid: true; orderedCells: { row: number; col: number }[]; placement: WordPlacement };

/** Server-side check of a selected line against the CURRENT clue's answer only. */
export function evaluateMysteryAnswer(args: {
  grid: string[][];
  gridSize: number;
  secretPlacements: WordPlacement[];
  answer: string;
  cells: unknown;
}): MysteryAnswerCheck {
  const { grid, gridSize, secretPlacements, answer } = args;
  const cells = args.cells as { row: number; col: number }[];
  if (!isStraightLine(cells, gridSize)) return { valid: false };
  const resolved = cells.map(c => ({ row: Number(c.row), col: Number(c.col) }));
  const forward = normalizeArabicWord(getStringFromCells(grid, resolved));
  const reverse = reverseStr(forward);
  const key = normalizeArabicWord(answer);
  if (forward !== key && reverse !== key) return { valid: false };
  const placement = secretPlacements.find(p => p.word === key);
  if (!placement) return { valid: false };
  return { valid: true, orderedCells: forward === key ? resolved : [...resolved].reverse(), placement };
}
