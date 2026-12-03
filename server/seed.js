// بيانات تجريبية: شركتان عميلتان، ناقلان، سائقون، مواقع، معدات، خزانان، ورحلات منفذة عبر خدمات النظام نفسها
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, q, uid, ML, ROOT, UPLOAD_DIR } from './db.js';
import { hashPassword, createSession, loadContext } from './auth.js';
import * as trips from './services/trips.js';
import * as inv from './services/inventory.js';
import * as fuel from './services/fueling.js';
import * as docs from './services/documents.js';
import { sampleAramcoPdf, makePng, PHOTO_COLORS } from './samples.js';
import * as K from './services/contracts.js';
import * as Dist from './services/distribution.js';

export const DEMO_PASSWORD = 'FuelApp@2026';

export async function seedDemo({ history = true } = {}) {
  const pw = hashPassword(DEMO_PASSWORD);
  const company = (id, type, name_ar, name_en, city, status = 'approved', settings = {}) =>
    q.run('INSERT INTO companies(id,type,name_ar,name_en,city,status,cr_number,vat_number,settings_json) VALUES (?,?,?,?,?,?,?,?,?)', id, type, name_ar, name_en, city, status,
      '10' + Math.floor(1e7 + Math.random() * 9e7), '3' + Math.floor(1e13 + Math.random() * 9e13) + '03', JSON.stringify(settings));
  const user = (email, name, phone) => { const id = uid('usr_'); q.run('INSERT INTO users(id,name,email,phone,password_hash) VALUES (?,?,?,?,?)', id, name, email, phone || null, pw); return id; };
  const member = (userId, companyId, role, extra = {}) => { const id = uid('mem_'); q.run('INSERT INTO memberships(id,user_id,company_id,role,scope_project_id,scope_site_id) VALUES (?,?,?,?,?,?)', id, userId, companyId, role, extra.project || null, extra.site || null); return id; };

  // ---- المنصة ----
  company('co_fuelapp', 'platform', 'فيول آب', 'Fuel App', 'الرياض', 'approved', { commission_pct: 3 });
  member(user('admin@fuelapp.demo', 'إدارة فيول آب'), 'co_fuelapp', 'platform_admin');

  // ---- نقاط التحميل (أسماء تجريبية) ----
  const LP = [['lp_ryd', 'RBP', 'محطة توزيع الرياض', 'الرياض', 24.58, 46.84], ['lp_dmm', 'DBP', 'محطة توزيع الدمام', 'الدمام', 26.39, 50.10],
    ['lp_jed', 'JBP', 'محطة توزيع جدة', 'جدة', 21.42, 39.21], ['lp_qsm', 'QBP', 'محطة توزيع القصيم', 'بريدة', 26.33, 43.97]];
  for (const l of LP) q.run('INSERT INTO loading_points(id,code,name,city,lat,lng) VALUES (?,?,?,?,?,?)', ...l);

  // ---- الناقل الأول ----
  company('co_car1', 'carrier', 'ناقلات الوسطى (تجريبي)', 'Central Tankers (Demo)', 'الرياض');
  const car1Admin = user('carrier1@fuelapp.demo', 'سلطان العتيبي', '0551000001'); member(car1Admin, 'co_car1', 'carrier_admin');
  const car1Disp = user('dispatch1@fuelapp.demo', 'نواف الشمري', '0551000002'); member(car1Disp, 'co_car1', 'dispatcher');
  const d1u = user('driver1@fuelapp.demo', 'محمد القحطاني', '0552000001'); member(d1u, 'co_car1', 'driver');
  const d2u = user('driver2@fuelapp.demo', 'عبدالله الدوسري', '0552000002'); member(d2u, 'co_car1', 'driver');
  q.run("INSERT INTO drivers(id,company_id,user_id,name,phone,license_no,license_expiry) VALUES ('drv_1','co_car1',?,?,?,?,?)", d1u, 'محمد القحطاني', '0552000001', 'L-883201', '2028-03-01');
  q.run("INSERT INTO drivers(id,company_id,user_id,name,phone,license_no,license_expiry) VALUES ('drv_2','co_car1',?,?,?,?,?)", d2u, 'عبدالله الدوسري', '0552000002', 'L-552910', '2027-08-15');
  q.run("INSERT INTO vehicles(id,company_id,plate,capacity_ml,products,docs_valid_until) VALUES ('veh_1','co_car1','أ ب ج 4512',?, 'diesel', '2027-12-31')", ML(36000));
  q.run("INSERT INTO vehicles(id,company_id,plate,capacity_ml,products,docs_valid_until) VALUES ('veh_2','co_car1','د ر س 7781',?, 'diesel,gasoline91', '2027-06-30')", ML(32000));
  q.run("INSERT INTO vehicles(id,company_id,plate,capacity_ml,products,docs_valid_until) VALUES ('veh_3','co_car1','ص ط ع 2290',?, 'diesel', '2027-09-30')", ML(20000));
  const price = (id, carrier, lp, city, product, type, sar, wait = 75, cancel = 350) => {
    q.run('INSERT INTO route_prices(id,carrier_id,loading_point_id,delivery_city,product,pricing_type,price_halalas,waiting_fee_halalas_per_hour,cancel_fee_halalas) VALUES (?,?,?,?,?,?,?,?,?)', id, carrier, lp, city, product, type, Math.round(sar * 100), wait * 100, cancel * 100);
    q.run("INSERT OR IGNORE INTO carrier_coverage(id,carrier_id,kind,ref) VALUES (?,?,'loading',?)", uid('cov_'), carrier, lp);
    q.run("INSERT OR IGNORE INTO carrier_coverage(id,carrier_id,kind,ref) VALUES (?,?,'delivery',?)", uid('cov_'), carrier, city);
  };
  price('rp_c1_ryd', 'co_car1', 'lp_ryd', 'الرياض', 'diesel', 'fixed', 1450);
  price('rp_c1_ryd_g', 'co_car1', 'lp_ryd', 'الرياض', 'gasoline91', 'fixed', 1550);
  price('rp_c1_qsm', 'co_car1', 'lp_qsm', 'بريدة', 'diesel', 'fixed', 1200);

  // ---- الناقل الثاني ----
  company('co_car2', 'carrier', 'أسطول الشرقية للنقل (تجريبي)', 'Eastern Fleet (Demo)', 'الدمام');
  member(user('carrier2@fuelapp.demo', 'فهد الحربي', '0553000001'), 'co_car2', 'carrier_admin');
  const d3u = user('driver3@fuelapp.demo', 'خالد الزهراني', '0554000001'); member(d3u, 'co_car2', 'driver');
  q.run("INSERT INTO drivers(id,company_id,user_id,name,phone,license_no,license_expiry) VALUES ('drv_3','co_car2',?,?,?,?,?)", d3u, 'خالد الزهراني', '0554000001', 'L-120934', '2027-11-20');
  q.run("INSERT INTO vehicles(id,company_id,plate,capacity_ml,products,docs_valid_until) VALUES ('veh_4','co_car2','ك ل م 9031',?, 'diesel', '2027-10-31')", ML(36000));
  q.run("INSERT INTO vehicles(id,company_id,plate,capacity_ml,products,docs_valid_until) VALUES ('veh_5','co_car2','ن هـ و 1187',?, 'diesel', '2026-01-31')", ML(30000)); // وثائق منتهية
  price('rp_c2_dmm', 'co_car2', 'lp_dmm', 'الدمام', 'diesel', 'per_1000l', 42);
  price('rp_c2_ryd', 'co_car2', 'lp_ryd', 'الرياض', 'diesel', 'per_1000l', 46);

  // ---- ناقل يغطي مسار الرياض دون سعر منشور (يُطلب منه عرض سعر) ----
  company('co_car4', 'carrier', 'ناقلات النخبة (تجريبي)', 'Elite Tankers (Demo)', 'الرياض');
  member(user('carrier4@fuelapp.demo', 'بدر المطيري', '0556000001'), 'co_car4', 'carrier_admin');
  q.run("INSERT INTO vehicles(id,company_id,plate,capacity_ml,products,docs_valid_until) VALUES ('veh_7','co_car4','ق ر ب 3340',?, 'diesel', '2028-02-28'), ('veh_8','co_car4','ق ر ب 3341',?, 'diesel', '2028-02-28')", ML(36000), ML(24000));
  q.run("INSERT INTO drivers(id,company_id,name,phone,license_no,license_expiry) VALUES ('drv_7','co_car4','فيصل العنزي','0556000007','L-441902','2028-06-01')");
  for (const [k, r] of [['loading', 'lp_ryd'], ['delivery', 'الرياض']]) q.run('INSERT INTO carrier_coverage(id,carrier_id,kind,ref) VALUES (?,?,?,?)', uid('cov_'), 'co_car4', k, r);
  q.run("INSERT INTO company_documents(id,company_id,doc_type,number,expires_at,status) VALUES (?, 'co_car4', 'transport_license', '5503321', '2027-09-30', 'approved')", uid('cd_'));

  // ---- ناقل ثالث بسعر منشور على مسار الرياض (للمقارنة بين ثلاثة) ----
  company('co_car5', 'carrier', 'ناقلات اليمامة (تجريبي)', 'Yamamah Tankers (Demo)', 'الرياض');
  member(user('carrier5@fuelapp.demo', 'تركي الشهري', '0557000001'), 'co_car5', 'carrier_admin');
  const d5u = user('driver5@fuelapp.demo', 'ناصر البقمي', '0557000005'); member(d5u, 'co_car5', 'driver');
  q.run("INSERT INTO drivers(id,company_id,user_id,name,phone,license_no,license_expiry) VALUES ('drv_9','co_car5',?,?,?,?,?)", d5u, 'ناصر البقمي', '0557000005', 'L-771230', '2028-04-01');
  q.run("INSERT INTO vehicles(id,company_id,plate,capacity_ml,products,docs_valid_until) VALUES ('veh_9','co_car5','ي م م 5120',?, 'diesel', '2028-03-31')", ML(32000));
  price('rp_c5_ryd', 'co_car5', 'lp_ryd', 'الرياض', 'diesel', 'fixed', 1520, 90, 400);
  q.run("INSERT INTO company_documents(id,company_id,doc_type,number,expires_at,status) VALUES (?, 'co_car5', 'transport_license', '5509981', '2028-01-31', 'approved')", uid('cd_'));

  // ---- ناقل بانتظار الاعتماد ----
  company('co_car3', 'carrier', 'مؤسسة الجنوب للنقليات (تجريبي)', 'South Haulage (Demo)', 'أبها', 'pending');
  member(user('carrier3@fuelapp.demo', 'سعيد القرني'), 'co_car3', 'carrier_admin');
  for (const [co, t, st, exp] of [['co_car1', 'cr', 'approved', '2027-05-01'], ['co_car1', 'transport_license', 'approved', '2027-02-01'], ['co_car1', 'insurance', 'approved', '2026-12-10'],
    ['co_car2', 'cr', 'approved', '2027-09-01'], ['co_car2', 'transport_license', 'approved', '2027-03-15'], ['co_car3', 'cr', 'pending', '2027-08-01'], ['co_car3', 'transport_license', 'pending', '2027-01-20']])
    q.run('INSERT INTO company_documents(id,company_id,doc_type,number,expires_at,status) VALUES (?,?,?,?,?,?)', uid('cd_'), co, t, String(Math.floor(1e6 + Math.random() * 9e6)), exp, st);

  // ---- العميل الأول: شركة مقاولات ----
  company('co_cli1', 'client', 'شركة الراسخ للمقاولات (تجريبي)', 'Al-Rasikh Contracting (Demo)', 'الرياض', 'approved', { allow_qr: true, allow_manual: true, rapid_repeat_minutes: 15 });
  q.run("INSERT INTO branches(id,company_id,name,city) VALUES ('br_1','co_cli1','فرع الرياض','الرياض')");
  q.run("INSERT INTO cost_centers(id,company_id,code,name) VALUES ('cc_1','co_cli1','CC-410','معدات الطرق'), ('cc_2','co_cli1','CC-420','المباني'), ('cc_3','co_cli1','CC-900','الخدمات المساندة')");
  q.run("INSERT INTO projects(id,company_id,branch_id,code,name,cost_center_id,budget_ml,budget_halalas) VALUES ('prj_1','co_cli1','br_1','PRJ-101','مشروع طريق الخرج السريع','cc_1',?,?)", ML(120000), 32000000);
  q.run("INSERT INTO projects(id,company_id,branch_id,code,name,cost_center_id,budget_ml,budget_halalas) VALUES ('prj_2','co_cli1','br_1','PRJ-102','مجمع الملقا السكني','cc_2',?,?)", ML(40000), 11000000);
  q.run(`INSERT INTO sites(id,company_id,project_id,name,city,lat,lng,receiver_name,receiver_phone,access_notes) VALUES
    ('sit_1','co_cli1','prj_1','موقع الخرج - كيلو 42','الرياض',24.30,47.18,'ماجد السبيعي','0561000001','البوابة الشمالية، يلزم سترة سلامة'),
    ('sit_2','co_cli1','prj_2','موقع الملقا','الرياض',24.80,46.61,'تركي المطيري','0561000002','الدخول من شارع أنس بن مالك')`);
  q.run(`INSERT INTO tanks(id,company_id,site_id,code,name,product,capacity_ml,reorder_ml) VALUES
    ('tnk_1','co_cli1','sit_1','TNK-01','خزان الخرج الرئيسي','diesel',?,?), ('tnk_2','co_cli1','sit_2','TNK-02','خزان الملقا','diesel',?,?)`, ML(50000), ML(8000), ML(30000), ML(5000));
  const cAdmin = user('client1@fuelapp.demo', 'م. عبدالرحمن الراشد', '0560000001'); member(cAdmin, 'co_cli1', 'client_admin');
  member(user('procure1@fuelapp.demo', 'ريم السالم', '0560000002'), 'co_cli1', 'procurement');
  member(user('pm1@fuelapp.demo', 'م. يوسف العنزي', '0560000003'), 'co_cli1', 'project_manager', { project: 'prj_1' });
  const sup = user('fuel1@fuelapp.demo', 'أحمد الغامدي', '0560000004'); member(sup, 'co_cli1', 'fuel_supervisor');
  member(user('finance1@fuelapp.demo', 'نورة الحمدان', '0560000005'), 'co_cli1', 'finance');
  member(user('receiver1@fuelapp.demo', 'ماجد السبيعي', '0561000001'), 'co_cli1', 'site_receiver', { site: 'sit_1' });
  member(cAdmin, 'co_car1', 'dispatcher'); // مثال: مستخدم واحد في أكثر من شركة بصلاحيات مستقلة

  const assets = [
    ['ast_1', 'EX-336-01', 'حفار كاتربيلر 336', 'heavy_equipment', 'CAT336-7781', 'prj_1', 'sit_1', 'cc_1', 'hours', 700, 600, 1200],
    ['ast_2', 'LD-950-02', 'شيول كاتربيلر 950', 'heavy_equipment', 'CAT950-1102', 'prj_1', 'sit_1', 'cc_1', 'hours', 400, 400, 800],
    ['ast_3', 'GR-14M-03', 'جريدر 14M', 'heavy_equipment', 'CAT14M-5521', 'prj_1', 'sit_1', 'cc_1', 'hours', 450, 400, 900],
    ['ast_4', 'GEN-500-04', 'مولد 500 كيلوفولت أمبير', 'generator', 'PRK-500-2231', 'prj_1', 'sit_1', 'cc_1', 'hours', 1000, 800, 1600],
    ['ast_5', 'VH-HLX-05', 'هايلكس دفع رباعي', 'vehicle', 'ر س ع 4410', 'prj_1', 'sit_1', 'cc_3', 'km', 80, 80, 160],
    ['ast_6', 'WT-20K-06', 'وايت ماء 20 ألف', 'vehicle', 'م ن ق 7712', 'prj_1', 'sit_1', 'cc_1', 'km', 300, 300, 600],
    ['ast_7', 'CR-50T-07', 'رافعة 50 طن', 'heavy_equipment', 'LBH-50-0912', 'prj_2', 'sit_2', 'cc_2', 'hours', 400, 350, 700],
    ['ast_8', 'GEN-250-08', 'مولد 250 كيلوفولت أمبير', 'generator', 'CMS-250-3381', 'prj_2', 'sit_2', 'cc_2', 'hours', 500, 450, 900],
    ['ast_9', 'DZ-D8-09', 'بلدوزر D8', 'heavy_equipment', 'CATD8-6620', 'prj_1', 'sit_1', 'cc_1', 'hours', 700, 600, 1200],
  ];
  for (const a of assets) {
    q.run(`INSERT INTO assets(id,company_id,code,name,category,fuel_type,plate_or_serial,project_id,site_id,cost_center_id,meter_type,tank_capacity_ml,per_tx_limit_ml,daily_limit_ml,monthly_limit_ml)
        VALUES (?, 'co_cli1', ?,?,?, 'diesel', ?,?,?,?,?,?,?,?,?)`, a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], ML(a[9]), ML(a[10]), ML(a[11]), ML(a[11] * 25));
    q.run('INSERT INTO asset_assignments(id,asset_id,project_id,site_id,cost_center_id,effective_from,created_by) VALUES (?,?,?,?,?,?,?)', uid('asg_'), a[0], a[5], a[6], a[7], '2026-09-01T00:00:00.000Z', cAdmin);
  }

  // ---- العميل الثاني: مصنع ----
  company('co_cli2', 'client', 'مصنع الصفوة للصناعات (تجريبي)', 'Al-Safwa Industries (Demo)', 'الدمام');
  q.run("INSERT INTO cost_centers(id,company_id,code,name) VALUES ('cc_21','co_cli2','CC-100','التشغيل')");
  q.run("INSERT INTO projects(id,company_id,code,name,cost_center_id) VALUES ('prj_21','co_cli2','OPS','تشغيل المصنع','cc_21')");
  q.run("INSERT INTO sites(id,company_id,project_id,name,city,receiver_name,receiver_phone) VALUES ('sit_21','co_cli2','prj_21','المصنع - المدينة الصناعية الثانية','الدمام','بندر الخالدي','0571000001')");
  q.run(`INSERT INTO assets(id,company_id,code,name,category,fuel_type,plate_or_serial,project_id,site_id,cost_center_id,meter_type,per_tx_limit_ml,daily_limit_ml)
      VALUES ('ast_21','co_cli2','GEN-1000','مولد المصنع الاحتياطي','generator','diesel','SFW-1000','prj_21','sit_21','cc_21','hours',?,?)`, ML(2000), ML(4000));
  member(user('client2@fuelapp.demo', 'م. سارة البقمي', '0570000001'), 'co_cli2', 'client_admin');
  member(user('fuel2@fuelapp.demo', 'حسن الشهري', '0570000002'), 'co_cli2', 'fuel_supervisor');
  q.run("INSERT INTO nfc_tags(id,company_id,uid,display_no,status,asset_id) VALUES ('tag_21','co_cli2','04C2A1F0B9C201','NFC-00001','active','ast_21')");

  // ---- شرائح NFC للعميل الأول ----
  const ctx = (email, membershipRole) => {
    const m = q.get('SELECT m.id, m.user_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = ?' + (membershipRole ? ' AND m.role = ?' : ''), ...[email, membershipRole].filter(Boolean));
    return loadContext(createSession(m.user_id, m.id));
  };
  const admin = ctx('client1@fuelapp.demo', 'client_admin');
  const supervisor = ctx('fuel1@fuelapp.demo');
  fuel.issueTagBatch(admin, { batch_no: 'B-2026-11', uids: ['04A1B2C3D4E501', '04A1B2C3D4E502', '04A1B2C3D4E503', '04A1B2C3D4E504', '04A1B2C3D4E505', '04A1B2C3D4E506', '04A1B2C3D4E507', '04A1B2C3D4E508', '04A1B2C3D4E509', '04A1B2C3D4E510', '04A1B2C3D4E511', '04A1B2C3D4E512'] });
  ['ast_1', 'ast_2', 'ast_3', 'ast_4', 'ast_5', 'ast_6', 'ast_7', 'ast_8'].forEach((a, i) => fuel.bindTag(supervisor, { uid: `04A1B2C3D4E5${String(i + 1).padStart(2, '0')}`, asset_id: a, test_read_ok: true }));
  fuel.bindTag(supervisor, { uid: '04A1B2C3D4E509', asset_id: 'ast_9', test_read_ok: false }); // بانتظار التفعيل

  // حسابات المنصة الإضافية والمورد
  member(user('reviewer@fuelapp.demo', 'مراجع المنصة'), 'co_fuelapp', 'platform_reviewer');
  member(user('ops@fuelapp.demo', 'عمليات فيول آب', '0590000001'), 'co_fuelapp', 'platform_ops');
  member(user('support1@fuelapp.demo', 'سارة القحطاني', '0590000002'), 'co_fuelapp', 'platform_support');
  company('co_sup1', 'supplier', 'شركة إمداد الطاقة (تجريبي)', 'Imdad Energy (Demo)', 'الرياض');
  member(user('supplier1@fuelapp.demo', 'وليد السهلي'), 'co_sup1', 'supplier_admin');
  q.run("INSERT INTO company_documents(id,company_id,doc_type,number,expires_at,status) VALUES (?, 'co_sup1', 'cr', '7001234567', '2027-04-01', 'approved')", uid('cd_'));
  // أساطيل بأعداد وحالات مختلفة
  const dExp = (n) => new Date(Date.now() + n * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
  q.run("INSERT INTO vehicles(id,company_id,plate,capacity_ml,products,status,docs_valid_until) VALUES ('veh_6','co_car1','هـ و ي 5521',?, 'diesel', 'maintenance', '2027-08-31')", ML(32000));
  q.run("INSERT INTO drivers(id,company_id,name,phone,license_no,license_expiry,status) VALUES ('drv_4','co_car1','سامي العتيبي','0552000004','L-771230','2027-05-01','suspended')");
  q.run("INSERT INTO drivers(id,company_id,name,phone,license_no,license_expiry) VALUES ('drv_5','co_car1','ياسر الحربي','0552000005','L-660128',?)", dExp(12));
  q.run("INSERT INTO drivers(id,company_id,name,phone,license_no,license_expiry) VALUES ('drv_6','co_car2','منصور القرني','0554000006','L-330912','2026-10-01')");

  if (history) await seedHistory({ ctx, admin, supervisor });
  return { password: DEMO_PASSWORD };
}

