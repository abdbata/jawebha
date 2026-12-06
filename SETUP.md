# إعداد الخادم — اللعب المباشر والأسئلة المشتركة

بدون إعداد تعمل اللعبة كاملة **في متصفح واحد فقط** (وضع هذا الجهاز): الأسئلة محفوظة في المتصفح، والغرف تُجرَّب بعدة نوافذ.
ليلعب الناس من هواتفهم بمسح رمز QR، وليرى الجميع أسئلة المشرف، يلزم خادم صغير مجاني على حساب Google الخاص بك (مرة واحدة، حوالي ١٠ دقائق):

1. افتح <https://sheets.new> وسمِّ الجدول مثلًا: **جاوبها - الأسئلة**.
2. من القائمة: **Extensions (الإضافات) ← Apps Script**.
3. احذف كل ما في المحرر، والصق محتوى الملف `apps-script.js` كاملًا، ثم احفظ.
4. اختر الدالة `setup` من القائمة أعلى المحرر واضغط **Run (تشغيل)**.
   أول مرة: Review permissions ← حسابك ← Advanced ← Go to … (unsafe) ← Allow.
   تظهر ورقة `questions` في الجدول.
5. **المشرف**: اسم المستخدم وكلمة السر المدمجان في اللعبة يعملان كما هما. لتغييرهما (اختياري): في Apps Script اضغط ⚙ **Project Settings** ← في الأسفل **Script properties** ← **Add script property**:
   - `ADMIN_USERNAME`: اسم المستخدم الجديد
   - `ADMIN_PASSWORD`: كلمة السر الجديدة

   ثم **Save script properties**. (هكذا لا تُكتب كلمة السر في أي ملف من ملفات الموقع.)
6. **Deploy (نشر) ← New deployment ← ⚙ ← Web app**:
   - Execute as: **Me (أنا)**
   - Who has access: **Anyone (أي شخص)**

   ثم Deploy، وانسخ **Web app URL** (ينتهي بـ `/exec`).
7. افتح `config.js` والصق الرابط:
   ```js
   window.JAWEBHA_API = "https://script.google.com/macros/s/…/exec";
   ```
   وارفع التعديل إلى GitHub.
8. افتح اللعبة ← **دخول المشرف** باسم المستخدم وكلمة السر. أول دخول للمشرف يرفع الأسئلة الحالية إلى الجدول، ومن بعدها كل ما يحفظه المشرف يصل لكل اللاعبين.

## الأسئلة
- من اللعبة: دخول المشرف ← «إدارة الأسئلة» (إضافة، تعديل، حذف، مواد، CSV).
- أو مباشرة في جدول Google (ورقة `questions`): المادة، السؤال، ٣ خيارات، رقم الإجابة الصحيحة (١–٣).

## أسئلة متوقعة
- **كم لاعبًا في الغرفة؟** حتى ٦٠، والأنسب حتى ٣٠–٤٠ في وقت واحد (حدود Google المجانية).
- **كم تبقى الغرفة؟** ٦ ساعات.
- **أغلق اللاعب الصفحة أو أعاد تحميلها؟** يعود إلى الغرفة نفسها بنقاطه.
- **غيّرت `apps-script.js` لاحقًا؟** الصقه من جديد ثم: Deploy ← Manage deployments ← ✎ ← Version: New version ← Deploy (يبقى الرابط نفسه).
- **تغيير اسم المستخدم أو كلمة السر؟** في Script properties فقط (الخطوة ٥)، دون نشر جديد.

---

**English summary.** Paste `apps-script.js` into the Apps Script of a new Google Sheet, run `setup`, optionally set Script properties `ADMIN_USERNAME` / `ADMIN_PASSWORD` (otherwise the built-in admin login is used), deploy as a Web app (Execute as: Me, Who has access: Anyone) and put the `/exec` link in `config.js`. The first admin login uploads the current questions; after that the admin's edits reach every player, and live rooms work across phones. Without it the game runs in one browser only.
