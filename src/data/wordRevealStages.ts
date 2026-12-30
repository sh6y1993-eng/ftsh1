/**
 * «طلّع الكلمة» stage data. Plain data only: to add stages just append objects here
 * (or load more from JSON) – the game engine never needs to change.
 * Order = difficulty: short words first, then longer words and more decoy letters.
 */
import type { WordRevealStageData } from '../engine/wordReveal';

export const WORD_REVEAL_STAGES: WordRevealStageData[] = [
  {
    id: 1,
    clues: [
      { clue: 'من النحلة', answer: 'عسل' },
      { clue: 'حيوان ضخم', answer: 'فيل' },
      { clue: 'طائر ليلي', answer: 'بوم' },
      { clue: 'من الحبوب', answer: 'عدس' }
    ],
    // explicit pool for the tutorial stage: 12 answer letters + 2 decoys
    letters: ['ع', 'س', 'ل', 'ف', 'ي', 'ل', 'ب', 'و', 'م', 'ع', 'د', 'س', 'ن', 'ر']
  },
  {
    id: 2,
    clues: [
      { clue: 'يظهر في الليل', answer: 'قمر' },
      { clue: 'تشرق في الصباح', answer: 'شمس' },
      { clue: 'يلمع في السماء', answer: 'نجم' },
      { clue: 'ماؤه مالح', answer: 'بحر' }
    ]
  },
  {
    id: 3,
    clues: [
      { clue: 'ثمر النخيل', answer: 'تمر' },
      { clue: 'يُصنع من الدقيق', answer: 'خبز' },
      { clue: 'سفينة الصحراء', answer: 'جمل' },
      { clue: 'نراه في الصحراء', answer: 'رمل' }
    ]
  },
  {
    id: 4,
    clues: [
      { clue: 'نقرأ فيه', answer: 'كتاب' },
      { clue: 'نكتب به', answer: 'قلم' },
      { clue: 'ندخل منه البيت', answer: 'باب' },
      { clue: 'ننام عليه', answer: 'سرير' }
    ]
  },
  {
    id: 5,
    clues: [
      { clue: 'ملك الغابة', answer: 'أسد' },
      { clue: 'يركبه الفارس', answer: 'حصان' },
      { clue: 'يعوي في الليل', answer: 'ذئب' },
      { clue: 'قط كبير مخطط', answer: 'نمر' }
    ]
  },
  {
    id: 6,
    clues: [
      { clue: 'لا حياة بدونه', answer: 'ماء' },
      { clue: 'تحرق الحطب', answer: 'نار' },
      { clue: 'نتنفسه', answer: 'هواء' },
      { clue: 'نزرع فيه', answer: 'تراب' }
    ]
  },
  {
    id: 7,
    clues: [
      { clue: 'يوجد داخل المحار', answer: 'لؤلؤ' },
      { clue: 'الذهب الأسود', answer: 'نفط' },
      { clue: 'ينزل تحت الماء بحثاً عن الكنوز', answer: 'غواص' },
      { clue: 'يسير في البحر', answer: 'سفينة' }
    ]
  },
  {
    id: 8,
    clues: [
      { clue: 'فاكهة حمراء أو خضراء', answer: 'تفاح' },
      { clue: 'فاكهة صفراء مقوسة', answer: 'موز' },
      { clue: 'عناقيد تتدلى', answer: 'عنب' },
      { clue: 'غني بفيتامين سي', answer: 'برتقال' }
    ]
  },
  {
    id: 9,
    clues: [
      { clue: 'فصل البرد', answer: 'شتاء' },
      { clue: 'فصل الحر', answer: 'صيف' },
      { clue: 'فصل الزهور', answer: 'ربيع' },
      { clue: 'تتساقط فيه الأوراق', answer: 'خريف' }
    ]
  },
  {
    id: 10,
    clues: [
      { clue: 'تحلق في السماء', answer: 'طائرة' },
      { clue: 'تسير على السكة', answer: 'قطار' },
      { clue: 'مركبة بأربع عجلات', answer: 'سيارة' },
      { clue: 'مكان التعلم', answer: 'مدرسة' }
    ]
  }
];

export function getWordRevealStage(stageNumber: number): WordRevealStageData | null {
  return WORD_REVEAL_STAGES.find(s => s.id === stageNumber) || null;
}

export const WORD_REVEAL_TOTAL_STAGES = WORD_REVEAL_STAGES.length;