async function seedHistory({ ctx, admin, supervisor }) {
  const procure = ctx('procure1@fuelapp.demo');
  const dispatcher = ctx('dispatch1@fuelapp.demo');
  const driver1 = ctx('driver1@fuelapp.demo');
  const driver2 = ctx('driver2@fuelapp.demo');
  const receiver = ctx('receiver1@fuelapp.demo');
  const finance = ctx('finance1@fuelapp.demo');
  const day = (offset) => new Date(Date.now() + offset * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);

  // رصيد افتتاحي لخزان الملقا
  inv.openingBalance(admin, 'tnk_2', { liters: 12000, cost_per_liter: 1.66, note: 'رصيد افتتاحي عند بدء التشغيل على فيول آب' });

  // مستند أرامكو نموذجي للخرج + اعتماد
  const pdf = sampleAramcoPdf({ docNumber: 'SA-FLA-2026-118734', lpCode: 'RBP', lpName: 'Riyadh Distribution Plant', liters: 60000, issue: day(-16), valid: day(30) });
  const doc = await docs.uploadAramcoDocument(procure, { buffer: pdf, originalname: 'aramco-SA-FLA-2026-118734.pdf', mimetype: 'application/pdf' });
  docs.approveDocument(procure, doc.id, { doc_number: doc.doc_number, loading_point_id: doc.loading_point_id, product: doc.product, quantity_liters: 60000, issue_date: doc.issue_date, expiry_date: doc.expiry_date });

  const photo = async (drv, tripId, kind, stopId, at) => {
    const buf = makePng(320, 220, PHOTO_COLORS[kind]);
    const f = docs.storeFile(drv, { buffer: buf, originalname: kind + '.png', mimetype: 'image/png' }, 'trip_photo');
    trips.addPhoto(drv, tripId, { kind, stop_id: stopId, file_id: f.id, lat: 24.3 + Math.random() * 0.05, lng: 47.1 + Math.random() * 0.05, captured_at: at, client_op_id: uid('op_') });
  };
  const runTrip = async ({ date, stops, driver, vehicle, driverCtx, loaded, deliveries, fuelPrice = 1.66, by = procure, rp = 'rp_c1_ryd' }) => {
    const o = trips.createOrder(by, { route_price_id: rp, aramco_document_id: doc.id, date, window_start: '06:00', window_end: '14:00', stops, fuel_price_per_liter: fuelPrice, idempotency_key: uid('idem_') });
    trips.acceptTrip(dispatcher, o.trip_id);
    trips.assignTrip(dispatcher, o.trip_id, { vehicle_id: vehicle, driver_id: driver });
    const ts = new Date(date + 'T05:10:00+03:00').getTime();
    const T = (min) => new Date(ts + min * 60000).toISOString();
    trips.driverAdvance(driverCtx, o.trip_id, { to: 'to_loading', captured_at: T(0) });
    trips.driverAdvance(driverCtx, o.trip_id, { to: 'at_loading', captured_at: T(45) });
    await photo(driverCtx, o.trip_id, 'before_loading', null, T(50));
    trips.driverAdvance(driverCtx, o.trip_id, { to: 'loaded', loaded_liters: loaded, measure_method: 'عداد محطة التحميل', captured_at: T(95) });
    await photo(driverCtx, o.trip_id, 'after_loading', null, T(97));
    trips.driverAdvance(driverCtx, o.trip_id, { to: 'to_delivery', captured_at: T(100) });
    const stopRows = q.all('SELECT * FROM trip_stops WHERE trip_id = ? ORDER BY seq', o.trip_id);
    for (const [i, s] of stopRows.entries()) {
      trips.driverAdvance(driverCtx, o.trip_id, { to: 'at_site', captured_at: T(170 + i * 60) });
      await photo(driverCtx, o.trip_id, 'before_unloading', s.id, T(175 + i * 60));
      if (deliveries[i].beforeDeliver) await deliveries[i].beforeDeliver(o.trip_id, s);
      trips.driverDeliverStop(driverCtx, o.trip_id, s.id, { delivered_liters: deliveries[i].liters, measure_method: 'عداد الصهريج', captured_at: T(210 + i * 60) });
      await photo(driverCtx, o.trip_id, 'after_unloading', s.id, T(212 + i * 60));
    }
    // ضبط الأوقات الفعلية للبيانات التاريخية
    q.run('UPDATE trips SET created_at = ?, accepted_at = ?, assigned_at = ?, loaded_at = ?, delivered_at = ? WHERE id = ?', T(-900), T(-860), T(-840), T(95), T(212 + (stopRows.length - 1) * 60), o.trip_id);
    q.run('UPDATE orders SET created_at = ? WHERE id = ?', T(-900), o.order_id);
    q.run("UPDATE trip_events SET received_at = COALESCE(captured_at, received_at) WHERE trip_id = ?", o.trip_id);
    q.run("UPDATE trip_events SET captured_at = ? WHERE trip_id = ? AND to_status IN ('awaiting_acceptance')", T(-900), o.trip_id);
    q.run("UPDATE trip_events SET captured_at = ? WHERE trip_id = ? AND to_status IN ('awaiting_assignment')", T(-860), o.trip_id);
    q.run("UPDATE trip_events SET captured_at = ? WHERE trip_id = ? AND to_status IN ('assigned')", T(-840), o.trip_id);
    q.run("UPDATE trip_photos SET received_at = datetime(captured_at, '+20 seconds') WHERE trip_id = ?", o.trip_id);
    return { ...o, stops: stopRows, T };
  };

  // رحلة 1: 20,000 لتر إلى خزان الخرج قبل 12 يومًا
  const r1 = await runTrip({ date: day(-12), driver: 'drv_1', vehicle: 'veh_1', driverCtx: driver1, loaded: 20000,
    stops: [{ site_id: 'sit_1', mode: 'tank', tank_id: 'tnk_1', quantity_liters: 20000 }], deliveries: [{ liters: 20000 }] });
  trips.confirmStop(receiver, r1.stops[0], { ack: 'confirmed', note: 'استلام مطابق لعداد الصهريج' });
  backdate(r1, 230);

  // تزويد المعدات من الخزان خلال الأيام التالية (عبر NFC)
  const meters = { ast_1: 4120, ast_2: 2210, ast_3: 3305, ast_4: 8840, ast_5: 48210, ast_6: 90310, ast_9: 1500 };
  const plan = [
    [-11, 'ast_1', 380, 9.5], [-11, 'ast_2', 240, 8], [-11, 'ast_4', 620, 21], [-11, 'ast_5', 70, 412],
    [-10, 'ast_1', 410, 10], [-10, 'ast_3', 260, 9], [-10, 'ast_6', 220, 340],
    [-9, 'ast_1', 395, 9.8], [-9, 'ast_2', 230, 7.5], [-9, 'ast_4', 640, 22], [-9, 'ast_5', 65, 380],
    [-8, 'ast_1', 420, 10.2], [-8, 'ast_3', 250, 8.5], [-8, 'ast_6', 240, 365],
    [-7, 'ast_1', 400, 9.9], [-7, 'ast_2', 250, 8.2], [-7, 'ast_4', 610, 20.5], [-7, 'ast_5', 72, 430],
    [-6, 'ast_1', 415, 10.1], [-6, 'ast_3', 255, 8.8], [-6, 'ast_4', 630, 21],
    [-5, 'ast_1', 405, 9.7], [-5, 'ast_2', 245, 8.1], [-5, 'ast_6', 235, 350], [-5, 'ast_5', 68, 401],
    [-4, 'ast_1', 590, 10], [-4, 'ast_4', 600, 20], [-4, 'ast_3', 240, 8],
  ];
  const tagOf = Object.fromEntries(q.all("SELECT asset_id, uid FROM nfc_tags WHERE company_id='co_cli1' AND status='active'").map((t) => [t.asset_id, t.uid]));
  let hourShift = 0;
  for (const [d, asset, liters, meterInc] of plan) {
    meters[asset] = +(meters[asset] + meterInc * (['ast_1', 'ast_2', 'ast_3'].includes(asset) ? 1.6 : 1)).toFixed(1);
    const at = new Date(day(d) + `T${String(7 + (hourShift++ % 9)).padStart(2, '0')}:${String((hourShift * 7) % 60).padStart(2, '0')}:00+03:00`).toISOString();
    const r = fuel.createFueling(supervisor, { client_op_id: uid('op_'), uid: tagOf[asset], verification: 'nfc', source_type: 'tank', source_id: 'tnk_1', quantity_liters: liters, meter_value: meters[asset], measure_source: 'pump_meter', captured_at: at });
    backdateFueling(r.id, at);
  }
  // استثناء: تحقق يدوي بديل لشريحة تالفة
  {
    const at = new Date(day(-3) + 'T09:20:00+03:00').toISOString();
    meters.ast_2 += 8;
    const r = fuel.createFueling(supervisor, { client_op_id: uid('op_'), asset_id: 'ast_2', verification: 'manual', source_type: 'tank', source_id: 'tnk_1', quantity_liters: 235, meter_value: meters.ast_2, captured_at: at });
    backdateFueling(r.id, at);
  }

  // رحلة 2: تزويد مباشر 5,000 لتر لمعدات الملقا قبل 3 أيام
  const r2 = await runTrip({ date: day(-3), driver: 'drv_2', vehicle: 'veh_3', driverCtx: driver2, loaded: 5000,
    stops: [{ site_id: 'sit_2', mode: 'direct', quantity_liters: 5000 }],
    deliveries: [{ liters: 5000, beforeDeliver: async (tripId, s) => {
      const b = q.get('SELECT id FROM fuel_batches WHERE trip_stop_id = ?', s.id);
      const at = new Date(day(-3) + 'T08:40:00+03:00').toISOString();
      const f1 = fuel.createFueling(supervisor, { client_op_id: uid('op_'), uid: tagOf.ast_7, source_type: 'batch', source_id: b.id, quantity_liters: 320, meter_value: 6120, captured_at: at });
      backdateFueling(f1.id, at);
      const at2 = new Date(day(-3) + 'T08:55:00+03:00').toISOString();
      const f2 = fuel.createFueling(supervisor, { client_op_id: uid('op_'), uid: tagOf.ast_8, source_type: 'batch', source_id: b.id, quantity_liters: 410, meter_value: 3310, captured_at: at2 });
      backdateFueling(f2.id, at2);
    } }] });
  trips.confirmStop(admin, r2.stops[0], { ack: 'confirmed', note: 'تزويد مباشر للمعدات - المتبقي في الدفعة المخصصة' });
  backdate(r2, 230);

  // رحلة 3: مسلّمة إلى خزان الخرج اليوم بانتظار تأكيد المستلم (فرق بسيط)
  const r3 = await runTrip({ date: day(-1), driver: 'drv_1', vehicle: 'veh_1', driverCtx: driver1, loaded: 18000,
    stops: [{ site_id: 'sit_1', mode: 'tank', tank_id: 'tnk_1', quantity_liters: 18000 }], deliveries: [{ liters: 17940 }] });
  backdate(r3, null);

  // رحلة 4: مسندة للسائق الأول اليوم (لتجربة تطبيق السائق)
  const o4 = trips.createOrder(procure, { route_price_id: 'rp_c1_ryd', aramco_document_id: doc.id, date: day(0), window_start: '10:00', window_end: '20:00',
    stops: [{ site_id: 'sit_2', mode: 'tank', tank_id: 'tnk_2', quantity_liters: 12000 }], fuel_price_per_liter: 1.66 });
  trips.acceptTrip(dispatcher, o4.trip_id);
  trips.assignTrip(dispatcher, o4.trip_id, { vehicle_id: 'veh_2', driver_id: 'drv_2' });
  // رحلة 5: بانتظار قبول الناقل غدًا
  trips.createOrder(procure, { route_price_id: 'rp_c1_ryd', aramco_document_id: doc.id, date: day(1), window_start: '07:00', window_end: '13:00',
    stops: [{ site_id: 'sit_1', mode: 'direct', quantity_liters: 4500 }], fuel_price_per_liter: 1.66 });

  // جرد بفرق ينتظر الاعتماد
  inv.stockCount(supervisor, 'tnk_2', { measured_liters: 11935 });

  // العقود والباقات وحجز السعة (تجريبي)
  const carrierAdmin = ctx('carrier1@fuelapp.demo');
  const c1 = K.createContract(procure, { carrier_id: 'co_car1', type: 'annual', start_date: day(-20), guaranteed_trips_per_month: 6, sla_on_time_pct: 95, auto_renew: true, allow_backup_carrier: true, max_backup_price_diff_pct: 10,
    rates: [{ loading_point_id: 'lp_ryd', delivery_city: 'الرياض', product: 'diesel', pricing_type: 'fixed', price_sar: 1300, cancel_fee_sar: 250, waiting_fee_sar: 60 }] });
  K.carrierDecide(carrierAdmin, 'contract', c1.id, { decision: 'accept' });
  K.createContract(procure, { carrier_id: 'co_car2', type: 'monthly', start_date: day(1), guaranteed_trips_per_month: 4, rates: [{ loading_point_id: 'lp_ryd', delivery_city: 'الرياض', pricing_type: 'per_1000l', price_sar: 44 }] });
  const pk = K.createPackage(procure, { carrier_id: 'co_car1', contract_id: c1.id, loading_point_id: 'lp_ryd', delivery_city: 'الرياض', product: 'diesel', total_trips: 10, price_sar: 12500, max_liters_per_trip: 36000,
    start_date: day(-5), expiry_date: day(85), allocations: [{ project_id: 'prj_1', trips: 6 }, { project_id: 'prj_2', trips: 4 }] });
  K.carrierDecide(carrierAdmin, 'package', pk.id, { decision: 'accept' });
  const cp = K.createReservation(procure, { carrier_id: 'co_car1', delivery_city: 'الرياض', product: 'diesel', period_start: day(7), period_end: day(13), trips: 8, allocations: [{ project_id: 'prj_1', trips: 5 }, { project_id: 'prj_2', trips: 3 }] });
  K.carrierDecide(carrierAdmin, 'capacity', cp.id, { decision: 'accept' });
  K.createReservation(procure, { carrier_id: 'co_car1', delivery_city: 'الرياض', product: 'diesel', period_start: day(10), period_end: day(11), trips: 4 });
  void finance;
  await seedOps({ ctx, procure, admin, supervisor, receiver, driver1, driver2, dispatcher });
  normalizeTimes();
  seedBooking();
  seedSiteOps();
  seedAccounts();
  seedPurchaseOrders();
  seedDistribution();
  seedBalances();
  try { (await import('./services/tracksim.js')).seedTracking(); } catch (e) { console.error('بيانات التتبع التجريبية:', e.message); }
}

