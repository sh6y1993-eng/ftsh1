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
    ]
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
      { clue: 'ننام عليه', answer: 'سرير' },
      { clue: 'يسير على السكة', answer: 'قطار' },
      { clue: 'يركبه الفارس', answer: 'حصان' }
    ]
  },
  {
    id: 5,
    clues: [
      { clue: 'فصل البرد', answer: 'شتاء' },
      { clue: 'فصل الزهور', answer: 'ربيع' },
      { clue: 'تتساقط فيه الأوراق', answer: 'خريف' },
      { clue: 'بلدنا الحبيب', answer: 'كويت' }
    ]
  },
  {
    id: 6,
    clues: [
      { clue: 'نتنفسه', answer: 'هواء' },
      { clue: 'نزرع فيه', answer: 'تراب' },
      { clue: 'يوجد داخل المحار', answer: 'لؤلؤ' },
      { clue: 'ينزل تحت الماء بحثاً عن الكنوز', answer: 'غواص' }
    ]
  },
  {
    id: 7,
    clues: [
      { clue: 'فاكهة حمراء أو خضراء', answer: 'تفاح' },
      { clue: 'تعطينا الحليب', answer: 'بقرة' },
      { clue: 'نأكل بيضها', answer: 'دجاج' },
      { clue: 'تقلع منه الطائرات', answer: 'مطار' }
    ]
  },
  {
    id: 8,
    clues: [
      { clue: 'تسير في البحر', answer: 'سفينة' },
      { clue: 'تحلق في السماء', answer: 'طائرة' },
      { clue: 'مركبة بأربع عجلات', answer: 'سيارة' },
      { clue: 'مكان فيه أشجار وزهور', answer: 'حديقة' }
    ]
  },
  {
    id: 9,
    clues: [
      { clue: 'تحفظ الطعام بارداً', answer: 'ثلاجة' },
      { clue: 'فيها كتب كثيرة', answer: 'مكتبة' },
      { clue: 'مركبة كبيرة للحمل', answer: 'شاحنة' },
      { clue: 'حشرة ملونة لها جناحان', answer: 'فراشة' }
    ]
  },
  {
    id: 10,
    clues: [
      { clue: 'نشرب فيه القهوة', answer: 'فنجان' },
      { clue: 'نشاهد عليه البرامج', answer: 'تلفاز' },
      { clue: 'أكبر من القرية', answer: 'مدينة' },
      { clue: 'طائر صغير يغرّد', answer: 'عصفور' }
    ]
  }
];

export function getWordRevealStage(stageNumber: number): WordRevealStageData | null {
  return WORD_REVEAL_STAGES.find(s => s.id === stageNumber) || null;
}

export const WORD_REVEAL_TOTAL_STAGES = WORD_REVEAL_STAGES.length;
