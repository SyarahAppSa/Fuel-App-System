# جرد وظيفي لمنصة «هجوم» (HOJOOM) — تمهيدًا للنقل إلى ASP.NET Core (.NET 10) + EF Core + PostgreSQL

> أُعدّ بقراءة الشيفرة مباشرة (لا من الوثائق). كل الأرقام من الشيفرة الحالية في `/home/user/fuel-app`. المراجع بصيغة `ملف:سطر`.
> **تنبيه أساسي للنقل:** قاعدة البيانات الحالية **SQLite** عبر `node:sqlite` (`server/db.js:1,16-21`) وليست PostgreSQL؛ كل الاستعلامات SQL خام عبر `q.get/q.all/q.run` (`server/db.js:107-111`) بلا ORM. المعرّفات `TEXT` ببادئات (`usr_`, `wl_`…)، والتواريخ نص ISO، والمبالغ `INTEGER` بالهللة، والكميات `INTEGER` بالملّي لتر.

---

## 1) أرقام إجمالية

### 1.1 الأسطر حسب منطقة الخادم

| المنطقة | الملفات | الأسطر |
|---|---|---|
| `server/routes/*.js` (المسارات) | 19 ملف مسارات + `_http.js` | 1,766 |
| `server/services/*.js` (منطق الأعمال) | 35 ملفًا | 9,811 |
| النواة: `app.js` 68 + `auth.js` 186 + `db.js` 169 + `index.js` 109 | 4 | 532 |
| البيانات التجريبية: `seed.js` 587 + `samples.js` 59 | 2 | 646 |
| `server/schema.sql` | 1 | 1,225 |
| **مجموع الخادم (JS + SQL)** | | **13,980** |
| الواجهة `web/src` (React) | | 8,364 |
| الاختبارات `tests/*.js` | 20 | 3,681 |

أكبر ملفات الخدمات: `cx.js` 1,191 · `trips.js` 712 · `opstatus.js` 690 · `admin.js` 537 · `tracking.js` 510 · `operations.js` 483 · `assistant.js` 482 · `payments.js` 418.

### 1.2 الجداول

| المصدر | العدد |
|---|---|
| `CREATE TABLE` في `server/schema.sql` | **138** |
| `CREATE TABLE` في `server/db.js` | 2 (كلاهما `memberships_new` مؤقت لإعادة بناء قيد الأدوار، `db.js:32,44` — ليست جداول جديدة) |
| **جداول فعلية** | **138** |
| فهارس `CREATE INDEX` في schema.sql | 36 |
| ترحيلات الأعمدة | `migrate()` في `db.js:24-101` تضيف عشرات الأعمدة بـ`ALTER TABLE ADD COLUMN` (orders, sites, fuelings, memberships, drivers, vehicles, wallet_topups…) — يجب دمجها في نموذج EF الأولي |

### 1.3 مسارات HTTP

| ملف المسارات | عدد التسجيلات | ملف المسارات | عدد التسجيلات |
|---|---|---|---|
| `cx.js` | 61 | `site.js` | 25 |
| `hub.js` | 40 | `carrier.js` | 24 |
| `transport.js` | 31 | `operations.js` | 19 |
| `tracking.js` | 29 | `admin.js` | 17 |
| `assettools.js` | 28 | `fleet.js` | 16 |
| `ops.js` | 28 | `core.js` | 15 |
| `accounts.js` | 27 | `assist.js`, `distribution.js`, `support.js` | 12 لكل منها |
| `reports.js` | 9 | `activity.js`, `purchase.js` | 6 لكل منهما |
| **المجموع** | **417** تسجيلًا (`api.get/post/put/delete`) — منها `GET /health` مكرر في `core.js` و`hub.js` ⇒ **416 مسارًا فريدًا** تحت `/api` | | |

خارج `/api`: `GET /fonts/*` (ثابت) و`GET *` يعيد `web/dist/index.html` لمسارات الواجهة (`app.js:59-66`).

### 1.4 الاختبارات (node:test — 140 اختبارًا)

| الملف | العدد | الملف | العدد |
|---|---|---|---|
| `assettools.test.js` | 13 | `distribution.test.js` | 6 |
| `acceptance.test.js` | 12 | `purchase.test.js` | 6 |
| `operations.test.js` | 11 | `assistant.test.js` | 6 |
| `accounts.test.js` | 9 | `contracts.test.js` | 5 |
| `booking.test.js` | 9 | `cx.test.js` | 5 |
| `admin.test.js` | 8 | `fleet.test.js` | 5 |
| `scenario.test.js` | 8 | `hub.test.js` | 5 |
| `carrier-choice.test.js` | 7 | `activity.test.js` | 4 |
| `ops.test.js` | 7 | `support.test.js` | 4 |
| `tracking.test.js` | 7 | `ratings.test.js` | 3 |

---

## 2) جدول الوحدات

> عدد المسارات مصنّف ببادئة المسار (تصنيف تقريبي؛ المجموع 417). «الحالة» قيمة واحدة: **تعمل ومختبرة** / **تحتاج ربطًا خارجيًا** / **مؤجلة**.

