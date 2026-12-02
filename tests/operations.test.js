// إعادة الهيكلة: الملخص الصباحي، توقع النفاد، الطلبات المتكررة، المعدات والحدود والصيانة، الميزانيات،
// تقويم الأسطول، مواعيد دخول الموقع، كشف مستحقات الناقل، سجل الشحنة، والمالية بالمطابقة الثلاثية
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-ops-'));
process.env.FUELAPP_DB = path.join(tmp, 'ops.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');
const { sampleAramcoPdf, makePng } = await import('../server/samples.js');

let server, base; const tok = {}; const S = {};
const day = (n) => new Date(Date.now() + n * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
let opn = 0; const op = () => `op_ops_${++opn}`;
before(async () => {
  openDb(); await seedDemo();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ client: 'client1@fuelapp.demo', procure: 'procure1@fuelapp.demo', sup: 'fuel1@fuelapp.demo', other: 'client2@fuelapp.demo', car1: 'carrier1@fuelapp.demo', car2: 'carrier2@fuelapp.demo', driver: 'driver1@fuelapp.demo' }))
    tok[k] = (await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD })).body.token;
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function call(method, url, body, who, form, raw) {
  const headers = {}; if (who) headers.Authorization = 'Bearer ' + tok[who];
  let payload; if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(base + url, { method, headers, body: payload });
  if (raw) return { status: r.status, buf: Buffer.from(await r.arrayBuffer()) };
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const xlsx = async (buf) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf); return wb; };

test('الملخص الصباحي يختلف حسب الدور ويقود إلى الصفحة المعنية', async () => {
  const c = ok(await call('GET', '/briefing', undefined, 'client'));
  assert.ok(c.greeting && c.items.length);
  assert.ok(c.items.every((i) => i.link && i.title && ['bad', 'warn', 'info', 'good'].includes(i.tone)));
  assert.ok(c.items.some((i) => i.link === '/recurring'), 'طلب متكرر مستحق في البيانات التجريبية');
  const k = ok(await call('GET', '/briefing', undefined, 'car1'));
  assert.ok(k.items.some((i) => i.link === '/calendar'));
  assert.ok(!k.items.some((i) => i.link === '/finance'), 'الناقل لا يرى مالية العميل');
  const d = ok(await call('GET', '/briefing', undefined, 'driver'));
  assert.deepEqual(d.items, []);
});

test('توقع النفاد: أيام متبقية، الرحلات القادمة تُحتسب، وكمية مقترحة بالألف لتر', async () => {
  // صرف كثيف من الخزان يجعل المخزون حرجًا
  const t0 = ok(await call('GET', '/forecast', undefined, 'client')).find((t) => t.id === 'tnk_1');
  assert.ok(t0.book_ml > 0 && t0.capacity_ml > 0);
  const dropMl = t0.book_ml - 6_000_000; // يبقى 6,000 لتر (تحت حد الطلب 8,000)
  q.run("INSERT INTO fuel_movements(id,company_id,kind,tank_id,quantity_ml,status,note,effective_at) VALUES ('mv_test_drop','co_cli1','issue','tnk_1',?, 'approved','اختبار', ?)", -dropMl, new Date(Date.now() - 2 * 864e5).toISOString());
  const t = ok(await call('GET', '/forecast', undefined, 'client')).find((x) => x.id === 'tnk_1');
  assert.equal(t.book_ml, 6_000_000);
  assert.ok(t.daily_ml > 0 && t.days_left != null);
  assert.ok(['critical', 'order_now'].includes(t.level) || t.incoming_ml > 0, t.level);
  assert.equal(t.suggest_ml % 1_000_000, 0, 'بالألف لتر');
  assert.ok(t.book_ml + t.incoming_ml + t.suggest_ml <= t.capacity_ml * 0.9, 'لا تتجاوز 90٪ من السعة مع القادم');
  assert.equal((await call('GET', '/forecast', undefined, 'car1')).status, 403, 'للعميل فقط');
  assert.ok(!ok(await call('GET', '/forecast', undefined, 'other')).some((x) => x.id === 'tnk_1'), 'عزل الشركات');
  S.fc = t;
});

