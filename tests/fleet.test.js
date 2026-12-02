// قوائم الأسطول الموحدة، رفع ملفات السائقين والمركبات، كود تفعيل السائق، وفواتير الزكاة
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-flt-'));
process.env.FUELAPP_DB = path.join(tmp, 'flt.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');
const { zatcaTlv } = await import('../server/services/fleet.js');

let server, base; const tok = {}; const S = {};
before(async () => {
  openDb(); await seedDemo();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ car1: 'carrier1@fuelapp.demo', car2: 'carrier2@fuelapp.demo', disp: 'dispatch1@fuelapp.demo', client: 'client1@fuelapp.demo', other: 'client2@fuelapp.demo', procure: 'procure1@fuelapp.demo' })) {
    const r = await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD });
    const want = k.startsWith('car') || k === 'disp' ? 'carrier' : 'client';
    const m = r.body.memberships.find((x) => x.company_type === want);
    tok[k] = m.id === r.body.memberships[0].id ? r.body.token : (await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD, membership_id: m.id })).body.token;
  }
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function call(method, url, body, who, form, raw) {
  const headers = {}; if (who) headers.Authorization = 'Bearer ' + (tok[who] || who);
  let payload; if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(base + url, { method, headers, body: payload });
  if (raw) return { status: r.status, buf: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') };
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
async function xlsxOf(rows) {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('x'); for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const upload = (url, buf, name, who) => { const fd = new FormData(); fd.append('file', new Blob([buf]), name); return call('POST', url, undefined, who, fd); };

test('قائمة السائقين: الإحصاءات والفلاتر وExcel بنفس الصفوف', async () => {
  const r = ok(await call('GET', '/carrier/drivers', undefined, 'car1'));
  assert.equal(r.stats.total, r.rows.length); assert.equal(r.stats.active + r.stats.inactive, r.stats.total);
  assert.ok(r.rows.every((d) => /^\d{6}$/.test(d.activation_code)), 'لكل سائق كود تفعيل');
  const act = ok(await call('GET', '/carrier/drivers?status=active', undefined, 'car1'));
  assert.equal(act.rows.length, r.stats.active); assert.ok(act.rows.every((d) => d.status === 'active'));
  const qd = ok(await call('GET', '/carrier/drivers?q=' + encodeURIComponent('القحطاني'), undefined, 'car1'));
  assert.ok(qd.rows.length >= 1 && qd.rows.every((d) => d.name.includes('القحطاني')));
  const x = await call('GET', '/carrier/drivers?status=active&format=xlsx', undefined, 'car1', undefined, true);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.buf);
  assert.equal(wb.worksheets[0].rowCount - 3, act.rows.length);
  assert.equal((await call('GET', '/carrier/drivers', undefined, 'client')).status, 403);
  assert.ok(!ok(await call('GET', '/carrier/drivers', undefined, 'car2')).rows.some((d) => d.id === 'drv_1'), 'عزل الناقلين');
});

test('نموذج رفع السائقين، فحص كل صف، ثم اعتماد السليم فقط', async () => {
  const t = await call('GET', '/carrier/drivers-template', undefined, 'car1', undefined, true);
  assert.equal(t.status, 200); assert.match(t.type, /spreadsheetml/);
  const twb = new ExcelJS.Workbook(); await twb.xlsx.load(t.buf);
  assert.deepEqual(twb.worksheets.map((w) => w.name), ['البيانات', 'التعليمات']);
  const head = twb.worksheets[0].getRow(1).values.slice(1);
  const existingPhone = q.get("SELECT phone FROM drivers WHERE id = 'drv_1'").phone;
  const buf = await xlsxOf([head,
    ['سعد محمد العتيبي', '0551110001', '1023456789', 'L-9001', '2028-04-30', 'D-201'],
    ['فهد ناصر الشهري', '+966 55 111 0002', '', 'L-9002', '15/09/2027', ''],
    ['ماجد علي الحربي', '٠٥٥١١١٠٠٠٣', '', 'L-9003', '2025-01-01', ''],           // أرقام عربية + رخصة منتهية
    ['مكرر في الملف', '0551110001', '', '', '', ''],                               // جوال مكرر داخل الملف
    ['مسجل مسبقًا', existingPhone, '', '', '', ''],                                // مسجل مسبقًا
    ['جوال خطأ', '12345', '', '', '', ''],
    ['تاريخ خطأ', '0551110009', '', '', 'بعد سنة', ''],
    ['', '0551110010', '', '', '', '']]);
  const chk = ok(await upload('/carrier/drivers-import', buf, 'drivers.xlsx', 'car1'));
  assert.deepEqual(chk.summary, { total: 8, new: 3, duplicate: 1, error: 4 });
  assert.equal(chk.rows[1].data.phone, '0551110002'); assert.equal(chk.rows[1].data.license_expiry, '2027-09-15');
  assert.equal(chk.rows[2].data.phone, '0551110003'); assert.ok(chk.rows[2].warnings.length, 'تحذير الرخصة المنتهية');
  assert.match(chk.rows[3].errors.join(), /مكرر في الصف 2/);
  assert.equal(q.get("SELECT COUNT(*) n FROM drivers WHERE phone = '0551110001'").n, 0, 'الفحص لا يحفظ شيئًا');
  const done = ok(await call('POST', '/carrier/drivers-import?commit=1', undefined, 'car1', (() => { const fd = new FormData(); fd.append('file', new Blob([buf]), 'drivers.xlsx'); return fd; })()));
  assert.equal(done.created.length, 3); assert.ok(done.created.every((d) => /^\d{6}$/.test(d.activation_code)));
  assert.equal(new Set(done.created.map((d) => d.activation_code)).size, 3);
  assert.equal(q.get("SELECT status FROM drivers WHERE phone = '0551110003'").status, 'suspended', 'المنتهية رخصته يُضاف موقوفًا');
  S.newDriver = done.created[0];
  // CSV أيضًا
  const csv = Buffer.from('﻿اسم السائق,رقم الجوال,رقم الرخصة\nعبدالله سالم,0551110020,L-9020\n', 'utf8');
  assert.equal(ok(await upload('/carrier/drivers-import', csv, 'd.csv', 'car1')).summary.new, 1);
  assert.equal((await upload('/carrier/drivers-import', buf, 'd.xlsx', 'disp')).status, 403, 'الإسناد لا يدير الأسطول');
});

test('دخول السائق بالجوال وكود التفعيل، والإيقاف يخرجه فورًا', async () => {
  assert.equal((await call('POST', '/auth/driver', { phone: S.newDriver.phone, code: '000000' })).status, 401);
  const r = ok(await call('POST', '/auth/driver', { phone: '+966' + S.newDriver.phone.slice(1), code: S.newDriver.activation_code }));
  tok.nd = r.token;
  const me = ok(await call('GET', '/me', undefined, 'nd'));
  assert.equal(me.role, 'driver'); assert.equal(me.company.id, 'co_car1'); assert.ok(me.driver_id);
  assert.ok(Array.isArray(ok(await call('GET', '/trips', undefined, 'nd'))));
  const again = ok(await call('POST', '/auth/driver', { phone: S.newDriver.phone, code: S.newDriver.activation_code }));
  assert.equal(q.get('SELECT COUNT(*) n FROM users WHERE id = (SELECT user_id FROM drivers WHERE id = ?)', S.newDriver.id).n, 1, 'لا حساب مكرر'); tok.nd = again.token;
  assert.equal(ok(await call('GET', '/carrier/drivers?status=not_activated', undefined, 'car1')).rows.some((d) => d.id === S.newDriver.id), false, 'صار مفعّلًا');
  ok(await call('POST', `/carrier/drivers/${S.newDriver.id}/status`, { status: 'suspended' }, 'car1'));
  assert.equal((await call('GET', '/me', undefined, 'nd')).status, 401);
  assert.equal((await call('POST', '/auth/driver', { phone: S.newDriver.phone, code: S.newDriver.activation_code })).status, 403);
  ok(await call('POST', `/carrier/drivers/${S.newDriver.id}/status`, { status: 'active' }, 'car1'));
  const nc = ok(await call('POST', `/carrier/drivers/${S.newDriver.id}/code`, {}, 'car1'));
  assert.equal((await call('POST', '/auth/driver', { phone: S.newDriver.phone, code: S.newDriver.activation_code })).status, 401, 'الكود القديم توقف');
  ok(await call('POST', '/auth/driver', { phone: S.newDriver.phone, code: nc.activation_code }));
  assert.equal((await call('POST', `/carrier/drivers/${S.newDriver.id}/status`, { status: 'suspended' }, 'car2')).status, 404, 'ناقل آخر');
  assert.equal((await call('DELETE', '/carrier/drivers/drv_1', undefined, 'car1')).status, 409, 'لا حذف لسائق له رحلات');
});

test('رفع المركبات، والتعديل الجماعي يتخطى المركبات في رحلة', async () => {
  const t = await call('GET', '/carrier/vehicles-template', undefined, 'car1', undefined, true);
  const twb = new ExcelJS.Workbook(); await twb.xlsx.load(t.buf); const head = twb.worksheets[0].getRow(1).values.slice(1);
  const buf = await xlsxOf([head, ['ف ي ل 1001', '36000', 'ديزل', '2028-01-31', 'صهريج مقطورة', 'مرسيدس', 'أكتروس', 'T-11'], ['ف ي ل 1002', '٣٢٠٠٠', 'ديزل، بنزين 91', '', 'صهريج', '', '', ''],
    ['ف ي ل 1001', '30000', 'ديزل', '', '', '', '', ''], ['أ ب ج 4512', '36000', 'ديزل', '', '', '', '', ''], ['ف ي ل 1003', '90000', 'ديزل', '', '', '', '', ''], ['ف ي ل 1004', '20000', 'كيروسين', '', '', '', '', '']]);
  const chk = ok(await upload('/carrier/vehicles-import', buf, 'v.xlsx', 'car1'));
  assert.deepEqual(chk.summary, { total: 6, new: 2, duplicate: 1, error: 3 });
  assert.deepEqual(chk.rows[1].data.products, ['diesel', 'gasoline91']); assert.equal(chk.rows[1].data.capacity_liters, 32000);
  const fd = new FormData(); fd.append('file', new Blob([buf]), 'v.xlsx');
  assert.equal(ok(await call('POST', '/carrier/vehicles-import?commit=1', undefined, 'car1', fd)).created, 2);
  const list = ok(await call('GET', '/carrier/vehicles?product=gasoline91', undefined, 'car1'));
  assert.ok(list.rows.some((v) => v.plate === 'ف ي ل 1002')); assert.ok(list.rows.every((v) => v.products.includes('gasoline91')));
  const all = ok(await call('GET', '/carrier/vehicles', undefined, 'car1'));
  const busy = all.rows.find((v) => v.current_trip); const free = all.rows.find((v) => v.plate === 'ف ي ل 1001');
  assert.ok(busy, 'مركبة في رحلة في البيانات التجريبية');
  const b = ok(await call('POST', '/carrier/vehicles-bulk-status', { ids: [busy.id, free.id], status: 'maintenance' }, 'car1'));
  assert.equal(b.updated, 1); assert.deepEqual(b.blocked, [busy.plate]);
  assert.equal(q.get('SELECT status FROM vehicles WHERE id = ?', free.id).status, 'maintenance');
  assert.equal(ok(await call('GET', '/carrier/vehicles?status=maintenance', undefined, 'car1')).rows.length, ok(await call('GET', '/carrier/vehicles', undefined, 'car1')).stats.total - ok(await call('GET', '/carrier/vehicles?status=active', undefined, 'car1')).rows.length - ok(await call('GET', '/carrier/vehicles?status=suspended', undefined, 'car1')).rows.length);
  assert.equal((await call('POST', '/carrier/vehicles-bulk-status', { ids: [free.id], status: 'active' }, 'car2')).body.updated, 0, 'ناقل آخر لا يعدّل');
  ok(await call('PUT', '/carrier/vehicles/' + free.id, { plate: 'ف ي ل 1001', capacity_liters: 34000, products: ['diesel'] }, 'car1'));
  assert.equal(q.get('SELECT capacity_ml FROM vehicles WHERE id = ?', free.id).capacity_ml, 34_000_000);
  assert.equal((await call('PUT', '/carrier/vehicles/' + free.id, { plate: 'أ ب ج 4512', capacity_liters: 34000, products: ['diesel'] }, 'car1')).status, 409, 'لوحة مكررة');
});

test('فواتير الزكاة: الإجماليات، Excel، وفاتورة ضريبية برمز QR صحيح', async () => {
  const r = ok(await call('GET', '/invoices', undefined, 'client'));
  assert.ok(r.rows.length > 0);
  assert.equal(r.stats.total_halalas, r.rows.reduce((a, i) => a + i.total_halalas, 0));
  assert.ok(r.rows.every((i) => i.before_vat_halalas + i.vat_halalas === i.total_halalas), 'قبل الضريبة + الضريبة = الإجمالي');
  const c = r.carriers[0].id;
  assert.ok(ok(await call('GET', '/invoices?carrier_id=' + c, undefined, 'client')).rows.every((i) => i.carrier_id === c));
  const x = await call('GET', '/invoices?format=xlsx', undefined, 'client', undefined, true);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.buf); assert.equal(wb.worksheets[0].rowCount - 3, r.rows.length);
  const inv = r.rows[0];
  const h = await call('GET', `/invoices/${inv.id}/print`, undefined, 'client');
  assert.equal(h.status, 200); assert.match(h.body, /فاتورة ضريبية/); assert.match(h.body, /<svg/); assert.match(h.body, /310000000000003/);
  const tlv = Buffer.from(zatcaTlv('فيول آب', '310000000000003', '2026-12-02T10:00:00.000Z', '1717.53', '224.03'), 'base64');
  const fields = []; for (let i = 0; i < tlv.length;) { const t = tlv[i], l = tlv[i + 1]; fields.push([t, tlv.slice(i + 2, i + 2 + l).toString('utf8')]); i += 2 + l; }
  assert.deepEqual(fields, [[1, 'فيول آب'], [2, '310000000000003'], [3, '2026-12-02T10:00:00.000Z'], [4, '1717.53'], [5, '224.03']]);
  assert.equal((await call('GET', `/invoices/${inv.id}/print`, undefined, 'other')).status, 404, 'عميل آخر');
  assert.equal((await call('GET', '/invoices', undefined, 'car1')).status, 403);
});