| # | الوحدة | ملفات الخادم (أسطر) | الجداول الرئيسية | عدد المسارات | الاختبارات التي تغطيها | الحالة | ملاحظات |
|---|---|---|---|---|---|---|---|
| 1 | الحسابات والجلسات والتحقق بخطوتين | `auth.js` (186)، `services/security.js` (145)، `routes/core.js` (154)، جزء من `routes/hub.js` | users, memberships, sessions, login_sessions, login_attempts, user_2fa, login_challenges, platform_flags | 20 | hub ١ (2FA)، acceptance 11، accounts 9، activity | تعمل ومختبرة | كلمات المرور `scrypt` (`auth.js:5-13`). رمز الجلسة 32 بايت عشوائي يُخزّن نصًا صريحًا في `sessions.token` ويُقرأ من `Authorization: Bearer` أو `?token=` (`auth.js:71,159-160`). 2FA = TOTP محلي + رموز استرداد، السر مشفّر AES-256-GCM (`security.js:7-48`). لا SMS إطلاقًا؛ دخول السائق بالجوال + كود تفعيل من 6 أرقام (`fleet.js` مسار `/auth/driver`). 19 دورًا في `ROLE_CAPS`. |
| 2 | الشركات والفروع والفريق والصلاحيات | `services/team.js` (147)، `routes/accounts.js` (فريق)، `routes/site.js` (`/org`,`/projects`)، `services/admin.js` (اعتماد الشركات) | companies, branches, cost_centers, projects, invitations, company_documents, memberships | 12 | accounts 1-2، acceptance 4، scenario 8، carrier-choice 1، admin «الصلاحيات» | تعمل ومختبرة | تسجيل شركة عام `/public/register` ثم اعتماد يدوي من الأدمن؛ نطاق فرع/مشروع لكل عضوية (`scope_branch_id`). شعار الشركة عبر `/public/logos/:id`. |
| 3 | سجل النشاط والتدقيق | `services/activity.js` (248)، `routes/activity.js` (33) | activity_log, audit_log, login_sessions, login_attempts | 8 | activity (4)، admin «سجل التدقيق» | تعمل ومختبرة | Middleware `track` يسجّل كل إجراء كتابة (`app.js:42`)، و`audit()` في `db.js:131-135`. |
| 4 | الطلبات والرحلات والحجز (السوق، العقود، الباقات، السعة، عروض الأسعار، الطلب المتكرر، التقييم) | `services/trips.js` (712)، `booking.js` (283)، `market.js` (138)، `contracts.js` (262)، `routes/transport.js` (115)، `routes/carrier.js` (100) | orders, trips, trip_stops, trip_events, trip_photos, assignment_history, order_offers, offer_counters, quote_requests, contracts, contract_rates, trip_packages, package_allocations, package_ledger, capacity_reservations, capacity_allocations, route_prices, carrier_coverage, favorite_carriers, preferred_carriers, recurring_orders, trip_ratings, exceptions | 48 | acceptance 1،5،8،10؛ scenario 2-5؛ booking (9)؛ carrier-choice (7)؛ contracts (5)؛ ratings (3)؛ operations (الطلب المتكرر، موعد الدخول) | تعمل ومختبرة | `createOrder` يدعم `idempotency_key` (UNIQUE، `trips.js:205-209`، `schema.sql:274`). أحداث السائق والصور تمنع التكرار بـ`client_op_id` (`trips.js:536-539`، `schema.sql:340,353`). تأكيد المستلم برابط عام `/r/:token`. |
| 5 | الأسطول والسائقون (الناقل) | `services/fleet.js` (347)، `routes/fleet.js` (56)، جزء من `routes/carrier.js` | vehicles, drivers, carrier_coverage, route_prices, maintenance_plans, maintenance_events | 26 | fleet 1-4، booking 6، operations «تقويم الأسطول» | تعمل ومختبرة | استيراد/تصدير Excel للسائقين والمركبات. |
| 6 | مستندات أرامكو وحجز أرامكو | `services/documents.js` (162)، `services/payments.js:280-354` | aramco_documents, aramco_authorizations, client_loading_points, loading_points, files | 8 | acceptance 0،8؛ accounts «خريطة أرامكو»، «بلا تفويض…»؛ scenario 2 | تعمل ومختبرة | **لا يوجد أي ربط API مع أرامكو.** استخراج حقول مستند PDF محليًا بـ`pdfjs-dist` (`documents.js:9-13`)، والحجز = إدخال يدوي لمرجع الحجز من فريق العمليات أو العميل (`payments.js:321-348`) ومنع التحميل قبل الحجز (`:350-354`). |
| 7 | المحافظ والأرصدة والفواتير والمدفوعات | `services/payments.js` (418)، `finance.js` (54)، `fleet.js` (`invoiceHtml`, `zatcaTlv`)، `routes/accounts.js` (78)، `routes/admin.js` (دفع الفواتير/المستحقات) | wallet_ledger, wallet_topups, platform_bank_accounts, credit_accounts, credit_branch_caps, invoices, carrier_settlements | 23 | accounts 4-6،8؛ operations «كشف مستحقات الناقل»، «المالية»؛ fleet 5 (الفواتير)؛ hub ٥ | تعمل ومختبرة | **لا توجد بوابة دفع** (لا شيفرة ولا محاكاة): الشحن تحويل بنكي + إيصال + اعتماد يدوي من مالية هجوم. السحب يقيد في الدفتر ويُشعر الأدمن فقط (`payments.js:139-152`). الفاتورة ضريبية برمز QR بصيغة TLV (المرحلة الأولى لـZATCA، `fleet.js:310-326`) دون ربط منصة «فاتورة». التفاصيل في القسم 4. |
| 8 | المخزون والتزويد والتوزيع وأوامر الشراء | `services/inventory.js` (175)، `fueling.js` (319)، `distribution.js` (278)، `purchase.js` (170)، `routes/site.js` (161)، `routes/distribution.js` (35)، `routes/purchase.js` (25) | sites, tanks, fuel_batches, fuel_movements, stock_counts, fuelings, authorization_attempts, dist_trips, purchase_orders, po_allocations | 35 | acceptance 2،3،7،9؛ distribution (6)؛ purchase (6)؛ operations «توقع النفاد»، «حدود التعبئة»، «التعبئة من الخزان»؛ scenario 6 | تعمل ومختبرة | رصيد الخزان محسوب من دفتر `fuel_movements` (`inventory.js:60-80`). التزويد يمنع التكرار بـ`client_op_id NOT NULL UNIQUE` (`fueling.js:226-231`، `schema.sql:441`) ويدعم المزامنة دون اتصال (`offline_conflict`). |
| 9 | الأصول وQR والملصقات وأرصدة المعدات | `services/qr.js` (124)، `assetio.js` (160)، `balances.js` (214)، `routes/assettools.js` (268)، جزء من `routes/site.js` | assets, asset_assignments, qr_codes, asset_balance_moves, balance_pools, import_jobs | 31 | assettools (13)؛ assistant ٤ | تعمل ومختبرة | رموز QR عشوائية (12 حرفًا base64url، `qr.js:8`) لا تحمل بيانات؛ صيغة الرابط في القسم 5. ملصقات HTML للطباعة (`qr.js:100-124`). |
| 10 | شرائح NFC | `services/fueling.js:15-100`، مسارات `/nfc-tags*` في `routes/site.js`، الواجهة `web/src/ui.jsx:118-160` | nfc_tags, nfc_tag_events | 5 | acceptance 2،6؛ scenario 6؛ tracking ٤؛ ops ٦ (كلها ترسل UID مباشرة للخادم) | تحتاج ربطًا خارجيًا | القراءة **حقيقية** عبر Web NFC (`new NDEFReader()`, `ui.jsx:132-136`) على Chrome Android فقط. بديلان: قائمة «محاكاة قراءة شريحة (عرض)» وإدخال UID يدويًا (`ui.jsx:149-157`) — **غير مقيّدين بوضع العرض** ويظهران لكل من يملك `nfc.manage`. لم يُختبر على عتاد فعلي (`docs/NFC-HARDWARE.md`). UID قابل للنسخ (لا تحقق NTAG 424). |
| 11 | العُهد والطلبات والموافقات والعقود (CX) | `services/cx.js` (1,191)، `routes/cx.js` (138)، `services/labels.js` (63) | cx_people, cx_grants, cx_settings, cx_delegations, cx_flows, cx_warehouses, cx_items, cx_stock, cx_serials, cx_moves, cx_assets, cx_asset_moves, cx_files, work_orders, cx_requests, cx_request_lines, cx_decisions, cx_events, cx_contracts, cx_contract_versions, cx_contract_sends | 61 | cx (5) | تعمل ومختبرة | مسارات موافقات قابلة للتهيئة، تفويض، توقيع عقد عبر رابط عام `/cs/:token`، ملصقات PDF بـ`pdfkit` (`labels.js`)، QR بصيغة `/x/:token`. |
| 12 | العمليات التشغيلية (الإيقافات، طلبات إعادة التفعيل، الاستلام والتسليم، إقرار الجوال) | `services/opstatus.js` (690)، `routes/ops.js` (55) | ops_grants, ops_reasons, ops_holds, ops_requests, ops_handovers, ops_files, ops_settings, phone_consents | 28 | ops (7) | تعمل ومختبرة | إقرار الجوال عبر رابط عام `/consent/:token`. |
| 13 | التتبع | `services/tracking.js` (510)، `tracking-adapters.js` (49)، `tracksim.js` (104)، `routes/tracking.js` (81) | tracking_providers, tracking_devices, tracking_links, tracking_points, tracking_requests, geofences, geofence_visits, tracking_alert_rules, tracking_alerts | 29 | tracking (7) | تحتاج ربطًا خارجيًا | الاستقبال الموحد حقيقي (`POST /api/tracking/ingest/:provider` بتوقيع HMAC أو Bearer، `tracking.js:68-82`) مع محوّلات generic/Traccar/Flespi. لا أجهزة حقيقية مربوطة؛ البيانات في العرض من المحاكي `tracksim.js` (مزوّد `simulator`). |
| 14 | الدعم الفني والمساعد | `services/support.js` (279)، `supportperms.js` (42)، `assistant.js` (482)، `routes/support.js` (33)، `routes/assist.js` (43) | support_sessions, support_events, support_access, chat_threads, chat_messages, support_tickets, help_articles | 25 | support (4)؛ assistant (6) | تعمل ومختبرة | جلسة دعم الأدمن داخل حساب العميل (مشاهدة افتراضيًا، `supportGuard` في `app.js:41`). المساعد قاعدي (كلمات مفتاحية باللهجة السعودية) **ولا يستدعي Claude**. |
| 15 | الإشعارات وواتساب والإيميل وروابط الاعتماد | `services/messaging.js` (256)، `db.js:137-151` (notify/notifyUser)، جزء من `routes/hub.js` | notifications, messages, notify_prefs, integrations, action_links | 14 | hub ٣ (في وضع المحاكاة) | تحتاج ربطًا خارجيًا | شيفرة إرسال حقيقية لـMeta WhatsApp Cloud API وResend، لكن بلا مفاتيح تتحول كل رسالة إلى `simulated` (`messaging.js:166-168`). |
| 16 | التقارير وExcel وPDF ولوحة الإدارة والملخص التشغيلي | `services/reports.js` (285)، `admin.js` (537)، `operations.js` (483)، `routes/reports.js` (92)، `routes/admin.js` (125)، `routes/operations.js` (48)، `routes/_http.js` (`sendXlsx`) | follow_ups, exceptions, maintenance_plans, maintenance_events + قراءة من معظم الجداول | 25 | admin (8)؛ scenario 7؛ operations 1-2،5-6؛ assettools «كل تقارير العميل تُصدَّر Excel» | تعمل ومختبرة | Excel فعلي بـ`exceljs` من اليمين لليسار (`_http.js:21-42`). الـPDF: صفحات HTML للطباعة («طباعة / حفظ PDF»، `admin.js:33-34`، `/invoices/:id/print`) و`pdfkit` لملصقات CX فقط. |
| 17 | النمو والإحالات والكوبونات | `services/growth.js` (218)، جزء من `routes/hub.js` | promo_codes, promo_redemptions, referrals, referral_visits, referral_uses, activation_reminders | 11 | hub ٥ | تعمل ومختبرة | الخصم على رسوم المنصة فقط (`finance.js:17-19`). رابط الإحالة `/i/:code`. مكافأة الداعي قيد `topup` في المحفظة (`growth.js:206`). |
| 18 | لوحة الطوارئ والمهام الدورية وطوابير العمل | `services/opsboard.js` (82)، `queues.js` (59)، جزء من `routes/hub.js` | job_runs, server_errors, platform_flags, queue_claims | 5 | hub ٢، ٥ (الطوابير) | تعمل ومختبرة | مفاتيح طوارئ: إيقاف الرسائل/الذكاء/الطلبات/محاكاة التتبع، وضع القراءة فقط (`opsboard.js:24-32`، `app.js:40`). |
| 19 | الذكاء الاصطناعي | `services/ai.js` (64)، `supportai.js` (61) | ai_usage, ticket_ai | 3 | hub ٤ (بدون مفتاح ⇒ المحرك القاعدي) | تحتاج ربطًا خارجيًا | ميزة واحدة تستخدم Claude: `support_assist` (اقتراح رد على التذكرة، `supportai.js:38`). بلا `ANTHROPIC_API_KEY`/`AI_MODEL` يعمل محرك قواعد مجاني. سقف صرف يومي (`ai.daily_cap_usd`). |
| 20 | سوق موردي الوقود (توريد مع النقل) | لا خدمة ولا مسارات؛ قراءة فقط في `services/admin.js:134-137` | supply_offers | 0 | لا يوجد | مؤجلة | الجدول ونوع الشركة `supplier` موجودان، لكن دور `supplier_admin` بلا أي صلاحية (`auth.js:31`) ولا توجد مسارات لإنشاء/قبول العروض؛ البيانات من `seed.js` فقط. |