/** بيانات تجربة الحجز: بطاقة دخول الموقع، مفضلو المشاريع، وتقييمات رحلات موثقة */
function seedBooking() {
  const at = new Date(Date.now() - 3 * 864e5).toISOString();
  const recv = q.get("SELECT id FROM users WHERE email = 'client1@fuelapp.demo'")?.id;
  q.run("UPDATE sites SET gate_lat = 24.30121, gate_lng = 47.18342, receiving_hours = '06:00 – 18:00', receiving_days = 'السبت – الخميس', access_updated_at = ?, access_updated_by = ? WHERE id = 'sit_1'", at, recv);
  q.run("UPDATE sites SET gate_lat = 24.80455, gate_lng = 46.61210, receiving_hours = '07:00 – 16:00', receiving_days = 'الأحد – الخميس', access_updated_at = ?, access_updated_by = ? WHERE id = 'sit_2'", at, recv);
  const pref = [['prj_1', 'co_car1', 1], ['prj_1', 'co_car2', 2], ['prj_2', 'co_car2', 1]];
  for (const [pj, c, pr] of pref) if (q.get('SELECT 1 FROM companies WHERE id = ?', c)) q.run('INSERT OR IGNORE INTO preferred_carriers(client_id,project_id,carrier_id,priority,created_by) VALUES (?,?,?,?,?)', 'co_cli1', pj, c, pr, recv);
  const done = q.all("SELECT t.id, t.carrier_id, t.company_id, t.delivered_at FROM trips t WHERE t.delivered_at IS NOT NULL AND t.accepted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM trip_stops s WHERE s.trip_id = t.id AND s.receiver_ack IS NULL) ORDER BY t.delivered_at");
  const marks = [[5, 5, 4, 'التزام ممتاز وتوثيق كامل'], [4, 5, 5, null], [5, 4, 4, 'السائق تواصل قبل الوصول'], [3, 4, 5, null]];
  done.forEach((t, i) => { const m = marks[i % marks.length]; q.run('INSERT OR IGNORE INTO trip_ratings(trip_id,client_id,carrier_id,on_time,communication,documentation,comment,rated_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)', t.id, t.company_id, t.carrier_id, m[0], m[1], m[2], m[3], recv, t.delivered_at); });
}

