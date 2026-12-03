// رحلات توزيع الوقود الداخلية: المحمل = المزود + المرتجع + الفرق، نسبة السماح، فصل المهام، المخزون، وحصص الاستهلاك الشهرية
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-dist-'));
process.env.FUELAPP_DB = path.join(tmp, 'dist.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');
const { tankBalance } = await import('../server/services/inventory.js');

let server, base; const tok = {}; const S = {};
let opn = 0; const op = () => `op_dist_${++opn}`;
before(async () => {
  openDb(); await seedDemo();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ keeper: 'client1@fuelapp.demo', driver: 'fuel1@fuelapp.demo', pm: 'pm1@fuelapp.demo', other: 'client2@fuelapp.demo', procure: 'procure1@fuelapp.demo' })) {
    const r = await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD });
    const m = r.body.memberships.find((x) => x.company_type === 'client');
    tok[k] = m.id === r.body.memberships[0].id ? r.body.token : (await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD, membership_id: m.id })).body.token;
  }
  S.bowser = q.get("SELECT id FROM tanks WHERE code = 'T-01'").id;
  S.driverId = q.get("SELECT id FROM users WHERE email = 'fuel1@fuelapp.demo'").id;
  S.keeperId = q.get("SELECT id FROM users WHERE email = 'client1@fuelapp.demo'").id;
  // حدود التعبئة لها اختباراتها؛ هنا نختبر منطق الرحلة
  q.run("UPDATE assets SET per_tx_limit_ml = NULL, daily_limit_ml = NULL, tank_capacity_ml = NULL WHERE id IN ('ast_2','ast_3','ast_4','ast_7','ast_8')");
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function call(method, url, body, who, raw) {
  const headers = {}; if (who) headers.Authorization = 'Bearer ' + tok[who];
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (raw) return { status: r.status, buf: Buffer.from(await r.arrayBuffer()), text: null };
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const meter = (assetId) => q.get("SELECT MAX(meter_value) v FROM fuelings WHERE asset_id = ? AND status = 'approved'", assetId).v || 1000;
const fill = (who, uidx, assetId, liters, extra = {}) => call('POST', '/fuelings', { client_op_id: op(), uid: `04A1B2C3D4E5${String(uidx).padStart(2, '0')}`, source_type: 'tank', source_id: S.bowser, quantity_liters: liters, meter_value: meter(assetId) + 20, receiver_name: 'ماجد السبيعي', ...extra }, who);

test('لوحة المتابعة: الأرقام تطابق الرحلات، والمشاريع تجمع الإجمالي', async () => {
  const r = ok(await call('GET', '/distribution', undefined, 'keeper'));
  assert.equal(r.stats.trips, 3); assert.equal(r.stats.open, 1); assert.equal(r.stats.review, 1);
  const closed = r.rows.filter((t) => t.status !== 'open');
  for (const t of closed) assert.equal(t.loaded_ml, t.dispensed_ml + t.returned_ml + t.variance_ml, `${t.number}: المحمل = المزود + المرتجع + الفرق`);
  assert.equal(r.stats.loaded_ml, r.by_project.reduce((a, p) => a + p.loaded_ml, 0));
  assert.equal(r.stats.dispensed_ml, r.by_project.reduce((a, p) => a + p.dispensed_ml, 0));
  assert.equal(r.stats.variance_ml, closed.reduce((a, t) => a + t.variance_ml, 0), 'الفرق للمغلقة فقط');
  assert.equal(r.open_trips.length, 1); assert.ok(r.bowsers.find((b) => b.id === S.bowser).open_trip);
  assert.equal((await call('GET', '/distribution', undefined, 'other')).body.rows.length, 0, 'عزل الشركات');
  assert.ok(!ok(await call('GET', '/forecast', undefined, 'keeper')).some((t) => t.id === S.bowser), 'الصهريج ليس في توقع النفاد');
});

test('رحلة كاملة: فتح بتحويل من المستودع، صرف بالسائق فقط، إقفال بالمرتجع، والمخزون يتطابق', async () => {
  // أغلق الرحلة المفتوحة التجريبية أولًا
  const openTrip = ok(await call('GET', '/distribution', undefined, 'keeper')).open_trips[0];
  ok(await call('POST', `/distribution/${openTrip.id}/return`, { returned_liters: openTrip.remaining_ml / 1000 }, 'keeper'));
  assert.equal(tankBalance(S.bowser).book_ml, 0, 'الصهريج فارغ دفتريًا بعد الإقفال');
  const depot0 = tankBalance('tnk_1').book_ml;
  assert.equal((await call('POST', '/distribution', { bowser_id: S.bowser, source_tank_id: 'tnk_1', driver_user_id: S.keeperId, loaded_liters: 2000 }, 'keeper')).status, 409, 'من يحمّل لا يكون السائق');
  assert.equal((await call('POST', '/distribution', { bowser_id: S.bowser, source_tank_id: 'tnk_1', driver_user_id: S.driverId, loaded_liters: 9000 }, 'keeper')).status, 409, 'تتجاوز سعة الصهريج');
  const t = ok(await call('POST', '/distribution', { bowser_id: S.bowser, source_tank_id: 'tnk_1', driver_user_id: S.driverId, project_id: 'prj_1', loaded_liters: 2000 }, 'keeper'));
  S.trip = t.id;
  assert.equal(tankBalance('tnk_1').book_ml, depot0 - 2_000_000); assert.equal(tankBalance(S.bowser).book_ml, 2_000_000);
  assert.equal((await call('POST', '/distribution', { bowser_id: S.bowser, source_tank_id: 'tnk_1', driver_user_id: S.driverId, loaded_liters: 100 }, 'keeper')).status, 409, 'رحلة مفتوحة واحدة للصهريج');
  const seg = await fill('keeper', 1, 'ast_1', 100);
  assert.equal(seg.status, 422); assert.match(seg.body.error, /من فتح الرحلة/);
  ok(await fill('driver', 2, 'ast_2', 500)); ok(await fill('driver', 3, 'ast_3', 400));
  const other = ok(await fill('driver', 8, 'ast_8', 300, { receiver_name: '' }));
  assert.ok(other.warnings.some((w) => w.code === 'other_project'), 'تحذير: المعدة من مشروع آخر');
  const d = ok(await call('GET', `/distribution/${t.id}`, undefined, 'keeper'));
  assert.equal(d.dispensed_ml, 1_200_000); assert.equal(d.remaining_ml, 800_000); assert.equal(d.lines.length, 3);
  const l8 = d.lines.find((x) => x.asset_code === 'GEN-250-08');
  assert.ok(l8.alerts.includes('المعدة تتبع مشروعًا آخر وقت التزويد') && l8.alerts.includes('بدون مستلم'));
  assert.equal(d.can.close, true); assert.equal(d.can.dispense, false, 'من حمّل لا يصرف');
  assert.equal((await call('POST', `/distribution/${t.id}/return`, { returned_liters: 790 }, 'driver')).status, 409, 'السائق لا يغلق رحلته');
  const c = ok(await call('POST', `/distribution/${t.id}/return`, { returned_liters: 795 }, 'keeper'));
  assert.equal(c.variance_ml, 5_000); assert.equal(c.status, 'closed_ok', '0.25٪ ضمن نسبة السماح 1٪');
  assert.equal(tankBalance(S.bowser).book_ml, 0); assert.equal(tankBalance('tnk_1').book_ml, depot0 - 2_000_000 + 795_000, 'المرتجع عاد للمستودع');
  assert.equal((await fill('driver', 3, 'ast_3', 50)).status, 422, 'لا صرف بعد الإقفال');
});

test('فرق يتجاوز نسبة السماح يحتاج اعتماد مشرف لم ينفذ، مع سبب', async () => {
  const t = ok(await call('POST', '/distribution', { bowser_id: S.bowser, source_tank_id: 'tnk_1', driver_user_id: S.driverId, project_id: 'prj_1', loaded_liters: 1000 }, 'keeper'));
  ok(await fill('driver', 4, 'ast_4', 300));
  const c = ok(await call('POST', `/distribution/${t.id}/return`, { returned_liters: 650 }, 'keeper'));
  assert.equal(c.status, 'closed_review'); assert.equal(c.variance_ml, 50_000); assert.equal(c.variance_pct, 5);
  assert.equal(q.get("SELECT COUNT(*) n FROM notifications WHERE source_key = ?", 'dist-review:' + t.id).n, 1, 'تنبيه المراجعة');
  assert.equal((await call('POST', `/distribution/${t.id}/approve`, { reason: 'تسريب بسيط من الخرطوم' }, 'keeper')).status, 409, 'من أقفل لا يعتمد');
  assert.equal((await call('POST', `/distribution/${t.id}/approve`, { reason: 'x' }, 'pm')).status, 400, 'السبب مطلوب');
  ok(await call('POST', `/distribution/${t.id}/approve`, { reason: 'تسريب من وصلة الخرطوم، تم الإصلاح' }, 'pm'));
  const d = ok(await call('GET', `/distribution/${t.id}`, undefined, 'keeper'));
  assert.equal(d.status, 'approved'); assert.match(d.approve_reason, /تسريب/);
  assert.equal((await call('POST', `/distribution/${t.id}/approve`, { reason: 'مرة ثانية' }, 'pm')).status, 409);
  // إعدادات نسبة السماح لمدير الحساب فقط
  assert.equal((await call('PUT', '/distribution/settings', { dist_tolerance_pct: 10, high_consumption_factor: 1.3 }, 'driver')).status, 403);
});

test('إلغاء رحلة بلا صرف يعيد المحمل للمستودع، ومع صرف يُرفض', async () => {
  const depot0 = tankBalance('tnk_1').book_ml;
  const t = ok(await call('POST', '/distribution', { bowser_id: S.bowser, source_tank_id: 'tnk_1', driver_user_id: S.driverId, loaded_liters: 1500 }, 'keeper'));
  ok(await call('POST', `/distribution/${t.id}/cancel`, { reason: 'تأجيل الرحلة' }, 'keeper'));
  assert.equal(tankBalance('tnk_1').book_ml, depot0); assert.equal(tankBalance(S.bowser).book_ml, 0);
  const t2 = ok(await call('POST', '/distribution', { bowser_id: S.bowser, source_tank_id: 'tnk_1', driver_user_id: S.driverId, loaded_liters: 500 }, 'keeper'));
  ok(await fill('driver', 7, 'ast_7', 100));
  assert.equal((await call('POST', `/distribution/${t2.id}/cancel`, { reason: 'خطأ' }, 'keeper')).status, 409);
  ok(await call('POST', `/distribution/${t2.id}/return`, { returned_liters: 400 }, 'keeper'));
});

test('حصص الاستهلاك الشهرية: المسحوب يطابق التزويد، والحالات حسب الحصة وحد التزويد', async () => {
  const month = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 7);
  q.run("UPDATE assets SET monthly_limit_ml = ? WHERE id = 'ast_1'", 100_000);
  const r = ok(await call('GET', '/distribution/quotas?month=' + month, undefined, 'keeper'));
  const a = r.rows.find((x) => x.id === 'ast_1');
  const start = new Date(month + '-01T00:00:00+03:00').toISOString();
  assert.equal(a.drawn_ml, q.get("SELECT COALESCE(SUM(quantity_ml),0) s FROM fuelings WHERE asset_id = 'ast_1' AND status = 'approved' AND COALESCE(captured_at, created_at) >= ?", start).s);
  assert.ok(a.drawn_ml > 100_000); assert.equal(a.state, 'تجاوز الحصة'); assert.equal(a.remaining_ml, 100_000 - a.drawn_ml);
  assert.equal(r.stats.over, r.rows.filter((x) => x.state === 'تجاوز الحصة').length);
  const x = await call('GET', '/distribution/quotas?format=xlsx&month=' + month, undefined, 'keeper', true);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.buf); assert.equal(wb.worksheets[0].rowCount - 3, r.rows.length);
});

test('نموذج الصرف للتوقيع، وتصدير اللوحة بأوراقها الثلاث', async () => {
  const h = await call('GET', `/distribution/${S.trip}/form`, undefined, 'keeper');
  assert.equal(h.status, 200); assert.match(h.body, /نموذج صرف رحلة توزيع وقود/); assert.match(h.body, /توقيع المستلم/); assert.match(h.body, /GEN-250-08/);
  const x = await call('GET', '/distribution?format=xlsx', undefined, 'keeper', true);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.buf);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['لوحة المتابعة', 'حسب المشروع', 'الرحلات']);
  assert.equal(wb.getWorksheet('الرحلات').rowCount - 3, ok(await call('GET', '/distribution', undefined, 'keeper')).rows.length);
  assert.equal((await call('GET', `/distribution/${S.trip}`, undefined, 'other')).status, 404);
});