---

## 3) الربط الفعلي مقابل المحاكاة

| التكامل | الشيفرة الحقيقية الموجودة | ما هو محاكى / غير موجود | ما يلزم للتشغيل الفعلي |
|---|---|---|---|
| **أجهزة التتبع** | استقبال Webhook موحّد `POST /api/tracking/ingest/:provider` مع تحقق `x-fuelapp-signature` (HMAC-SHA256 للجسم الخام) أو `Authorization: Bearer` (`tracking.js:68-82`)؛ محوّلات `generic` و`traccar` (عقدة→كم/س) و`flespi` (`tracking-adapters.js:15-38`)؛ تدوير السر `/admin/tracking/providers/:key/rotate`. لا يوجد سحب (pull) من أي مزوّد. | المحاكي `tracksim.js` يولّد نقاطًا للصهاريج والمعدات عبر نفس `ingest('simulator', …)` كل 15 ثانية؛ يعمل تلقائيًا في القاعدة التجريبية أو عند `FUELAPP_TRACKING_SIM=1` (`index.js:56`)، ويوقَف بالمفتاح `tracking.sim_paused`. يوجد أيضًا مسار `/admin/tracking/devices/:id/sim`. | خادم Traccar أو حساب Flespi يعيد توجيه المواقع إلى `{PUBLIC_URL}/api/tracking/ingest/traccar|flespi` بسر المزوّد (يُخزَّن **نصًا صريحًا** في `tracking_providers.secret`، `schema.sql:1018`)؛ تسجيل الأجهزة وربطها بالمركبات/المعدات من لوحة الأدمن. |
| **قراءة NFC** | Web NFC حقيقي (`NDEFReader.scan()`، `web/src/ui.jsx:120-139`) يقرأ `serialNumber` ويرسله للخادم؛ كل التحقق (حالة الشريحة، الربط، السياسات) خادمي (`fueling.js`). | قائمة محاكاة قراءة + إدخال UID يدوي يظهران دائمًا (غير مقيّدين بالعرض). لا دعم iOS. لا تحقق تشفيري من الشريحة. | جوالات Android + Chrome 89+، شرائح On-Metal (NTAG215/216)؛ لاحقًا NTAG 424 DNA يحتاج تعديلًا خادميًا (`docs/NFC-HARDWARE.md`). لا متغيرات بيئة. |
| **واتساب** | Meta WhatsApp Cloud API `graph.facebook.com/v20.0/{phone_number_id}/messages` (قالب أو نص، `messaging.js:150-155`)؛ Webhook حالات التسليم `GET/POST /api/webhooks/whatsapp` مع تحقق `x-hub-signature-256` (`:192-211`)؛ زر «اختبار». | بلا تفعيل أو مفاتيح ناقصة ⇒ الرسالة تُعلَّم `simulated` ولا تُرسل (`:166-168`). | من لوحة الأدمن (لا متغيرات بيئة): `phone_number_id`، `token` دائم، `app_secret`، `verify_token`، `template_name`، `template_lang` — مخزّنة مشفّرة في `integrations.config_enc`. يلزم `FUELAPP_PUBLIC_URL` (أو إعداد `public_url`) لرابط الـWebhook والروابط في الرسائل. |
| **الإيميل** | Resend `POST https://api.resend.com/emails` بقالب HTML عربي (`messaging.js:141-147`). | كالسابق: `simulated` بلا مفاتيح، وعناوين `.demo/.example/.test/.invalid` لا تُرسل أبدًا (`:167`). | من لوحة الأدمن: `api_key`، `from_email`، `from_name`، `reply_to`؛ دومين موثّق بسجلات SPF/DKIM/DMARC. |
| **الذكاء الاصطناعي (Claude)** | `fetch('https://api.anthropic.com/v1/messages')` مع تسجيل التكلفة والرموز (`ai.js:20-40`). | بلا مفتاح/نموذج أو عند بلوغ السقف/الإيقاف أو الفشل ⇒ المحرك القاعدي (`ai.js:10-16,37-41`). | `ANTHROPIC_API_KEY`، `AI_MODEL`، اختياريًا `AI_PRICE_IN_PER_MTOK`، `AI_PRICE_OUT_PER_MTOK`؛ السقف اليومي من اللوحة. |
| **بوابة الدفع** | **لا يوجد.** | لا شيفرة ولا محاكاة. الشحن تحويل بنكي يدوي يعتمده الأدمن؛ حسابات هجوم البنكية الافتراضية **تجريبية** (`SA00…`، `payments.js:56-63`) تظهر حتى يضيف الأدمن الحسابات الرسمية. السحب لا يحوّل مالًا فعليًا. | قرار عمل: إمّا الإبقاء على التحويل اليدوي أو بناء ربط جديد (مدى/سداد/Moyasar…) — تطوير جديد وليس تفعيلًا. |
| **أرامكو** | **لا يوجد ربط API.** استخراج نص PDF محليًا (`pdfjs-dist`) لمستند أرامكو، وتسجيل مرجع الحجز يدويًا. | لا محاكاة؛ مسار يدوي مقصود. ملف PDF نموذجي للعرض `/api/demo/sample-aramco.pdf`. | لا شيء للتشغيل الحالي. أي حجز آلي لدى أرامكو تطوير جديد. |
| **الفوترة الإلكترونية (ZATCA)** | رمز QR بصيغة TLV على الفاتورة (المرحلة الأولى، `fleet.js:310-326`). | لا ربط مع منصة «فاتورة» (المرحلة الثانية: توقيع/ختم/إرسال). الرقم الضريبي للمنصة تجريبي في القاعدة التجريبية (`index.js:80`). | الرقم الضريبي الفعلي في `companies.vat_number`؛ المرحلة الثانية تطوير جديد. |
| **SMS** | لا يوجد. | — | الدخول وكود السائق لا يُرسلان بالرسائل القصيرة. |
| **الخرائط (الواجهة)** | Leaflet مع بلاطات CARTO `basemaps.cartocdn.com` (بلا مفتاح). | — | مراجعة شروط استخدام CARTO للإنتاج. |

