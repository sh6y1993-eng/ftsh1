/**
 * «طلّع الكلمة» stage data (100 stages). Plain data only: to add stages just append objects here
 * (or load more from JSON) – the game engine never needs to change.
 * Difficulty rises with the stage number: 3-letter words (1-22), 4-letter (23-44), 5-letter (45-83), 6-letter (84-100),
 * and later stages also get more decoy letters in every column (see buildColumns).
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
      { clue: 'له رائحة زكية', answer: 'ورد' },
      { clue: 'تحرق وتُضيء', answer: 'نار' },
      { clue: 'أبيض بارد يذوب', answer: 'ثلج' },
      { clue: 'سائل القلم', answer: 'حبر' }
    ]
  },
  {
    id: 5,
    clues: [
      { clue: 'نسكن فيه', answer: 'بيت' },
      { clue: 'ندخل منه', answer: 'باب' },
      { clue: 'نكتب به', answer: 'قلم' },
      { clue: 'سلاح حاد', answer: 'سيف' }
    ]
  },
  {
    id: 6,
    clues: [
      { clue: 'أكبر حيوان بحري', answer: 'حوت' },
      { clue: 'حيوان مفترس مخطط', answer: 'نمر' },
      { clue: 'يصيح في الفجر', answer: 'ديك' },
      { clue: 'نحلبه ليعطينا الحليب', answer: 'بقر' }
    ]
  },
  {
    id: 7,
    clues: [
      { clue: 'يحمل المطر في السماء', answer: 'غيم' },
      { clue: 'ينزل من الغيم', answer: 'مطر' },
      { clue: 'عكس الحر', answer: 'برد' },
      { clue: 'تحرك الأشجار', answer: 'ريح' }
    ]
  },
  {
    id: 8,
    clues: [
      { clue: 'شامخ عالٍ', answer: 'جبل' },
      { clue: 'يجري فيه الماء العذب', answer: 'نهر' },
      { clue: 'أرض منبسطة', answer: 'سهل' },
      { clue: 'حجارة كبيرة', answer: 'صخر' }
    ]
  },
  {
    id: 9,
    clues: [
      { clue: 'عكس النهار', answer: 'ليل' },
      { clue: 'أربع وعشرون ساعة', answer: 'يوم' },
      { clue: 'اثنا عشر شهراً', answer: 'سنة' },
      { clue: 'ثلاثون يوماً تقريباً', answer: 'شهر' }
    ]
  },
  {
    id: 10,
    clues: [
      { clue: 'نرى بها', answer: 'عين' },
      { clue: 'نسمع بها', answer: 'اذن' },
      { clue: 'نشم به', answer: 'انف' },
      { clue: 'نمشي عليها', answer: 'رجل' }
    ]
  },
  {
    id: 11,
    clues: [
      { clue: 'يعيش في الماء', answer: 'سمك' },
      { clue: 'حشرة تصنع الحلاوة', answer: 'نحل' },
      { clue: 'حشرة صغيرة تعمل بجد', answer: 'نمل' },
      { clue: 'طائر يسبح في البركة', answer: 'بطة' }
    ]
  },
  {
    id: 12,
    clues: [
      { clue: 'فاكهة صفراء', answer: 'موز' },
      { clue: 'فاكهة مذكورة في القرآن', answer: 'تين' },
      { clue: 'يُصنع منه الزبيب', answer: 'عنب' },
      { clue: 'فاكهة صيفية مخملية', answer: 'خوخ' }
    ]
  },
  {
    id: 13,
    clues: [
      { clue: 'بياض يُشرب', answer: 'لبن' },
      { clue: 'يُصنع من الحليب', answer: 'جبن' },
      { clue: 'سائل ذهبي للطبخ والقلي', answer: 'زيت' },
      { clue: 'نضيفه للطعام', answer: 'ملح' }
    ]
  },
  {
    id: 14,
    clues: [
      { clue: 'مشروب ساخن أسود', answer: 'شاي' },
      { clue: 'يُحلي الشاي', answer: 'سكر' },
      { clue: 'حبوب بيضاء تُطبخ', answer: 'ارز' },
      { clue: 'من الحيوان', answer: 'لحم' }
    ]
  },
  {
    id: 15,
    clues: [
      { clue: 'مركبة كبيرة للركاب', answer: 'باص' },
      { clue: 'يحلق في الجو', answer: 'طير' },
      { clue: 'يعبر فوق النهر', answer: 'جسر' },
      { clue: 'يحيط بالمدينة', answer: 'سور' }
    ]
  },
  {
    id: 16,
    clues: [
      { clue: 'يذوب ويضيء', answer: 'شمع' },
      { clue: 'نلبسه', answer: 'ثوب' },
      { clue: 'قطعة قماش للرقبة', answer: 'شال' },
      { clue: 'مكان النقود في الثوب', answer: 'جيب' }
    ]
  },
  {
    id: 17,
    clues: [
      { clue: 'نضعه لرائحة زكية', answer: 'عطر' },
      { clue: 'لترتيب الشعر', answer: 'مشط' },
      { clue: 'نلعب بها في الملعب', answer: 'كرة' },
      { clue: 'نسجله في المرمى', answer: 'هدف' }
    ]
  },
  {
    id: 18,
    clues: [
      { clue: 'عكس الجد', answer: 'لعب' },
      { clue: 'عكس الخسارة', answer: 'فوز' },
      { clue: 'سريع على القدمين', answer: 'ركض' },
      { clue: 'آلة إيقاع', answer: 'طبل' }
    ]
  },
  {
    id: 19,
    clues: [
      { clue: 'نغمة الأغنية', answer: 'لحن' },
      { clue: 'آلة نفخ خشبية', answer: 'ناي' },
      { clue: 'آلة شرقية مشهورة', answer: 'عود' },
      { clue: 'خيط مشدود في الآلة', answer: 'وتر' }
    ]
  },
  {
    id: 20,
    clues: [
      { clue: 'يرفرف على السارية', answer: 'علم' },
      { clue: 'ينبض في الصدر', answer: 'قلب' },
      { clue: 'هيكل الجسم', answer: 'عظم' },
      { clue: 'يغطي الجسم', answer: 'جلد' }
    ]
  },
  {
    id: 21,
    clues: [
      { clue: 'ينمو على الرأس', answer: 'شعر' },
      { clue: 'عكس الظلام', answer: 'نور' },
      { clue: 'بداية النهار', answer: 'صبح' },
      { clue: 'قبل شروق الشمس', answer: 'فجر' }
    ]
  },
  {
    id: 22,
    clues: [
      { clue: 'منتصف النهار', answer: 'ظهر' },
      { clue: 'بعد الظهر', answer: 'عصر' },
      { clue: 'أعلى البيت', answer: 'سقف' },
      { clue: 'برتقالي يحبه الأرنب', answer: 'جزر' }
    ]
  },
  {
    id: 23,
    clues: [
      { clue: 'نقرأ فيه', answer: 'كتاب' },
      { clue: 'ننام عليه', answer: 'سرير' },
      { clue: 'نجلس عليه', answer: 'كرسي' },
      { clue: 'نكتب عليه ونضع الحاسوب', answer: 'مكتب' }
    ]
  },
  {
    id: 24,
    clues: [
      { clue: 'ننظر منه للخارج', answer: 'شباك' },
      { clue: 'نعلق عليه الصور', answer: 'جدار' },
      { clue: 'نطبخ فيه', answer: 'مطبخ' },
      { clue: 'يركبه الفارس', answer: 'حصان' }
    ]
  },
  {
    id: 25,
    clues: [
      { clue: 'سريع ورشيق', answer: 'غزال' },
      { clue: 'مكّار في القصص', answer: 'ثعلب' },
      { clue: 'نأخذ منه البيض', answer: 'دجاج' },
      { clue: 'طائر مغرد', answer: 'بلبل' }
    ]
  },
  {
    id: 26,
    clues: [
      { clue: 'رمز السلام', answer: 'حمام' },
      { clue: 'أسود ينعق', answer: 'غراب' },
      { clue: 'طائر في قصة سليمان', answer: 'هدهد' },
      { clue: 'فاكهة حمراء مشهورة', answer: 'تفاح' }
    ]
  },
  {
    id: 27,
    clues: [
      { clue: 'حبات حمراء متراصة', answer: 'رمان' },
      { clue: 'كبير أخضر أحمر الداخل', answer: 'بطيخ' },
      { clue: 'فاكهة برتقالية صغيرة', answer: 'مشمش' },
      { clue: 'أخضر يُؤكل في السلطة', answer: 'خيار' }
    ]
  },
  {
    id: 28,
    clues: [
      { clue: 'للتقطيع', answer: 'سكين' },
      { clue: 'تهبط فيه الطائرات', answer: 'مطار' },
      { clue: 'يسير على السكة', answer: 'قطار' },
      { clue: 'تسير فيه السيارات', answer: 'شارع' }
    ]
  },
  {
    id: 29,
    clues: [
      { clue: 'يوصلنا من مكان لمكان', answer: 'طريق' },
      { clue: 'يعالج المرضى', answer: 'طبيب' },
      { clue: 'يعلمنا في المدرسة', answer: 'معلم' },
      { clue: 'يحمي الوطن', answer: 'جندي' }
    ]
  },
  {
    id: 30,
    clues: [
      { clue: 'يصنع الأثاث من الخشب', answer: 'نجار' },
      { clue: 'يصنع الخبز', answer: 'خباز' },
      { clue: 'يطرق الحديد', answer: 'حداد' },
      { clue: 'يقود السيارة', answer: 'سائق' }
    ]
  },
  {
    id: 31,
    clues: [
      { clue: 'يبحر بالسفينة', answer: 'بحار' },
      { clue: 'فصل الأزهار', answer: 'ربيع' },
      { clue: 'تتساقط فيه أوراق الشجر', answer: 'خريف' },
      { clue: 'ماء ونخيل في الصحراء', answer: 'واحة' }
    ]
  },
  {
    id: 32,
    clues: [
      { clue: 'تل من الرمل', answer: 'كثيب' },
      { clue: 'يسكن الخيمة', answer: 'بدوي' },
      { clue: 'بيت من القماش', answer: 'خيمة' },
      { clue: 'بلدنا العزيز', answer: 'كويت' }
    ]
  },
  {
    id: 33,
    clues: [
      { clue: 'ماء بين اليابسة', answer: 'خليج' },
      { clue: 'لباس الرأس للرجل', answer: 'غترة' },
      { clue: 'مشروب عربي أصيل', answer: 'قهوة' },
      { clue: 'تعبير عن الفرح', answer: 'ضحكة' }
    ]
  },
  {
    id: 34,
    clues: [
      { clue: 'من يحمر وجهه حياءً', answer: 'خجول' },
      { clue: 'لا يخاف', answer: 'شجاع' },
      { clue: 'يعطي بسخاء', answer: 'كريم' },
      { clue: 'لا يكذب', answer: 'صادق' }
    ]
  },
  {
    id: 35,
    clues: [
      { clue: 'توزيع بالتساوي', answer: 'قسمة' },
      { clue: 'نكتب فيه الواجب', answer: 'دفتر' },
      { clue: 'يدرس في المدرسة', answer: 'طالب' },
      { clue: 'يحجب الرؤية صباحاً', answer: 'ضباب' }
    ]
  },
  {
    id: 36,
    clues: [
      { clue: 'لحظة ظهور الشمس', answer: 'شروق' },
      { clue: 'اختفاء الشمس', answer: 'غروب' },
      { clue: 'شكل القمر أول الشهر', answer: 'هلال' },
      { clue: 'الأرض واحد منها', answer: 'كوكب' }
    ]
  },
  {
    id: 37,
    clues: [
      { clue: 'درب التبانة منها', answer: 'مجرة' },
      { clue: 'سفر للاستمتاع', answer: 'رحلة' },
      { clue: 'يمثل دولته', answer: 'سفير' },
      { clue: 'له جذع وأوراق', answer: 'شجرة' }
    ]
  },
  {
    id: 38,
    clues: [
      { clue: 'أشجار كثيفة', answer: 'غابة' },
      { clue: 'تتفتح في الربيع', answer: 'زهرة' },
      { clue: 'ما تحمله الشجرة', answer: 'ثمرة' },
      { clue: 'ترتفع في البحر', answer: 'موجة' }
    ]
  },
  {
    id: 39,
    clues: [
      { clue: 'سفينة صغيرة', answer: 'قارب' },
      { clue: 'قماش تدفعه الريح', answer: 'شراع' },
      { clue: 'ينزل تحت الماء', answer: 'غواص' },
      { clue: 'درجة موسيقية', answer: 'نغمة' }
    ]
  },
  {
    id: 40,
    clues: [
      { clue: 'يؤدي الأغاني', answer: 'مغني' },
      { clue: 'يعزف على الآلة', answer: 'عازف' },
      { clue: 'تُعرض عليه التمثيليات', answer: 'مسرح' },
      { clue: 'يؤلف الكتب', answer: 'كاتب' }
    ]
  },
  {
    id: 41,
    clues: [
      { clue: 'ينظم القصيدة', answer: 'شاعر' },
      { clue: 'تتكون من حروف', answer: 'كلمة' },
      { clue: 'تتكون من كلمات', answer: 'جملة' },
      { clue: 'تنافس في السرعة', answer: 'سباق' }
    ]
  },
  {
    id: 42,
    clues: [
      { clue: 'حيث يُسجل الهدف', answer: 'مرمى' },
      { clue: 'يركض في الملعب', answer: 'لاعب' },
      { clue: 'مكان المباراة', answer: 'ملعب' },
      { clue: 'معدن صلب', answer: 'حديد' }
    ]
  },
  {
    id: 43,
    clues: [
      { clue: 'معدن أحمر موصل', answer: 'نحاس' },
      { clue: 'شفاف سريع الكسر', answer: 'زجاج' },
      { clue: 'آلة كهربائية', answer: 'جهاز' },
      { clue: 'نشاهد عليها', answer: 'شاشة' }
    ]
  },
  {
    id: 44,
    clues: [
      { clue: 'نتصل به', answer: 'هاتف' },
      { clue: 'يساعد في الحساب', answer: 'حاسب' },
      { clue: 'صوت داخلي يحاسبنا', answer: 'ضمير' },
      { clue: 'وضع الأمور في مواضعها', answer: 'حكمة' }
    ]
  },
  {
    id: 45,
    clues: [
      { clue: 'نتعلم فيها', answer: 'مدرسة' },
      { clue: 'مركبة بأربع عجلات', answer: 'سيارة' },
      { clue: 'مركبة بعجلتين', answer: 'دراجة' },
      { clue: 'تنقل الركاب', answer: 'حافلة' }
    ]
  },
  {
    id: 46,
    clues: [
      { clue: 'فيها آلاف الكتب', answer: 'مكتبة' },
      { clue: 'أشجار وألعاب للأطفال', answer: 'حديقة' },
      { clue: 'نزرع فيها ونربي الحيوان', answer: 'مزرعة' },
      { clue: 'يحكم فيها القاضي', answer: 'محكمة' }
    ]
  },
  {
    id: 47,
    clues: [
      { clue: 'زاحف طويل', answer: 'ثعبان' },
      { clue: 'زاحف نهري مفترس', answer: 'تمساح' },
      { clue: 'ثديي بحري ذكي', answer: 'دلفين' },
      { clue: 'أطول الحيوانات رقبة', answer: 'زرافة' }
    ]
  },
  {
    id: 48,
    clues: [
      { clue: 'حشرة ملونة الجناحين', answer: 'فراشة' },
      { clue: 'تبيض كل يوم', answer: 'دجاجة' },
      { clue: 'طائر لا يطير في القطب', answer: 'بطريق' },
      { clue: 'بطيء يحمل بيته', answer: 'حلزون' }
    ]
  },
  {
    id: 49,
    clues: [
      { clue: 'حامض أصفر', answer: 'ليمون' },
      { clue: 'درنة تُقلى', answer: 'بطاطس' },
      { clue: 'حمراء في السلطة', answer: 'طماطم' },
      { clue: 'شجرة مباركة', answer: 'زيتون' }
    ]
  },
  {
    id: 50,
    clues: [
      { clue: 'طعام سائل ساخن', answer: 'شوربة' },
      { clue: 'عجين محشو', answer: 'فطيرة' },
      { clue: 'إيطالية مستديرة', answer: 'بيتزا' },
      { clue: 'كرات مقلية من الحمص', answer: 'فلافل' }
    ]
  },
  {
    id: 51,
    clues: [
      { clue: 'نقدم عليها الشاي', answer: 'صينية' },
      { clue: 'نصب منه الشاي', answer: 'ابريق' },
      { clue: 'نشرب فيه القهوة', answer: 'فنجان' },
      { clue: 'نقلي فيها', answer: 'مقلاة' }
    ]
  },
  {
    id: 52,
    clues: [
      { clue: 'ستون ثانية', answer: 'دقيقة' },
      { clue: 'جزء من الدقيقة', answer: 'ثانية' },
      { clue: 'سبعة أيام', answer: 'اسبوع' },
      { clue: 'يوم وشهر وسنة', answer: 'تاريخ' }
    ]
  },
  {
    id: 53,
    clues: [
      { clue: 'تصل بالبريد', answer: 'رسالة' },
      { clue: 'المدينة الأولى في الدولة', answer: 'عاصمة' },
      { clue: 'ابن الوطن', answer: 'مواطن' },
      { clue: 'يصمم المباني', answer: 'مهندس' }
    ]
  },
  {
    id: 54,
    clues: [
      { clue: 'يدافع أمام القاضي', answer: 'محامي' },
      { clue: 'تساعد الطبيب', answer: 'ممرضة' },
      { clue: 'يزرع الأرض', answer: 'مزارع' },
      { clue: 'ينقل الأخبار من مكان الحدث', answer: 'مراسل' }
    ]
  },
  {
    id: 55,
    clues: [
      { clue: 'يكتب أوامر الحاسوب', answer: 'مبرمج' },
      { clue: 'ينقل الكلام من لغة للغة', answer: 'مترجم' },
      { clue: 'نضع عليها الأكل', answer: 'طاولة' },
      { clue: 'نحفظ فيها الملابس', answer: 'خزانة' }
    ]
  },
  {
    id: 56,
    clues: [
      { clue: 'تغطي النافذة', answer: 'ستارة' },
      { clue: 'نصلي عليها', answer: 'سجادة' },
      { clue: 'ننام ونضع رأسنا عليها', answer: 'وسادة' },
      { clue: 'ننظف بها الأرض', answer: 'مكنسة' }
    ]
  },
  {
    id: 57,
    clues: [
      { clue: 'تنظف الملابس', answer: 'غسالة' },
      { clue: 'تحفظ الطعام بارداً', answer: 'ثلاجة' },
      { clue: 'تحرك الهواء', answer: 'مروحة' },
      { clue: 'نشاهد فيه البرامج', answer: 'تلفاز' }
    ]
  },
  {
    id: 58,
    clues: [
      { clue: 'نستمع فيه للأخبار', answer: 'مذياع' },
      { clue: 'نحمل فيها الكتب', answer: 'حقيبة' },
      { clue: 'نضع فيها النقود', answer: 'محفظة' },
      { clue: 'تعين على الإبصار', answer: 'نظارة' }
    ]
  },
  {
    id: 59,
    clues: [
      { clue: 'تخرج الأوراق من الحاسوب', answer: 'طابعة' },
      { clue: 'تدل على الشمال', answer: 'بوصلة' },
      { clue: 'تُريك المواقع', answer: 'خريطة' },
      { clue: 'يقرّب الأشياء البعيدة', answer: 'منظار' }
    ]
  },
  {
    id: 60,
    clues: [
      { clue: 'يبتكر أشياء جديدة', answer: 'مخترع' },
      { clue: 'يقذف الحمم', answer: 'بركان' },
      { clue: 'اهتزاز الأرض', answer: 'زلزال' },
      { clue: 'طغيان الماء على اليابسة', answer: 'فيضان' }
    ]
  },
  {
    id: 61,
    clues: [
      { clue: 'أرض يحيطها البحر', answer: 'جزيرة' },
      { clue: 'كائن بحري ملون', answer: 'مرجان' },
      { clue: 'يقاتل في المعركة', answer: 'محارب' },
      { clue: 'مجتمع متقدم عبر العصور', answer: 'حضارة' }
    ]
  },
  {
    id: 62,
    clues: [
      { clue: 'بيع وشراء', answer: 'تجارة' },
      { clue: 'نزن به', answer: 'ميزان' },
      { clue: 'نرسم بها خطاً مستقيماً', answer: 'مسطرة' },
      { clue: 'نمسح بها الخطأ', answer: 'ممحاة' }
    ]
  },
  {
    id: 63,
    clues: [
      { clue: 'نحد بها القلم', answer: 'براية' },
      { clue: 'نحفظ فيها الأقلام', answer: 'مقلمة' },
      { clue: 'يكتب عليها المعلم', answer: 'سبورة' },
      { clue: 'ورقة النجاح', answer: 'شهادة' }
    ]
  },
  {
    id: 64,
    clues: [
      { clue: 'بعد المدرسة', answer: 'جامعة' },
      { clue: 'عظام الرأس', answer: 'جمجمة' },
      { clue: 'تقوّي الجسم', answer: 'عضلات' },
      { clue: 'ينقل الدم من القلب', answer: 'شريان' }
    ]
  },
  {
    id: 65,
    clues: [
      { clue: 'يخزن الجوز', answer: 'سنجاب' },
      { clue: 'طائر ذيله ملون جميل', answer: 'طاووس' },
      { clue: 'أكبر طائر', answer: 'نعامة' },
      { clue: 'حبوب خضراء تطبخ', answer: 'لوبيا' }
    ]
  },
  {
    id: 66,
    clues: [
      { clue: 'خضار مخروطية لزجة', answer: 'بامية' },
      { clue: 'ورق أخضر حار', answer: 'جرجير' },
      { clue: 'عشبة منعشة للشاي', answer: 'نعناع' },
      { clue: 'ورق أخضر عطري', answer: 'كزبرة' }
    ]
  },
  {
    id: 67,
    clues: [
      { clue: 'تنقل البضائع الثقيلة', answer: 'شاحنة' },
      { clue: 'سفينة تسير تحت الماء', answer: 'غواصة' },
      { clue: 'يطير بالهواء الساخن', answer: 'منطاد' },
      { clue: 'ينطلق إلى الفضاء', answer: 'صاروخ' }
    ]
  },
  {
    id: 68,
    clues: [
      { clue: 'حفظ حق الغير', answer: 'امانة' },
      { clue: 'إعطاء كل ذي حق حقه', answer: 'عدالة' },
      { clue: 'عزة النفس', answer: 'كرامة' },
      { clue: 'علاقة بين الأصدقاء', answer: 'صداقة' }
    ]
  },
  {
    id: 69,
    clues: [
      { clue: 'مروءة الرجال', answer: 'شهامة' },
      { clue: 'عكس الكبر', answer: 'تواضع' },
      { clue: 'ابتكار الجديد', answer: 'ابداع' },
      { clue: 'عكس الجبن', answer: 'شجاعة' }
    ]
  },
  {
    id: 70,
    clues: [
      { clue: 'طائر صغير يغرد', answer: 'عصفور' },
      { clue: 'رز ولحم من أطباقنا', answer: 'مجبوس' },
      { clue: 'طبق شعبي من الدقيق', answer: 'عصيدة' },
      { clue: 'نحمله على الهاتف', answer: 'تطبيق' }
    ]
  },
  {
    id: 71,
    clues: [
      { clue: 'كتاب مكتوب بخط اليد', answer: 'مخطوط' },
      { clue: 'يهتدي بها البحارة', answer: 'منارة' },
      { clue: 'تبحر في البحر', answer: 'سفينة' },
      { clue: 'قائد السفينة', answer: 'قبطان' }
    ]
  },
  {
    id: 72,
    clues: [
      { clue: 'تثبت السفينة', answer: 'مرساة' },
      { clue: 'نجدف به القارب', answer: 'مجداف' },
      { clue: 'سبع على الأرض', answer: 'قارات' },
      { clue: 'أكبر من القرية', answer: 'مدينة' }
    ]
  },
  {
    id: 73,
    clues: [
      { clue: 'القانون الأعلى', answer: 'دستور' },
      { clue: 'ينظم حياة الناس', answer: 'قانون' },
      { clue: 'فن إدارة شؤون الدولة', answer: 'سياسة' },
      { clue: 'عكس الخسائر', answer: 'ارباح' }
    ]
  },
  {
    id: 74,
    clues: [
      { clue: 'توفير المال للمستقبل', answer: 'ادخار' },
      { clue: 'علم تصميم المباني', answer: 'هندسة' },
      { clue: 'حب الحكمة', answer: 'فلسفة' },
      { clue: 'ما خلقه الله حولنا', answer: 'طبيعة' }
    ]
  },
  {
    id: 75,
    clues: [
      { clue: 'إعادة استخدام المواد', answer: 'تدوير' },
      { clue: 'بقايا كائن قديم في الصخر', answer: 'حفرية' },
      { clue: 'محاربون على الخيل', answer: 'فرسان' },
      { clue: 'قصة تُروى', answer: 'حكاية' }
    ]
  },
  {
    id: 76,
    clues: [
      { clue: 'شعور بالفرح الدائم', answer: 'سعادة' },
      { clue: 'عمل مشترك', answer: 'تعاون' },
      { clue: 'قول الحق بوضوح', answer: 'صراحة' },
      { clue: 'معارف وفنون مجتمع', answer: 'ثقافة' }
    ]
  },
  {
    id: 77,
    clues: [
      { clue: 'مجسم منحوت', answer: 'تمثال' },
      { clue: 'نقوش للتزيين', answer: 'زخرفة' },
      { clue: 'تطبع الكتب', answer: 'مطبعة' },
      { clue: 'تنشر الأخبار يومياً', answer: 'صحيفة' }
    ]
  },
  {
    id: 78,
    clues: [
      { clue: 'قصة طويلة مؤلفة', answer: 'رواية' },
      { clue: 'شعر موزون', answer: 'قصيدة' },
      { clue: 'نظام ضربات الموسيقى', answer: 'ايقاع' },
      { clue: 'آلة مفاتيح سوداء وبيضاء', answer: 'بيانو' }
    ]
  },
  {
    id: 79,
    clues: [
      { clue: 'تحفظ الذكريات', answer: 'ذاكرة' },
      { clue: 'نراها أثناء النوم', answer: 'احلام' },
      { clue: 'فطور وغداء وعشاء', answer: 'وجبات' },
      { clue: 'يريد الماء', answer: 'عطشان' }
    ]
  },
  {
    id: 80,
    clues: [
      { clue: 'ممتلئ بالأكل', answer: 'شبعان' },
      { clue: 'عكس الوساخة', answer: 'نظافة' },
      { clue: 'عملية بالمشرط', answer: 'جراحة' },
      { clue: 'سيارة تنقل المصابين', answer: 'اسعاف' }
    ]
  },
  {
    id: 81,
    clues: [
      { clue: 'ضوء المرور', answer: 'اشارة' },
      { clue: 'وقود السيارة', answer: 'بنزين' },
      { clue: 'توقف السيارة', answer: 'فرامل' },
      { clue: 'يسجل الأهداف', answer: 'مهاجم' }
    ]
  },
  {
    id: 82,
    clues: [
      { clue: 'يحمي منطقة فريقه', answer: 'مدافع' },
      { clue: 'فريق الدولة', answer: 'منتخب' },
      { clue: 'منافسة كبرى', answer: 'بطولة' },
      { clue: 'رياضة الماء', answer: 'سباحة' }
    ]
  },
  {
    id: 83,
    clues: [
      { clue: 'إصابة الهدف بالسهم', answer: 'رماية' },
      { clue: 'تدريب الصقور', answer: 'صقارة' },
      { clue: 'دعوة للطعام', answer: 'عزيمة' },
      { clue: 'مأدبة كبيرة', answer: 'وليمة' }
    ]
  },
  {
    id: 84,
    clues: [
      { clue: 'يعالج فيه المرضى', answer: 'مستشفى' },
      { clue: 'نشتري منها الدواء', answer: 'صيدلية' },
      { clue: 'زاحفة بطيئة لها درع', answer: 'سلحفاة' },
      { clue: 'قرد ضخم', answer: 'غوريلا' }
    ]
  },
  {
    id: 85,
    clues: [
      { clue: 'فاكهة كروية تُعصر', answer: 'برتقال' },
      { clue: 'حمراء صغيرة بحبوب', answer: 'فراولة' },
      { clue: 'فاكهة استوائية بتاج', answer: 'اناناس' },
      { clue: 'خضار أخضر كالشجرة', answer: 'بروكلي' }
    ]
  },
  {
    id: 86,
    clues: [
      { clue: 'خضار أبيض متفرع', answer: 'قرنبيط' },
      { clue: 'معجنات إيطالية طويلة', answer: 'مكرونة' },
      { clue: 'ما نأكله بعد الوجبة', answer: 'حلويات' },
      { clue: 'حلوى بنية من الكاكاو', answer: 'شوكولا' }
    ]
  },
  {
    id: 87,
    clues: [
      { clue: 'قطع مقرمشة مخبوزة', answer: 'بسكويت' },
      { clue: 'جذر حار للشاي', answer: 'زنجبيل' },
      { clue: 'أغلى التوابل', answer: 'زعفران' },
      { clue: 'نضيفها للطعام للنكهة', answer: 'بهارات' }
    ]
  },
  {
    id: 88,
    clues: [
      { clue: 'تضيء البيوت', answer: 'كهرباء' },
      { clue: 'شبكة تربط العالم', answer: 'انترنت' },
      { clue: 'تلتقط الصور', answer: 'كاميرا' },
      { clue: 'عرض تمثيلي على خشبة', answer: 'مسرحية' }
    ]
  },
  {
    id: 89,
    clues: [
      { clue: 'احتفال كبير بفعاليات', answer: 'مهرجان' },
      { clue: 'أكبر المسطحات المائية', answer: 'محيطات' },
      { clue: 'يشرّع القوانين', answer: 'برلمان' },
      { clue: 'علم المال والإنتاج', answer: 'اقتصاد' }
    ]
  },
  {
    id: 90,
    clues: [
      { clue: 'بيوت وأراضٍ تباع', answer: 'عقارات' },
      { clue: 'سلاح قديم يرمي الحجارة', answer: 'منجنيق' },
      { clue: 'حكاية خيالية قديمة', answer: 'اسطورة' },
      { clue: 'رحلة مليئة بالمخاطر', answer: 'مغامرة' }
    ]
  },
  {
    id: 91,
    clues: [
      { clue: 'لصوص البحر', answer: 'قراصنة' },
      { clue: 'الوصول لشيء جديد', answer: 'اكتشاف' },
      { clue: 'ابتكار جديد', answer: 'اختراع' },
      { clue: 'فكرة جديدة مبدعة', answer: 'ابتكار' }
    ]
  },
  {
    id: 92,
    clues: [
      { clue: 'شكر عميق', answer: 'امتنان' },
      { clue: 'تقدير الآخرين', answer: 'احترام' },
      { clue: 'فن الأصوات والألحان', answer: 'موسيقى' },
      { clue: 'آلة وترية قديمة', answer: 'قيثارة' }
    ]
  },
  {
    id: 93,
    clues: [
      { clue: 'ما نرميه في القمامة', answer: 'نفايات' },
      { clue: 'ما سيأتي من الزمان', answer: 'مستقبل' },
      { clue: 'كتب معاني الكلمات', answer: 'قواميس' },
      { clue: 'كتاب يجمع كل العلوم', answer: 'موسوعة' }
    ]
  },
  {
    id: 94,
    clues: [
      { clue: 'صغار المدرسة', answer: 'تلاميذ' },
      { clue: 'ما نسجله من رأي قصير', answer: 'ملاحظة' },
      { clue: 'ما نحله في البيت من المدرسة', answer: 'واجبات' },
      { clue: 'يقيس معلوماتك', answer: 'اختبار' }
    ]
  },
  {
    id: 95,
    clues: [
      { clue: 'منافسة بجوائز', answer: 'مسابقة' },
      { clue: 'حشود المشجعين', answer: 'جماهير' },
      { clue: 'إرسال الكرة لزميل', answer: 'تمريرة' },
      { clue: 'أحلام مزعجة', answer: 'كوابيس' }
    ]
  },
  {
    id: 96,
    clues: [
      { clue: 'احتفال بالأقنعة الملونة', answer: 'كرنفال' },
      { clue: 'الكوكب الأحمر', answer: 'المريخ' },
      { clue: 'تلمع ليلاً في السماء', answer: 'النجوم' },
      { clue: 'وعاء لحفظ السوائل', answer: 'قارورة' }
    ]
  },
  {
    id: 97,
    clues: [
      { clue: 'آيس كريم وما شابهه', answer: 'مثلجات' },
      { clue: 'أطعمة محفوظة في علب', answer: 'معلبات' },
      { clue: 'لحم يُقطع من سيخ دوار', answer: 'شاورما' },
      { clue: 'رز هندي بالتوابل', answer: 'برياني' }
    ]
  },
  {
    id: 98,
    clues: [
      { clue: 'يعتني بالحديقة', answer: 'بستاني' },
      { clue: 'كثرة الناس والسيارات', answer: 'ازدحام' },
      { clue: 'القوة التي تشدنا للأرض', answer: 'جاذبية' },
      { clue: 'كائن دقيق يسبب المرض', answer: 'ميكروب' }
    ]
  },
  {
    id: 99,
    clues: [
      { clue: 'يبني العضلات ويوجد في اللحم', answer: 'بروتين' },
      { clue: 'رياضة القفازات', answer: 'ملاكمة' },
      { clue: 'رياضة الإمساك والطرح', answer: 'مصارعة' },
      { clue: 'لعبة قطع سوداء منقطة', answer: 'دومينو' }
    ]
  },
  {
    id: 100,
    clues: [
      { clue: 'سلسلة أوامر يكتبها المبرمج', answer: 'برنامج' },
      { clue: 'أماكن الإقامة في البر بالخيام', answer: 'مخيمات' },
      { clue: 'مساقط مياه عالية متعددة', answer: 'شلالات' },
      { clue: 'تدفئ اليدين', answer: 'قفازات' }
    ]
  }
];

export function getWordRevealStage(stageNumber: number): WordRevealStageData | null {
  return WORD_REVEAL_STAGES.find(s => s.id === stageNumber) || null;
}

export const WORD_REVEAL_TOTAL_STAGES = WORD_REVEAL_STAGES.length;