/** يزيح كل أوقات طلب ورحلاته وعروضه وفواتيره بعدد ثوانٍ (لبيانات تاريخية متسقة) */
function shiftOrder(orderId, seconds) {
  const sh = (col) => `${col} = CASE WHEN ${col} IS NULL THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%fZ', ${col}, '${seconds >= 0 ? '+' : ''}${seconds} seconds') END`;
  const trips = q.all('SELECT id FROM trips WHERE order_id = ?', orderId).map((t) => t.id);
  q.run(`UPDATE orders SET ${sh('created_at')} WHERE id = ?`, orderId);
  q.run(`UPDATE order_offers SET ${sh('sent_at')}, ${sh('deadline')}, ${sh('responded_at')} WHERE order_id = ?`, orderId);
  for (const t of trips) {
    q.run(`UPDATE trips SET ${['created_at', 'accepted_at', 'assigned_at', 'loaded_at', 'delivered_at', 'closed_at', 'accept_deadline'].map(sh).join(', ')} WHERE id = ?`, t);
    q.run(`UPDATE trip_events SET ${sh('captured_at')}, ${sh('received_at')} WHERE trip_id = ?`, t);
    q.run(`UPDATE trip_photos SET ${sh('captured_at')}, ${sh('received_at')} WHERE trip_id = ?`, t);
    q.run(`UPDATE assignment_history SET ${sh('at')} WHERE trip_id = ?`, t);
    q.run(`UPDATE trip_stops SET ${sh('arrived_at')}, ${sh('delivered_at')}, ${sh('receiver_ack_at')} WHERE trip_id = ?`, t);
    q.run(`UPDATE invoices SET ${sh('issued_at')}, ${sh('due_at')}, ${sh('paid_at')} WHERE trip_id = ?`, t);
    q.run(`UPDATE carrier_settlements SET ${sh('due_at')}, ${sh('paid_at')} WHERE trip_id = ?`, t);
    q.run(`UPDATE exceptions SET ${sh('created_at')}, ${sh('decided_at')} WHERE (ref_type = 'trip' AND ref_id = ?) OR (ref_type = 'trip_stop' AND ref_id IN (SELECT id FROM trip_stops WHERE trip_id = ?))`, t, t);
    q.run(`UPDATE fuel_movements SET ${sh('created_at')}, ${sh('effective_at')} WHERE ref_type = 'trip_stop' AND ref_id IN (SELECT id FROM trip_stops WHERE trip_id = ?)`, t);
    q.run(`UPDATE fuel_batches SET ${sh('created_at')} WHERE trip_stop_id IN (SELECT id FROM trip_stops WHERE trip_id = ?)`, t);
    q.run(`UPDATE fuelings SET ${sh('created_at')}, ${sh('approved_at')}, ${sh('captured_at')} WHERE trip_id = ? OR batch_id IN (SELECT b.id FROM fuel_batches b JOIN trip_stops s ON s.id = b.trip_stop_id WHERE s.trip_id = ?)`, t, t);
  }
}
const secondsUntil = (iso) => Math.round((new Date(iso) - Date.now()) / 1000);