متغيرات البيئة المستخدمة في الخادم: `PORT`، `FUELAPP_DB`، `FUELAPP_UPLOADS`، `FUELAPP_BACKUPS` (`off` للتعطيل)، `FUELAPP_SEED_DEMO` (`0` = قاعدة إنتاج فارغة)، `FUELAPP_ADMIN_EMAIL`، `FUELAPP_ADMIN_PASSWORD` (≥10 أحرف)، `FUELAPP_SECRET_KEY` (مفتاح AES للأسرار؛ وإلا يُنشأ ملف `.fuelapp-secret.key` بجانب القاعدة، `security.js:10-19`)، `FUELAPP_PUBLIC_URL`/`RENDER_EXTERNAL_URL`، `FUELAPP_TRACKING_SIM`، `FUELAPP_OPEN_DEMO`، `FUELAPP_ENV`، `ANTHROPIC_API_KEY`، `AI_MODEL`، `AI_PRICE_IN_PER_MTOK`، `AI_PRICE_OUT_PER_MTOK`.

---

## 4) المال: الجداول، حساب الأرصدة، منع التكرار، التزامن

### 4.1 الجداول المالية وطريقة حساب الرصيد

| الجدول | المحتوى | دفتر أم رصيد مخزّن؟ |
|---|---|---|
| `wallet_ledger` (`schema.sql:800`) | حركات المحفظة الرئيسية (`branch_id NULL`) والفروع؛ `amount_halalas` موجب/سالب؛ الأنواع `topup, allocate, return, capture, withdraw` (+ `hold, release` معرّفان **وغير مستخدمين**) | **دفتر**: الرصيد = `SUM(amount_halalas)` (`payments.js:24`). لا عمود رصيد مخزّن. |
| — (محسوب) | المحجوز للطلبات المفتوحة المدفوعة من المحفظة/الآجل | **محسوب لحظيًا** من `orders.price_snapshot_json` ناقص المفوتر (`payments.js:11-23`)؛ المتاح = الدفتر − المحجوز (`:33`). عمود `orders.payment_hold_halalas` مضاف في الترحيل (`db.js:89`) ولا يُستخدم. |
| `wallet_topups` | طلبات شحن (pending/approved/rejected) + إيصال | الاعتماد يكتب قيد `topup` في الدفتر (`payments.js:110-120`). |
| `platform_bank_accounts` | حسابات هجوم البنكية | إعدادات. |
| `credit_accounts`, `credit_branch_caps` | حد الآجل وسقوف الفروع | المستخدم من الآجل **محسوب** = Σ(`invoices.total − paid`) للطلبات الآجلة (`payments.js:156-157`). |
| `invoices` (`schema.sql:607`) | فاتورة العميل لكل رحلة؛ `paid_halalas` و`status` | **رصيد مخزّن** (`paid_halalas`) يُحدَّث بـUPDATE (`finance.js:40`، `payments.js:273`). |
| `carrier_settlements` (`schema.sql:625`) | مستحق الناقل لكل رحلة | حالة مخزّنة `due/paid` (`finance.js:46-53`). |
| `trip_packages`, `package_allocations`, `package_ledger` | باقات رحلات مدفوعة مسبقًا | **دفتر** حجز/استهلاك/تحرير بعدد الرحلات (`contracts.js:241,253`). |
| `contract_rates`, `route_prices` | الأسعار | مرجعية؛ لقطة السعر تُحفظ في `orders.price_snapshot_json`. |
| `promo_codes`, `promo_redemptions`, `referrals`, `referral_uses` | الخصومات والمكافآت | `referral_uses.invoice_id UNIQUE`؛ المكافأة قيد في `wallet_ledger` (`growth.js:206`). |
| `purchase_orders`, `po_allocations` | أوامر شراء العميل باللتر (+ سعر/لتر اختياري) | الكميات المسلّمة/المحجوزة محسوبة من الطلبات. |
| `asset_balance_moves` + `assets.balance_ml` + `balance_pools.pool_ml` | أرصدة لترات المعدات | **هجين**: رصيد مخزّن في `assets.balance_ml` و`balance_pools.pool_ml` (CHECK ≥ 0) يُحدَّث بـUPDATE، مع سجل حركات before/after (`balances.js:56-69,198-204`). |
| `fuel_movements` (+ `fuel_batches`) | حركات الوقود والتكلفة بالهللة | **دفتر**: رصيد الخزان والدفعة = SUM (`inventory.js:60-80`). |

