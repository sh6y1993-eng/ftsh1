/**
 * «طلّع الكلمة» – pure game logic (no React, no network).
 *
 * The board is a set of vertical letter COLUMNS next to each other (one column per letter of the answers).
 * The player scrolls every column up/down; the letters that sit on the white strip in the middle, read from
 * right to left, form the word. Stages are plain data (src/data/wordRevealStages.ts): adding stages never
 * needs engine changes. All answers of one stage have the same length (= number of columns).
 */

export interface WordRevealClue {
  clue: string;
  answer: string;
}

export interface WordRevealStageData {
  /** 1-based stage number (stage N is unlocked after N-1 is completed) */
  id: number;
  clues: WordRevealClue[];
  /** Extra decoy letters added to every column (default grows with the stage number: none in the first 19 stages, up to 4 near stage 100) */
  decoys?: number;
}

/** y (in % of the letters area) of the white strip centre, and its half height */
export const STRIP_Y = 50;
export const STRIP_HALF_HEIGHT = 5.6;
/** vertical distance between two letters of a column (in % of the area height) */
export const ROW_PITCH = 12;
export const MIN_COLUMNS = 3;
export const MAX_COLUMNS = 6;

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

/** Small deterministic PRNG so the same stage always starts with the same scatter */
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

/** Number of columns = letters per answer */
export function columnCount(stage: WordRevealStageData): number {
  return stage.clues.length ? splitAnswer(stage.clues[0].answer).length : 0;
}

/**
 * Column c (0 = first letter of the words, drawn on the RIGHT) holds the distinct c-th letters of every answer
 * (+ optional decoys), in a shuffled order.
 */
export function buildColumns(stage: WordRevealStageData): string[][] {
  const n = columnCount(stage);
  const rnd = seededRandom(stage.id * 7919 + 13);
  const decoyCount = Math.max(0, Math.min(4, stage.decoys ?? Math.floor(stage.id / 20)));
  const columns: string[][] = [];
  for (let c = 0; c < n; c++) {
    const letters: string[] = [];
    const seen = new Set<string>();
    stage.clues.forEach(cl => {
      const ch = splitAnswer(cl.answer)[c];
      const key = normalizeRevealLetter(ch);
      if (ch && !seen.has(key)) {
        seen.add(key);
        letters.push(ch);
      }
    });
    for (let d = 0; d < decoyCount; d++) {
      const pool = DECOY_POOL.filter(l => !seen.has(normalizeRevealLetter(l)));
      const pick = pool[Math.floor(rnd() * pool.length)];
      if (pick) {
        seen.add(normalizeRevealLetter(pick));
        letters.push(pick);
      }
    }
    // shuffle
    const shuffled = letters.map(l => ({ l, k: rnd() })).sort((a, b) => a.k - b.k).map(o => o.l);
    columns.push(shuffled);
  }
  return columns;
}

export function clampIndex(i: number, len: number): number {
  return Math.max(0, Math.min(Math.max(0, len - 1), Math.round(i)));
}

/** The letters on the strip, from the first column (rightmost) to the last */
export function wordAtStrip(columns: string[][], indexes: number[]): string[] {
  return columns.map((col, c) => col[clampIndex(indexes[c] ?? 0, col.length)] ?? '');
}

/** Index of the unsolved answer equal to the letters on the strip, or -1 */
export function matchWord(word: string[], unsolvedAnswers: string[]): number {
  if (word.length === 0 || word.some(l => !l)) return -1;
  const picked = word.map(normalizeRevealLetter).join('');
  return unsolvedAnswers.findIndex(a => splitAnswer(a).map(normalizeRevealLetter).join('') === picked);
}

/** Starting scroll position of every column (seeded); never starts on a ready-made answer */
export function initialIndexes(stage: WordRevealStageData, columns: string[][]): number[] {
  const rnd = seededRandom(stage.id * 104729 + 7);
  const answers = stage.clues.map(c => c.answer);
  for (let attempt = 0; attempt < 50; attempt++) {
    const idx = columns.map(col => Math.floor(rnd() * col.length));
    if (matchWord(wordAtStrip(columns, idx), answers) === -1) return idx;
  }
  return columns.map(() => 0);
}

