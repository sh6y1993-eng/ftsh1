# حذف جميع حسابات اللاعبين مع حفظ hodini — دليل التنفيذ

الأداة في الخادم (`/api/admin/accounts/purge/*`) وتحتاج جلسة مشرف. التنفيذ على مراحل منفصلة، كل مرحلة تتحقق من المعرّفات قبل أي حذف وتُسجَّل في `/var/data/purge/journal.jsonl`.

## ما تحفظه الأداة تلقائياً
- **hodini** (`usr_1795970499728_486`): لا يُعدَّل أي حقل في سجله، ولا قوائم أصدقائه وطلباته.
- كل سجل يحتوي بياناته: `social_cache_hodini`، `social_cache_ahmad`، نسخ الغرف التي فيها hodini، والغرفة الثابتة KWT55، والغرف والدعوات والبلاغات التي يشارك فيها.
- الأسماء في قائمة `excluded` (افتراضياً `seham` وحساب Apple المرتبط بها) تبقى للمراجعة. **احذفها من القائمة إذا أردت حذفها أيضاً.**

## شروط مسبقة
1. دمج PR #8 ثم PR #9 ثم Manual Deploy على Render.
2. تطبيق Migration حماية `profiles` (PR #8) في Supabase.
3. نسخة احتياطية مشفّرة لـ `/var/data` وتصدير `profiles` و`auth.users`.

## الأوامر (Render ← ftsh ← Shell)
الأوامر تعمل داخل الخادم نفسه، فلا يغادر سرّ المشرف الخادم.

```bash
# 1) جلسة مشرف
ADMIN=$(curl -s -X POST localhost:$PORT/api/admin/login -H 'Content-Type: application/json' \
  -d "{\"secret\":\"$FATTESHHA_ADMIN_SECRET\"}" | node -pe 'JSON.parse(require("fs").readFileSync(0)).adminToken')

# 2) المعاينة (لا تحذف شيئاً) — المجلد يُنشأ أولاً حتى لا يفشل حفظ الملف
mkdir -p /var/data/purge
curl -s -X POST localhost:$PORT/api/admin/accounts/purge/plan -H "x-admin-token: $ADMIN" -H 'Content-Type: application/json' \
  -d '{"protected":[{"username":"hodini","id":"usr_1795970499728_486"}],"excluded":["seham","apple_0004959bbb4010567e"]}' \
  > /var/data/purge/last-plan.json
node -e 'const p=JSON.parse(require("fs").readFileSync("/var/data/purge/last-plan.json","utf8")); if(!p.success){console.log(p);process.exit(1)} console.log(JSON.stringify({planId:p.plan.planId,counts:p.plan.counts,excludedNotFound:p.plan.excludedNotFound,serverKeep:p.plan.server.keep,supabaseKeep:p.plan.supabase.keep,authManual:p.plan.auth.manual.length},null,1))'
PLAN=$(node -pe 'JSON.parse(require("fs").readFileSync("/var/data/purge/last-plan.json","utf8")).plan.planId')
```
راجع الأعداد وقائمة المحفوظات. إذا ظهر اسم في `excludedNotFound` فهو غير موجود (ربما خطأ كتابة): صحّحه وأعد المعاينة. الخطة صالحة 24 ساعة فقط، ثم:

```bash
# 3) مرحلة الخادم
curl -s -X POST localhost:$PORT/api/admin/accounts/purge/execute -H "x-admin-token: $ADMIN" -H 'Content-Type: application/json' \
  -d "{\"planId\":\"$PLAN\",\"stage\":\"server\",\"confirm\":\"PURGE-SERVER\"}"; echo

# 4) مرحلة Supabase profiles
curl -s -X POST localhost:$PORT/api/admin/accounts/purge/execute -H "x-admin-token: $ADMIN" -H 'Content-Type: application/json' \
  -d "{\"planId\":\"$PLAN\",\"stage\":\"supabase\",\"confirm\":\"PURGE-SUPABASE\"}"; echo

# 5) (اختياري، لا يمكن التراجع عنه) سجلات Auth المرتبطة بسلسلة المعرّف الكاملة فقط
curl -s -X POST localhost:$PORT/api/admin/accounts/purge/execute -H "x-admin-token: $ADMIN" -H 'Content-Type: application/json' \
  -d "{\"planId\":\"$PLAN\",\"stage\":\"auth\",\"confirm\":\"PURGE-AUTH-IRREVERSIBLE\"}"; echo
```

## متى تتوقف الأداة دون أن تحذف شيئاً
- hodini غير موجود بالمعرّف المحدد، أو عليه علامة حذف.
- أي حساب في الخطة تغيّر معرّفه بعد المعاينة (اسم أعيد تسجيله).
- صف في Supabase أصبح يحتوي بيانات hodini.
- ترتيب المراحل غير صحيح أو كلمة التأكيد خاطئة.
- ملف الخطة تم تعديله بعد إنشائه (توقيع غير مطابق)، أو مضى عليه أكثر من 24 ساعة.
- تعذرت الكتابة في `journal.jsonl` (لا تنفيذ بدون سجل).

## حالات تُتخطّى وتُذكر في النتيجة
- `liveSincePlan`: اسم كان سحابياً فقط وقت المعاينة ثم سُجّل كحساب حي بعدها — لا توضع عليه علامة حذف.
- `liveAccountRows`: صف Supabase لاسم أصبح حساباً حياً — يبقى كما هو.
- `failed` في مرحلة Supabase: صف لم يُحذف فعلاً (يُتحقق من عدد الصفوف المحذوفة). أعد تشغيل المرحلة نفسها.

## بعد التنفيذ
- إعادة تشغيل الخادم (Manual Deploy أو Restart) والتأكد أن عدد الحسابات = hodini (+ المستثنون).
- الحسابات المحذوفة لا تعود: علامات حذف دائمة، جلساتها القديمة مرفوضة، والأجهزة القديمة لا تعيد إنشاءها.
- الاسم المحذوف يمكن تسجيله من جديد كحساب جديد تماماً لا يرث أي بيانات أو جلسات أو صداقات.

## الاسترجاع
لا توجد استعادة كاملة تلقائية. الحساب المحذوف خطأً يُستعاد يدوياً من النسخة الاحتياطية (سجله وحده). حذف Auth لا يمكن التراجع عنه.