### 4.2 الحماية من التكرار (Idempotency)

| العملية | الحماية | المرجع |
|---|---|---|
| خصم المحفظة عند الفاتورة (`capture`) | غير مباشرة: فاتورة واحدة لكل رحلة (`invoices.trip_id UNIQUE` + فحص مسبق) ⇒ قيد `capture` واحد | `schema.sql:613`، `finance.js:11`، `payments.js:268-274` |
| مستحق الناقل | `carrier_settlements.trip_id UNIQUE` | `schema.sql:629` |
| اعتماد الشحن | شرط `status = 'pending'` داخل المعاملة ⇒ الاعتماد الثاني يفشل 404 | `payments.js:112-113` |
| طلب الشحن | رفض تكرار نفس `bank_ref` لنفس الشركة (غير مرفوض) — فحص تطبيقي بلا قيد UNIQUE | `payments.js:90-91` |
| **توزيع/استرجاع بين الفروع (`allocate`)** | **لا يوجد مفتاح منع تكرار**؛ الضغط المزدوج يُنشئ حركتين (يمنع فقط تجاوز المتاح) | `payments.js:122-137` |
| **السحب (`withdraw`)** | **لا يوجد**؛ مفتاح الإشعار يحتوي `now()` فلا يمنع التكرار | `payments.js:139-152` |
| سداد الفاتورة يدويًا من الأدمن | يمنع تجاوز الإجمالي فقط؛ لا مفتاح تكرار (دفعتان جزئيتان متتاليتان ممكنتان) | `finance.js:32-44` |
| مكافأة الإحالة | تغيير الحالة إلى `rewarded` داخل `tx`، لكن الصفوف تُقرأ **قبل** المعاملة ولا يُعاد فحص الحالة داخلها (آمن فقط مع عملية واحدة) | `growth.js:201-212` |
| إنشاء الطلب | `idempotency_key` اختياري UNIQUE | `trips.js:206-209`، `schema.sql:274` |
| التزويد | `client_op_id NOT NULL UNIQUE` مع فحص مزدوج داخل المعاملة | `fueling.js:226-231`، `schema.sql:441` |
| أحداث/صور الرحلة | `client_op_id UNIQUE` | `trips.js:536-539,567-571`، `schema.sql:340,353` |
| الباقات | `UNIQUE (package_id, trip_id, kind)` | `schema.sql:561` |
| الإشعارات والرسائل | `source_key UNIQUE` + `ON CONFLICT DO NOTHING` | `db.js:142-150`، `schema.sql:485,1203` |

