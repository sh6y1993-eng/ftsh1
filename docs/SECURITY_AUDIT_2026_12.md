# تدقيق وإصلاح أمني — فتّشها (ديسمبر 2026)

## الثغرات والإصلاح

| # | الثغرة | الخطورة قبل | الموقع | الإصلاح | بعد |
|---|---|---|---|---|---|
| V1 | قراءة بريد وهاش كلمة مرور كل اللاعبين من `profiles` بمفتاح anon | حرجة | سياسات Supabase | Migration `20261201_profiles_server_only.sql` (جاهزة، لم تُطبَّق) | حرجة حتى التطبيق، ثم مغلقة |
| V2 | تعديل/إضافة أي صف في `profiles` (رصيد، هاش، بريد) | حرجة | سياسات Supabase | نفس الـ Migration | كما أعلاه |
| V3 | الخادم يستورد حساباً مزروعاً في Supabase برصيده وهاشه | حرجة | `server.ts` `hydrateStateWithSupabaseRows` | الرصيد يُقيَّد (≤20,000 عملة، ≤50 تلميح)، الهاش يُقبل فقط بصيغة scrypt أو `fts_pw_` صحيحة | منخفضة (تُغلق كلياً بعد الـ Migration) |
| V4 | تضخيم تقدّم/بريد حساب حقيقي من Supabase (دمج «الأكبر يفوز») | عالية | `server.ts` الدمج للحسابات الموجودة + `syncProductionUserToSupabase` | الحسابات الموجودة على الخادم لا تُعدَّل أبداً من Supabase؛ المرآة تستقبل قيم الخادم فقط | مغلقة |
| V5 | Pass-the-hash: هاش `fts_pw_` المكشوف يكفي للدخول (login وsync-account) | حرجة | `serverSecurity.ts` `verifyAndUpgradePassword` | أي قيمة بصيغة `fts_pw_…` تُرفض كبيانات اعتماد؛ كلمات المرور الحقيقية تعمل لكل صيغ التخزين | مغلقة |
| V6 | الاستيلاء على حساب عبر Apple: مطابقة بادئة البريد مع اسم المستخدم، وإنشاء حساب Apple جديد يكتب فوق حساب بنفس الاسم | حرجة | `server.ts` `/api/auth/apple` | الربط **فقط** عبر Apple `sub` المرتبط مسبقاً (`appleSub`، أو معرّف حساب Apple قديم غير مرتبط بـ sub آخر). البريد لا يربط أي حساب إطلاقاً (قرار معتمد). اسم الحساب الجديد من الـ sub فقط ولا يكتب فوق حساب موجود | مغلقة |
| V7 | حقن غرفة لعب من صف `room_cache_*` | عالية | `server.ts` `/api/rooms/claim-word` | حُذفت إعادة الإنشاء من Supabase (الغرف محفوظة على قرص الخادم) | مغلقة |
| V8 | الخادم يكتب الهاش والبريد إلى الجدول العام | عالية | `server.ts` `syncProductionUserToSupabase` | لا يُرسلان بعد الآن | مغلقة (القيم القديمة باقية في Supabase حتى الـ Migration) |
| V9 | الخادم يستخدم مفتاح anon إذا غاب مفتاح service_role | متوسطة | `server.ts` `SERVER_SUPABASE_KEY` | لا رجوع لـ anon؛ تُعطَّل المرآة مع تحذير | مغلقة |
| V10 | `clientHintsRemaining`: العميل يرفع رصيد التلميحات حتى 50 | عالية | `server.ts` `/api/hints/use` | يُتجاهل نهائياً | مغلقة |
| V11 | إعادة ضبط التقدّم تمنح 100 عملة و5 تلميحات (استغلال متكرر) | متوسطة | `server.ts` `/api/progress/reset` | لا ترفع الرصيد أبداً (`min`) | مغلقة |
| V12 | التطبيق يكتب `profiles` و`room_cache` مباشرة | عالية | `supabaseClient.ts`، `realtimeSync.ts` | أُزيلت الكتابة/القراءة المباشرة | مغلقة في التطبيق 1.2؛ النسخ القديمة تُغلق بالـ Migration |

`social_cache_*`: أُزيل من التطبيق في PR #1، والخادم يستبعده من البحث. لا تغيير إضافي.

## خطوات النشر (بالترتيب)

1. **نسخة احتياطية** لقاعدة الخادم (أداة النسخ المشفّر) ولجدول `profiles` (تصدير بمفتاح service_role).
2. دمج PR ثم **Manual Deploy** على Render. هذا يحمي الخادم حتى قبل Supabase.
3. **تطبيق Migration** في Supabase SQL Editor: محتوى `supabase/migrations/20261201_profiles_server_only.sql`.
4. **التحقق** (قراءة فقط):
   ```sql
   select policyname from pg_policies where tablename='profiles';                     -- المتوقع: لا صفوف
   select grantee, privilege_type from information_schema.role_table_grants
     where table_name='profiles' and grantee in ('anon','authenticated');             -- المتوقع: لا صفوف
   select count(*) from information_schema.column_privileges
     where table_name='profiles' and grantee in ('anon','authenticated');             -- المتوقع: 0
   ```
   ومن الطرفية (بمفتاح anon العام): طلب `GET /rest/v1/profiles?select=username&limit=1` يجب أن يرجع خطأ صلاحيات.
5. **اختبار سريع للعبة**: تسجيل دخول، لعب مرحلة، غرفة أونلاين، شراء تلميح بالعملات.

## الرجوع

- الخادم: Manual Deploy للـ commit السابق.
- Supabase: `supabase/rollback/20261201_profiles_server_only_rollback.sql` (يعيد الوضع المكشوف، للطوارئ فقط).

## اختبار الـ Migration

طُبّقت على PostgreSQL 16 محلي يحاكي الوضع الحالي للإنتاج (الأدوار anon/authenticated/service_role، السياسات الثلاث، صلاحيات الجدول والأعمدة):
قبلها نجح anon في قراءة الهاش وتعديل الرصيد وإضافة حساب؛ بعدها رُفضت كل عمليات anon/authenticated، service_role يعمل، البيانات وبصمات الهاش لم تتغير، التطبيق مرتين متطابق، والـ rollback يعمل.

## مخاطر متبقية

- القيم القديمة لـ `password_hash`/`email` موجودة في Supabase وربما قُرئت سابقاً. بعد الـ Migration لا يمكن قراءتها، وهاش `fts_pw_` لم يعد يصلح للدخول. يُنصح لاحقاً (بنسخة احتياطية وموافقة) بإفراغ `password_hash` للحسابات الموجودة على الخادم.
- لا توجد آلية لربط Apple بحساب قديم بعد إثبات ملكيته (دخول بكلمة المرور ثم ربط). اللاعب الذي ربط Apple سابقاً بحساب كلمة مرور عبر بادئة البريد سيحصل على حساب Apple جديد، ويبقى حسابه القديم متاحاً بكلمة المرور. إضافة آلية ربط مستقلة تحتاج قراراً.
- النسخ القديمة من التطبيق (1.0) ستفقد المسارات الاحتياطية المباشرة لـ Supabase بعد الـ Migration (تعمل فقط عند تعذّر الخادم).
- بقية جداول `public` لم تُفحص (تحتاج الاستعلام في تقرير التدقيق السابق).
- متجر Apple IAP غير منفّذ بعد.