test('الطلب المتكرر: إنشاء، تعبئة النموذج، الطلب يقدّم الموعد، تخطٍ وإيقاف', async () => {
  assert.equal((await call('POST', '/recurring', { site_id: 'sit_1', mode: 'tank', tank_id: 'tnk_1', loading_point_id: 'lp_ryd', quantity_liters: 80000, every_days: 7, next_date: day(2) }, 'procure')).status, 400, 'أكبر من سعة الخزان');
  assert.equal((await call('POST', '/recurring', { site_id: 'sit_1', mode: 'tank', tank_id: 'tnk_1', loading_point_id: 'lp_ryd', quantity_liters: 10000, every_days: 7, next_date: day(-1) }, 'procure')).status, 400, 'موعد في الماضي');
  const r = ok(await call('POST', '/recurring', { site_id: 'sit_1', mode: 'tank', tank_id: 'tnk_1', loading_point_id: 'lp_ryd', quantity_liters: 12000, every_days: 7, next_date: day(1), carrier_id: 'co_car1', window_start: '07:00', window_end: '13:00' }, 'procure'));
  const list = ok(await call('GET', '/recurring', undefined, 'procure'));
  const mine = list.find((x) => x.id === r.id); assert.equal(mine.due, true); assert.equal(mine.carrier_name, 'ناقلات الوسطى (تجريبي)');
  const pre = ok(await call('GET', `/recurring/${r.id}/prefill`, undefined, 'procure'));
  assert.equal(pre.stops[0].quantity_liters, 12000); assert.equal(pre.stops[0].tank_id, 'tnk_1'); assert.equal(pre.date, day(1)); assert.equal(pre.carrier_id, 'co_car1');
  // إرسال الطلب من الجدول
  const fd = new FormData(); fd.append('file', new Blob([sampleAramcoPdf({ docNumber: 'SA-OPS-0001', lpCode: 'RBP', lpName: 'Riyadh', liters: 60000, issue: day(0), valid: day(40) })], { type: 'application/pdf' }), 'd.pdf');
  const d = ok(await call('POST', '/documents', undefined, 'client', fd));
  ok(await call('POST', `/documents/${d.id}/approve`, { doc_number: 'SA-OPS-0001', loading_point_id: 'lp_ryd', product: 'diesel', quantity_liters: 60000 }, 'client'));
  S.doc = d.id;
  const o = ok(await call('POST', '/orders', { route_price_id: 'rp_c1_ryd', aramco_document_id: d.id, recurring_id: r.id, date: pre.date, window_start: pre.window_start, window_end: pre.window_end, stops: pre.stops }, 'procure'));
  Object.assign(S, { order: o.order_id, trip: o.trip_id, rec: r.id });
  const after = ok(await call('GET', '/recurring', undefined, 'procure')).find((x) => x.id === r.id);
  assert.equal(after.next_date, day(8)); assert.ok(after.last_order_number); assert.equal(q.get('SELECT recurring_id FROM orders WHERE id = ?', o.order_id).recurring_id, r.id);
  // التوقع يحتسب الطلب القادم
  const fc = ok(await call('GET', '/forecast', undefined, 'client')).find((x) => x.id === 'tnk_1');
  assert.ok(fc.incoming.some((x) => x.id === o.trip_id)); assert.ok(fc.incoming_ml >= 12_000_000);
  ok(await call('POST', `/recurring/${r.id}/skip`, {}, 'procure'));
  assert.equal(ok(await call('GET', '/recurring', undefined, 'procure')).find((x) => x.id === r.id).next_date, day(15));
  ok(await call('POST', `/recurring/${r.id}/pause`, {}, 'procure'));
  assert.equal(ok(await call('GET', '/recurring', undefined, 'procure')).find((x) => x.id === r.id).due, false);
  assert.equal((await call('POST', `/recurring/${r.id}/resume`, {}, 'other')).status, 404, 'عزل الشركات');
  assert.equal((await call('POST', '/recurring', { site_id: 'sit_1', mode: 'direct', loading_point_id: 'lp_ryd', quantity_liters: 1000, every_days: 7, next_date: day(2) }, 'other')).status, 400, 'موقع ليس للشركة الثانية');
});

