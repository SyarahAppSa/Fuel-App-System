// «العمليات التشغيلية»: إيقاف المركبة بأكثر من سبب، إجازة السائق وتعارض الرحلات، طلبات إعادة التفعيل ومسار الاعتماد،
// منع التزويد، الصلاحيات المستقلة، المحاضر، التقرير وسجل التدقيق، وإقرار الجوال
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-ops-'));
process.env.FUELAPP_DB = path.join(tmp, 'ops.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
const { openDb, q, uid } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');
const O = await import('../server/services/opstatus.js');

let server, base; const tok = {};
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4a80000000049454e44ae426082', 'hex');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
before(async () => {
  openDb(); await seedDemo(); O.seedDemoOps(DEMO_PASSWORD);
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ carrier: 'carrier1@fuelapp.demo', disp: 'dispatch1@fuelapp.demo', hr: 'hr1@fuelapp.demo', client: 'client1@fuelapp.demo', client2: 'client2@fuelapp.demo', pm: 'pm1@fuelapp.demo', fuel: 'fuel1@fuelapp.demo' })) {
    const r = await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD });
    assert.equal(r.status, 200, e);
    tok[k] = r.body.token;
  }
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function call(method, url, body, who, { raw, form } = {}) {
  const h = {}; if (who) h.Authorization = 'Bearer ' + tok[who];
  let payload; if (form) payload = form; else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(base + url, { method, headers: h, body: payload });
  if (raw) return { status: r.status, buf: Buffer.from(await r.arrayBuffer()) };
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`); return r.body; };
const fail = (r, status, re, m = '') => { assert.equal(r.status, status, `${m} → ${JSON.stringify(r.body).slice(0, 300)}`); if (re) assert.match(r.body.error, re); return r.body; };
async function file(who, kind, buf = PNG, name = 'p.png', mime = 'image/png') {
  const fd = new FormData(); fd.append('file', new Blob([buf], { type: mime }), name);
  return { file_id: ok(await call('POST', '/ops/files', undefined, who, { form: fd }), 'رفع').file_id, kind };
}
const reasonId = (company, kind) => q.get('SELECT id FROM ops_reasons WHERE company_id = ? AND kind = ?', company, kind).id;
const iso = (h) => new Date(Date.now() + h * 3600e3).toISOString();
/** رحلة بانتظار الإسناد لدى الناقل (نسخة من رحلة قائمة بموعد مختلف) */
function cloneTrip(hoursFromNow, len = 8) {
  const src = q.get("SELECT * FROM trips WHERE number = 'FA-TRP-000004'");
  const id = uid('trp_'), num = 'FA-TRP-9' + String(Math.floor(Math.random() * 1e5)).padStart(5, '0');
  q.run(`INSERT INTO trips(id,number,order_id,company_id,carrier_id,status,planned_start,planned_end,window_start,window_end) VALUES (?,?,?,?,?,'awaiting_assignment',?,?,?,?)`, id, num, src.order_id, src.company_id, src.carrier_id, iso(hoursFromNow), iso(hoursFromNow + len), iso(hoursFromNow), iso(hoursFromNow + len));
  for (const st of q.all('SELECT * FROM trip_stops WHERE trip_id = ?', src.id)) {
    const cols = Object.keys(st).filter((c) => !['id', 'trip_id', 'delivered_ml', 'delivered_at', 'status', 'receipt_token', 'receiver_ack', 'receiver_ack_by', 'receiver_ack_at', 'arrived_at'].includes(c));
    q.run(`INSERT INTO trip_stops(id,trip_id,${cols.join(',')}) VALUES (?,?,${cols.map(() => '?').join(',')})`, uid('stp_'), id, ...cols.map((c) => st[c]));
  }
  return { id, number: num };
}
const notes = (company, re) => q.all('SELECT * FROM notifications WHERE company_id = ? ORDER BY id DESC', company).filter((n) => re.test(n.title + ' ' + (n.body || '')));

const S = {};
test('١) إيقاف المركبة بسبب الورشة ثم حادث: تبقى غير متاحة حتى يُغلق السببان', async () => {
  // تعرض الشاشة الأسباب الافتراضية ومسار اعتماد كل سبب
  const reasons = ok(await call('GET', '/ops/reasons', undefined, 'carrier'));
  assert.ok(reasons.some((r) => r.kind === 'workshop' && r.approver === 'ops' && r.required_docs.includes('maintenance_report')));
  // الحقول الإلزامية والصور
  fail(await call('POST', '/ops/holds', { target_type: 'vehicle', target_id: 'veh_1', reason_id: reasonId('co_car1', 'workshop'), details: { workshop_name: 'ورشة النخبة' } }, 'disp'), 400, /أكمل الحقول/);
  fail(await call('POST', '/ops/holds', { target_type: 'vehicle', target_id: 'veh_1', reason_id: reasonId('co_car1', 'workshop'), details: { workshop_name: 'ورشة النخبة', work_order: 'WO-7781', meter_value: 182400, expected_exit: new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10) } }, 'disp'), 400, /صور التسليم/);
  const ws = ok(await call('POST', '/ops/holds', { target_type: 'vehicle', target_id: 'veh_1', reason_id: reasonId('co_car1', 'workshop'), from_party: 'نواف الشمري',
    details: { workshop_name: 'ورشة النخبة', work_order: 'WO-7781', meter_value: 182400, expected_exit: new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10) }, files: [await file('disp', 'photo')] }, 'disp'), 'إيقاف الورشة');
  assert.equal(ws.status, 'open'); assert.ok(ws.handover?.no.startsWith('HND-'), 'محضر تسليم تلقائي للورشة');
  const acc = ok(await call('POST', '/ops/holds', { target_type: 'vehicle', target_id: 'veh_1', reason_id: reasonId('co_car1', 'accident'),
    details: { accident_date: new Date().toISOString().slice(0, 10), accident_place: 'طريق الخرج', report_no: 'NJM-55120', processing: 'assessment' }, files: [await file('disp', 'photo')] }, 'disp'), 'إيقاف الحادث');
  S.ws = ws; S.acc = acc;
  const p = ok(await call('GET', '/ops/profile/vehicle/veh_1', undefined, 'disp'));
  assert.equal(p.state.open, 2); assert.match(p.state.status_ar, /سببان|2 أسباب/);
  assert.ok(p.restrictions.some((r) => r.label === 'منع إسناد رحلات جديدة' && r.since));
  assert.equal(p.handovers[0].direction, 'in'); assert.equal(p.handovers[0].hold_no, ws.no);
  // مسؤول الإسناد يرى سبب عدم التوفر عند محاولة الإسناد
  const trip = cloneTrip(30); S.trip = trip;
  const r = fail(await call('POST', `/carrier/trips/${trip.id}/assign`, { vehicle_id: 'veh_1', driver_id: 'drv_1' }, 'disp'), 409, /ورشة النخبة/);
  assert.match(r.error, /حادث/);
});

test('٢) خروج الورشة: تقرير الصيانة إلزامي، ومسؤول الإسناد لا يعتمد، والاعتماد يغلق سبب الورشة وحده', async () => {
  fail(await call('POST', '/ops/requests', { hold_id: S.ws.id, note: 'انتهت الصيانة' }, 'disp'), 400, /تقرير الصيانة/);
  // محضر استلام بالجوال يرتبط تلقائيًا بسبب الورشة
  const hnd = ok(await call('POST', '/ops/handovers', { target_type: 'vehicle', target_id: 'veh_1', direction: 'out', from_party: 'ورشة النخبة', to_party: 'نواف الشمري', condition: 'سليمة بعد الصيانة', meter_value: 182410, files: [await file('disp', 'photo')] }, 'disp'));
  assert.equal(hnd.linked_hold.no, S.ws.no);
  const rq = ok(await call('POST', '/ops/requests', { hold_id: S.ws.id, note: 'انتهت الصيانة', files: [await file('disp', 'maintenance_report', PDF, 'report.pdf', 'application/pdf')] }, 'disp'));
  assert.ok(rq.no.startsWith('ACT-')); assert.equal(rq.approver, 'ops');
  fail(await call('POST', '/ops/requests', { hold_id: S.ws.id, files: [await file('disp', 'maintenance_report', PDF, 'r2.pdf', 'application/pdf')] }, 'disp'), 409, /معلق/);
  const list = ok(await call('GET', '/ops/requests?status=pending', undefined, 'carrier'));
  const row = list.find((x) => x.id === rq.id); assert.ok(row.can_decide); assert.equal(row.files[0].kind, 'maintenance_report'); assert.equal(row.handovers.length, 1);
  fail(await call('POST', `/ops/requests/${rq.id}/decide`, { decision: 'approve' }, 'disp'), 403, /اعتماد/);
  const d = ok(await call('POST', `/ops/requests/${rq.id}/decide`, { decision: 'approve', note: 'جاهزة تشغيليًا' }, 'carrier'));
  assert.equal(d.available, false); assert.equal(d.remaining.length, 1); assert.match(d.message, /حادث/);
  // لا تزال غير متاحة للإسناد، والسبب المتبقي يظهر لمسؤول الإسناد
  const r = fail(await call('POST', `/carrier/trips/${S.trip.id}/assign`, { vehicle_id: 'veh_1', driver_id: 'drv_1' }, 'disp'), 409);
  assert.match(r.error, /حادث/); assert.doesNotMatch(r.error, /ورشة/);
  const v = ok(await call('GET', '/carrier/vehicles', undefined, 'disp'));
  const v1 = (v.rows || v).find((x) => x.id === 'veh_1'); assert.equal(v1.ops_blockers.length, 1);
});

test('٣) إغلاق سبب الحادث يعيد المركبة للإسناد (اعتماد مدير الشركة ومستندات الجاهزية)', async () => {
  fail(await call('POST', '/ops/requests', { hold_id: S.acc.id }, 'disp'), 400, /مستندات الجاهزية/);
  const rq = ok(await call('POST', '/ops/requests', { hold_id: S.acc.id, note: 'تم الإصلاح والفحص الدوري', files: [await file('disp', 'readiness', PDF, 'fahs.pdf', 'application/pdf')] }, 'disp'));
  assert.equal(rq.approver, 'admin');
  fail(await call('POST', `/ops/requests/${rq.id}/decide`, { decision: 'approve' }, 'hr'), 403);
  fail(await call('POST', `/ops/requests/${rq.id}/decide`, { decision: 'reject' }, 'carrier'), 400, /سبب الرفض/);
  const d = ok(await call('POST', `/ops/requests/${rq.id}/decide`, { decision: 'approve' }, 'carrier'));
  assert.equal(d.available, true); assert.equal(d.remaining.length, 0);
  ok(await call('POST', `/carrier/trips/${S.trip.id}/assign`, { vehicle_id: 'veh_1', driver_id: 'drv_1' }, 'disp'), 'الإسناد بعد إغلاق السببين');
});

test('٤) إجازة سائق عليه رحلة قادمة: تنبيه التشغيل، منع الإسناد، تنبيه قرب العودة، وعودته بعد اعتماد الموارد البشرية', async () => {
  // drv_1 مسند الآن لرحلة بعد 30 ساعة؛ الموارد البشرية تجدول إجازة تغطيها
  const ry = (d) => new Date(Date.now() + 3 * 3600e3 + d * 864e5).toISOString().slice(0, 10); const from = ry(1), to = ry(4); // بتوقيت الرياض
  fail(await call('POST', '/ops/holds', { target_type: 'driver', target_id: 'drv_1', reason_id: reasonId('co_car1', 'leave'), starts_at: from, ends_at: to, details: { leave_type: 'annual' } }, 'disp'), 403, /الموارد البشرية/);
  const lv = ok(await call('POST', '/ops/holds', { target_type: 'driver', target_id: 'drv_1', reason_id: reasonId('co_car1', 'leave'), starts_at: from, ends_at: to, details: { leave_type: 'annual', note: 'إجازة سنوية معتمدة' }, files: [await file('hr', 'hr', PDF, 'leave.pdf', 'application/pdf')] }, 'hr'));
  assert.equal(lv.status, 'scheduled');
  assert.ok(lv.affected_trips.some((t) => t.number === S.trip.number), 'الرحلة المتعارضة');
  assert.ok(notes('co_car1', /تعارض إجازة السائق/).some((n) => n.role === 'dispatcher' && n.body.includes(S.trip.number)), 'تنبيه التشغيل مسبقًا');
  // مسؤول الإسناد يرى التوفر والتواريخ دون تفاصيل الموارد البشرية ومرفقاتها
  const pd = ok(await call('GET', '/ops/profile/driver/drv_1', undefined, 'disp'));
  const h = pd.holds.find((x) => x.id === lv.id);
  assert.equal(h.details, null); assert.equal(h.files.length, 0); assert.ok(h.expected_end);
  const ph = ok(await call('GET', '/ops/profile/driver/drv_1', undefined, 'hr'));
  assert.equal(ph.holds.find((x) => x.id === lv.id).details.note, 'إجازة سنوية معتمدة'); assert.equal(ph.holds.find((x) => x.id === lv.id).files.length, 1);
  const hrFile = ph.holds.find((x) => x.id === lv.id).files[0].file_id;
  assert.equal((await call('GET', `/files/${hrFile}`, undefined, 'disp', { raw: true })).status, 404, 'مرفق الموارد البشرية للمخولين فقط');
  assert.equal((await call('GET', `/files/${hrFile}`, undefined, 'hr', { raw: true })).status, 200);
  // رحلة جديدة خلال الإجازة: السائق غير متاح للإسناد
  const t2 = cloneTrip(50);
  fail(await call('POST', `/carrier/trips/${t2.id}/assign`, { vehicle_id: 'veh_3', driver_id: 'drv_1' }, 'disp'), 409, /إجازة/);
  // بدء الإجازة: «في إجازة — غير متاح للإسناد» حتى لأي رحلة لاحقة
  q.run('UPDATE ops_holds SET starts_at = ?, expected_end = ? WHERE id = ?', iso(-1), iso(20), lv.id);
  O.tick();
  const st = ok(await call('GET', '/ops/targets?type=driver', undefined, 'disp')).find((x) => x.id === 'drv_1');
  assert.equal(st.status, 'leave'); assert.equal(st.status_ar, 'في إجازة — غير متاح للإسناد');
  const t3 = cloneTrip(24 * 10);
  fail(await call('POST', `/carrier/trips/${t3.id}/assign`, { vehicle_id: 'veh_3', driver_id: 'drv_1' }, 'disp'), 409, /في إجازة — غير متاح للإسناد/);
  // قرب العودة (خلال 48 ساعة): تنبيه المسؤول لرفع طلب إعادة التفعيل، مرة واحدة
  assert.ok(notes('co_car1', /اقتربت عودة السائق/).length >= 1); const n1 = notes('co_car1', /اقتربت عودة السائق/).length; O.tick(); assert.equal(notes('co_car1', /اقتربت عودة السائق/).length, n1);
  // الطلب يرفعه المسؤول ويعتمده الموارد البشرية
  const rq = ok(await call('POST', '/ops/requests', { hold_id: lv.id, note: 'عاد من الإجازة' }, 'disp'));
  assert.equal(rq.approver, 'hr');
  fail(await call('POST', `/ops/requests/${rq.id}/decide`, { decision: 'approve' }, 'disp'), 403);
  const d = ok(await call('POST', `/ops/requests/${rq.id}/decide`, { decision: 'approve', note: 'مباشرة العمل' }, 'hr'));
  assert.equal(d.available, true);
  ok(await call('POST', `/carrier/trips/${t3.id}/assign`, { vehicle_id: 'veh_3', driver_id: 'drv_1' }, 'disp'), 'عاد السائق لقائمة المتاحين');
  S.leave = lv;
});

test('٥) لوحة الجاهزية، تقرير Excel وسجل التدقيق للعمليتين', async () => {
  const b = ok(await call('GET', '/ops/board', undefined, 'carrier'));
  const tile = (k) => b.tiles.find((t) => t.key === k);
  assert.equal(tile('eq_ready').value, tile('eq_ready').of); assert.equal(tile('leave').value, 0); assert.equal(tile('pending').value, 0);
  // كل رقم يفتح السجلات التي كوّنته
  const ready = ok(await call('GET', '/ops/targets?' + new URLSearchParams(tile('drv_ready').filter), undefined, 'carrier'));
  assert.equal(ready.length, tile('drv_ready').value);
  const x = await call('GET', '/ops/report?format=xlsx', undefined, 'carrier', { raw: true });
  assert.equal(x.status, 200);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.buf);
  const ws = wb.worksheets[0]; const rows = []; ws.eachRow((r) => rows.push(r.values.slice(1).map(String)));
  const head = rows[2]; const col = (n) => head.indexOf(n);
  const wsRow = rows.find((r) => r[0] === S.ws.no), accRow = rows.find((r) => r[0] === S.acc.no), lvRow = rows.find((r) => r[0] === S.leave.no);
  assert.ok(wsRow && accRow && lvRow);
  assert.equal(wsRow[col('سبب الإيقاف')], 'ورشة'); assert.equal(wsRow[col('صاحب الإجراء')], 'نواف الشمري'); assert.equal(wsRow[col('المعتمد')], 'سلطان العتيبي'); assert.match(wsRow[col('رقم طلب التفعيل')], /^ACT-/);
  assert.equal(lvRow[col('المعتمد')], 'ريم الحربي'); assert.equal(lvRow[col('الحالة')], 'مغلق'); assert.ok(Number(lvRow[col('المدة (ساعة)')]) >= 0);
  assert.equal(wb.worksheets[1].name, 'طلبات إعادة التفعيل');
  // سجل التدقيق على البروفايل
  const p = ok(await call('GET', '/ops/profile/vehicle/veh_1', undefined, 'carrier'));
  const acts = p.trail.map((t) => t.action);
  for (const a of ['ops.hold.create', 'ops.handover', 'ops.request.create', 'ops.request.approve']) assert.ok(acts.includes(a), a);
  const pd = ok(await call('GET', '/ops/profile/driver/drv_1', undefined, 'carrier'));
  for (const a of ['ops.hold.schedule', 'ops.hold.start', 'ops.return.reminder', 'ops.request.approve']) assert.ok(pd.trail.map((t) => t.action).includes(a), a);
  // سجل نشاط المستخدمين يحتوي الإجراءات
  assert.ok(q.get("SELECT 1 FROM activity_log WHERE category = 'ops' AND action LIKE '%طلب إعادة تفعيل%'"));
});

test('٦) العميل: سبب الإيقاف يوقف التزويد عبر NFC وQR، والصلاحيات المستقلة لكل إجراء ونطاقه', async () => {
  const a = q.get("SELECT id, code FROM assets WHERE company_id = 'co_cli1' AND code = 'EX-336-01'");
  const other = q.get("SELECT id FROM assets WHERE company_id = 'co_cli1' AND id <> ? ORDER BY code LIMIT 1", a.id);
  // مدير الشركة يقصر مدير المشروع على معدة واحدة: عرض وإيقاف فقط
  const g = ok(await call('GET', '/ops/grants', undefined, 'client'));
  const pm = g.members.find((m) => m.email === 'pm1@fuelapp.demo');
  ok(await call('PUT', `/ops/grants/${pm.id}`, { perms: ['view', 'suspend'], targets: [`asset:${a.id}`] }, 'client'));
  fail(await call('POST', '/ops/holds', { target_type: 'asset', target_id: other.id, reason_id: reasonId('co_cli1', 'other'), details: { reason_text: 'فحص', responsible: 'م. خالد', review_date: '2027-01-10' } }, 'pm'), 403, /خارج نطاق/);
  const h = ok(await call('POST', '/ops/holds', { target_type: 'asset', target_id: a.id, reason_id: reasonId('co_cli1', 'warehouse'),
    details: { warehouse_location: 'مستودع السلي', receiver_name: 'ماجد', handed_at: new Date().toISOString(), condition: 'جيدة' }, files: [await file('pm', 'photo')] }, 'pm'));
  fail(await call('POST', '/ops/requests', { hold_id: h.id }, 'pm'), 403, /رفع طلب تفعيل/);
  const auth = ok(await call('POST', '/fuelings/authorize', { uid: '04A1B2C3D4E501', source_type: 'tank', source_id: 'tnk_1', quantity_liters: 50 }, 'fuel'));
  assert.equal(auth.authorized, false); assert.ok(auth.reasons.some((r) => r.code === 'asset_suspended' && /التزويد موقوف/.test(r.msg)));
  const qr = ok(await call('POST', '/fuelings/authorize', { asset_id: a.id, verification: 'qr', source_type: 'tank', source_id: 'tnk_1', quantity_liters: 50 }, 'fuel'));
  assert.ok(qr.reasons.some((r) => r.code === 'asset_suspended'));
  const p = ok(await call('GET', `/ops/profile/asset/${a.id}`, undefined, 'client'));
  assert.ok(p.restrictions.some((r) => r.label === 'منع التزويد عبر QR وNFC'));
  // سبب لا يوقف التزويد حسب إعداد الشركة
  const otherReason = q.get("SELECT * FROM ops_reasons WHERE company_id = 'co_cli1' AND kind = 'other'"); assert.equal(otherReason.blocks_fueling, 0);
  // الاستلام من المستودع بمحضر، ثم الاعتماد يعيد التزويد
  ok(await call('POST', '/ops/handovers', { target_type: 'asset', target_id: a.id, direction: 'out', from_party: 'ماجد', to_party: 'حمد الغامدي', condition: 'جيدة', files: [await file('client', 'photo')] }, 'client'));
  const rq = ok(await call('POST', '/ops/requests', { hold_id: h.id }, 'client'), 'المحضر يكفي كمستند مطلوب');
  ok(await call('POST', `/ops/requests/${rq.id}/decide`, { decision: 'approve' }, 'client'));
  const auth2 = ok(await call('POST', '/fuelings/authorize', { uid: '04A1B2C3D4E501', source_type: 'tank', source_id: 'tnk_1', quantity_liters: 50 }, 'fuel'));
  assert.ok(!auth2.reasons.some((r) => r.code === 'asset_suspended'));
  // عزل الشركات
  fail(await call('GET', `/ops/profile/asset/${a.id}`, undefined, 'client2'), 404);
  assert.ok(!ok(await call('GET', '/ops/targets', undefined, 'client2')).some((t) => t.id === a.id));
});

test('٧) إقرار الجوال الإلكتروني: اختياري، للمخولين، بلا رمز سري في التقرير', async () => {
  fail(await call('POST', '/ops/consents', { employee: 'driver:drv_1', phone: '0552000001' }, 'carrier'), 409, /فعّل/);
  fail(await call('GET', '/ops/consents', undefined, 'disp'), 403);
  ok(await call('PUT', '/ops/settings', { phone_consent: true }, 'carrier'));
  const c = ok(await call('POST', '/ops/consents', { employee: 'driver:drv_1', phone: '0552000001' }, 'hr'));
  const token = c.link.split('/').pop();
  const pub = ok(await call('GET', `/public/consent/${token}`));
  assert.equal(pub.phone_masked, '055••••001'); assert.ok(pub.valid);
  fail(await call('POST', `/public/consent/${token}/accept`, { phone_last4: '9999', agree: true }), 400, /لا تطابق/);
  ok(await call('POST', `/public/consent/${token}/accept`, { phone_last4: '0001', agree: true }));
  const list = ok(await call('GET', '/ops/consents', undefined, 'hr'));
  const row = list.rows.find((r) => r.no === c.no); assert.equal(row.status, 'accepted'); assert.ok(row.accepted_at);
  const x = await call('GET', '/ops/consents/export', undefined, 'carrier', { raw: true }); assert.equal(x.status, 200);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.buf); const head = wb.worksheets[0].getRow(3).values.join('|');
  assert.doesNotMatch(head, /رمز|PIN/i);
});
