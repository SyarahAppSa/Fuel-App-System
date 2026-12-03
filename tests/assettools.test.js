// إضافة المعدات من Excel، رموز QR للمعدات والخزانات، تصدير Excel للتقارير، وأرصدة المعدات
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-at-'));
process.env.FUELAPP_DB = path.join(tmp, 'at.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');

let server, base; const tok = {};
let opn = 0; const op = () => `op_at_${++opn}`;
before(async () => {
  openDb(); await seedDemo();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ admin: 'client1@fuelapp.demo', fuel: 'fuel1@fuelapp.demo', pm: 'pm1@fuelapp.demo', other: 'client2@fuelapp.demo', br2: 'branch2@fuelapp.demo' })) {
    const r = await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD });
    const m = r.body.memberships.find((x) => x.company_type === 'client');
    tok[k] = m.id === r.body.memberships[0].id ? r.body.token : (await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD, membership_id: m.id })).body.token;
  }
  q.run("UPDATE assets SET per_tx_limit_ml = NULL, daily_limit_ml = NULL, monthly_limit_ml = NULL WHERE company_id = 'co_cli1'");
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

async function call(method, url, body, who, opts = {}) {
  const headers = {}; if (who) headers.Authorization = 'Bearer ' + tok[who];
  let payload;
  if (opts.file) { const fd = new FormData(); fd.append('file', new Blob([opts.file]), opts.name || 'f.xlsx'); payload = fd; }
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(base + url, { method, headers, body: payload });
  if (opts.raw) return { status: r.status, buf: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type'), text: null };
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
async function sheet(buf, i = 0) { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf); return wb.worksheets[i]; }
const rowsOf = (ws) => { const out = []; ws.eachRow((r) => out.push(r.values.slice(1))); return out; };

/* ---------------- ١) إضافة المعدات من Excel ---------------- */
test('نموذج المعدات عربي والأعمدة الإلزامية معلّمة', async () => {
  const r = await call('GET', '/assets/import/template.xlsx', undefined, 'admin', { raw: true });
  assert.equal(r.status, 200);
  const ws = await sheet(r.buf); const head = ws.getRow(1).values.slice(1);
  for (const h of ['رقم المعدة *', 'اسم المعدة *', 'النوع *', 'رقم اللوحة أو الرقم التسلسلي', 'الفرع', 'المشروع', 'الموقع', 'نوع الوقود *', 'سعة الخزان باللتر']) assert.ok(head.includes(h), h);
  // المشغّل بلا صلاحية إدارة المعدات لا يستورد
  assert.equal((await call('GET', '/assets/import/template.xlsx', undefined, 'fuel')).status, 403);
});

async function equipmentFile(rows) {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('المعدات');
  ws.addRow(['رقم المعدة *', 'اسم المعدة *', 'النوع *', 'رقم اللوحة أو الرقم التسلسلي', 'الفرع', 'المشروع', 'الموقع', 'نوع الوقود *', 'سعة الخزان باللتر', 'نوع العداد']);
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

test('اختبار التسليم ١: معدات جديدة + صف مكرر + صف خاطئ ← معاينة، اعتماد الصحيح فقط، وملف المرفوض', async () => {
  const before = q.get("SELECT COUNT(*) n FROM assets WHERE company_id = 'co_cli1'").n;
  const file = await equipmentFile([
    ['EQ-025', 'حفار كوماتسو PC300', 'معدة ثقيلة', 'KMT-300-1', 'الفرع الرئيسي', 'PRJ-101', '', 'ديزل', 550, 'ساعات'],
    ['GEN-031', 'مولد 200', 'مولد', 'PRK-200-118', '', 'PRJ-101', '', 'ديزل', 400, ''],
    ['EX-336-01', 'حفار كاتربيلر 336 (محدث)', 'معدة ثقيلة', 'CAT336-7781', '', 'PRJ-101', '', 'ديزل', 700, 'ساعات'], // مكرر في الشركة
    ['', 'بدون رقم', 'مولد', '', '', '', '', 'ديزل', '', ''],                                                     // خطأ: رقم فارغ
    ['VH-77', 'سيارة', 'طائرة', '', '', 'PRJ-999', '', 'كيروسين', 'abc', ''],                                   // أخطاء متعددة
    ['EQ-025', 'تكرار داخل الملف', 'مولد', '', '', 'PRJ-101', '', 'ديزل', '', ''],                               // مكرر في الملف
  ]);
  // اسم الفرع الفعلي من قاعدة البيانات
  const brName = q.get("SELECT b.name FROM projects p JOIN branches b ON b.id = p.branch_id WHERE p.code = 'PRJ-101'")?.name;
  const file2 = brName ? file : file;
  const chk = ok(await call('POST', '/assets/import/check', undefined, 'admin', { file: file2 }), 'check');
  const by = (row) => chk.rows.find((r) => r.row === row);
  if (brName !== 'الفرع الرئيسي') assert.equal(by(2).status, 'error'); // اسم فرع غير مطابق يُكشف
  assert.equal(by(3).status, 'new');
  assert.equal(by(4).status, 'duplicate'); assert.ok(by(4).changes.some((c) => c.field === 'الاسم'));
  assert.equal(by(5).status, 'error'); assert.match(by(5).errors.join(), /رقم المعدة مطلوب/);
  assert.equal(by(6).status, 'error'); assert.ok(by(6).errors.length >= 3, by(6).errors.join());
  assert.equal(by(7).status, 'error'); assert.match(by(7).errors.join(), /مكرر في الملف \(الصف 2\)/);
  // الاعتماد: الجديد الصحيح فقط
  const res = ok(await call('POST', '/assets/import/commit', { rows: chk.raw }, 'admin'), 'commit');
  assert.equal(res.created.length, chk.summary.new);
  assert.equal(q.get("SELECT COUNT(*) n FROM assets WHERE company_id = 'co_cli1'").n, before + chk.summary.new);
  assert.equal(q.get("SELECT name FROM assets WHERE code = 'EX-336-01'").name, 'حفار كاتربيلر 336', 'المكرر لا يُحدَّث تلقائيًا');
  assert.ok(q.get("SELECT 1 FROM assets WHERE code = 'GEN-031' AND company_id = 'co_cli1'"));
  // إعادة الاعتماد لا تضيف مكررًا
  ok(await call('POST', '/assets/import/commit', { rows: chk.raw }, 'admin'));
  assert.equal(q.get("SELECT COUNT(*) n FROM assets WHERE code = 'GEN-031'").n, 1);
  // ملف المرفوض: الصفوف الخاطئة مع رقم الصف والسبب
  const rej = await call('POST', '/assets/import/rejected.xlsx', { rows: chk.raw }, 'admin', { raw: true });
  const rr = rowsOf(await sheet(rej.buf));
  assert.equal(rr[0].at(-1), 'سبب الرفض'); assert.equal(rr.length - 1, chk.summary.error);
  assert.ok(rr.some((r) => r.at(-2) === 6 && /نوع غير معروف/.test(r.at(-1))));
  // تحديث المكرر إجراء منفصل يحتاج اعتمادًا صريحًا
  assert.equal((await call('POST', '/assets/import/update', { rows: chk.raw, codes: ['EX-336-01'] }, 'admin')).status, 400);
  const up = ok(await call('POST', '/assets/import/update', { rows: chk.raw, codes: ['EX-336-01'], confirm: true }, 'admin'));
  assert.equal(up.updated.length, 1);
  assert.equal(q.get("SELECT name FROM assets WHERE code = 'EX-336-01'").name, 'حفار كاتربيلر 336 (محدث)');
});

test('الاستيراد يحترم نطاق المستخدم: مدير مشروع لا يضيف معدات لمشروع خارج نطاقه', async () => {
  const file = await equipmentFile([['EQ-900', 'معدة', 'مولد', '', '', 'PRJ-202', '', 'ديزل', '', ''], ['EQ-901', 'معدة', 'مولد', '', '', 'PRJ-101', '', 'ديزل', '', '']]);
  const prj2 = q.get("SELECT code FROM projects WHERE id = 'prj_2'").code;
  const file2 = await equipmentFile([['EQ-900', 'معدة', 'مولد', '', '', prj2, '', 'ديزل', '', ''], ['EQ-901', 'معدة', 'مولد', '', '', q.get("SELECT code FROM projects WHERE id = 'prj_1'").code, '', 'ديزل', '', '']]);
  void file;
  const chk = ok(await call('POST', '/assets/import/check', undefined, 'pm', { file: file2 }));
  assert.equal(chk.rows[0].status, 'error'); assert.match(chk.rows[0].errors.join(), /خارج صلاحيتك/);
  assert.equal(chk.rows[1].status, 'new');
});

/* ---------------- ٢) رموز QR ---------------- */
test('اختبار التسليم ٢: QR لمعدة وخزان — الملصق يحمل اسم الشركة والنوع والرقم، والمسح يفتح السجل الصحيح', async () => {
  const issued = ok(await call('POST', '/qr/issue', { items: [{ kind: 'asset', id: 'ast_9' }, { kind: 'tank', id: 'tnk_1' }] }, 'admin'));
  assert.equal(issued.length, 2);
  const html = ok(await call('GET', '/qr/labels?items=asset:ast_9,tank:tnk_1', undefined, 'admin'));
  const company = q.get("SELECT name_ar FROM companies WHERE id = 'co_cli1'").name_ar;
  assert.ok(html.includes(company)); assert.ok(html.includes('معدة DZ-D8-09')); assert.ok(html.includes('خزان ' + q.get("SELECT code FROM tanks WHERE id = 'tnk_1'").code));
  assert.equal((html.match(/<svg/g) || []).length, 2);
  const tokens = [...html.matchAll(/data-token="([^"]+)"/g)].map((m) => m[1]);
  const a = ok(await call('GET', '/qr/resolve/' + tokens[0], undefined, 'fuel'));
  assert.equal(a.kind, 'asset'); assert.equal(a.code, 'DZ-D8-09'); assert.equal(a.link, '/assets/ast_9'); assert.equal(a.can_fuel, true);
  const t = ok(await call('GET', '/qr/resolve/' + tokens[1], undefined, 'fuel'));
  assert.equal(t.kind, 'tank'); assert.equal(t.link, '/tanks/tnk_1'); assert.equal(t.can_use_as_source, true);
  // شركة أخرى لا ترى شيئًا
  assert.equal((await call('GET', '/qr/resolve/' + tokens[0], undefined, 'other')).status, 404);
  // الطباعة تُحسب، وإعادة الإصدار لا تنشئ رمزًا جديدًا
  assert.equal(q.get("SELECT prints FROM qr_codes WHERE token = ?", tokens[0]).prints, 1);
  const again = ok(await call('POST', '/qr/issue', { items: [{ kind: 'asset', id: 'ast_9' }] }, 'admin'));
  assert.equal(again[0].token, tokens[0]);
});

test('التزويد بمسح QR المعدة يُسجَّل بطريقة تحقق QR دون استثناء، ويظهر في Excel', async () => {
  const tokn = q.get("SELECT token FROM qr_codes WHERE kind='asset' AND ref_id='ast_9' AND status='active'").token;
  const auth = ok(await call('POST', '/fuelings/authorize', { verification: 'qr', qr_token: tokn, source_type: 'tank', source_id: 'tnk_1', quantity_liters: 40 }, 'fuel'));
  assert.equal(auth.asset.code, 'DZ-D8-09'); assert.ok(!auth.warnings.some((w) => w.code === 'alt_verification'));
  const f = ok(await call('POST', '/fuelings', { client_op_id: op(), verification: 'qr', qr_token: tokn, source_type: 'tank', source_id: 'tnk_1', quantity_liters: 40, meter_value: 5000 }, 'fuel'));
  assert.equal(f.status, 'approved');
  assert.ok(!q.get("SELECT 1 FROM exceptions WHERE ref_id = ? AND type = 'alt_verification'", f.id));
  assert.ok(q.get('SELECT qr_code_id FROM fuelings WHERE id = ?', f.id).qr_code_id);
  const list = ok(await call('GET', '/fuelings?verification=qr', undefined, 'admin'));
  assert.equal(list.find((x) => x.id === f.id).verification_ar, 'QR');
});

test('تعطيل الرمز وإصدار بديل: القديم لا يفتح شيئًا ولا يصلح للتزويد', async () => {
  const old = q.get("SELECT token FROM qr_codes WHERE kind='asset' AND ref_id='ast_9' AND status='active'").token;
  assert.equal((await call('POST', '/qr/asset/ast_9/disable', {}, 'admin')).status, 400, 'السبب مطلوب');
  const r = ok(await call('POST', '/qr/asset/ast_9/disable', { reason: 'الملصق تالف' }, 'admin'));
  assert.notEqual(r.issued.token, old);
  assert.equal((await call('GET', '/qr/resolve/' + old, undefined, 'fuel')).status, 410);
  assert.equal((await call('POST', '/fuelings/authorize', { verification: 'qr', qr_token: old, source_type: 'tank', source_id: 'tnk_1', quantity_liters: 10 }, 'fuel')).status, 422);
  ok(await call('GET', '/qr/resolve/' + r.issued.token, undefined, 'fuel'));
  const hist = ok(await call('GET', '/qr/asset/ast_9', undefined, 'admin')).history;
  assert.equal(hist.length, 2); assert.equal(hist.find((x) => x.status === 'disabled').disable_reason, 'الملصق تالف');
});

test('المسح يحترم صلاحية المستخدم: مدير مشروع لا يفتح معدة مشروع آخر', async () => {
  ok(await call('POST', '/qr/issue', { items: [{ kind: 'asset', id: 'ast_7' }] }, 'admin'));
  const t = q.get("SELECT token FROM qr_codes WHERE ref_id = 'ast_7' AND status='active'").token;
  assert.equal((await call('GET', '/qr/resolve/' + t, undefined, 'pm')).status, 403);
});

/* ---------------- ٣) تصدير Excel للتقارير ---------------- */
test('اختبار التسليم ٣: تقرير التزويد حسب الفرع والفترة — العدد واللترات في Excel تطابق المنصة', async () => {
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const from = new Date(Date.now() - 60 * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
  const qs = `?branch_id=br_1&from=${from}&to=${today}`;
  const sum = ok(await call('GET', '/fuelings/summary' + qs, undefined, 'admin'));
  assert.ok(sum.count > 0);
  // كل السجلات (أكثر من صفحة المنصة)
  const all = q.get("SELECT COUNT(*) n FROM fuelings f JOIN projects p ON p.id = f.project_id WHERE p.branch_id = 'br_1' AND f.company_id = 'co_cli1'").n;
  const r = await call('GET', '/export/fuelings.xlsx' + qs, undefined, 'admin', { raw: true });
  assert.equal(r.status, 200);
  const ws = await sheet(r.buf); const rows = rowsOf(ws);
  assert.match(String(rows[0][0]), /تقرير التزويد/);
  assert.match(String(rows[1][0]), /الفرع: /); assert.match(String(rows[1][0]), new RegExp(from));
  const head = rows[2]; const iL = head.indexOf('اللترات'); const iB = head.indexOf('الفرع'); const iS = head.indexOf('الحالة');
  const data = rows.slice(3, -1); const total = rows.at(-1);
  assert.equal(data.length, sum.count, 'عدد العمليات'); assert.ok(data.length <= all);
  assert.ok(data.every((x) => x[iB] === q.get("SELECT name FROM branches WHERE id = 'br_1'").name));
  assert.equal(typeof data[0][iL], 'number', 'اللترات رقمية');
  const liters = data.filter((x) => x[iS] === 'معتمدة').reduce((s, x) => s + x[iL], 0);
  assert.equal(Math.round(liters * 1000), sum.liters_ml, 'إجمالي اللترات');
  assert.equal(total[0], 'الإجمالي'); assert.equal(Math.round(total[iL] * 1000), sum.liters_ml);
  assert.ok(head.includes('طريقة التحقق'));
  // مستخدم فرع ٢ لا يصدّر فرع ١
  assert.equal((await call('GET', '/export/fuelings.xlsx?branch_id=br_1', undefined, 'br2')).status, 403);
});

test('كل تقارير العميل تُصدَّر Excel بعناوين عربية واسم الشركة والفترة', async () => {
  const company = q.get("SELECT name_ar FROM companies WHERE id = 'co_cli1'").name_ar;
  for (const [u, must] of [['/export/assets.xlsx?branch_id=br_1', 'رقم المعدة'], ['/export/tanks.xlsx', 'رقم الخزان'], ['/export/consumption.xlsx', 'لترات الفترة'], ['/export/trips.xlsx', 'رقم الطلب'],
    ['/export/projects.xlsx', 'الفرع'], ['/export/forecast.xlsx', 'أيام متبقية'], ['/balances/moves?format=xlsx', 'الرصيد قبل (لتر)']]) {
    const r = await call('GET', u, undefined, 'admin', { raw: true });
    assert.equal(r.status, 200, u);
    const rows = rowsOf(await sheet(r.buf));
    assert.ok(String(rows[0][0]).includes(company), u); assert.match(String(rows[1][0]), /الفترة/, u); assert.ok(rows[2].includes(must), u + ' ' + rows[2]);
  }
  // نطاق المشروع: مدير مشروع ١ لا يرى معدات مشروع ٢ في التصدير
  const r = rowsOf(await sheet((await call('GET', '/export/assets.xlsx', undefined, 'pm', { raw: true })).buf));
  assert.ok(!r.some((x) => x[0] === 'CR-50T-07'));
});

/* ---------------- ٤) أرصدة المعدات ---------------- */
test('اختبار التسليم ٤: تنزيل الأرصدة، 150←300، 0 للثانية، الثالثة فارغة ← الاعتماد والسجل وExcel', async () => {
  // ثلاث معدات في فرع ١ بأرصدة معروفة
  q.run("UPDATE assets SET balance_ml = 150000 WHERE code = 'GR-14M-03'");
  const second = q.get("SELECT balance_ml FROM assets WHERE code = 'LD-950-02'").balance_ml;
  const third = q.get("SELECT balance_ml FROM assets WHERE code = 'GEN-500-04'").balance_ml;
  const poolBefore = q.get("SELECT pool_ml FROM balance_pools WHERE branch_id = 'br_1'").pool_ml;
  const dl = await call('GET', '/balances/export.xlsx?branch_id=br_1', undefined, 'admin', { raw: true });
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(dl.buf); const ws = wb.worksheets[0];
  assert.deepEqual(ws.getRow(3).values.slice(1), ['رقم المعدة', 'اسم المعدة', 'الفرع', 'المشروع', 'الرصيد الحالي باللتر', 'الرصيد الجديد']);
  ws.eachRow((row, n) => {
    if (n <= 3) return;
    if (row.getCell(1).value === 'GR-14M-03') { assert.equal(row.getCell(5).value, 150); row.getCell(6).value = 300; }
    if (row.getCell(1).value === 'LD-950-02') row.getCell(6).value = 0;
    // GEN-500-04 يبقى فارغًا
  });
  const up = Buffer.from(await wb.xlsx.writeBuffer());
  const pv = ok(await call('POST', '/balances/import/check', undefined, 'admin', { file: up, name: 'balances.xlsx' }));
  const row = (c) => pv.rows.find((r) => r.code === c);
  assert.equal(row('GR-14M-03').status, 'change'); assert.equal(row('GR-14M-03').before_ml, 150000); assert.equal(row('GR-14M-03').after_ml, 300000); assert.equal(row('GR-14M-03').delta_ml, 150000);
  assert.equal(row('LD-950-02').status, 'change'); assert.equal(row('LD-950-02').after_ml, 0);
  assert.equal(row('GEN-500-04').status, 'unchanged');
  assert.equal(pv.summary.change, 2); assert.equal(pv.summary.error, 0);
  // أثر الرصيد العام للفرع قبل الاعتماد
  const imp = pv.impact.find((x) => x.branch_id === 'br_1');
  assert.equal(imp.needed_ml, 150000 - second); assert.equal(imp.after_ml, poolBefore - (150000 - second)); assert.ok(imp.enough);
  assert.equal((await call('POST', '/balances/import/commit', { items: pv.items }, 'admin')).status, 400, 'السبب مطلوب');
  const c = ok(await call('POST', '/balances/import/commit', { items: pv.items, reason: 'تحديث أرصدة نهاية الأسبوع' }, 'admin'));
  assert.equal(c.applied.length, 2);
  assert.equal(q.get("SELECT balance_ml FROM assets WHERE code = 'GR-14M-03'").balance_ml, 300000);
  assert.equal(q.get("SELECT balance_ml FROM assets WHERE code = 'LD-950-02'").balance_ml, 0);
  assert.equal(q.get("SELECT balance_ml FROM assets WHERE code = 'GEN-500-04'").balance_ml, third);
  assert.equal(q.get("SELECT pool_ml FROM balance_pools WHERE branch_id = 'br_1'").pool_ml, poolBefore - (150000 - second));
  // سجل الحركات وExcel
  const moves = ok(await call('GET', '/balances/moves?branch_id=br_1', undefined, 'admin')).rows.filter((m) => m.batch_id === c.batch_id);
  assert.equal(moves.length, 2);
  const m1 = moves.find((m) => m.asset_code === 'GR-14M-03');
  assert.equal(m1.before_ml, 150000); assert.equal(m1.after_ml, 300000); assert.equal(m1.reason, 'تحديث أرصدة نهاية الأسبوع'); assert.ok(m1.user_name && m1.created_at);
  const x = rowsOf(await sheet((await call('GET', '/balances/moves?format=xlsx&branch_id=br_1', undefined, 'admin', { raw: true })).buf));
  const hx = x[2];
  const gr = x.find((r) => r[hx.indexOf('رقم المعدة')] === 'GR-14M-03' && r[hx.indexOf('السبب')] === 'تحديث أرصدة نهاية الأسبوع');
  assert.equal(gr[hx.indexOf('الرصيد قبل (لتر)')], 150); assert.equal(gr[hx.indexOf('الرصيد بعد (لتر)')], 300);
  assert.ok(x.some((r) => r[hx.indexOf('رقم المعدة')] === 'LD-950-02' && r[hx.indexOf('الرصيد بعد (لتر)')] === 0));
});

test('ملف الأرصدة: رقم غير موجود، مكرر، وخارج الصلاحية تظهر كأخطاء مع ملف تصحيح', async () => {
  const items = [{ row: 4, code: 'NOPE-1', value: 10 }, { row: 5, code: 'EX-336-01', value: 100 }, { row: 6, code: 'EX-336-01', value: 200 }, { row: 7, code: 'CR-50T-07', value: 50 }, { row: 8, code: 'GEN-500-04', value: 'abc' }];
  const pv = ok(await call('POST', '/balances/import/check', { items }, 'pm'));
  const st = Object.fromEntries(pv.rows.map((r) => [r.row, r.reason]));
  assert.match(st[4], /غير موجود/); assert.match(st[5], /مكرر/); assert.match(st[6], /مكرر/); assert.match(st[7], /خارج صلاحيتك/); assert.match(st[8], /ليس رقمًا/);
  assert.equal(pv.can_commit, false);
  const e = rowsOf(await sheet((await call('POST', '/balances/import/errors.xlsx', { items }, 'pm', { raw: true })).buf));
  assert.equal(e.length - 3, 5); assert.equal(e[2].at(-1), 'سبب الرفض');
});

test('الرصيد العام للفرع غير الكافي يمنع الاعتماد ويظهر الأثر', async () => {
  q.run("UPDATE balance_pools SET pool_ml = 1000 WHERE branch_id = 'br_2'");
  const pv = ok(await call('POST', '/balances/import/check', { items: [{ row: 4, code: 'GEN-250-08', value: 99999 }] }, 'admin'));
  assert.equal(pv.impact[0].enough, false); assert.equal(pv.can_commit, false);
  assert.equal((await call('POST', '/balances/import/commit', { items: [{ row: 4, code: 'GEN-250-08', value: 99999 }], reason: 'x' }, 'admin')).status, 409);
  q.run("UPDATE balance_pools SET pool_ml = 15000000 WHERE branch_id = 'br_2'");
});

test('تعديل رصيد معدة من شاشتها، والتزويد يخصم من الرصيد ويمنع تجاوزه', async () => {
  assert.equal((await call('PUT', '/assets/ast_9/balance', { liters: 60 }, 'admin')).status, 400, 'السبب مطلوب');
  ok(await call('PUT', '/assets/ast_9/balance', { liters: 60, reason: 'تخصيص أسبوعي' }, 'admin'));
  assert.equal(q.get("SELECT balance_ml FROM assets WHERE id = 'ast_9'").balance_ml, 60000);
  const tokn = q.get("SELECT token FROM qr_codes WHERE kind='asset' AND ref_id='ast_9' AND status='active'").token;
  const over = await call('POST', '/fuelings', { client_op_id: op(), verification: 'qr', qr_token: tokn, source_type: 'tank', source_id: 'tnk_1', quantity_liters: 70, meter_value: 5100 }, 'fuel');
  assert.equal(over.status, 422); assert.match(over.body.error || JSON.stringify(over.body), /رصيد المعدة/);
  const f = ok(await call('POST', '/fuelings', { client_op_id: op(), verification: 'qr', qr_token: tokn, source_type: 'tank', source_id: 'tnk_1', quantity_liters: 25, meter_value: 5100 }, 'fuel'));
  assert.equal(q.get("SELECT balance_ml FROM assets WHERE id = 'ast_9'").balance_ml, 35000);
  const mv = q.get("SELECT * FROM asset_balance_moves WHERE ref_id = ?", f.id);
  assert.equal(mv.kind, 'fueling'); assert.equal(mv.delta_ml, -25000);
  // من لا يملك إدارة المعدات لا يعدل الرصيد
  assert.equal((await call('PUT', '/assets/ast_9/balance', { liters: 999, reason: 'x' }, 'fuel')).status, 403);
});
