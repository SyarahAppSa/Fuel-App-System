// تعبئة نسخة العرض ببيانات تجريبية في كل شاشة: تُنفَّذ كإجراءات حقيقية عبر واجهة المنصة (HTTP) بحسابات العرض،
// فتمر بالصلاحيات والإشعارات وسجل النشاط تمامًا كما يستخدمها فريق فعلي. نسخة العرض فقط (لا تعمل في الإنتاج)،
// وكل خطوة تتخطى نفسها إن وُجدت بياناتها، فالتشغيل المتكرر آمن.
import ExcelJS from 'exceljs';
import { q, now } from './db.js';
import { DEMO_PASSWORD } from './seed.js';

export const FILL_VERSION = 7;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const day = (d) => new Date(Date.now() + 3 * 3600e3 + d * 864e5).toISOString().slice(0, 10); // بتوقيت الرياض

export async function fillDemo(base) {
  const log = []; const tok = {};
  const call = async (method, url, body, who, { form } = {}) => {
    const h = {}; if (who) h.Authorization = 'Bearer ' + tok[who];
    let payload; if (form) payload = form; else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(base + '/api' + url, { method, headers: h, body: payload });
    const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text();
    if (r.status >= 300) throw new Error(`${method} ${url} → ${r.status} ${JSON.stringify(data).slice(0, 160)}`);
    return data;
  };
  const login = async (who, email, companyId) => {
    let r = await call('POST', '/auth/login', { email, password: DEMO_PASSWORD });
    const m = r.memberships?.find((x) => x.company_id === companyId);
    if (m && r.memberships.length > 1 && m.id !== q.get('SELECT membership_id FROM sessions WHERE token = ?', r.token)?.membership_id) {
      const first = r.token; r = await call('POST', '/auth/login', { email, password: DEMO_PASSWORD, membership_id: m.id });
      tok._tmp = first; await call('POST', '/auth/logout', {}, '_tmp'); delete tok._tmp;
    }
    tok[who] = r.token;
  };
  const upload = async (who, path, kind, buf = PNG, name = 'photo.png', mime = 'image/png', field = 'file') => {
    const fd = new FormData(); fd.append(field, new Blob([buf], { type: mime }), name);
    return { file_id: (await call('POST', path, undefined, who, { form: fd })).file_id, kind };
  };
  const step = async (name, skip, fn) => {
    if (skip) { log.push(`↷ ${name}`); return; }
    try { await fn(); log.push(`✓ ${name}`); } catch (e) { log.push(`✗ ${name}: ${e.message}`); }
  };
  const has = (sql, ...p) => { try { return !!q.get(sql, ...p); } catch (e) { log.push(`✗ فحص: ${e.message}`); return true; } };
  const memberOf = (email, companyId) => q.get('SELECT m.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = ? AND m.company_id = ? AND m.active = 1', email, companyId)?.id;

  const accounts = [['client', 'client1@fuelapp.demo', 'co_cli1'], ['client2', 'client2@fuelapp.demo', 'co_cli2'], ['emp', 'emp1@fuelapp.demo', 'co_cli1'], ['mgr', 'mgr1@fuelapp.demo', 'co_cli1'],
    ['store', 'store1@fuelapp.demo', 'co_cli1'], ['pm', 'pm1@fuelapp.demo', 'co_cli1'], ['finance', 'finance1@fuelapp.demo', 'co_cli1'], ['carrier', 'carrier1@fuelapp.demo', 'co_car1'],
    ['disp', 'dispatch1@fuelapp.demo', 'co_car1'], ['hr', 'hr1@fuelapp.demo', 'co_car1'], ['admin', 'admin@fuelapp.demo', 'co_fuelapp'], ['support', 'support1@fuelapp.demo', 'co_fuelapp']];
  for (const [who, email, co] of accounts) { try { await login(who, email, co); } catch (e) { log.push(`✗ دخول ${email}: ${e.message}`); } }

  /* ---------- رحلات وبيانات الشركات الثانوية (داخليًا عبر خدمات النظام) ---------- */
  try { const M = await import('./seed-more.js'); log.push(...await M.seedMore()); } catch (e) { log.push(`✗ بيانات الشركات الثانوية: ${e.message}`); }
  for (const [who, email, co] of [['carrier2', 'carrier2@fuelapp.demo', 'co_car2'], ['carrier5', 'carrier5@fuelapp.demo', 'co_car5']]) { try { await login(who, email, co); } catch (e) { log.push(`✗ دخول ${email}: ${e.message}`); } }

  /* ---------- رموز QR لكل المعدات والخزانات ---------- */
  for (const [who, co] of [['client', 'co_cli1'], ['client2', 'co_cli2']]) {
    await step(`رموز QR للمعدات والخزانات (${co})`, !tok[who] || has("SELECT 1 FROM qr_codes WHERE company_id = ?", co), async () => {
      const items = [...q.all('SELECT id FROM assets WHERE company_id = ?', co).map((a) => ({ kind: 'asset', id: a.id })),
        ...q.all('SELECT t.id FROM tanks t JOIN sites s ON s.id = t.site_id JOIN projects p ON p.id = s.project_id WHERE p.company_id = ?', co).map((t) => ({ kind: 'tank', id: t.id }))];
      if (items.length) await call('POST', '/qr/issue', { items }, who);
    });
  }

  /* ---------- تفضيلات القنوات (فتظهر رسائل واتساب/الإيميل في السجل) ---------- */
  await step('تفضيلات واتساب والإيميل', has("SELECT 1 FROM notify_prefs"), async () => {
    const cats = { approvals: { email: true, whatsapp: true }, trips: { email: false, whatsapp: true }, finance: { email: true, whatsapp: false }, alerts: { email: true, whatsapp: true }, account: { email: true, whatsapp: false } };
    for (const [who, phone] of [['client', '0551000001'], ['mgr', '0551000012'], ['finance', '0551000004'], ['carrier', '0552000010'], ['emp', '0551000011']])
      if (tok[who]) await call('PUT', '/me/notify-prefs', { email: true, whatsapp: true, whatsapp_phone: phone, categories: cats }, who);
  });

  /* ---------- المساعد والدعم الفني: محادثات وتذاكر بحالات مختلفة ---------- */
  await step('محادثات المساعد وتذاكر الدعم', has('SELECT 1 FROM support_tickets'), async () => {
    const t1 = await call('POST', '/assist/threads', {}, 'client');
    await call('POST', `/assist/threads/${t1.id}/messages`, { text: 'وين الصهريج؟' }, 'client');
    await call('POST', `/assist/threads/${t1.id}/messages`, { text: 'الصهريج تأخر عن موعده ساعة، أبي أكلم أحد من الدعم' }, 'client');
    const h1 = await call('POST', `/assist/threads/${t1.id}/messages`, { action: 'human' }, 'client');
    const t2 = await call('POST', '/assist/threads', {}, 'client2');
    await call('POST', `/assist/threads/${t2.id}/messages`, { text: 'كيف أرفع ملف المعدات بالإكسل؟' }, 'client2');
    await call('POST', `/assist/threads/${t2.id}/messages`, { action: 'human' }, 'client2');
    const t3 = await call('POST', '/assist/threads', {}, 'carrier');
    await call('POST', `/assist/threads/${t3.id}/messages`, { text: 'أبي فاتورة الشهر الماضي' }, 'carrier');
    await call('POST', `/assist/threads/${t3.id}/messages`, { action: 'human' }, 'carrier');
    const tickets = q.all('SELECT id, company_id FROM support_tickets ORDER BY created_at');
    const byCo = (co) => tickets.find((t) => t.company_id === co)?.id;
    if (byCo('co_cli1')) {
      await call('POST', `/admin/tickets/${byCo('co_cli1')}/reply`, { text: 'هلا م. عبدالرحمن، تواصلنا مع الناقل والصهريج على طريق الخرج ويصل خلال 40 دقيقة. تقدر تتابع موقعه مباشرة من صفحة الرحلة.', status: 'waiting_customer' }, 'admin');
      await call('GET', `/admin/tickets/${byCo('co_cli1')}/ai`, undefined, 'admin');
    }
    if (byCo('co_cli2')) {
      await call('POST', `/admin/tickets/${byCo('co_cli2')}/reply`, { text: 'من «الأصول ← استيراد من Excel» نزّل النموذج وعبّه ثم ارفعه؛ تظهر لك معاينة قبل الاعتماد وملف بالصفوف المرفوضة إن وجدت.', status: 'resolved' }, 'admin');
      await call('GET', `/admin/tickets/${byCo('co_cli2')}/ai`, undefined, 'admin');
    }
    if (byCo('co_car1')) await call('GET', `/admin/tickets/${byCo('co_car1')}/ai`, undefined, 'admin');
    void h1;
  });

  /* ---------- العُهد والطلبات والموافقات ---------- */
  await step('طلبات العُهد ومسارات الموافقة', !tok.emp || has("SELECT 1 FROM cx_requests WHERE company_id = 'co_cli1'"), async () => {
    const br = q.get("SELECT id FROM branches WHERE company_id = 'co_cli1' ORDER BY name LIMIT 1")?.id;
    // ١) عهدة جديدة: موافقة المدير ← تسليم من المستودع ← تأكيد الموظف
    const r1 = await call('POST', '/cx/requests', { type: 'custody_new', asset_type: 'laptop', spec: 'لابتوب للعمل الميداني', branch_id: br, reason: 'إدخال تقارير الصيانة من الموقع' }, 'emp');
    await call('POST', `/cx/requests/${r1.id}/decide`, { decision: 'approve', comment: 'موافق — يُسلَّم هذا الأسبوع' }, 'mgr');
    let lt = q.get("SELECT id, qr_token FROM cx_assets WHERE company_id = 'co_cli1' AND type = 'laptop' AND status = 'available' LIMIT 1");
    if (!lt) { await call('POST', '/cx/assets', { code: 'AST-LT-2201', name: 'لابتوب Dell Latitude 5440', type: 'laptop', branch_id: br, serial: 'DL5440-88213' }, 'client'); lt = q.get("SELECT id, qr_token FROM cx_assets WHERE code = 'AST-LT-2201'"); }
    const iss = await call('POST', `/cx/assets/${lt.qr_token || lt.id}/action`, { action: 'issue', request_id: r1.id, condition: 'جديد بالكرتون', accessories: 'شاحن، حقيبة', due_back_on: day(365), files: [await upload('store', '/cx/files', 'photo')] }, 'store');
    await call('POST', `/cx/asset-moves/${iss.id}/confirm`, { decision: 'confirm' }, 'emp');
    // ٢) طلب بانتظار موافقة المدير
    await call('POST', '/cx/requests', { type: 'custody_new', asset_type: 'phone', spec: 'جوال بنظام أندرويد مع شريحة بيانات', branch_id: br, reason: 'للتواصل مع السائقين في الموقع' }, 'emp');
    // ٣) طلب شراء أُعيد للتعديل بملاحظة
    const r3 = await call('POST', '/cx/requests', { type: 'purchase', branch_id: br, reason: 'غير متوفر بالمستودع', supplier: 'مؤسسة القطع الحديثة', lines: [{ description: 'بطارية 200 أمبير للمولد', qty: 2, unit_cost: 900 }] }, 'emp');
    await call('POST', `/cx/requests/${r3.id}/decide`, { decision: 'return', comment: 'أرفق عرض سعر من موردين على الأقل' }, 'mgr');
    // ٤) طلب مرفوض بسبب
    const r4 = await call('POST', '/cx/requests', { type: 'custody_new', asset_type: 'tablet', spec: 'جهاز لوحي', branch_id: br, reason: 'للعرض على العملاء' }, 'emp');
    await call('POST', `/cx/requests/${r4.id}/decide`, { decision: 'reject', comment: 'يوجد جهاز لوحي مشترك في مكتب المشروع' }, 'mgr');
    // ٥) تفويض الموافقات أثناء إجازة المدير
    const admM = memberOf('client1@fuelapp.demo', 'co_cli1');
    if (admM) await call('POST', '/cx/delegations', { to_membership_id: admM, starts_on: day(10), ends_on: day(17), reason: 'إجازة سنوية' }, 'mgr');
  });

  /* ---------- العمليات التشغيلية لدى الناقل: إيقافات، طلبات تفعيل، محاضر، موافقات الجوال ---------- */
  await step('الإيقافات وطلبات التفعيل لدى الناقل', !tok.disp || has("SELECT 1 FROM ops_holds WHERE company_id = 'co_car1'"), async () => {
    const reason = (kind) => q.get("SELECT id FROM ops_reasons WHERE company_id = 'co_car1' AND kind = ?", kind)?.id;
    const busy = new Set(q.all("SELECT vehicle_id v FROM trips WHERE vehicle_id IS NOT NULL AND status NOT IN ('delivered','closed','cancelled','rejected','under_review')").map((x) => x.v));
    const free = q.all("SELECT id FROM vehicles WHERE company_id = 'co_car1' ORDER BY id").map((x) => x.id).filter((id) => !busy.has(id));
    if (free[0]) await call('POST', '/ops/holds', { target_type: 'vehicle', target_id: free[0], reason_id: reason('workshop'), from_party: 'سائق الصهريج',
      details: { workshop_name: 'ورشة النخبة للشاحنات', work_order: 'WO-7781', meter_value: 182400, expected_exit: day(3) }, files: [await upload('disp', '/ops/files', 'photo')] }, 'disp');
    if (free[1]) {
      const acc = await call('POST', '/ops/holds', { target_type: 'vehicle', target_id: free[1], reason_id: reason('accident'),
        details: { accident_date: day(-6), accident_place: 'طريق الخرج', report_no: 'NJM-55120', processing: 'assessment' }, files: [await upload('disp', '/ops/files', 'photo')] }, 'disp');
      await call('POST', '/ops/requests', { hold_id: acc.id, note: 'تم الإصلاح والفحص الدوري', files: [await upload('disp', '/ops/files', 'readiness', PDF, 'fahs.pdf', 'application/pdf')] }, 'disp');
    }
    const drv = q.all("SELECT id FROM drivers WHERE company_id = 'co_car1' ORDER BY id").map((x) => x.id);
    if (drv[1] && tok.hr) await call('POST', '/ops/holds', { target_type: 'driver', target_id: drv[1], reason_id: reason('leave'), starts_at: day(5), ends_at: day(19),
      details: { leave_type: 'annual', note: 'إجازة سنوية معتمدة' }, files: [await upload('hr', '/ops/files', 'hr', PDF, 'leave.pdf', 'application/pdf')] }, 'hr');
    if (tok.carrier && tok.hr) {
      await call('PUT', '/ops/settings', { phone_consent: true }, 'carrier');
      const d0 = q.get("SELECT id, phone FROM drivers WHERE company_id = 'co_car1' AND phone IS NOT NULL ORDER BY id LIMIT 1");
      if (d0) await call('POST', '/ops/consents', { employee: `driver:${d0.id}`, phone: d0.phone }, 'hr');
    }
  });
  await step('إيقاف معدة لدى العميل مع محضر تسليم', !tok.client || has("SELECT 1 FROM ops_holds WHERE company_id = 'co_cli1'"), async () => {
    const a = q.get("SELECT id FROM assets WHERE company_id = 'co_cli1' ORDER BY id DESC LIMIT 1"); if (!a) return;
    const rid = q.get("SELECT id FROM ops_reasons WHERE company_id = 'co_cli1' AND kind = 'warehouse'")?.id;
    await call('POST', '/ops/holds', { target_type: 'asset', target_id: a.id, reason_id: rid, details: { warehouse_location: 'مستودع السلي', receiver_name: 'ماجد السبيعي', handed_at: new Date().toISOString(), condition: 'جيدة' }, files: [await upload('client', '/ops/files', 'photo')] }, 'client');
  });

  await step('طلب تفعيل معتمد لمعدة العميل', !tok.client || has("SELECT 1 FROM ops_requests WHERE company_id = 'co_cli1'"), async () => {
    const h = q.get("SELECT id, target_id FROM ops_holds WHERE company_id = 'co_cli1' AND status = 'open' ORDER BY created_at LIMIT 1"); if (!h) return;
    await call('POST', '/ops/handovers', { target_type: 'asset', target_id: h.target_id, direction: 'out', from_party: 'ماجد السبيعي', to_party: 'حمد الغامدي', condition: 'جيدة بعد الفحص', files: [await upload('client', '/ops/files', 'photo')] }, 'client');
    const rq = await call('POST', '/ops/requests', { hold_id: h.id, note: 'انتهى الفحص وعادت للموقع' }, 'client');
    await call('POST', `/ops/requests/${rq.id}/decide`, { decision: 'approve', note: 'جاهزة للتشغيل' }, 'client');
  });
  for (const [who, co, veh] of [['carrier2', 'co_car2', 'veh_5'], ['carrier5', 'co_car5', null]]) {
    await step(`إيقافات تشغيلية (${co})`, !tok[who] || has('SELECT 1 FROM ops_holds WHERE company_id = ?', co), async () => {
      const O = await import('./services/opstatus.js'); O.ensureReasons(co, 'carrier');
      const rid = (kind) => q.get('SELECT id FROM ops_reasons WHERE company_id = ? AND kind = ?', co, kind)?.id;
      const v = veh || q.get('SELECT id FROM vehicles WHERE company_id = ? ORDER BY id DESC LIMIT 1', co)?.id;
      if (v && rid('other')) await call('POST', '/ops/holds', { target_type: 'vehicle', target_id: v, reason_id: rid('other'), details: { reason_text: veh ? 'وثائق المركبة منتهية — بانتظار التجديد' : 'فحص دوري للصهريج', responsible: 'مدير الأسطول', review_date: day(7) } }, who);
      const d = q.get("SELECT id FROM drivers WHERE company_id = ? AND id NOT IN (SELECT driver_id FROM trips WHERE driver_id IS NOT NULL AND status NOT IN ('delivered','closed','cancelled','rejected','under_review')) ORDER BY id DESC LIMIT 1", co)?.id;
      if (d && rid('leave')) await call('POST', '/ops/holds', { target_type: 'driver', target_id: d, reason_id: rid('leave'), starts_at: day(8), ends_at: day(15), details: { leave_type: 'annual', note: 'إجازة سنوية' }, files: [await upload(who, '/ops/files', 'hr', PDF, 'leave.pdf', 'application/pdf')] }, who).catch((e) => log.push(`  (إجازة ${co}: ${e.message.slice(0, 90)})`));
    });
  }
  for (const [who, co, items] of [['carrier', 'co_car1', [['CAR-TB-01', 'جهاز لوحي لتطبيق السائق', 'tablet', 'SM-T505-0101'], ['CAR-TB-02', 'جهاز لوحي لتطبيق السائق', 'tablet', 'SM-T505-0102'], ['CAR-GPS-11', 'جهاز تتبع للصهريج', 'tracker', 'GT06-1101'], ['CAR-PH-21', 'جوال مسؤول الإسناد', 'phone', 'A55-2101']]],
    ['client2', 'co_cli2', [['SAF-LT-01', 'لابتوب مهندس الصيانة', 'laptop', 'HP-840-7731'], ['SAF-GN-02', 'مولد احتياطي 100 KVA', 'generator', 'CAT-100-2202'], ['SAF-TL-03', 'جهاز قياس اهتزاز', 'tool', 'VB-3303']]]]) {
    await step(`أصول وعُهد (${co})`, !tok[who] || has('SELECT 1 FROM cx_assets WHERE company_id = ?', co), async () => {
      for (const [code, name, type, serial] of items) await call('POST', '/cx/assets', { code, name, type, serial }, who);
      const a = q.get('SELECT id, qr_token FROM cx_assets WHERE company_id = ? ORDER BY code LIMIT 1', co);
      const to = q.get("SELECT id FROM memberships WHERE company_id = ? AND active = 1 AND role NOT IN ('driver') ORDER BY role DESC LIMIT 1", co)?.id;
      if (a && to) await call('POST', `/cx/assets/${a.qr_token || a.id}/action`, { action: 'issue', to_type: 'employee', to_id: to, condition: 'جديد', accessories: 'شاحن وغطاء' }, who);
    });
  }

  await step('طلب تفعيل لمركبة بعد الورشة (ناقلات الوسطى)', !tok.disp || has("SELECT 1 FROM ops_requests WHERE company_id = 'co_car1'"), async () => {
    const h = q.get("SELECT h.id, h.target_id FROM ops_holds h JOIN ops_reasons r ON r.id = h.reason_id WHERE h.company_id = 'co_car1' AND h.status = 'open' AND h.target_type = 'vehicle' AND r.kind = 'workshop' LIMIT 1"); if (!h) return;
    await call('POST', '/ops/handovers', { target_type: 'vehicle', target_id: h.target_id, direction: 'out', from_party: 'ورشة النخبة للشاحنات', to_party: 'نواف الشمري', condition: 'سليمة بعد الصيانة', meter_value: 182410, files: [await upload('disp', '/ops/files', 'photo')] }, 'disp');
    await call('POST', '/ops/requests', { hold_id: h.id, note: 'انتهت الصيانة — بانتظار اعتماد العودة للتشغيل', files: [await upload('disp', '/ops/files', 'maintenance_report', PDF, 'report.pdf', 'application/pdf')] }, 'disp');
  });
  await step('حركات المستودع (استلام أصناف)', !tok.store || has("SELECT 1 FROM cx_moves WHERE company_id = 'co_cli1'"), async () => {
    for (const [item, qty, cost] of [['itm_demo_flt', 24, 35], ['itm_demo_oil', 40, 22], ['itm_demo_brk', 6, 180]])
      if (has('SELECT 1 FROM cx_items WHERE id = ?', item)) await call('POST', '/cx/moves', { kind: 'receive', item_id: item, warehouse_id: 'wh_demo_1', qty, unit_cost: cost, note: 'توريد أمر الشراء PO-7781' }, 'store');
  });
  await step('طلبات تفعيل التتبع', has('SELECT 1 FROM tracking_requests'), async () => {
    const a = q.all("SELECT id FROM assets WHERE company_id = 'co_cli1' ORDER BY id DESC LIMIT 2");
    if (tok.client && a.length) await call('POST', '/tracking/requests', { targets: a.map((x) => `asset:${x.id}`), note: 'تتبع المعدات الثقيلة في موقع الخرج' }, 'client');
    const v = q.get("SELECT id FROM vehicles WHERE company_id = 'co_car2' ORDER BY id LIMIT 1");
    if (tok.carrier2 && v) await call('POST', '/tracking/requests', { targets: [`vehicle:${v.id}`], note: 'ربط جهاز تتبع الصهريج' }, 'carrier2');
  });
  await step('توحيد كلمة مرور الحساب المسجَّل حديثًا', !has("SELECT 1 FROM users WHERE email = 'sami@ofuq.demo'"), async () => {
    const { hashPassword } = await import('./auth.js');
    q.run("UPDATE users SET password_hash = ? WHERE email = 'sami@ofuq.demo'", hashPassword(DEMO_PASSWORD));
  });

  /* ---------- الفريق: دعوة معلقة ---------- */
  await step('دعوة عضو جديد للفريق', !tok.client || has("SELECT 1 FROM invitations"), async () => {
    await call('POST', '/team/invite', { email: 'nora.finance@alrasekh.demo', role: 'finance', name: 'نورة العتيبي' }, 'client');
  });

  /* ---------- النمو: كوبونات، دعوات، تسجيل شركة جديدة بانتظار المراجعة ---------- */
  await step('كوبونات الخصم', !tok.admin || has('SELECT 1 FROM promo_codes'), async () => {
    await call('POST', '/admin/promos', { code: 'WELCOME10', kind: 'percent', value: 10, max_uses: 200, note: 'خصم الترحيب للعملاء الجدد' }, 'admin');
    await call('POST', '/admin/promos', { code: 'FLEET250', kind: 'fixed', value: 250, max_uses: 50, note: 'حملة شركات الأساطيل' }, 'admin');
    await call('POST', '/admin/promos', { code: 'RAMADAN15', kind: 'percent', value: 15, max_uses: 100, note: 'حملة رمضان' }, 'admin');
  });
  await step('دعوات «إهدِ واكسب» وتسجيل عميل جديد', !tok.client || has('SELECT 1 FROM referral_visits'), async () => {
    const ref = await call('GET', '/referrals', undefined, 'client');
    const code = ref.code || ref.referral_code; if (!code) throw new Error('لا يوجد رمز دعوة');
    for (const v of ['dev-a1', 'dev-a2', 'dev-a3', 'dev-a4']) await call('POST', `/public/ref/${code}/visit`, { visitor: v });
    if (!has("SELECT 1 FROM users WHERE email = 'sami@ofuq.demo'"))
      { const reg = await call('POST', '/public/register', { type: 'client', company_name: 'مقاولات الأفق (تجريبي)', admin_name: 'سامي الدوسري', email: 'sami@ofuq.demo', password: DEMO_PASSWORD, city: 'الرياض', cr_number: '1010998877', ref: code, source: { utm_source: 'linkedin', utm_campaign: 'riyadh-contractors' } }); if (reg?.token) tok.reg = reg.token; }
  });

  /* ---------- صلاحية دعم فني مؤقتة لموظف الدعم ---------- */
  await step('صلاحية دعم مؤقتة على حساب عميل', !tok.admin || has('SELECT 1 FROM support_access'), async () => {
    const cat = await call('GET', '/admin/support/catalog', undefined, 'admin');
    const sup = q.get("SELECT id FROM users WHERE email = 'support1@fuelapp.demo'")?.id;
    const perms = cat.templates?.find((t) => t.key === 'view_only')?.perms || [];
    if (sup) await call('POST', `/admin/support-staff/${sup}/access`, { scope: 'company', company_id: 'co_cli1', perms, template: 'view_only', kind: 'temporary', days: 7, note: 'متابعة بلاغ تأخر الصهريج' }, 'admin');
  });

  await step('جلسة دعم فني داخل حساب عميل', !tok.support || has('SELECT 1 FROM support_sessions'), async () => {
    const s = await call('POST', '/admin/companies/co_cli1/support', { reason: 'متابعة بلاغ تأخر الصهريج', minutes: 30 }, 'support');
    tok.sup_s = s.token;
    for (const u of ['/me', '/trips', '/wallet']) await call('GET', u, undefined, 'sup_s').catch(() => {});
    await call('POST', '/support/end', {}, 'sup_s');
  });

  /* ---------- سجل الاستيراد: ملف أصول فيه صف مرفوض ---------- */
  await step('سجل استيراد ملف أصول', !tok.store || has("SELECT 1 FROM cx_assets WHERE code = 'AST-GN-301'"), async () => {
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('الأصول');
    ws.addRow(['رقم الأصل', 'اسم الأصل', 'النوع', 'الفرع', 'المشروع أو الموقع', 'الرقم التسلسلي']);
    const br = q.get("SELECT name FROM branches WHERE company_id = 'co_cli1' ORDER BY name LIMIT 1")?.name || '';
    [['AST-GN-301', 'مولد كهرباء 60 KVA', 'مولد', br, '', 'GN60-3301'], ['AST-TL-302', 'جهاز قياس ليزري', 'أداة', br, '', 'LZ-302'], ['AST-PH-303', 'جوال سامسونج A55', 'جوال', br, '', 'SM-A55-303'],
      ['AST-TR-304', 'جهاز تتبع GPS', 'جهاز تتبع', br, '', 'GPS-304'], ['', 'مكيف متنقل', 'أداة', br, '', '']].forEach((r) => ws.addRow(r));
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const fd = () => { const f = new FormData(); f.append('file', new Blob([buf]), 'أصول-فرع-الرياض.xlsx'); return f; };
    await call('POST', '/cx/import/assets/check', undefined, 'store', { form: fd() });
    await call('POST', '/cx/import/assets/commit', undefined, 'store', { form: fd() });
    await call('POST', '/assets/import/check', undefined, 'client', { form: (() => { const f = new FormData(); f.append('file', new Blob([buf]), 'معدات.xlsx'); return f; })() }).catch(() => {});
  });

  /* ---------- إرسال الرسائل المحاكاة الآن بدل انتظار المهمة الدورية ---------- */
  await step('إرسال رسائل القنوات (محاكاة)', false, async () => { const Msg = await import('./services/messaging.js'); await Msg.tick(); });

  // جلسات الدخول المؤقتة للتعبئة لا تبقى مفتوحة
  for (const t of Object.values(tok)) if (t) {
    const s = q.get('SELECT login_id FROM sessions WHERE token = ?', t);
    if (s?.login_id) q.run("UPDATE login_sessions SET ended_at = ?, end_reason = 'logout' WHERE id = ? AND ended_at IS NULL", now(), s.login_id);
    q.run('DELETE FROM sessions WHERE token = ?', t);
  }
  return log;
}