### 4.3 التزامن والمعاملات

- `tx(fn)` في `db.js:115-130`: `BEGIN IMMEDIATE` (قفل كتابة فوري على كامل القاعدة)، والمعاملات المتداخلة تُسطَّح (`txDepth > 0` ⇒ تنفيذ مباشر).
- `node:sqlite` متزامن وعملية Node واحدة ⇒ كل معاملة تُنفَّذ تسلسليًا بالكامل؛ نمط «اقرأ المتاح ثم اكتب» (`allocate`, `withdraw`, `onOrderCreated`, `applyChange`) آمن حاليًا **بسبب** هذا القفل الشامل لا بسبب أقفال صفوف.
- `onTripDelivered` (الفوترة + الخصم) يُستدعى داخل معاملة التسليم (`trips.js:540,560`).
- عمليات خارج `tx`: `requestTopup` (`payments.js:82-98`)، `reviewAuthorization`، `onFueling` يعتمد على معاملة المستدعي.
- حمايات داخل العملية فقط: `busy` في معالج الرسائل (`messaging.js:155-160`).
- **أثر النقل إلى PostgreSQL/.NET متعدد النسخ:** يلزم `SELECT … FOR UPDATE` على صف المحفظة/الفرع (أو قفل استشاري لكل `company_id`) أو عزل `SERIALIZABLE` مع إعادة المحاولة، ومفتاح `Idempotency-Key` لعمليات المحفظة (allocate/withdraw/pay)، وقفل موزّع/`queue_claims` للمهام الدورية.