/** مواءمة الأوقات للرحلات التاريخية القديمة: العرض أُرسل وقت الطلب، والفاتورة صدرت وقت التسليم */
function normalizeTimes() {
  q.run(`UPDATE order_offers SET sent_at = (SELECT created_at FROM orders o WHERE o.id = order_id),
      deadline = strftime('%Y-%m-%dT%H:%M:%fZ', (SELECT created_at FROM orders o WHERE o.id = order_id), '+120 minutes'),
      responded_at = CASE WHEN responded_at IS NULL THEN NULL ELSE COALESCE((SELECT MIN(accepted_at) FROM trips t WHERE t.order_id = order_offers.order_id AND order_offers.status = 'accepted'), strftime('%Y-%m-%dT%H:%M:%fZ', (SELECT created_at FROM orders o WHERE o.id = order_id), '+35 minutes')) END
    WHERE sent_at > (SELECT created_at FROM orders o WHERE o.id = order_id)`);
  q.run(`UPDATE invoices SET issued_at = (SELECT delivered_at FROM trips t WHERE t.id = trip_id), due_at = strftime('%Y-%m-%dT%H:%M:%fZ', (SELECT delivered_at FROM trips t WHERE t.id = trip_id), '+30 days')
    WHERE issued_at > (SELECT delivered_at FROM trips t WHERE t.id = trip_id)`);
  q.run(`UPDATE carrier_settlements SET due_at = strftime('%Y-%m-%dT%H:%M:%fZ', (SELECT delivered_at FROM trips t WHERE t.id = trip_id), '+15 days')
    WHERE due_at > strftime('%Y-%m-%dT%H:%M:%fZ', (SELECT delivered_at FROM trips t WHERE t.id = trip_id), '+15 days')`);
}

