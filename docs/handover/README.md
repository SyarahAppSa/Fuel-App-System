# حزمة التسليم التقني — منصة هجوم

آخر تحديث: 2026-12-03. هذه الحزمة تجيب على طلب «تجهيز منصة هجوم للتشغيل والتسليم التقني». كل رقم فيها مقاس فعليًا، والمصدر مذكور بجانبه.

## الخلاصة

| البند | الحالة |
|---|---|
| الكود المصدري الكامل | في المستودع `SyarahAppSa/Fuel-App-System`. يضم الواجهة (`web/`)، والخادم الحالي (`server/`)، وخدمة .NET (`dotnet/`)، وملفات التشغيل (`deploy/`)، والاختبارات (`tests/` و`dotnet/tests/`). |
| خدمة .NET 10 | **المرحلة الأولى منجزة ومختبرة**: الدخول والجلسات والتحقق بخطوتين، والمحفظة والأرصدة مع منع التكرار والتزامن. الباقي يعمل من الخادم الحالي خلف نفس العنوان، وهذا هو النقل التدريجي. انظر [MIGRATION-PLAN.md](MIGRATION-PLAN.md). |
| قاعدة البيانات | المستهدفة PostgreSQL 16. ترحيلات EF Core تغطي 138 جدولًا. أداة نقل ومطابقة جاهزة، وجُرّبت على 183,332 سجلًا بمطابقة كاملة. انظر [DATABASE.md](DATABASE.md). |
| النسخ الاحتياطي والاستعادة | جُرّبت استعادة فعلية للقاعدة والمرفقات إلى بيئة منفصلة في 1.2 ثانية، بمطابقة كاملة. انظر [RUNBOOK.md](RUNBOOK.md#الاستعادة). |
| المراجعة الأمنية | 28 ملاحظة: **أُصلحت كل الملاحظات العالية (9)**، و3 من 6 متوسطة. الحرجة والعالية المفتوحة: **لا يوجد**. انظر [SECURITY-REPORT.md](SECURITY-REPORT.md). |
| الأداء | استيراد 500 أصل في 0.3 ثانية، و500 ملصق QR في ملف PDF واحد خلال 0.5 ثانية، وصفر أخطاء تحت الضغط. توجد قيود موثقة. انظر [PERFORMANCE.md](PERFORMANCE.md). |
| الاختبارات الآلية | الخادم الحالي: **158 اختبارًا ناجحًا**. خدمة .NET: **18 اختبارًا ناجحًا** على PostgreSQL وعلى SQLite. تعمل تلقائيًا مع كل تغيير عبر `.github/workflows/ci.yml`. |
| واجهات الربط (OpenAPI) | [openapi-net.json](openapi-net.json) للمسارات المنقولة، وتظهر أيضًا في `/api/docs`. و[openapi-legacy.json](openapi-legacy.json) لـ416 مسارًا في الخادم الحالي، وهي مولّدة من الكود. |
| حصر الوظائف | [INVENTORY.md](INVENTORY.md): من 20 وحدة، 15 تعمل ومختبرة، و4 تحتاج ربطًا خارجيًا، و1 مؤجلة. |

## ما يحتاج قرارك قبل الخطوة التالية

1. ~~بيئة الاختبار~~ **أُنشئت:** https://hojoom-staging.onrender.com، وخطة الإنتاج رُقّيت إلى 2GB. — تكلفتها التقريبية خدمة Starter، وقرص بحجم 1GB، وقاعدة PostgreSQL أساسية، أي قرابة 7 + 0.25 + 6 دولار شهريًا حسب أسعار Render. المخطط جاهز في `deploy/render.staging.yaml`، ولم أنشئها.
2. **مكان النسخ الاحتياطية خارج الخادم.** النسخ الحالية على نفس قرص البيانات، إضافة إلى لقطات Render اليومية للقرص. أقترح تخزينًا خارجيًا مثل S3 أو Cloudflare R2، ويحتاج حسابًا باسم الشركة.
3. **قرارات منتج من المراجعة الأمنية:**
   - SEC-13: هل دور «المراجعة» يعتمد شحن المحافظ؟
   - SEC-14: هل يحتاج السحب موافقة ثانية؟
   - SEC-19: استعادة كلمة المرور.
   - SEC-20: مهلة الخمول.
4. **حسابات باسم الشركة:** GitHub org وRender team وحساب النسخ الخارجية. انظر قائمة النقل في [RUNBOOK.md](RUNBOOK.md#حسابات-الشركة).

## تشغيل نسخة جديدة من المستودع

```bash
git clone https://github.com/SyarahAppSa/Fuel-App-System.git hojoom && cd hojoom
npm ci && npm run build
FUELAPP_OPEN_DEMO=1 npm start          # الخادم الحالي مع بيانات العرض على http://localhost:3000
npm test                                # 158 اختبارًا
```

لتشغيل خدمة .NET أمامه، تحتاج .NET SDK 10:

```bash
dotnet test dotnet/tests/Hojoom.Tests                          # يحتاج PostgreSQL محليًا (HOJOOM_TEST_PG) أو:
HOJOOM_TEST_PROVIDER=Sqlite dotnet test dotnet/tests/Hojoom.Tests
ConnectionStrings__Hojoom="Data Source=data/fuelapp.db" Database__Provider=Sqlite \
  Legacy__BaseUrl=http://127.0.0.1:3000 Hojoom__SecretKeyFile=data/.fuelapp-secret.key \
  dotnet run --project dotnet/src/Hojoom.Api --urls http://localhost:8080
# افتح http://localhost:8080 للمنصة كاملة، و http://localhost:8080/api/docs لتوثيق الواجهة
```

يمكن أيضًا تشغيل الصورة كاملة بأمر واحد:

```bash
docker build -f deploy/Dockerfile -t hojoom:staging . && docker run -p 8080:8080 -e FUELAPP_OPEN_DEMO=1 hojoom:staging
```

جُرّبت هذه الأوامر كلها في بيئة نظيفة. التفاصيل الكاملة في [RUNBOOK.md](RUNBOOK.md).

## فهرس الوثائق

- [INVENTORY.md](INVENTORY.md): حصر الوظائف وحالتها، والربط الفعلي مقابل المحاكاة.
- [MIGRATION-PLAN.md](MIGRATION-PLAN.md): استراتيجية النقل إلى .NET، والمراحل، وخطة الانتقال والرجوع.
- [DATABASE.md](DATABASE.md): اختيار القاعدة، والمخطط، وترحيلات EF Core، ونقل البيانات ومطابقتها.
- [SECURITY-REPORT.md](SECURITY-REPORT.md): تقرير النتائج الأمني، والتفاصيل في [SECURITY-FIXES.md](SECURITY-FIXES.md) و[security-findings-raw.md](security-findings-raw.md).
- [PERFORMANCE.md](PERFORMANCE.md): اختبار الأداء والقيود.
- [RUNBOOK.md](RUNBOOK.md): التشغيل والنشر والمراقبة والنسخ والاستعادة والرجوع.
- `reports/`: مخرجات التشغيل الفعلية لتقارير المطابقة والاستعادة والأداء.
