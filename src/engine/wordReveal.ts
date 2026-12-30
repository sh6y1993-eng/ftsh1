/**
 * «طلّع الكلمة» – pure game logic (no React, no network).
 * Stages are plain data (src/data/wordRevealStages.ts): adding stages never needs engine changes.
 */

export interface WordRevealClue {
  clue: string;
  answer: string;
}

export interface WordRevealStageData {
  /** 1-based stage number (stage N is unlocked after N-1 is completed) */
  id: number;
  clues: WordRevealClue[];
  /** Optional explicit letter pool. When omitted the pool = every answer letter + a few decoys. */
  letters?: string[];
  /** Number of decoy letters when `letters` is omitted (default grows with the stage number, max 6) */
  decoys?: number;
}

export interface LetterTile {
  /** unique id of this physical copy of the letter (so repeated letters are supported) */
  id: string;
  char: string;
  /** home position in % of the letters area (centre of the tile) */
  x: number;
  y: number;
}

export type SelectionResult =
  | { status: 'pending' }
  | { status: 'match'; clueIndex: number }
  | { status: 'wrong' };

/** y (in % of the letters area) of the white selection strip centre (the middle of the area), and its half height */
export const STRIP_Y = 50;
export const STRIP_HALF_HEIGHT = 5.6;
/** letters sit in 3 (or 4 for big pools) columns × 7 rows, the strip covers the middle row */
export const GRID_ROWS_Y = [14, 26, 38, 50, 62, 74, 86];
export const MAX_STRIP_SLOTS = 8;