/** سيناريوهات تشغيل متنوعة لمركز التشغيل */
async function seedOps({ ctx, procure, admin, supervisor, receiver, driver1, driver2, dispatcher }) {
  const car2 = ctx('carrier2@fuelapp.demo');
  const driver3 = ctx('driver3@fuelapp.demo');
  const client2 = ctx('client2@fuelapp.demo');
  const adminP = ctx('admin@fuelapp.demo');
  const day = (o) => new Date(Date.now() + o * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
  const newDoc = async (who, no, lp, lpCode, liters) => {
    const d = await docs.uploadAramcoDocument(who, { buffer: sampleAramcoPdf({ docNumber: no, lpCode, lpName: lpCode + ' Plant', liters, issue: day(-30), valid: day(60) }), originalname: no + '.pdf', mimetype: 'application/pdf' });
    docs.approveDocument(who, d.id, { doc_number: no, loading_point_id: lp, product: 'diesel', quantity_liters: liters });
    return d.id;
  };
  const doc1 = await newDoc(procure, 'SA-FLA-2026-120455', 'lp_ryd', 'RBP', 400000);
  const doc2 = await newDoc(client2, 'SA-FLA-2026-207731', 'lp_dmm', 'DBP', 100000);
  const photo = (drv, tripId, kind, stopId) => {
    const f = docs.storeFile(drv, { buffer: makePng(120, 80, PHOTO_COLORS[kind]), originalname: kind + '.png', mimetype: 'image/png' }, 'trip_photo');
    trips.addPhoto(drv, tripId, { kind, stop_id: stopId, file_id: f.id, client_op_id: uid('op_') });
  };
  const drive = (drv, tripId, { loaded, delivered, skipPhoto }) => {
    for (const to of ['to_loading', 'at_loading']) trips.driverAdvance(drv, tripId, { to });
    photo(drv, tripId, 'before_loading');
    trips.driverAdvance(drv, tripId, { to: 'loaded', loaded_liters: loaded, measure_method: 'عداد محطة التحميل' });
    photo(drv, tripId, 'after_loading');
    trips.driverAdvance(drv, tripId, { to: 'to_delivery' });
    const a = trips.driverAdvance(drv, tripId, { to: 'at_site' });
    photo(drv, tripId, 'before_unloading', a.stop_id);
    trips.driverDeliverStop(drv, tripId, a.stop_id, { delivered_liters: delivered, measure_method: 'عداد الصهريج' });
    if (skipPhoto !== 'after_unloading') photo(drv, tripId, 'after_unloading', a.stop_id);
    return a.stop_id;
  };
  const order = (who, doc, d, rp, extras, stops, split) => trips.createOrder(who, { route_price_id: rp, extra_route_price_ids: extras, aramco_document_id: doc, date: day(d), window_start: '06:00', window_end: '16:00', stops, split_trips: split, fuel_price_per_liter: 1.66 });
  const atDay = (d, hh = 8) => new Date(`${day(d)}T${String(hh).padStart(2, '0')}:30:00+03:00`).toISOString();
  const S1 = (qty, mode = 'direct') => [mode === 'direct' ? { site_id: 'sit_2', mode: 'direct', quantity_liters: qty } : { site_id: 'sit_1', mode: 'tank', tank_id: 'tnk_1', quantity_liters: qty }];

  // A: لناقلين — قبله ناقلات الوسطى، نُفذ وفاتورته مسددة
  const A = order(procure, doc1, -20, 'rp_c1_ryd', ['rp_c2_ryd'], S1(15000));
  trips.acceptTrip(dispatcher, A.trip_id); trips.assignTrip(dispatcher, A.trip_id, { vehicle_id: 'veh_1', driver_id: 'drv_1' });
  trips.confirmStop(admin, { id: drive(driver1, A.trip_id, { loaded: 15000, delivered: 15000 }) }, { ack: 'confirmed' });
  // B: لناقلين — قبله أسطول الشرقية، فاتورته غير مسددة
  const B = order(procure, doc1, -16, 'rp_c1_ryd', ['rp_c2_ryd'], S1(12000, 'tank'));
  trips.acceptTrip(car2, B.trip_id); trips.assignTrip(car2, B.trip_id, { vehicle_id: 'veh_4', driver_id: 'drv_3' });
  trips.confirmStop(receiver, { id: drive(driver3, B.trip_id, { loaded: 12000, delivered: 12000 }) }, { ack: 'confirmed' });
  // C: رفضه الناقلان
  const C = order(procure, doc1, -14, 'rp_c1_ryd', ['rp_c2_ryd'], S1(9000));
  trips.rejectTrip(dispatcher, C.trip_id, 'لا توجد سعة في هذا الموعد'); trips.rejectTrip(car2, C.trip_id, 'المسار خارج جدول الأسبوع');
  // D: رفضه ناقل والآخر لم يرد حتى انتهت المهلة ← متأخر بلا رد
  const D = order(procure, doc1, -10, 'rp_c1_ryd', ['rp_c2_ryd'], S1(7000));
  trips.rejectTrip(dispatcher, D.trip_id, 'الصهاريج في الصيانة');
  // E: طلب واحد مقسّم إلى 3 رحلات
  const E = order(procure, doc1, -8, 'rp_c1_ryd', [], S1(30000), 3);
  trips.acceptTrip(dispatcher, E.trip_id);
  const [e1, e2, e3] = E.trip_ids;
  trips.assignTrip(dispatcher, e1, { vehicle_id: 'veh_1', driver_id: 'drv_1' });
  trips.assignTrip(dispatcher, e2, { vehicle_id: 'veh_2', driver_id: 'drv_2' });
  trips.assignTrip(dispatcher, e3, { vehicle_id: 'veh_3', driver_id: 'drv_5' }); // تبقى مسندة ← متأخرة
  trips.confirmStop(admin, { id: drive(driver1, e1, { loaded: 10000, delivered: 10000 }) }, { ack: 'confirmed' });
  trips.confirmStop(admin, { id: drive(driver2, e2, { loaded: 10000, delivered: 9900 }) }, { ack: 'disputed', note: 'العداد سجل 9,900 والفرق 100 لتر' });
  // F: أُلغي بعد قبول الناقل
  const F = order(procure, doc1, -6, 'rp_c1_ryd', [], S1(8000));
  trips.acceptTrip(dispatcher, F.trip_id); trips.cancelTrip(procure, F.trip_id, 'تأجيل أعمال الموقع');
  // G: أسطول الشرقية — سُلّم دون صورة بعد التفريغ ← توثيق ناقص
  const G = order(procure, doc1, -4, 'rp_c2_ryd', [], S1(10000));
  trips.acceptTrip(car2, G.trip_id); trips.assignTrip(car2, G.trip_id, { vehicle_id: 'veh_4', driver_id: 'drv_3' });
  trips.confirmStop(admin, { id: drive(driver3, G.trip_id, { loaded: 10000, delivered: 10000, skipPhoto: 'after_unloading' }) }, { ack: 'confirmed' });
  // I: العميل الثاني في الدمام — سداد جزئي
  const I = order(client2, doc2, -5, 'rp_c2_dmm', [], [{ site_id: 'sit_21', mode: 'direct', quantity_liters: 8000 }]);
  trips.acceptTrip(car2, I.trip_id); trips.assignTrip(car2, I.trip_id, { vehicle_id: 'veh_4', driver_id: 'drv_3' });
  trips.confirmStop(client2, { id: drive(driver3, I.trip_id, { loaded: 8000, delivered: 8000 }) }, { ack: 'confirmed' });
  // H: جديد اليوم لناقلين بانتظار الرد
  order(procure, doc1, 1, 'rp_c1_ryd', ['rp_c2_ryd'], S1(6000));

  // إزاحة الأوقات لتطابق تواريخ الطلبات
  for (const [o, d, h] of [[A, -21, 9], [B, -17, 10], [C, -15, 11], [D, -11, 9], [E, -9, 8], [F, -7, 13], [G, -5, 9], [I, -6, 10]]) shiftOrder(o.order_id, secondsUntil(atDay(d, h)));
  // ردود الناقلين بعد وقت واقعي من الإرسال
  q.run(`UPDATE order_offers SET responded_at = strftime('%Y-%m-%dT%H:%M:%fZ', sent_at, '+' || (17 + abs(random()) % 70) || ' minutes') WHERE responded_at IS NOT NULL`);

  // المالية: سداد فواتير ومستحقات
  const inv = (tripId) => q.get('SELECT id FROM invoices WHERE trip_id = ?', tripId)?.id;
  const Fin = await import('./services/finance.js');
  Fin.payInvoice(adminP, inv(A.trip_id)); Fin.payInvoice(adminP, inv(e1));
  const i2 = q.get('SELECT * FROM invoices WHERE trip_id = ?', I.trip_id); Fin.payInvoice(adminP, i2.id, Math.round(i2.total_halalas / 2) / 100);
  Fin.paySettlement(adminP, q.get('SELECT id FROM carrier_settlements WHERE trip_id = ?', A.trip_id).id);

  // عروض المورد
  const so = (no, client, orderId, carrier, liters, price, status, inv, paid, d) => q.run(`INSERT INTO supply_offers(id,number,supplier_id,client_id,order_id,carrier_id,product,quantity_ml,fuel_price_halalas_per_l,status,invoiced_halalas,paid_halalas,created_at,responded_at)
      VALUES (?,?, 'co_sup1', ?,?,?, 'diesel', ?,?,?,?,?,?,?)`, uid('so_'), no, client, orderId, carrier, ML(liters), price, status, inv, paid, atDay(d), status === 'pending' ? null : atDay(d, 11));
  so('FA-SUP-000001', 'co_cli1', A.order_id, 'co_car1', 15000, 164, 'delivered', 15000 * 164, 15000 * 164, -21);
  so('FA-SUP-000002', 'co_cli1', B.order_id, 'co_car2', 12000, 165, 'delivered', 12000 * 165, 0, -17);
  so('FA-SUP-000003', 'co_cli2', null, null, 20000, 163, 'accepted', 0, 0, -3);
  so('FA-SUP-000004', 'co_cli1', null, null, 25000, 162, 'pending', 0, 0, 0);
  so('FA-SUP-000005', 'co_cli2', null, null, 10000, 168, 'rejected', 0, 0, -9);

  // متابعة معيّنة من العمليات على الطلب بلا رد
  const ops = q.get("SELECT u.id FROM users u WHERE email = 'ops@fuelapp.demo'").id;
  q.run("INSERT INTO follow_ups(id,entity_type,entity_id,assignee_user_id,note,created_by) VALUES (?, 'order', ?, ?, 'التواصل مع أسطول الشرقية لتأكيد السعة أو إعادة الطرح', ?)", uid('fu_'), D.order_id, ops, ops);
}

function backdate(r, offsetMin) {
  const ids = q.all('SELECT id FROM trip_stops WHERE trip_id = ?', r.trip_id).map((s) => s.id);
  for (const id of ids) {
    q.run('UPDATE trip_stops SET delivered_at = ?, arrived_at = ? WHERE id = ?', r.T(212), r.T(170), id);
    if (offsetMin != null) q.run('UPDATE trip_stops SET receiver_ack_at = ? WHERE id = ?', r.T(offsetMin), id);
    q.run('UPDATE fuel_movements SET created_at = ?, effective_at = ? WHERE ref_type = ? AND ref_id = ?', r.T(offsetMin ?? 212), r.T(offsetMin ?? 212), 'trip_stop', id);
    q.run('UPDATE fuel_batches SET created_at = ? WHERE trip_stop_id = ?', r.T(offsetMin ?? 212), id);
  }
  q.run("UPDATE trip_events SET captured_at = ?, received_at = ? WHERE trip_id = ? AND (type LIKE 'receiver_%' OR to_status IN ('closed','under_review'))", r.T(offsetMin ?? 215), r.T(offsetMin ?? 215), r.trip_id);
  if (offsetMin != null) q.run('UPDATE trips SET closed_at = ? WHERE id = ? AND closed_at IS NOT NULL', r.T(offsetMin), r.trip_id);
}
function backdateFueling(id, at) {
  q.run('UPDATE fuelings SET created_at = ?, approved_at = ? WHERE id = ?', at, at, id);
  q.run('UPDATE fuel_movements SET created_at = ?, effective_at = ? WHERE ref_type = ? AND ref_id = ?', at, at, 'fueling', id);
  q.run("UPDATE audit_log SET at = ? WHERE entity = 'fueling' AND entity_id = ?", at, id);
  q.run("UPDATE nfc_tag_events SET at = ? WHERE reason = (SELECT number FROM fuelings WHERE id = ?)", at, id);
}

// تشغيل مباشر: npm run seed
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.env.FUELAPP_DB || path.join(ROOT, 'data', 'fuelapp.db');
  for (const f of [file, file + '-wal', file + '-shm']) fs.rmSync(f, { force: true });
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
  openDb(file);
  await seedDemo();
  q.run('DELETE FROM sessions');
  console.log('✓ تم إنشاء البيانات التجريبية. كلمة المرور لكل الحسابات:', DEMO_PASSWORD);
}

