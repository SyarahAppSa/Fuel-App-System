# تقرير نقل ومطابقة البيانات — منصة هجوم

- الوقت: 2026-12-03 21:54 UTC
- المصدر: SQLite (`vol-src.db`) ← الوجهة: PostgreSQL
- مدة النقل: 7.4 ث
- المدة الكلية: 9.7 ث
- **النتيجة: مطابقة كاملة ✅**

## فحوص الأعمال

| الفحص | النتيجة | التفاصيل |
|---|---|---|
| أرصدة المحافظ لكل شركة وفرع (مجموع الحركات وعددها) | ✅ مطابق | 3 محفظة · الإجمالي 500,000,000.00 ر.س |
| إجماليات الفواتير لكل عميل | ✅ مطابق | co_cli1/8/1150389/343506 · co_cli2/1/39799/19900 |
| الطلبات حسب الحالة | ✅ مطابق | accepted/1 · cancelled/1 · completed/5 · in_progress/3 · pending_carrier/3 · rejected/1 |
| الرحلات حسب الحالة والكميات | ✅ مطابق | assigned/2/0/0 · awaiting_acceptance/3/0/0 · cancelled/1/0/0 · closed/6/70000000/70000000 · delivered/1/18000000/17940000 · rejected/1/0/0 |
| رموز QR النشطة (المعدات والخزانات) | ✅ مطابق | asset/9 |
| أصول العُهد برمز QR | ✅ مطابق | 1005/1005 |
| عينة 20 رمز QR (/q/<token>) تفتح نفس المعدة/الخزان | ✅ مطابق | 9/9 |
| المرفقات (files): الملف موجود وبصمة SHA-256 مطابقة | ✅ مطابق | سليم 39 · مفقود 0 · بصمة مختلفة 0 من 39 |
| إيصالات شحن المحفظة | ✅ مطابق | 0/0 موجودة |

## الجداول (138) — العدد وبصمة SHA-256 لكل الصفوف

- جداول مطابقة: 138 · مختلفة: 0 · إجمالي الصفوف: 183,332