/** x (in % of the area) of column c out of n. Column 0 is the rightmost (Arabic reading order). */
export function columnX(c: number, n: number): number {
  const step = Math.min(14, 86 / Math.max(1, n));
  return Math.round((50 + ((n - 1) / 2 - c) * step) * 10) / 10;
}

/** y (in %) of the i-th letter of a column whose strip index is `index`, while it is dragged by `dragRows` rows */
export function letterY(i: number, index: number, dragRows = 0): number {
  return STRIP_Y + (i - index + dragRows) * ROW_PITCH;
}

/**
 * New resting index after a drag: the column follows the finger (`dragRows` > 0 means the letters moved DOWN,
 * so an earlier letter reaches the strip) with a little inertia from the release velocity (rows / second).
 */
export function indexAfterDrag(index: number, dragRows: number, velocityRows: number, len: number): number {
  return clampIndex(index - dragRows - velocityRows * 0.12, len);
}

/** Limits how far a column may be dragged past its first / last letter */
export function clampDragRows(index: number, dragRows: number, len: number): number {
  const lo = index - (len - 1 + 0.45); // dragging up
  const hi = index + 0.45; // dragging down
  return Math.max(lo, Math.min(hi, dragRows));
}

/** A letter of column c is "used" (drawn green) when it is the c-th letter of an already solved answer */
export function isCellSolved(stage: WordRevealStageData, solved: boolean[], c: number, letter: string): boolean {
  const key = normalizeRevealLetter(letter);
  return stage.clues.some((cl, k) => solved[k] && normalizeRevealLetter(splitAnswer(cl.answer)[c]) === key);
}

/** The lamp: first unsolved clue → first column (from the right) that does not show the right letter yet */
export function pickHint(
  stage: WordRevealStageData,
  columns: string[][],
  indexes: number[],
  solved: boolean[]
): { clueIndex: number; column: number; targetIndex: number } | null {
  const clueIndex = stage.clues.findIndex((_, i) => !solved[i]);
  if (clueIndex === -1) return null;
  const letters = splitAnswer(stage.clues[clueIndex].answer);
  const current = wordAtStrip(columns, indexes);
  for (let c = 0; c < letters.length; c++) {
    if (normalizeRevealLetter(current[c]) !== normalizeRevealLetter(letters[c])) {
      const targetIndex = columns[c].findIndex(l => normalizeRevealLetter(l) === normalizeRevealLetter(letters[c]));
      return { clueIndex, column: c, targetIndex: Math.max(0, targetIndex) };
    }
  }
  return null; // the strip already shows this answer
}

/** Checks a stage definition is playable */
export function validateStage(stage: WordRevealStageData): string[] {
  const problems: string[] = [];
  if (!stage.clues?.length) return [`stage ${stage.id}: no clues`];
  const n = columnCount(stage);
  if (n < MIN_COLUMNS || n > MAX_COLUMNS) problems.push(`stage ${stage.id}: answers must have ${MIN_COLUMNS}-${MAX_COLUMNS} letters`);
  const seen = new Set<string>();
  stage.clues.forEach(c => {
    const letters = splitAnswer(c.answer);
    if (letters.length !== n) problems.push(`stage ${stage.id}: "${c.answer}" is not ${n} letters`);
    const key = letters.map(normalizeRevealLetter).join('');
    if (seen.has(key)) problems.push(`stage ${stage.id}: duplicate answer ${c.answer}`);
    seen.add(key);
    if (normalizeRevealLetter(c.clue).includes(key)) problems.push(`stage ${stage.id}: clue reveals "${c.answer}"`);
  });
  const columns = buildColumns(stage);
  stage.clues.forEach(c => {
    splitAnswer(c.answer).forEach((ch, i) => {
      if (!columns[i]?.some(l => normalizeRevealLetter(l) === normalizeRevealLetter(ch))) problems.push(`stage ${stage.id}: letter ${ch} missing in column ${i}`);
    });
  });
  return problems;
}