---

## 5) تخزين الملفات وروابط QR

### 5.1 مكان الملفات

- الجذر: `UPLOAD_DIR = process.env.FUELAPP_UPLOADS || <ROOT>/uploads` (`db.js:9`)؛ يُنشأ عند الإقلاع (`db.js:15`). الرفع عبر `multer` في الذاكرة بحد 15MB (`_http.js:7`).
- القاعدة نفسها `FUELAPP_DB` (افتراضيًا `data/fuelapp.db`)، والنسخ الاحتياطية `FUELAPP_BACKUPS` (افتراضيًا `data/backups`).

| النوع | المسار داخل `UPLOAD_DIR` | السجل في القاعدة | من يكتبه | طريقة القراءة |
|---|---|---|---|---|
| `aramco_doc` (PDF فقط) | `{company_id}/{fil_id}.pdf` | `files` (+ `sha256`، فحص توقيع الملف) | `storeFile` (`documents.js:35-47,82`) | `GET /api/files/:id` بصلاحية + `file_access_log` |
| `trip_photo` (صور السائق) | `{company_id}/{fil_id}.jpg|png|webp` | `files` | `routes/carrier.js:96` | `/api/files/:id` |
| `company_logo` | `{company_id}/{fil_id}.*` | `files` + `companies.logo_file_id` | `routes/carrier.js:76` | `GET /api/public/logos/:companyId` (عام) |
| `ops` (مرفقات الإيقاف/التسليم) | `{company_id}/{fil_id}.*` | `files` + `ops_files` | `routes/ops.js:15` | `/api/files/:id` |
| `cx` (مرفقات/عقود CX) | `{company_id}/{fil_id}.*` | `files` + `cx_files` | `routes/cx.js:30`، `cx.js:1183` | `/api/files/:id`، `/api/public/cs/:token/file` |
| إيصالات الشحن | `topups/{random}.{ext}` | `wallet_topups.receipt_path/name/type` (**ليس** في `files`) | `routes/accounts.js:11-18` | `GET /api/topups/:id/receipt` |
| مرفقات المحادثة/التذاكر | `chat/{random}.{ext}` | `chat_messages.attachment_path` (**ليس** في `files`) | `routes/assist.js:11-17` | `GET /api/assist/attachments/:id` |