| الجدول | SQLite | PostgreSQL | المحتوى |
|---|---:|---:|---|
| fuel_movements | 40,002 | 40,002 | ✅ |
| fuelings | 40,000 | 40,000 | ✅ |
| trip_events | 30,145 | 30,145 | ✅ |
| activity_log | 30,003 | 30,003 | ✅ |
| notifications | 20,023 | 20,023 | ✅ |
| wallet_ledger | 20,000 | 20,000 | ✅ |
| cx_asset_moves | 1,007 | 1,007 | ✅ |
| cx_assets | 1,005 | 1,005 | ✅ |
| tracking_points | 236 | 236 | ✅ |
| audit_log | 157 | 157 | ✅ |
| nfc_tag_events | 68 | 68 | ✅ |
| assignment_history | 48 | 48 | ✅ |
| authorization_attempts | 40 | 40 | ✅ |
| files | 39 | 39 | ✅ |
| trip_photos | 35 | 35 | ✅ |
| memberships | 29 | 29 | ✅ |
| users | 28 | 28 | ✅ |
| login_attempts | 25 | 25 | ✅ |
| login_sessions | 25 | 25 | ✅ |
| sessions | 25 | 25 | ✅ |
| order_offers | 19 | 19 | ✅ |
| trip_stops | 16 | 16 | ✅ |
| trips | 16 | 16 | ✅ |
| counters | 15 | 15 | ✅ |
| ops_reasons | 15 | 15 | ✅ |
| tracking_alert_rules | 15 | 15 | ✅ |
| orders | 14 | 14 | ✅ |
| nfc_tags | 13 | 13 | ✅ |
| carrier_coverage | 12 | 12 | ✅ |
| geofences | 11 | 11 | ✅ |
| assets | 10 | 10 | ✅ |
| company_documents | 10 | 10 | ✅ |
| asset_assignments | 9 | 9 | ✅ |
| asset_balance_moves | 9 | 9 | ✅ |
| carrier_settlements | 9 | 9 | ✅ |
| companies | 9 | 9 | ✅ |
| invoices | 9 | 9 | ✅ |
| job_runs | 9 | 9 | ✅ |
| qr_codes | 9 | 9 | ✅ |
| vehicles | 9 | 9 | ✅ |
| drivers | 8 | 8 | ✅ |
| fuel_batches | 8 | 8 | ✅ |
| loading_points | 8 | 8 | ✅ |
| trip_ratings | 8 | 8 | ✅ |
| cx_stock | 7 | 7 | ✅ |
| cx_flows | 6 | 6 | ✅ |
| route_prices | 6 | 6 | ✅ |
| cx_items | 5 | 5 | ✅ |
| exceptions | 5 | 5 | ✅ |
| maintenance_plans | 5 | 5 | ✅ |
| supply_offers | 5 | 5 | ✅ |
| tracking_devices | 5 | 5 | ✅ |
| cost_centers | 4 | 4 | ✅ |
| cx_people | 4 | 4 | ✅ |
| tracking_providers | 4 | 4 | ✅ |
| aramco_documents | 3 | 3 | ✅ |
| client_loading_points | 3 | 3 | ✅ |
| cx_serials | 3 | 3 | ✅ |
| dist_trips | 3 | 3 | ✅ |
| geofence_visits | 3 | 3 | ✅ |
| preferred_carriers | 3 | 3 | ✅ |
| projects | 3 | 3 | ✅ |
| sites | 3 | 3 | ✅ |
| tanks | 3 | 3 | ✅ |
| balance_pools | 2 | 2 | ✅ |
| branches | 2 | 2 | ✅ |
| capacity_allocations | 2 | 2 | ✅ |
| capacity_reservations | 2 | 2 | ✅ |
| contract_rates | 2 | 2 | ✅ |
| contracts | 2 | 2 | ✅ |
| credit_branch_caps | 2 | 2 | ✅ |
| cx_warehouses | 2 | 2 | ✅ |
| ops_grants | 2 | 2 | ✅ |
| package_allocations | 2 | 2 | ✅ |
| po_allocations | 2 | 2 | ✅ |
| recurring_orders | 2 | 2 | ✅ |
| tracking_alerts | 2 | 2 | ✅ |
| tracking_links | 2 | 2 | ✅ |
| wallet_topups | 2 | 2 | ✅ |
| aramco_authorizations | 1 | 1 | ✅ |
| credit_accounts | 1 | 1 | ✅ |
| cx_contract_versions | 1 | 1 | ✅ |
| cx_contracts | 1 | 1 | ✅ |
| follow_ups | 1 | 1 | ✅ |
| purchase_orders | 1 | 1 | ✅ |
| stock_counts | 1 | 1 | ✅ |
| trip_packages | 1 | 1 | ✅ |
| work_orders | 1 | 1 | ✅ |
| action_links | 0 | 0 | ✅ |
| activation_reminders | 0 | 0 | ✅ |
| ai_usage | 0 | 0 | ✅ |
| chat_messages | 0 | 0 | ✅ |
| chat_threads | 0 | 0 | ✅ |
| cx_contract_sends | 0 | 0 | ✅ |
| cx_decisions | 0 | 0 | ✅ |
| cx_delegations | 0 | 0 | ✅ |
| cx_events | 0 | 0 | ✅ |
| cx_files | 0 | 0 | ✅ |
| cx_grants | 0 | 0 | ✅ |
| cx_moves | 0 | 0 | ✅ |
| cx_request_lines | 0 | 0 | ✅ |
| cx_requests | 0 | 0 | ✅ |
| cx_settings | 0 | 0 | ✅ |
| favorite_carriers | 0 | 0 | ✅ |
| file_access_log | 0 | 0 | ✅ |
| help_articles | 0 | 0 | ✅ |
| import_jobs | 0 | 0 | ✅ |
| integrations | 0 | 0 | ✅ |
| invitations | 0 | 0 | ✅ |
| login_challenges | 0 | 0 | ✅ |
| maintenance_events | 0 | 0 | ✅ |
| messages | 0 | 0 | ✅ |
| notify_prefs | 0 | 0 | ✅ |
| offer_counters | 0 | 0 | ✅ |
| ops_files | 0 | 0 | ✅ |
| ops_handovers | 0 | 0 | ✅ |
| ops_holds | 0 | 0 | ✅ |
| ops_requests | 0 | 0 | ✅ |
| ops_settings | 0 | 0 | ✅ |
| package_ledger | 0 | 0 | ✅ |
| phone_consents | 0 | 0 | ✅ |
| platform_bank_accounts | 0 | 0 | ✅ |
| platform_flags | 0 | 0 | ✅ |
| promo_codes | 0 | 0 | ✅ |
| promo_redemptions | 0 | 0 | ✅ |
| queue_claims | 0 | 0 | ✅ |
| quote_requests | 0 | 0 | ✅ |
| referral_uses | 0 | 0 | ✅ |
| referral_visits | 0 | 0 | ✅ |
| referrals | 0 | 0 | ✅ |
| server_errors | 0 | 0 | ✅ |
| support_access | 0 | 0 | ✅ |
| support_events | 0 | 0 | ✅ |
| support_sessions | 0 | 0 | ✅ |
| support_tickets | 0 | 0 | ✅ |
| ticket_ai | 0 | 0 | ✅ |
| tracking_requests | 0 | 0 | ✅ |
| user_2fa | 0 | 0 | ✅ |