/** Removes tashkeel / tatweel and unifies the alef & yaa forms, so comparison is forgiving but display keeps the original char */
export function normalizeRevealLetter(input: string): string {
  return String(input || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .trim();
}

export function splitAnswer(answer: string): string[] {
  return Array.from(String(answer || '').replace(/[\s\u064B-\u065F\u0670\u0640]/g, ''));
}

/** Small deterministic PRNG so the same stage always has the same scatter */
export function seededRandom(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DECOY_POOL = ['ا', 'ل', 'ن', 'م', 'ر', 'ت', 'ب', 'ك', 'ه', 'و', 'ي', 'د', 'ح', 'ع', 'س', 'ق', 'ف', 'ج'];

/** The multiset of letters shown to the player for a stage (answers' letters + decoys, or the explicit pool) */
export function buildStageLetters(stage: WordRevealStageData): string[] {
  if (Array.isArray(stage.letters) && stage.letters.length > 0) return [...stage.letters];
  const letters: string[] = [];
  stage.clues.forEach(c => letters.push(...splitAnswer(c.answer)));
  const rnd = seededRandom(stage.id * 7919 + 13);
  const decoyCount = Math.max(0, Math.min(6, stage.decoys ?? 1 + Math.floor(stage.id / 3)));
  const have = new Set(letters.map(normalizeRevealLetter));
  const pool = DECOY_POOL.filter(l => !have.has(l));
  const source = pool.length >= decoyCount ? pool : DECOY_POOL;
  for (let i = 0; i < decoyCount; i++) {
    const idx = Math.floor(rnd() * source.length);
    letters.push(source[idx]);
  }
  return letters;
}

/**
 * Scatters the letter pool irregularly over a 3-column (4 for big pools) × 7-row grid, like the reference game:
 * rows above the strip, the strip row itself, and rows below. Cells are picked at random (seeded per stage) and
 * lightly jittered, so every stage has its own uneven layout and no two tiles ever overlap.
 */
export function layoutLetterTiles(stage: WordRevealStageData): LetterTile[] {
  const chars = buildStageLetters(stage);
  const rnd = seededRandom(stage.id * 104729 + 7);
  const cols = chars.length <= 15 ? [36, 50, 64] : [29, 43, 57, 71];
  const cells: { x: number; y: number }[] = [];
  GRID_ROWS_Y.forEach(y => cols.forEach(x => cells.push({ x, y })));
  // random cells, but never leave a row empty-handed with another row crowded: shuffle and take N
  const shuffled = cells.map(c => ({ c, k: rnd() })).sort((a, b) => a.k - b.k).map(o => o.c);
  const chosen = shuffled.slice(0, Math.min(chars.length, shuffled.length));
  // shuffle which letter goes to which cell, so neighbours are not the answers' order
  const letterOrder = chars.map((c, i) => ({ c, i, k: rnd() })).sort((a, b) => a.k - b.k);
  const tiles: LetterTile[] = letterOrder.map((o, n) => {
    const cell = chosen[n] || { x: 50, y: 50 };
    const jx = (rnd() - 0.5) * 3;
    const jy = (rnd() - 0.5) * 3;
    return {
      id: `t${stage.id}_${o.i}`,
      char: o.c,
      x: Math.round((cell.x + jx) * 10) / 10,
      y: Math.round((cell.y + jy) * 10) / 10
    };
  });
  // stable DOM order = pool order
  return tiles.sort((a, b) => Number(a.id.split('_')[1]) - Number(b.id.split('_')[1]));
}

/** Position (in %) of the k-th selected letter inside the strip when n letters are selected. First letter = rightmost (RTL). */
export function stripSlotPosition(k: number, n: number): { x: number; y: number } {
  const count = Math.max(1, Math.min(n, MAX_STRIP_SLOTS));
  const step = Math.min(14, 86 / count);
  const x = 50 + ((count - 1) / 2 - k) * step;
  return { x: Math.round(x * 10) / 10, y: STRIP_Y };
}

/** Where a tile is drawn right now: home position, or its slot in the strip when selected */
export function tilePosition(
  tile: LetterTile,
  selectedIds: string[]
): { x: number; y: number; inStrip: boolean } {
  const k = selectedIds.indexOf(tile.id);
  if (k === -1) return { x: tile.x, y: tile.y, inStrip: false };
  const p = stripSlotPosition(k, selectedIds.length);
  return { ...p, inStrip: true };
}

/**
 * Compares the picked letter sequence with the not-yet-solved answers.
 * - match: the sequence equals an unsolved answer
 * - wrong: the sequence is as long as the longest unsolved answer (or the strip is full) without matching
 * - pending: keep picking
 */
export function evaluateSelection(selectedChars: string[], unsolvedAnswers: string[]): SelectionResult {
  if (selectedChars.length === 0 || unsolvedAnswers.length === 0) return { status: 'pending' };
  const picked = selectedChars.map(normalizeRevealLetter).join('');
  const normalized = unsolvedAnswers.map(a => splitAnswer(a).map(normalizeRevealLetter).join(''));
  const idx = normalized.findIndex(a => a === picked);
  if (idx !== -1) return { status: 'match', clueIndex: idx };
  const longest = Math.max(...normalized.map(a => Array.from(a).length));
  if (selectedChars.length >= Math.min(longest, MAX_STRIP_SLOTS)) return { status: 'wrong' };
  return { status: 'pending' };
}

/** Checks a stage definition is playable: every answer letter exists in the pool (respecting repeated letters) */
export function validateStage(stage: WordRevealStageData): string[] {
  const problems: string[] = [];
  if (!stage.clues?.length) problems.push(`stage ${stage.id}: no clues`);
  const pool = buildStageLetters(stage).map(normalizeRevealLetter);
  const available = new Map<string, number>();
  pool.forEach(l => available.set(l, (available.get(l) || 0) + 1));
  const answers = stage.clues.map(c => splitAnswer(c.answer).map(normalizeRevealLetter));
  const need = new Map<string, number>();
  answers.forEach(a => a.forEach(l => need.set(l, (need.get(l) || 0) + 1)));
  need.forEach((n, l) => {
    if ((available.get(l) || 0) < n) problems.push(`stage ${stage.id}: letter ${l} needs ${n} copies`);
  });
  const seen = new Set<string>();
  answers.forEach(a => {
    const k = a.join('');
    if (seen.has(k)) problems.push(`stage ${stage.id}: duplicate answer ${k}`);
    seen.add(k);
    if (a.length > MAX_STRIP_SLOTS) problems.push(`stage ${stage.id}: answer longer than ${MAX_STRIP_SLOTS} letters`);
  });
  return problems;
}

/** Picks which letter the lamp reveals: the next unrevealed letter of the first unsolved clue */
export function pickHint(
  stage: WordRevealStageData,
  solved: boolean[],
  revealed: number[],
  tiles: LetterTile[],
  usedTileIds: string[]
): { clueIndex: number; letterIndex: number; tileId: string | null } | null {
  const clueIndex = stage.clues.findIndex((_, i) => !solved[i]);
  if (clueIndex === -1) return null;
  const letters = splitAnswer(stage.clues[clueIndex].answer);
  const letterIndex = Math.min(revealed[clueIndex] || 0, letters.length - 1);
  const want = normalizeRevealLetter(letters[letterIndex]);
  const tile = tiles.find(t => !usedTileIds.includes(t.id) && normalizeRevealLetter(t.char) === want);
  return { clueIndex, letterIndex, tileId: tile ? tile.id : null };
}
