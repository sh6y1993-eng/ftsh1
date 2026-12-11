// «المجهول» (Mystery) solo category — public, client-safe metadata ONLY.
// The question bank with the answers lives in /server-data (never bundled into the app) so answers cannot be read from the client.
import type { Category } from '../types/game.ts';

export const MYSTERY_CATEGORY_ID = 'mystery_mix';

/** Stages available today. To add stages later: add questions to the server bank, then raise this number. */
export const MYSTERY_TOTAL_LEVELS = 20;

export const MYSTERY_CATEGORY: Category = {
  id: MYSTERY_CATEGORY_ID,
  name: 'المجهول',
  englishName: 'Mystery',
  icon: 'HelpCircle',
  description: 'ألغاز وثقافة وذكاء: اقرأ التلميح، استنتج الإجابة، ثم ابحث عنها في الشبكة',
  accentColor: '#22d3ee',
  totalLevels: MYSTERY_TOTAL_LEVELS
};

export function isMysteryCategory(categoryId?: string | null): boolean {
  return categoryId === MYSTERY_CATEGORY_ID;
}

/** Grid size / number of clues per stage (stages 1-10: 8x8 with 5 clues, 11+: 10x10 with 7 clues). */
export function getMysteryLevelShape(levelNumber: number): { gridSize: number; wordCount: number } {
  return levelNumber >= 11 ? { gridSize: 10, wordCount: 7 } : { gridSize: 8, wordCount: 5 };
}

/** Stage-title shown on the levels screen (no answer hints). */
export function getMysteryLevelTitle(levelNumber: number): string {
  return `المرحلة ${levelNumber}`;
}