test('حدود التعبئة لكل معدة تُطبّق لحظة قراءة NFC', async () => {
  assert.equal((await call('PUT', '/assets/ast_1/limits', { per_tx_limit_liters: 800, daily_limit_liters: 500 }, 'client')).status, 400, 'حد العملية أكبر من اليومي');
  ok(await call('PUT', '/assets/ast_1/limits', { per_tx_limit_liters: 150, daily_limit_liters: 600, monthly_limit_liters: 9000 }, 'client'));
  assert.equal((await call('PUT', '/assets/ast_1/limits', { per_tx_limit_liters: 1 }, 'other')).status, 404);
  const r = await call('POST', '/fuelings/authorize', { uid: '04A1B2C3D4E501', source_type: 'tank', source_id: 'tnk_1', quantity_liters: 200 }, 'sup');
  assert.ok(r.body.reasons.some((x) => x.code === 'per_tx_limit'), 'تجاوز حد العملية الجديد');
  const eq = ok(await call('GET', '/equipment', undefined, 'client')).rows.find((x) => x.id === 'ast_1');
  assert.equal(eq.per_tx_limit_ml, 150_000); assert.equal(eq.monthly_limit_ml, 9_000_000);
});

test('المعدات: معدل الاستهلاك من العداد، الشذوذ مقابل المماثلة، والصيانة المستحقة', async () => {
  const b = ok(await call('GET', '/equipment', undefined, 'client'));
  const ex = b.rows.find((x) => x.code === 'EX-336-01');
  assert.equal(ex.rate_unit, 'لتر/ساعة'); assert.ok(ex.rate > 0 && ex.rate_sample >= 3);
  assert.ok(ex.maintenance_due.length, 'خطة الصيانة المجهزة مستحقة');
  // رفع استهلاك المعدة بقراءات متقاربة → شذوذ
  const base = ex.meter;
  for (let i = 1; i <= 4; i++) q.run(`INSERT INTO fuelings(id,number,company_id,asset_id,verification,source_type,tank_id,operator_user_id,quantity_ml,meter_type,meter_value,project_id,site_id,product,status,client_op_id,created_at)
    VALUES (?,?, 'co_cli1','ast_1','nfc','tank','tnk_1',(SELECT id FROM users WHERE email='fuel1@fuelapp.demo'),?, 'hours', ?, 'prj_1','sit_1','diesel','approved',?,?)`, 'fl_anom' + i, 'FA-FUEL-T' + i, 400_000, base + i * 2, op(), new Date(Date.now() - (5 - i) * 3600e3).toISOString());
  const b2 = ok(await call('GET', '/equipment', undefined, 'client'));
  const ex2 = b2.rows.find((x) => x.code === 'EX-336-01');
  assert.ok(ex2.rate > ex.rate); assert.equal(ex2.anomaly, true); assert.ok(ex2.flags.some((f) => f.includes('أعلى')));
  assert.ok(b2.summary.anomalies >= 1);
  // خطة صيانة جديدة وتنفيذها
  const m0 = ok(await call('GET', '/assets/ast_1/maintenance', undefined, 'client'));
  assert.ok(m0.plans.length >= 2); assert.equal(m0.meter, base + 8);
  assert.equal((await call('POST', '/assets/ast_1/maintenance', { title: '', every_value: 0 }, 'client')).status, 400);
  const plan = m0.plans.find((p) => p.remaining <= p.every_value * 0.1);
  ok(await call('POST', `/maintenance/${plan.id}/done`, { meter_value: base + 8, note: 'زيت وفلاتر' }, 'client'));
  const m1 = ok(await call('GET', '/assets/ast_1/maintenance', undefined, 'client'));
  assert.equal(m1.plans.find((p) => p.id === plan.id).remaining, plan.every_value); assert.equal(m1.events[0].title, plan.title);
  assert.equal((await call('POST', `/maintenance/${plan.id}/done`, { meter_value: 1 }, 'client')).status, 400, 'قراءة أقل من آخر صيانة');
  assert.equal((await call('GET', '/assets/ast_1/maintenance', undefined, 'other')).status, 404);
});