الأنواع المسموحة في `storeFile`: PDF/JPEG/PNG/WEBP مع فحص البايتات الأولى (`documents.js:27-37`)؛ الإيصالات والمحادثة تقبل أيضًا HEIC بفحص `mimetype` فقط. ملفات Excel المرفوعة للاستيراد لا تُخزَّن على القرص.

### 5.2 روابط QR المطبوعة (يجب أن تبقى تعمل بعد النقل)

الرمز المطبوع يحمل **رابطًا كاملًا بالدومين** وقت الطباعة، فيجب الإبقاء على الدومين نفسه وعلى مسارات الواجهة التالية:

| ما يُطبع | صيغة الرابط داخل QR | الجدول/العمود | مسار الواجهة (SPA) | واجهة API التي تحلّه |
|---|---|---|---|---|
| معدة أو خزان (ملصقات المعدات) | `{origin}/q/{token}` — `origin` من `x-forwarded-proto` + `x-forwarded-host` أو `Host` (`assettools.js:93`، `qr.js:105`) | `qr_codes.token` (12 حرفًا base64url، UNIQUE)؛ `kind ∈ {asset, tank}` | `/q/:token` (`web/src/main.jsx:191`) | `GET /api/qr/resolve/:token` (`assettools.js:83`) ⇒ `qr.js:75-91`؛ للتزويد `/fuel?qr={token}` و`fuelings/authorize` بـ`qr_token` |
| أصل/صنف/رقم تسلسلي في CX | `{origin}/x/{token}` — `origin = req.protocol://req.get('host')` (`routes/cx.js:20`) | `cx_assets.qr_token`، `cx_items.qr_token`، `cx_serials.qr_token` (UNIQUE) | `/x/:token` (`main.jsx:183-191`) | `GET /api/cx/scan/:token` (`routes/cx.js:42`) ⇒ `cx.js:551-561`؛ ملصقات `GET /api/cx/labels.pdf`، `GET /api/cx/assets/:id/qr.svg` |
| فاتورة ضريبية | نص TLV Base64 (ليس رابطًا) | — | — | `GET /api/invoices/:id/print` |

سلوك الحل: الرمز من شركة أخرى ⇒ 404، والرمز المعطّل ⇒ 410 (`qr.js:77-78`)؛ التحقق يتطلب جلسة دخول (الماسح يجب أن يكون مستخدمًا في نفس الشركة).

روابط عامة أخرى تُرسل في الرسائل ويجب الحفاظ عليها: `/r/:token` (تأكيد المستلم ⇒ `/api/public/receipt/:token`)، `/a/:token` (اعتماد بضغطة ⇒ `/api/public/action/:token`، صالح 72 ساعة)، `/cs/:token` (توقيع عقد)، `/consent/:token` (إقرار الجوال)، `/invite/:token` (دعوة موظف)، `/i/:code` (رابط الإحالة)، `/register`.

---

## 6) المهام الدورية (`runJob` في `server/index.js`)

كل مهمة تسجّل نبضها في `job_runs` (`opsboard.js:10-20`) عبر `setInterval` داخل العملية (لا قفل بين النسخ).

| الاسم | الوصف | الفاصل | التأخير الأول | الدالة | الشرط | السطر |
|---|---|---|---|---|---|---|
| `tracking_stale` | فحص انقطاع التتبع وتنبيهاته | 60 ث | — | `tracking.checkStale()` | دائمًا | `index.js:55` |
| `tracking_sim` | محاكاة أجهزة التتبع | 15 ث | — | `tracksim.tick()` | القاعدة التجريبية أو `FUELAPP_TRACKING_SIM=1`، ويتخطى عند `tracking.sim_paused` | `index.js:56` |
| `ops_tick` | تفعيل الإيقافات المجدولة وتنبيهات قرب العودة | 60 ث | — | `opstatus.tick()` | دائمًا | `index.js:61` |
| `cx_tick` | تأخر الموافقات وانتهاء العقود | 5 د | — | `cx.tick()` | دائمًا | `index.js:66` |
| `backup` | نسخة `VACUUM INTO` يومية، الاحتفاظ بآخر 14 | 6 س | 60 ث | `backup()` | ما لم يكن `FUELAPP_BACKUPS=off` | `index.js:96` |
| `recurring` | تذكير الطلبات المتكررة المستحقة | 1 س | 30 ث | `operations.notifyDueRecurring()` | دائمًا | `index.js:99` |
| `messages` | إرسال واتساب/الإيميل من الطابور (3 محاولات بتراجع أسّي) | 15 ث | — | `messaging.tick()` | يتخطى عند `messages.paused` | `index.js:102` |
| `activation` | تذكيرات تفعيل العملاء | 1 س | 60 ث | `growth.remindTick()` | دائمًا | `index.js:103` |
| `referral_rewards` | صرف مكافآت «ادعُ شركة» | 1 س | 90 ث | `growth.rewardTick()` | دائمًا | `index.js:104` |

إضافةً لذلك عند الإقلاع فقط: حذف `login_challenges` المنتهية (`index.js:105`)، وتوليد أكواد تفعيل للسائقين الناقصين، وبذر بيانات العرض المشروطة (`index.js:33-81`). في .NET تُقابَل بـ`BackgroundService`/Hangfire/Quartz مع قفل موزّع.