/** بيانات إعادة الهيكلة: طلبات متكررة، خطط صيانة، حدود شهرية، ومواعيد دخول */
function seedSiteOps() {
  const by = q.get("SELECT id FROM users WHERE email = 'procure1@fuelapp.demo'")?.id;
  const d = (n) => new Date(Date.now() + n * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
  q.run(`INSERT INTO recurring_orders(id,company_id,site_id,tank_id,mode,loading_point_id,product,carrier_id,quantity_ml,every_days,window_start,window_end,next_date,created_by) VALUES
    ('rec_1','co_cli1','sit_1','tnk_1','tank','lp_ryd','diesel','co_car1',?,7,'07:00','13:00',?,?), ('rec_2','co_cli1','sit_2','tnk_2','tank','lp_ryd','diesel',NULL,?,14,'08:00','14:00',?,?)`, ML(20000), d(1), by, ML(15000), d(6), by);
  const meter = (code) => q.get("SELECT a.id, MAX(f.meter_value) v FROM assets a LEFT JOIN fuelings f ON f.asset_id = a.id WHERE a.code = ? GROUP BY a.id", code);
  for (const [code, title, every, back] of [['EX-336-01', 'تغيير زيت المحرك والفلاتر', 250, 245], ['EX-336-01', 'فحص الهيدروليك', 1000, 400], ['LD-950-02', 'تغيير زيت المحرك والفلاتر', 250, 120], ['GEN-500-04', 'صيانة المولد الدورية', 500, 497], ['VH-HLX-05', 'صيانة دورية', 10000, 3000]]) {
    const a = meter(code); if (!a?.v) continue;
    q.run('INSERT INTO maintenance_plans(id,company_id,asset_id,title,every_value,last_done_value,last_done_at) VALUES (?,?,?,?,?,?,?)', uid('mp_'), 'co_cli1', a.id, title, every, Math.round(a.v - back), new Date(Date.now() - 20 * 864e5).toISOString());
  }
  const up = q.get("SELECT st.id, t.window_start FROM trip_stops st JOIN trips t ON t.id = st.trip_id WHERE t.company_id = 'co_cli1' AND t.status IN ('assigned','awaiting_assignment') AND st.site_id = 'sit_1' ORDER BY t.window_start LIMIT 1");
  if (up) { const h = new Date(up.window_start); h.setUTCMinutes(0, 0, 0); q.run('UPDATE trip_stops SET slot_start = ? WHERE id = ?', h.toISOString(), up.id); }
}

/** المستخدمون والفروع والمحفظة والآجل وتفويض أرامكو ونقاط التحميل المؤهلة */
function seedAccounts() {
  const admin = q.get("SELECT id FROM users WHERE email = 'admin@fuelapp.demo'")?.id;
  const cadmin = q.get("SELECT id FROM users WHERE email = 'client1@fuelapp.demo'")?.id;
  const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
  // فرع ثانٍ يملك مشروع الملقا
  q.run("INSERT INTO branches(id,company_id,name,city) VALUES ('br_2','co_cli1','فرع شمال الرياض','الرياض')");
  q.run("UPDATE projects SET branch_id = 'br_2' WHERE id = 'prj_2'");
  const bu = uid('usr_');
  q.run('INSERT INTO users(id,name,email,phone,password_hash) VALUES (?,?,?,?,?)', bu, 'فيصل الدوسري', 'branch2@fuelapp.demo', '0560000009', q.get("SELECT password_hash FROM users WHERE email = 'client1@fuelapp.demo'").password_hash);
  q.run("INSERT INTO memberships(id,user_id,company_id,role,scope_branch_id,invited_by,created_at) VALUES (?,?,'co_cli1','procurement','br_2',?,?)", uid('mem_'), bu, cadmin, ago(20));
  // نقاط تحميل إضافية على الخريطة (مواقع تقريبية للعرض)
  for (const l of [['lp_mdn', 'MBP', 'محطة توزيع المدينة المنورة', 'المدينة المنورة', 24.52, 39.57], ['lp_tbk', 'TBP', 'محطة توزيع تبوك', 'تبوك', 28.38, 36.57], ['lp_abh', 'ABP', 'محطة توزيع خميس مشيط', 'خميس مشيط', 18.30, 42.73], ['lp_jzn', 'ZBP', 'محطة توزيع جازان', 'جازان', 16.89, 42.55]])
    q.run('INSERT OR IGNORE INTO loading_points(id,code,name,city,lat,lng) VALUES (?,?,?,?,?,?)', ...l);
  q.run("UPDATE loading_points SET products = 'diesel,gasoline91,gasoline95', hours = '24 ساعة', kind = 'محطة توزيع'");
  q.run("UPDATE loading_points SET products = 'diesel,gasoline91', hours = '05:00 – 23:00' WHERE id IN ('lp_qsm','lp_tbk','lp_jzn')");
  for (const [lp, products, no] of [['lp_ryd', 'diesel,gasoline91', 'ARC-778120'], ['lp_qsm', 'diesel', 'ARC-778120'], ['lp_dmm', 'diesel', 'ARC-778120']])
    q.run('INSERT INTO client_loading_points(client_id,loading_point_id,products,aramco_customer_no) VALUES (?,?,?,?)', 'co_cli1', lp, products, no);
  // المحفظة: شحن معتمد ثم توزيع على الفرعين
  const top = (n, sarAmt, ref, d) => { const id = uid('top_'); q.run("INSERT INTO wallet_topups(id,number,company_id,amount_halalas,bank_ref,status,requested_by,decided_by,decided_at,created_at) VALUES (?,?,'co_cli1',?,?,'approved',?,?,?,?)", id, n, sarAmt * 100, ref, cadmin, admin, ago(d), ago(d));
    q.run("INSERT INTO wallet_ledger(id,company_id,branch_id,kind,amount_halalas,ref_type,ref_id,note,created_by,created_at) VALUES (?,'co_cli1',NULL,'topup',?,'wallet_topup',?,?,?,?)", uid('wl_'), sarAmt * 100, id, `شحن ${n} · مرجع ${ref}`, admin, ago(d)); };
  top('FA-TOP-000001', 150000, 'SNB-TRF-55120', 25); top('FA-TOP-000002', 50000, 'RJH-TRF-90812', 6);
  const move = (br, name, sarAmt, d) => { q.run("INSERT INTO wallet_ledger(id,company_id,branch_id,kind,amount_halalas,ref_type,ref_id,note,created_by,created_at) VALUES (?,'co_cli1',NULL,'allocate',?,'branch',?,?,?,?)", uid('wl_'), -sarAmt * 100, br, `توزيع إلى ${name}`, cadmin, ago(d));
    q.run("INSERT INTO wallet_ledger(id,company_id,branch_id,kind,amount_halalas,ref_type,ref_id,note,created_by,created_at) VALUES (?,'co_cli1',?,'allocate',?,'branch',?,?,?,?)", uid('wl_'), br, sarAmt * 100, br, 'توزيع من الرئيسية', cadmin, ago(d)); };
  move('br_1', 'فرع الرياض', 80000, 24); move('br_2', 'فرع شمال الرياض', 40000, 24);
  q.run("INSERT OR IGNORE INTO counters(name,value) VALUES ('topup', 2)");
  // الدفع الآجل: حد معتمد من مالية فيول آب وسقوف الفروع
  q.run("INSERT INTO credit_accounts(company_id,limit_halalas,terms_days,status,approved_by,approved_at,note) VALUES ('co_cli1',?,45,'active',?,?,'حد مبدئي بعد دراسة القوائم المالية')", 500000 * 100, admin, ago(30));
  q.run("INSERT INTO credit_branch_caps(company_id,branch_id,cap_halalas) VALUES ('co_cli1','br_1',?), ('co_cli1','br_2',?)", 300000 * 100, 150000 * 100);
  // أكواد تفعيل السائقين، ورقم ضريبي تجريبي للمنصة لفواتير الزكاة
  let c = 482910; for (const d of q.all('SELECT id FROM drivers ORDER BY rowid')) q.run('UPDATE drivers SET activation_code = ?, created_at = COALESCE(created_at, ?) WHERE id = ?', String(c += 7319), ago(40), d.id);
  q.run("UPDATE vehicles SET created_at = COALESCE(created_at, ?), vehicle_type = COALESCE(vehicle_type, 'صهريج'), make = COALESCE(make, 'مرسيدس'), model = COALESCE(model, 'أكتروس')", ago(40));
  q.run("UPDATE companies SET vat_number = '310000000000003', cr_number = COALESCE(cr_number, '1010000000') WHERE id = 'co_fuelapp'");
  q.run("UPDATE companies SET vat_number = COALESCE(vat_number, '300000000100003') WHERE id = 'co_cli1'");
  // تفويض الحجز لدى أرامكو (معتمد) يغطي فرع الرياض فقط
  q.run("INSERT INTO aramco_authorizations(id,company_id,aramco_customer_no,authorized_name,branches,valid_until,status,submitted_by,reviewed_by,reviewed_at,created_at) VALUES ('aza_1','co_cli1','ARC-778120','م. عبدالرحمن الراشد','br_1',?, 'approved',?,?,?,?)",
    new Date(Date.now() + 300 * 864e5).toISOString().slice(0, 10), cadmin, admin, ago(28), ago(29));
}

/** أمر شراء مفتوح بـ300 ألف لتر ديزل موزع على المشروعين، وربط الطلبات القائمة به */
export function seedPurchaseOrders() {
  const by = q.get("SELECT id FROM users WHERE email = 'procure1@fuelapp.demo'")?.id;
  const d = (n) => new Date(Date.now() + n * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
  q.run(`INSERT INTO purchase_orders(id,number,company_id,po_ref,title,supplier,product,total_ml,price_halalas_per_l,valid_from,valid_to,alert_pct,status,created_by,created_at)
    VALUES ('po_1','FA-PO-000001','co_cli1','PO-2026-0418','توريد ديزل للمشاريع — الربع الرابع','أرامكو السعودية','diesel',?,166,?,?,20,'active',?,?)`, ML(300000), d(-45), d(75), by, new Date(Date.now() - 45 * 864e5).toISOString());
  q.run("INSERT INTO po_allocations(po_id,project_id,allocated_ml) VALUES ('po_1','prj_1',?), ('po_1','prj_2',?)", ML(150000), ML(110000));
  q.run("UPDATE orders SET po_id = 'po_1' WHERE company_id = 'co_cli1' AND product = 'diesel' AND status NOT IN ('cancelled','rejected')");
  q.run("INSERT OR IGNORE INTO counters(name,value) VALUES ('purchase_order', 1)");
}

/** صهريج الشركة وثلاث رحلات توزيع: مطابقة، وتحتاج مراجعة، ومفتوحة في الميدان — الصرف عبر مسار NFC الفعلي */
export function seedDistribution() {
  const c = (email) => { const m = q.get("SELECT m.id, m.user_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = ? AND m.company_id = 'co_cli1' ORDER BY m.rowid LIMIT 1", email); return m && loadContext(createSession(m.user_id, m.id)); };
  const keeper = c('client1@fuelapp.demo'), driver = c('fuel1@fuelapp.demo'), pm = c('pm1@fuelapp.demo');
  if (!keeper || !driver || !q.get("SELECT 1 FROM tanks WHERE id = 'tnk_1'")) return;
  const bw = Dist.createBowser(keeper, { site_id: 'sit_1', code: 'T-01', name: 'صهريج توزيع 8,000 لتر', product: 'diesel', capacity_liters: 8000, plate: 'ص ه ر 3120' }).id;
  for (const [code, rate] of [['EX-336-01', 21], ['LD-950-02', 17], ['GR-14M-03', 15], ['GEN-500-04', 24], ['CR-50T-07', 14], ['GEN-250-08', 13]]) q.run('UPDATE assets SET ref_rate = ? WHERE code = ? AND company_id = ?', rate, code, 'co_cli1');
  const at = (daysAgo, h) => new Date(Date.now() - daysAgo * 864e5 + (h - 3) * 3600e3).toISOString().slice(0, 11) + String(h - 3).padStart(2, '0') + ':00:00.000Z';
  const meter = (assetId) => (q.get("SELECT MAX(meter_value) v FROM fuelings WHERE asset_id = ? AND status = 'approved'", assetId).v || 1000);
  let n = 0;
  const fill = (asset, uidx, liters, hours, when, recv) => fuel.createFueling(driver, { client_op_id: 'seed_dist_' + (++n), uid: `04A1B2C3D4E5${String(uidx).padStart(2, '0')}`, source_type: 'tank', source_id: bw, quantity_liters: liters,
    meter_value: Math.round((meter(asset) + hours) * 10) / 10, captured_at: when, receiver_name: recv, receiver_staff_no: recv ? '2' + String(uidx).padStart(3, '0') : null });
  const open = (days, h, liters, project) => { const t = Dist.openTrip(keeper, { bowser_id: bw, source_tank_id: 'tnk_1', driver_user_id: driver.userId, project_id: project, loaded_liters: liters, out_at: at(days, h) });
    q.run('UPDATE dist_trips SET out_at = ? WHERE id = ?', at(days, h), t.id); return t; };
  // ١) مطابقة: 1,300 محمّل، 1,290 مزوّد، 0 مرتجع ← فرق 10 لتر (0.8٪)
  const t1 = open(5, 7, 1300, 'prj_1');
  fill('ast_1', 1, 450, 22, at(5, 8), 'ماجد السبيعي'); fill('ast_2', 2, 380, 23, at(5, 9), 'ماجد السبيعي'); fill('ast_4', 4, 460, 19, at(5, 10), 'ماجد السبيعي');
  Dist.returnTrip(keeper, t1.id, { returned_liters: 0, return_at: at(5, 15) });
  // ٢) تحتاج مراجعة: 2,000 محمّل، 1,520 مزوّد، 420 مرتجع ← فرق 60 لتر (3٪) — ومعدة من مشروع آخر بلا مستلم
  const t2 = open(2, 6, 2000, 'prj_1');
  fill('ast_3', 3, 400, 26, at(2, 8), 'تركي المطيري'); fill('ast_1', 1, 560, 25, at(2, 9), 'ماجد السبيعي'); fill('ast_8', 8, 280, 21, at(2, 11), null); fill('ast_7', 7, 280, 20, at(2, 12), 'تركي المطيري');
  Dist.returnTrip(keeper, t2.id, { returned_liters: 420, return_at: at(2, 16) });
  // ٣) مفتوحة الآن في الميدان
  const t3 = open(0, 6, 2500, 'prj_2');
  fill('ast_8', 8, 300, 22, at(0, 7), 'تركي المطيري'); fill('ast_7', 7, 260, 18, at(0, 8), 'تركي المطيري');
  void pm;
  q.run("UPDATE dist_trips SET return_at = ? WHERE id = ?", at(5, 15), t1.id); q.run("UPDATE dist_trips SET return_at = ? WHERE id = ?", at(2, 16), t2.id);
  q.run("DELETE FROM sessions WHERE user_id IN (?, ?)", keeper.userId, driver.userId);
}

/** أرصدة المعدات التجريبية والرصيد العام للفروع (تُسجل كحركات رصيد افتتاحي) */
export function seedBalances() {
  if (q.get("SELECT 1 FROM asset_balance_moves WHERE company_id = 'co_cli1' LIMIT 1")) return;
  const by = q.get("SELECT id FROM users WHERE email = 'client1@fuelapp.demo'")?.id;
  if (!by || !q.get("SELECT 1 FROM assets WHERE id = 'ast_1'")) return;
  for (const [code, l] of [['EX-336-01', 6000], ['LD-950-02', 4000], ['GR-14M-03', 3500], ['GEN-500-04', 8000], ['VH-HLX-05', 900], ['WT-20K-06', 2500], ['CR-50T-07', 420], ['GEN-250-08', 3000], ['DZ-D8-09', 150]]) {
    const a = q.get("SELECT id FROM assets WHERE code = ? AND company_id = 'co_cli1'", code); if (!a) continue;
    q.run('UPDATE assets SET balance_ml = ? WHERE id = ?', ML(l), a.id);
    q.run("INSERT INTO asset_balance_moves(id,company_id,asset_id,kind,before_ml,after_ml,delta_ml,reason,created_by) VALUES (?, 'co_cli1', ?, 'set', NULL, ?, ?, 'رصيد افتتاحي', ?)", uid('abm_'), a.id, ML(l), ML(l), by);
  }
  for (const [b, l] of [['br_1', 50000], ['br_2', 15000]]) if (q.get('SELECT 1 FROM branches WHERE id = ?', b))
    q.run("INSERT OR IGNORE INTO balance_pools(company_id,branch_id,pool_ml,updated_by,updated_at) VALUES ('co_cli1', ?, ?, ?, ?)", b, ML(l), by, new Date().toISOString());
}