test('الميزانيات: المطلوب ≥ المستلم، والمصروف يطابق سجل التزويد', async () => {
  const b = ok(await call('GET', '/budgets', undefined, 'client'));
  const p = b.find((x) => x.id === 'prj_1');
  const issued = q.get("SELECT COALESCE(SUM(quantity_ml),0) s FROM fuelings WHERE project_id = 'prj_1' AND status = 'approved'").s;
  assert.equal(p.issued_ml, issued); assert.equal(p.remaining_ml, p.budget_ml - issued);
  assert.ok(p.requested_ml >= p.received_ml); assert.ok(p.top_assets.length);
  assert.equal(p.budget_pct, Math.round(issued / p.budget_ml * 100));
});

test('الناقل يقبل ويسند، ثم موعد دخول الموقع: ساعات الاستلام والسعة والعزل', async () => {
  ok(await call('POST', `/carrier/trips/${S.trip}/accept`, {}, 'car1'));
  ok(await call('POST', `/carrier/trips/${S.trip}/assign`, { vehicle_id: 'veh_1', driver_id: 'drv_1' }, 'car1'));
  const t = ok(await call('GET', '/trips/' + S.trip, undefined, 'client'));
  const stop = t.stops[0]; S.stop = stop.id;
  q.run("UPDATE sites SET receiving_hours = '06:00 – 18:00', max_trucks_per_hour = 1 WHERE id = 'sit_1'");
  const sl = ok(await call('GET', `/sites/sit_1/slots?date=${day(1)}`, undefined, 'client'));
  assert.equal(sl.slots.length, 12); assert.equal(sl.slots[0].hour, '06:00');
  const nine = sl.slots.find((s) => s.hour === '09:00');
  assert.equal((await call('POST', `/trips/${S.trip}/stops/${stop.id}/slot`, { start: `${day(1)}T20:00:00+03:00` }, 'car1')).status, 400, 'خارج ساعات الاستلام');
  ok(await call('POST', `/trips/${S.trip}/stops/${stop.id}/slot`, { start: nine.start }, 'car1'));
  assert.equal(ok(await call('GET', '/trips/' + S.trip, undefined, 'driver')).stops[0].slot_start, nine.start, 'السائق يرى الموعد');
  const after = ok(await call('GET', `/sites/sit_1/slots?date=${day(1)}`, undefined, 'client')).slots.find((s) => s.hour === '09:00');
  assert.equal(after.used, 1); assert.equal(after.free, 0); assert.equal(after.trips[0].trip_id, S.trip);
  // ساعة ممتلئة لرحلة أخرى
  const o2 = ok(await call('POST', '/orders', { route_price_id: 'rp_c1_ryd', aramco_document_id: S.doc, date: day(1), stops: [{ site_id: 'sit_1', mode: 'tank', tank_id: 'tnk_1', quantity_liters: 3000 }] }, 'procure'));
  const s2 = ok(await call('GET', '/trips/' + o2.trip_id, undefined, 'client')).stops[0];
  assert.equal((await call('POST', `/trips/${o2.trip_id}/stops/${s2.id}/slot`, { start: sl.slots[5].start }, 'client')).status, 409, 'قبل قبول الناقل لا حجز');
  ok(await call('POST', `/carrier/trips/${o2.trip_id}/accept`, {}, 'car1'));
  const full = await call('POST', `/trips/${o2.trip_id}/stops/${s2.id}/slot`, { start: nine.start }, 'client');
  assert.equal(full.status, 409); assert.match(full.body.error, /ممتلئة/, 'الساعة ممتلئة');
  ok(await call('POST', `/trips/${o2.trip_id}/stops/${s2.id}/slot`, { start: sl.slots.find((s) => s.hour === '10:00').start }, 'client'));
  assert.equal((await call('POST', `/trips/${S.trip}/stops/${stop.id}/slot`, { start: nine.start }, 'car2')).status, 404, 'ناقل آخر');
  assert.equal((await call('GET', '/sites/sit_1/slots', undefined, 'other')).status, 404, 'عميل آخر');
  ok(await call('POST', `/trips/${o2.trip_id}/cancel`, { reason: 'تنظيف' }, 'procure'));
});

