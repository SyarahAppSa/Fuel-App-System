// أوامر الشراء المفتوحة: أمر واحد يغطي شحنات كثيرة، موزع على المشاريع، بأرقام معتمدة/مسلّمة/محجوزة/متاحة دقيقة
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-po-'));
process.env.FUELAPP_DB = path.join(tmp, 'po.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');
const { sampleAramcoPdf, makePng } = await import('../server/samples.js');

let server, base; const tok = {}; const S = {};
const day = (n) => new Date(Date.now() + n * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
let opn = 0; const op = () => `op_po_${++opn}`;
before(async () => {
  openDb(); await seedDemo();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ client: 'client1@fuelapp.demo', procure: 'procure1@fuelapp.demo', branch: 'branch2@fuelapp.demo', other: 'client2@fuelapp.demo', car1: 'carrier1@fuelapp.demo', driver: 'driver1@fuelapp.demo' })) {
    const r = await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD });
    const want = k.startsWith('car') || k === 'driver' ? 'carrier' : 'client';
    const m = r.body.memberships.find((x) => x.company_type === want);
    tok[k] = m.id === r.body.memberships[0].id ? r.body.token : (await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD, membership_id: m.id })).body.token;
  }
  const fd = new FormData(); fd.append('file', new Blob([sampleAramcoPdf({ docNumber: 'SA-PO-0001', lpCode: 'RBP', lpName: 'Riyadh', liters: 200000, issue: day(0), valid: day(60) })], { type: 'application/pdf' }), 'd.pdf');
  const d = (await call('POST', '/documents', undefined, 'client', fd)).body;
  await call('POST', `/documents/${d.id}/approve`, { doc_number: 'SA-PO-0001', loading_point_id: 'lp_ryd', product: 'diesel', quantity_liters: 200000 }, 'client');
  S.doc = d.id;
  S.prj3 = (await call('POST', '/projects', { code: 'PRJ-103', name: 'مشروع بلا حصة' }, 'client')).body.id;
  S.site3 = (await call('POST', '/sites', { name: 'موقع الحصة المشتركة', city: 'الرياض', project_id: S.prj3 }, 'client')).body.id;
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function call(method, url, body, who, form, raw) {
  const headers = {}; if (who) headers.Authorization = 'Bearer ' + (tok[who] || who);
  let payload; if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(base + url, { method, headers, body: payload });
  if (raw) return { status: r.status, buf: Buffer.from(await r.arrayBuffer()) };
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const po = async () => ok(await call('GET', '/purchase-orders/' + S.po, undefined, 'procure'));
const order = (site, tank, liters, extra = {}) => call('POST', '/orders', { route_price_id: 'rp_c1_ryd', aramco_document_id: S.doc, date: day(3), stops: [{ site_id: site, mode: tank ? 'tank' : 'direct', tank_id: tank, quantity_liters: liters }], po_id: S.po, ...extra }, 'procure');
const reconciles = (p) => assert.equal(p.delivered_ml + p.reserved_ml + p.available_ml, p.total_ml, 'المسلّمة + المحجوزة + المتاحة = المعتمدة');

test('إصدار أمر شراء موزع على المشاريع، مع التحقق من الإدخال', async () => {
  const body = { po_ref: 'PO-TEST-001', title: 'اختبار', product: 'diesel', total_liters: 40000, valid_to: day(60), alert_pct: 20, allocations: [{ project_id: 'prj_1', liters: 20000 }, { project_id: 'prj_2', liters: 12000 }] };
  assert.equal((await call('POST', '/purchase-orders', { ...body, allocations: [{ project_id: 'prj_1', liters: 50000 }] }, 'procure')).status, 400, 'الحصص أكبر من الأمر');
  assert.equal((await call('POST', '/purchase-orders', { ...body, valid_to: day(-1) }, 'procure')).status, 400, 'صلاحية منتهية');
  assert.equal((await call('POST', '/purchase-orders', body, 'branch')).status, 403, 'مستخدم الفرع لا يصدر أوامر');
  const r = ok(await call('POST', '/purchase-orders', body, 'procure'));
  S.po = r.id; assert.match(r.number, /^FA-PO-/);
  assert.equal((await call('POST', '/purchase-orders', body, 'procure')).status, 409, 'رقم مكرر');
  const p = await po();
  assert.equal(p.total_ml, 40_000_000); assert.equal(p.available_ml, 40_000_000); assert.equal(p.pool_ml, 8_000_000); reconciles(p);
  assert.equal((await call('GET', '/purchase-orders/' + S.po, undefined, 'other')).status, 404, 'عزل الشركات');
});

test('الطلب يُسجّل على الأمر ويحجز من حصة مشروعه، والتجاوز يرفض الطلب كاملًا', async () => {
  const opt = ok(await call('GET', `/purchase-orders/options?product=diesel&project_id=prj_2&date=${day(3)}`, undefined, 'procure')).find((o) => o.id === S.po);
  assert.equal(opt.available_ml, 12_000_000); assert.equal(opt.from_pool, false);
  const o1 = ok(await order('sit_2', 'tnk_2', 7000)); S.o1 = o1;
  assert.equal(q.get('SELECT po_id FROM orders WHERE id = ?', o1.order_id).po_id, S.po);
  let p = await po(); const l2 = p.projects.find((x) => x.project_id === 'prj_2');
  assert.equal(l2.reserved_ml, 7_000_000); assert.equal(l2.available_ml, 5_000_000); assert.equal(p.reserved_ml, 7_000_000); reconciles(p);
  const n0 = q.get('SELECT COUNT(*) n FROM orders').n;
  const over = await order('sit_2', 'tnk_2', 6000);
  assert.equal(over.status, 409); assert.match(over.body.error, /أكبر من المتاح/); assert.equal(q.get('SELECT COUNT(*) n FROM orders').n, n0, 'لا طلب يتيم');
  assert.equal((await call('POST', '/orders', { route_price_id: 'rp_c1_ryd_g', date: day(3), stops: [{ site_id: 'sit_1', mode: 'direct', quantity_liters: 1000 }], po_id: S.po, payment_method: 'credit' }, 'procure')).status, 409, 'نوع وقود مختلف');
  assert.equal((await order('sit_1', 'tnk_1', 1000, { date: day(90) })).status, 409, 'خارج الصلاحية');
});

test('مشروع بلا حصة يسحب من غير الموزع، والإلغاء يحرر المحجوز', async () => {
  const opt = ok(await call('GET', `/purchase-orders/options?product=diesel&project_id=${S.prj3}&date=${day(3)}`, undefined, 'procure')).find((o) => o.id === S.po);
  assert.equal(opt.from_pool, true); assert.equal(opt.available_ml, 8_000_000);
  const o = ok(await order(S.site3, null, 5000));
  let p = await po(); assert.equal(p.pool_available_ml, 3_000_000); assert.ok(p.projects.some((x) => x.project_id === S.prj3 && x.from_pool)); reconciles(p);
  assert.equal((await order(S.site3, null, 4000)).status, 409, 'غير الموزع لا يكفي');
  ok(await call('POST', `/trips/${o.trip_id}/cancel`, { reason: 'اختبار' }, 'procure'));
  p = await po(); assert.equal(p.pool_available_ml, 8_000_000, 'الإلغاء حرر غير الموزع'); reconciles(p);
});

test('التسليم ينقل الكمية من محجوزة إلى مسلّمة بالكمية الفعلية', async () => {
  const t = S.o1.trip_id;
  ok(await call('POST', `/carrier/trips/${t}/accept`, {}, 'car1'));
  ok(await call('POST', `/carrier/trips/${t}/assign`, { vehicle_id: 'veh_1', driver_id: 'drv_1' }, 'car1'));
  const photo = async (kind, stop) => { const fd = new FormData(); fd.append('photo', new Blob([makePng(40, 30)], { type: 'image/png' }), kind + '.png'); fd.append('kind', kind); if (stop) fd.append('stop_id', stop); fd.append('client_op_id', op()); ok(await call('POST', `/driver/trips/${t}/photos`, undefined, 'driver', fd)); };
  for (const to of ['to_loading', 'at_loading']) ok(await call('POST', `/driver/trips/${t}/advance`, { to, client_op_id: op() }, 'driver'));
  await photo('before_loading'); ok(await call('POST', `/driver/trips/${t}/advance`, { to: 'loaded', loaded_liters: 7000, client_op_id: op() }, 'driver')); await photo('after_loading');
  ok(await call('POST', `/driver/trips/${t}/advance`, { to: 'to_delivery', client_op_id: op() }, 'driver'));
  const stop = ok(await call('POST', `/driver/trips/${t}/advance`, { to: 'at_site', client_op_id: op() }, 'driver')).stop_id;
  await photo('before_unloading', stop); ok(await call('POST', `/driver/trips/${t}/stops/${stop}/deliver`, { delivered_liters: 6950, client_op_id: op() }, 'driver')); await photo('after_unloading', stop);
  const p = await po(); const l2 = p.projects.find((x) => x.project_id === 'prj_2');
  assert.equal(l2.delivered_ml, 6_950_000); assert.equal(l2.reserved_ml, 0); assert.equal(l2.available_ml, 12_000_000 - 6_950_000); assert.equal(l2.shipments, 1); reconciles(p);
  assert.ok(p.shipments.some((x) => x.trip_id === t && x.delivered_ml === 6_950_000));
});

test('تنبيه المشتريات عند قرب النفاد، ومنع خفض الحصة تحت المستخدم', async () => {
  q.run("DELETE FROM notifications WHERE source_key LIKE 'po-low:%'");
  ok(await order('sit_1', 'tnk_1', 20000)); // حصة الخرج كاملة → المتاح 40 - 6.95 - 20 = 13.05 ألف (32.6٪)
  assert.equal(q.get("SELECT COUNT(*) n FROM notifications WHERE source_key = ?", 'po-low:' + S.po).n, 0);
  ok(await order(S.site3, null, 6000)); // المتاح 7.05 ألف (17.6٪) < 20٪
  assert.equal(q.get("SELECT COUNT(*) n FROM notifications WHERE source_key = ?", 'po-low:' + S.po).n, 1, 'تنبيه واحد للمشتريات');
  const p = await po(); assert.equal(p.level, 'low'); reconciles(p);
  const br = ok(await call('GET', '/briefing', undefined, 'procure'));
  assert.ok(br.items.some((i) => i.link === '/purchase-orders' && i.detail.includes('PO-TEST-001')), 'في الملخص الصباحي');
  assert.equal((await call('PUT', `/purchase-orders/${S.po}/allocations`, { allocations: [{ project_id: 'prj_1', liters: 10000 }, { project_id: 'prj_2', liters: 12000 }] }, 'procure')).status, 409, 'أقل من المحجوز');
  ok(await call('PUT', `/purchase-orders/${S.po}/allocations`, { allocations: [{ project_id: 'prj_1', liters: 21000 }, { project_id: 'prj_2', liters: 12000 }] }, 'procure'));
  assert.equal((await po()).pool_ml, 7_000_000);
});

test('مستخدم الفرع يرى سطر مشروعه فقط، والتصدير والإغلاق', async () => {
  const b = ok(await call('GET', '/purchase-orders/' + S.po, undefined, 'branch'));
  assert.deepEqual(b.projects.map((x) => x.project_id), ['prj_2']); assert.ok(b.shipments.every((x) => x.project_id === 'prj_2'));
  const pv = ok(await call('GET', '/projects/prj_2', undefined, 'branch'));
  assert.equal(pv.purchase_orders.find((x) => x.id === S.po).available_ml, 12_000_000 - 6_950_000, 'صفحة المشروع تعرض ما بقي له');
  const x = await call('GET', `/purchase-orders/${S.po}?format=xlsx`, undefined, 'procure', undefined, true);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.buf);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['المشاريع', 'الشحنات']);
  assert.equal(wb.getWorksheet('الشحنات').rowCount - 3, (await po()).shipments.length);
  const u = ok(await call('GET', '/reports/unified', undefined, 'client'));
  assert.ok(u.orders.some((o) => o.po_ref === 'PO-TEST-001'), 'رقم أمر الشراء في التقرير الموحد');
  assert.equal((await call('POST', `/purchase-orders/${S.po}/close`, { reason: 'نهاية الربع' }, 'procure')).status, 409, 'عليه شحنات مفتوحة');
  for (const s of (await po()).shipments.filter((x) => x.delivered_ml == null)) ok(await call('POST', `/trips/${s.trip_id}/cancel`, { reason: 'إغلاق' }, 'procure'));
  ok(await call('POST', `/purchase-orders/${S.po}/close`, { reason: 'نهاية الربع' }, 'procure'));
  assert.equal((await po()).state, 'closed');
  assert.equal((await order('sit_1', 'tnk_1', 1000)).status, 409, 'لا طلب على أمر مغلق');
});