test('تقويم الأسطول يعرض الرحلة على صهريجها ويومها', async () => {
  const c = ok(await call('GET', `/carrier/calendar?from=${day(0)}&days=7`, undefined, 'car1'));
  assert.equal(c.days.length, 7);
  const v = c.vehicles.find((x) => x.id === 'veh_1');
  assert.ok(v.days.find((d) => d.date === day(1)).trips.some((t) => t.id === S.trip));
  assert.ok(c.drivers.find((d) => d.id === 'drv_1').days.find((d) => d.date === day(1)).trips.some((t) => t.id === S.trip));
  assert.ok(c.utilization.find((u) => u.date === day(1)).busy >= 1);
  assert.equal((await call('GET', '/carrier/calendar', undefined, 'client')).status, 403);
  assert.ok(!ok(await call('GET', `/carrier/calendar?from=${day(0)}`, undefined, 'car2')).vehicles.some((x) => x.id === 'veh_1'), 'عزل الناقلين');
});

test('التنفيذ والتسليم ثم التعبئة من الخزان: سجل الشحنة من المستند حتى المعدة', async () => {
  const photo = async (kind, stop) => { const fd = new FormData(); fd.append('photo', new Blob([makePng(60, 40)], { type: 'image/png' }), kind + '.png'); fd.append('kind', kind); if (stop) fd.append('stop_id', stop); fd.append('client_op_id', op()); ok(await call('POST', `/driver/trips/${S.trip}/photos`, undefined, 'driver', fd), kind); };
  for (const to of ['to_loading', 'at_loading']) ok(await call('POST', `/driver/trips/${S.trip}/advance`, { to, client_op_id: op() }, 'driver'));
  await photo('before_loading');
  ok(await call('POST', `/driver/trips/${S.trip}/advance`, { to: 'loaded', loaded_liters: 12000, client_op_id: op() }, 'driver'));
  await photo('after_loading');
  ok(await call('POST', `/driver/trips/${S.trip}/advance`, { to: 'to_delivery', client_op_id: op() }, 'driver'));
  ok(await call('POST', `/driver/trips/${S.trip}/advance`, { to: 'at_site', client_op_id: op() }, 'driver'));
  await photo('before_unloading', S.stop);
  ok(await call('POST', `/driver/trips/${S.trip}/stops/${S.stop}/deliver`, { delivered_liters: 11900, client_op_id: op() }, 'driver'));
  await photo('after_unloading', S.stop);
  const token = q.get('SELECT receipt_token FROM trip_stops WHERE id = ?', S.stop).receipt_token;
  ok(await call('POST', '/public/receipt/' + token, { ack: 'confirmed', name: 'ماجد السبيعي' }));
  // تعبئة معدة من الخزان بعد الاستلام
  q.run("UPDATE assets SET per_tx_limit_ml = NULL, daily_limit_ml = NULL, monthly_limit_ml = NULL WHERE id = 'ast_2'");
  const f = ok(await call('POST', '/fuelings', { client_op_id: op(), uid: '04A1B2C3D4E502', source_type: 'tank', source_id: 'tnk_1', quantity_liters: 150, meter_value: 9999 }, 'sup'));
  const ch = ok(await call('GET', `/trips/${S.trip}/chain`, undefined, 'client'));
  const stages = ch.events.map((e) => e.stage);
  for (const s of ['document', 'order', 'offer', 'assignment', 'execution', 'proof', 'delivery', 'inventory', 'fueling'])
    assert.ok(stages.includes(s), 'مرحلة ' + s);
  assert.ok(stages.indexOf('document') < stages.indexOf('delivery') && stages.indexOf('delivery') < stages.lastIndexOf('fueling'), 'التسلسل');
  assert.ok(ch.events.some((e) => e.fueling_id === f.id), 'التعبئة الجديدة ضمن السلسلة');
  assert.equal(ch.totals.delivered_ml, 11_900_000); assert.equal(ch.totals.loaded_ml, 12_000_000); assert.equal(ch.totals.authorized_ml, 60_000_000);
  assert.equal(ch.events.filter((e) => e.stage === 'proof').length, 4);
  const kc = ok(await call('GET', `/trips/${S.trip}/chain`, undefined, 'car1'));
  assert.ok(!kc.events.some((e) => e.stage === 'fueling' || e.stage === 'finance'), 'الناقل لا يرى تعبئة معدات العميل ولا فواتيره');
  assert.equal((await call('GET', `/trips/${S.trip}/chain`, undefined, 'other')).status, 404);
  assert.equal((await call('GET', `/trips/${S.trip}/chain`, undefined, 'car2')).status, 404);
});

test('كشف مستحقات الناقل لكل رحلة + Excel بنفس الأرقام', async () => {
  const st = ok(await call('GET', '/carrier/statement', undefined, 'car1'));
  const row = st.rows.find((r) => r.trip_id === S.trip);
  assert.ok(row, 'الرحلة المسلّمة في الكشف'); assert.equal(row.delivered_ml, 11_900_000); assert.equal(row.receipt_ar, 'مؤكد');
  assert.equal(row.amount_halalas, q.get('SELECT amount_halalas FROM carrier_settlements WHERE trip_id = ?', S.trip).amount_halalas);
  assert.equal(st.totals.earned_halalas, st.rows.reduce((a, r) => a + r.amount_halalas, 0));
  assert.equal(st.totals.earned_halalas, st.totals.paid_halalas + st.totals.due_halalas);
  const x = await call('GET', '/carrier/statement?format=xlsx', undefined, 'car1', undefined, true);
  assert.equal(x.status, 200);
  const ws = (await xlsx(x.buf)).worksheets[0]; let total = 0, rows = 0;
  ws.eachRow((r, i) => { if (i > 3) { total += Number(r.values[8]) || 0; rows++; } });
  assert.equal(rows, st.rows.length); assert.equal(Math.round(total * 100), st.totals.earned_halalas);
  assert.ok(!ok(await call('GET', '/carrier/statement', undefined, 'car2')).rows.some((r) => r.trip_id === S.trip), 'عزل الناقلين');
  assert.equal((await call('GET', '/carrier/statement', undefined, 'client')).status, 403);
});

test('المالية: الفاتورة مطابقة ثلاثيًا، وأي فرق كمية يظهر للمراجعة، والتصدير بنفس الأرقام', async () => {
  const f = ok(await call('GET', '/finance', undefined, 'client'));
  const inv = f.rows.find((r) => r.trip_id === S.trip);
  assert.ok(inv); assert.equal(inv.expected_transport_halalas, inv.transport_halalas, 'الأجرة = السعر المتفق');
  assert.equal(inv.requested_ml, 12_000_000); assert.equal(inv.delivered_ml, 11_900_000);
  assert.equal(inv.match, 'review'); assert.ok(inv.issues.some((i) => i.includes('فرق كمية')), 'فرق 100 لتر (0.8٪)');
  assert.equal(f.totals.total_halalas, f.rows.reduce((a, r) => a + r.total_halalas, 0));
  assert.equal(f.totals.outstanding_halalas, f.totals.total_halalas - f.totals.paid_halalas);
  assert.equal(f.totals.matched + f.totals.review, f.totals.invoices);
  const x = await call('GET', '/finance?format=xlsx', undefined, 'client', undefined, true);
  const ws = (await xlsx(x.buf)).worksheets[0]; let total = 0, n = 0;
  ws.eachRow((r, i) => { if (i > 3) { total += Math.round((Number(r.values[14]) || 0) * 100); n++; } });
  assert.equal(n, f.rows.length); assert.equal(total, f.totals.total_halalas);
  assert.equal((await call('GET', '/finance', undefined, 'procure')).status, 403, 'المشتريات بلا صلاحية مالية');
  assert.ok(!ok(await call('GET', '/finance', undefined, 'other')).rows.some((r) => r.trip_id === S.trip), 'عزل الشركات');
});
