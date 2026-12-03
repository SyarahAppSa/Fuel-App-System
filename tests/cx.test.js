// «العُهد والطلبات والموافقات»: المسارات الثلاثة (عهدة، قطع غيار، عقد) بين الموظف والمدير والمستودع ومدير الشركة
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-cx-'));
process.env.FUELAPP_DB = path.join(tmp, 'cx.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');
const { hashPassword } = await import('../server/auth.js');
const X = await import('../server/services/cx.js');

let server, base; const tok = {};
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4a80000000049454e44ae426082', 'hex');
const PDF = (t) => Buffer.from(`%PDF-1.4\n% ${t}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF`);
before(async () => {
  openDb(); await seedDemo(); X.seedDemo(DEMO_PASSWORD, hashPassword);
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ emp: 'emp1@fuelapp.demo', mgr: 'mgr1@fuelapp.demo', store: 'store1@fuelapp.demo', admin: 'client1@fuelapp.demo', client2: 'client2@fuelapp.demo', fuel: 'fuel1@fuelapp.demo' })) {
    const r = await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD }); assert.equal(r.status, 200, e); tok[k] = r.body.token;
  }
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function call(method, url, body, who, { raw, form } = {}) {
  const h = {}; if (who) h.Authorization = 'Bearer ' + tok[who];
  let payload; if (form) payload = form; else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(base + url, { method, headers: h, body: payload });
  if (raw) return { status: r.status, buf: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') };
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`); return r.body; };
const fail = (r, status, re, m = '') => { assert.equal(r.status, status, `${m} → ${JSON.stringify(r.body).slice(0, 300)}`); if (re) assert.match(r.body.error, re); return r.body; };
async function file(who, kind, buf = PNG, name = 'p.png', mime = 'image/png') { const fd = new FormData(); fd.append('file', new Blob([buf], { type: mime }), name); return { file_id: ok(await call('POST', '/cx/files', undefined, who, { form: fd })).file_id, kind }; }
const notesFor = (email, re) => q.all('SELECT n.* FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.email = ? ORDER BY n.id DESC', email).filter((n) => re.test(n.title));
const xlsxRows = async (buf) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf); const out = []; wb.worksheets[0].eachRow((r) => out.push(r.values.slice(1).map((v) => (v instanceof Date ? v.toISOString() : String(v ?? ''))))); return out; };

test('١) العهدة: طلب لابتوب ← اعتماد المدير ← تسليم المستودع بمسح QR ← تأكيد الموظف ← إرجاع بمحضر مستقل', async () => {
  const rq = ok(await call('POST', '/cx/requests', { type: 'custody_new', asset_type: 'laptop', spec: 'للعمل الميداني', branch_id: 'br_1', reason: 'جهاز لإدخال تقارير الصيانة' }, 'emp'));
  assert.match(rq.no, /^REQ-/); assert.match(rq.next.who, /خالد الزهراني/);
  assert.ok(notesFor('mgr1@fuelapp.demo', /بانتظار موافقتك/).length, 'وصل للمدير مباشرة');
  // الموظف لا يعتمد، والمستودع لا يسلم قبل الاعتماد
  fail(await call('POST', `/cx/requests/${rq.id}/decide`, { decision: 'approve' }, 'emp'), 403);
  const lt = q.get("SELECT * FROM cx_assets WHERE code = 'LT-001'");
  fail(await call('POST', `/cx/assets/${lt.qr_token}/action`, { action: 'issue', request_id: rq.id, condition: 'جديد' }, 'store'), 409, /غير معتمد/);
  const inbox = ok(await call('GET', '/cx/requests?box=inbox', undefined, 'mgr')); assert.ok(inbox.some((r) => r.id === rq.id && r.can_decide));
  ok(await call('POST', `/cx/requests/${rq.id}/decide`, { decision: 'approve', comment: 'موافق' }, 'mgr'));
  const d1 = ok(await call('GET', `/cx/requests/${rq.id}`, undefined, 'emp')); assert.equal(d1.request.status, 'approved'); assert.equal(d1.request.status_ar, 'معتمد — بانتظار التنفيذ'); assert.match(d1.request.next.who, /المستودع/);
  assert.ok(ok(await call('GET', '/cx/requests?box=fulfil', undefined, 'store')).some((r) => r.id === rq.id), 'يظهر للمستودع');
  // المستودع يمسح QR اللابتوب ويسلمه
  const sc = ok(await call('GET', `/cx/scan/${lt.qr_token}`, undefined, 'store')); assert.equal(sc.kind, 'asset');
  fail(await call('GET', `/cx/scan/${lt.qr_token}`, undefined, 'client2'), 404, /غير معروف/);
  const iss = ok(await call('POST', `/cx/assets/${lt.qr_token}/action`, { action: 'issue', request_id: rq.id, condition: 'جديد بالكرتون', accessories: 'شاحن، حقيبة', due_back_on: '2027-12-31', files: [await file('store', 'photo')] }, 'store'));
  const d2 = ok(await call('GET', `/cx/requests/${rq.id}`, undefined, 'emp')); assert.equal(d2.request.status, 'fulfilled'); assert.equal(d2.request.status_ar, 'تم التسليم'); assert.match(d2.request.next.what, /تأكيد الاستلام/);
  const my = ok(await call('GET', '/cx/my', undefined, 'emp')); const mine = my.assets.find((a) => a.code === 'LT-001');
  assert.ok(mine && mine.pending_confirm && mine.holder_name === 'فهد السبيعي');
  ok(await call('POST', `/cx/asset-moves/${iss.id}/confirm`, { decision: 'confirm' }, 'emp'));
  assert.equal(ok(await call('GET', `/cx/requests/${rq.id}`, undefined, 'emp')).request.status, 'completed');
  // إرجاع بمحضر مستقل: صور إلزامية، ونتيجة الفحص
  fail(await call('POST', `/cx/assets/${lt.id}/action`, { action: 'return', condition: 'خدوش بسيطة' }, 'store'), 400, /صور/);
  const ret = ok(await call('POST', `/cx/assets/${lt.id}/action`, { action: 'return', condition: 'خدوش بسيطة', result: 'available', files: [await file('store', 'photo')] }, 'store'));
  assert.notEqual(ret.id, iss.id); assert.equal(ret.asset.status, 'available');
  const pdf = await call('GET', `/cx/asset-moves/${ret.id}/print`, undefined, 'admin', { raw: true }); assert.equal(pdf.status, 200); assert.match(pdf.buf.toString(), /محضر إرجاع عهدة/); assert.match(pdf.buf.toString(), /فهد السبيعي/);
  const pdf2 = (await call('GET', `/cx/asset-moves/${iss.id}/print`, undefined, 'emp', { raw: true })).buf.toString(); assert.match(pdf2, /محضر تسليم عهدة/); assert.match(pdf2, /أكد الاستلام إلكترونيًا/);
  // إخلاء الطرف
  const me = q.get("SELECT m.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = 'emp1@fuelapp.demo'").id;
  const cl = ok(await call('GET', `/cx/clearance/${me}`, undefined, 'admin'));
  assert.ok(cl.returned.some((x) => x.code === 'LT-001' && x.return_move)); assert.ok(cl.held.some((x) => x.code === 'TL-014')); assert.equal(cl.cleared, false);
  // اختلاف عند الاستلام يحوّل العهدة للمراجعة
  const tl = q.get("SELECT * FROM cx_assets WHERE code = 'LT-002'");
  const rq2 = ok(await call('POST', '/cx/requests', { type: 'custody_new', asset_type: 'laptop', branch_id: 'br_1', reason: 'بديل مؤقت' }, 'emp'));
  ok(await call('POST', `/cx/requests/${rq2.id}/decide`, { decision: 'approve' }, 'mgr'));
  const iss2 = ok(await call('POST', `/cx/assets/${tl.id}/action`, { action: 'issue', request_id: rq2.id, condition: 'جيدة', accessories: 'شاحن' }, 'store'));
  fail(await call('POST', `/cx/asset-moves/${iss2.id}/confirm`, { decision: 'dispute' }, 'emp'), 400);
  ok(await call('POST', `/cx/asset-moves/${iss2.id}/confirm`, { decision: 'dispute', note: 'الشاحن غير موجود' }, 'emp'));
  assert.equal(q.get('SELECT status FROM cx_assets WHERE id = ?', tl.id).status, 'review');
});

test('٢) قطع الغيار: الورشة تطلب ٣ فلاتر ← المشرف يعتمد ← المستودع يمسح QR ويصرف ← ٢٠ إلى ١٧ ← أمر الورشة وExcel', async () => {
  const flt = q.get("SELECT * FROM cx_items WHERE code = 'FLT-OIL-01'");
  assert.equal(q.get("SELECT qty FROM cx_stock WHERE warehouse_id = 'wh_demo_1' AND item_id = ?", flt.id).qty, 20);
  const rq = ok(await call('POST', '/cx/requests', { type: 'parts_issue', warehouse_id: 'wh_demo_1', work_order_id: 'wo_demo_1', branch_id: 'br_1', reason: 'تغيير الزيت والفلاتر', lines: [{ item_id: flt.id, qty: 3 }] }, 'emp'));
  assert.match(rq.next.what, /مشرف الورشة/);
  // التنفيذ ممنوع قبل الاعتماد
  fail(await call('POST', `/cx/requests/${rq.id}/fulfil-lines`, { lines: [] }, 'store'), 409);
  ok(await call('POST', `/cx/requests/${rq.id}/decide`, { decision: 'approve' }, 'mgr'));
  const d = ok(await call('GET', `/cx/requests/${rq.id}`, undefined, 'store')); assert.ok(d.can.fulfil);
  const sc = ok(await call('GET', `/cx/scan/${flt.qr_token}`, undefined, 'store')); assert.equal(sc.kind, 'item');
  fail(await call('GET', `/cx/scan/${flt.qr_token}`, undefined, 'emp'), 403);
  const line = d.lines[0];
  // تنفيذ جزئي ثم الباقي، ومفتاح العملية يمنع الصرف المكرر
  const p1 = ok(await call('POST', `/cx/requests/${rq.id}/fulfil-lines`, { op_key: 'scan-1', lines: [{ line_id: line.id, qty: 2 }], received_by: 'فهد السبيعي' }, 'store'));
  assert.equal(p1.status, 'partially_fulfilled');
  const dup = ok(await call('POST', `/cx/requests/${rq.id}/fulfil-lines`, { op_key: 'scan-1', lines: [{ line_id: line.id, qty: 2 }] }, 'store')); assert.ok(dup.moves[0].duplicate);
  fail(await call('POST', `/cx/requests/${rq.id}/fulfil-lines`, { lines: [{ line_id: line.id, qty: 2 }] }, 'store'), 409, /المتبقي 1/);
  const p2 = ok(await call('POST', `/cx/requests/${rq.id}/fulfil-lines`, { op_key: 'scan-2', lines: [{ line_id: line.id, qty: 1 }] }, 'store'));
  assert.equal(p2.status, 'completed');
  assert.equal(q.get("SELECT qty FROM cx_stock WHERE warehouse_id = 'wh_demo_1' AND item_id = ?", flt.id).qty, 17);
  const wo = ok(await call('GET', '/cx/work-orders/wo_demo_1', undefined, 'admin'));
  assert.equal(wo.parts.reduce((a, m) => a + m.qty, 0), 3); assert.equal(wo.parts_cost_halalas, 3 * 8500); assert.match(wo.parts[0].target_label, /VH-HLX-05/);
  const x = await call('GET', '/cx/reports/parts?format=xlsx', undefined, 'admin', { raw: true }); const rows = await xlsxRows(x.buf);
  const hd = rows[2]; const r = rows.filter((x) => x[hd.indexOf('القطعة')] === 'فلتر زيت محرك');
  assert.equal(r.reduce((a, x) => a + Number(x[hd.indexOf('الكمية')]), 0), 3); assert.equal(r[0][hd.indexOf('أمر الورشة')], 'WO-000001');
  const sm = await xlsxRows((await call('GET', '/cx/reports/stock?format=xlsx', undefined, 'admin', { raw: true })).buf);
  assert.ok(sm.some((x) => x.includes('17')), 'الرصيد بعد في حركات المستودع');
  // قطعة برقم تسلسلي: QR مستقل لكل وحدة
  const gps = q.get("SELECT * FROM cx_serials WHERE serial = 'GPS-2408-001'");
  assert.equal(ok(await call('GET', `/cx/scan/${gps.qr_token}`, undefined, 'store')).kind, 'serial');
  ok(await call('POST', '/cx/moves', { kind: 'issue', item_id: 'itm_demo_gps', warehouse_id: 'wh_demo_1', serial_id: gps.qr_token, work_order_id: 'wo_demo_1' }, 'store'));
  assert.equal(q.get('SELECT status FROM cx_serials WHERE id = ?', gps.id).status, 'installed');
  fail(await call('POST', '/cx/moves', { kind: 'issue', item_id: 'itm_demo_gps', warehouse_id: 'wh_demo_1', serial_id: gps.qr_token, work_order_id: 'wo_demo_1' }, 'store'), 409, /ليست متاحة/);
  // الموظف لا يصرف من المستودع مباشرة
  fail(await call('POST', '/cx/moves', { kind: 'issue', item_id: flt.id, warehouse_id: 'wh_demo_1', qty: 1, work_order_id: 'wo_demo_1' }, 'emp'), 403);
  // ملصقات QR دفعة واحدة
  const lb = await call('GET', `/cx/labels?kind=item&ids=${flt.id},itm_demo_air`, undefined, 'store', { raw: true }); assert.match(lb.buf.toString(), /فلتر هواء/); assert.match(lb.buf.toString(), /<svg/);
});

test('٣) العقد: طلب تجديد ← نسخة جديدة تعيد الاعتماد ← المعتمدون ← إرسال النسخة المعتمدة ← التوقيع ← مراجعة من اعتمد وأي نسخة', async () => {
  const old = q.get("SELECT * FROM cx_contracts WHERE id = 'cxc_demo_1'");
  const v1 = await file('emp', 'contract_version', PDF('مسودة 1'), 'draft-v1.pdf', 'application/pdf');
  const start = new Date(Date.parse(old.end_date) + 864e5).toISOString().slice(0, 10), end = new Date(Date.parse(old.end_date) + 366 * 864e5).toISOString().slice(0, 10);
  const rq = ok(await call('POST', '/cx/requests', { type: 'contract_renew', contract_id: old.id, value: 495000, start_date: start, end_date: end, duration_months: 12, reason: 'استمرار صيانة المعدات', files: [v1] }, 'emp'));
  ok(await call('POST', `/cx/requests/${rq.id}/decide`, { decision: 'comment', comment: 'راجعوا بند الاستجابة الطارئة' }, 'mgr'));
  ok(await call('POST', `/cx/requests/${rq.id}/decide`, { decision: 'approve' }, 'mgr'));
  // نسخة جديدة بعد موافقة المدير: يعاد الاعتماد ليعرف كل معتمد ما راجع
  const v2 = await file('emp', 'x', PDF('مسودة 2'), 'draft-v2.pdf', 'application/pdf');
  ok(await call('POST', `/cx/requests/${rq.id}/versions`, { file_id: v2.file_id, note: 'تعديل بند الاستجابة 4 ساعات' }, 'emp'));
  let d = ok(await call('GET', `/cx/requests/${rq.id}`, undefined, 'admin')); assert.equal(d.request.status, 'pending'); assert.equal(d.steps[0].state, 'current'); assert.equal(d.latest_version.version, 2);
  fail(await call('POST', `/cx/requests/${rq.id}/decide`, { decision: 'approve' }, 'admin'), 403, /ليس بانتظار/);
  // تفويض مؤقت: المدير في إجازة، مدير الشركة ينوب عنه
  const mgrM = q.get("SELECT m.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = 'mgr1@fuelapp.demo' AND m.company_id = 'co_cli1'").id, admM = q.get("SELECT m.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = 'client1@fuelapp.demo' AND m.company_id = 'co_cli1'").id;
  const t0 = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  ok(await call('POST', '/cx/delegations', { to_membership_id: admM, starts_on: t0, ends_on: t0, reason: 'إجازة' }, 'mgr'));
  const older = q.get('SELECT id FROM cx_contract_versions WHERE request_id = ? AND version = 1', rq.id).id;
  fail(await call('POST', `/cx/requests/${rq.id}/decide`, { decision: 'approve', version_id: older }, 'admin'), 409, /نسخة أحدث/);
  ok(await call('POST', `/cx/requests/${rq.id}/decide`, { decision: 'approve', version_id: d.latest_version.id, comment: 'نيابة عن المدير' }, 'admin'));
  ok(await call('POST', `/cx/requests/${rq.id}/decide`, { decision: 'approve', comment: 'اعتماد نهائي' }, 'admin'));
  d = ok(await call('GET', `/cx/requests/${rq.id}`, undefined, 'emp'));
  assert.equal(d.contract.status, 'approved'); assert.equal(d.contract.status_ar, 'معتمد داخليًا');
  const dec = d.decisions.filter((x) => x.revision === 2);
  assert.equal(dec[0].on_behalf_name, 'م. خالد الزهراني'); assert.equal(dec[0].user_name, 'م. عبدالرحمن الراشد'); assert.equal(dec[0].version, 2);
  assert.ok(d.decisions.some((x) => x.revision === 1 && x.version === 1 && x.decision === 'approve'), 'موافقة المدير على النسخة 1 محفوظة');
  // الموظف لا يرسل؛ المخوّل يرسل النسخة المعتمدة
  const cid = d.contract.id;
  fail(await call('POST', `/cx/contracts/${cid}/send`, { channel: 'email', recipient: 'contracts@maintenance.example' }, 'emp'), 403);
  const s = ok(await call('POST', `/cx/contracts/${cid}/send`, { channel: 'email', recipient: 'contracts@maintenance.example' }, 'admin')); assert.equal(s.version, 2);
  const tk = s.link.split('/').pop();
  const pub = ok(await call('GET', `/public/cs/${tk}`)); assert.equal(pub.version, 2); assert.equal(pub.supplier, 'مؤسسة الصيانة المتقدمة');
  const pf = await call('GET', `/public/cs/${tk}/file`, undefined, null, { raw: true }); assert.match(pf.buf.toString(), /مسودة 2/);
  ok(await call('POST', `/public/cs/${tk}/sign`, { signer_name: 'م. ياسر القرني', signer_title: 'المدير العام', agree: true }));
  const c = ok(await call('GET', `/cx/contracts/${cid}`, undefined, 'admin'));
  assert.ok(['signed', 'active'].includes(c.contract.status)); assert.equal(c.sends[0].status, 'signed'); assert.equal(c.sends[0].version, 2);
  assert.equal(c.contract.end_date, end); assert.equal(c.contract.parent_no, old.no); assert.equal(c.contract.sign_proof.document_sha256.length, 64);
  assert.deepEqual(c.approvals.filter((a) => a.decision === 'approve').map((a) => [a.user_name, a.version]), [['م. خالد الزهراني', 1], ['م. عبدالرحمن الراشد', 2], ['م. عبدالرحمن الراشد', 2]]);
  const ex = await xlsxRows((await call('GET', '/cx/reports/contracts?format=xlsx', undefined, 'admin', { raw: true })).buf);
  assert.ok(ex.some((r) => r.includes(c.contract.no) && r.includes(old.no)));
});

test('٤) سياسة إعادة المراجعة، الإرجاع للاستكمال، اللوحة، الصلاحيات والاستيراد', async () => {
  // شراء: المدير ← المشتريات ← المالية فوق الحد؛ زيادة المبلغ بعد الاعتماد تعيده للمراجعة
  const rq = ok(await call('POST', '/cx/requests', { type: 'purchase', branch_id: 'br_1', reason: 'غير متوفر بالمستودع', supplier: 'مؤسسة القطع', lines: [{ description: 'بطارية 200 أمبير', qty: 2, unit_cost: 900 }] }, 'emp'));
  ok(await call('POST', `/cx/requests/${rq.id}/decide`, { decision: 'return', comment: 'أرفق عرض السعر' }, 'mgr'));
  assert.equal(ok(await call('GET', `/cx/requests/${rq.id}`, undefined, 'emp')).request.status, 'returned');
  ok(await call('PUT', `/cx/requests/${rq.id}`, { reason: 'غير متوفر — مرفق عرض السعر', files: [await file('emp', 'quote', PDF('عرض'), 'q.pdf', 'application/pdf')] }, 'emp'));
  ok(await call('POST', `/cx/requests/${rq.id}/decide`, { decision: 'approve' }, 'mgr'));
  const procure = (await call('POST', '/auth/login', { email: 'procure1@fuelapp.demo', password: DEMO_PASSWORD })).body.token; tok.proc = procure;
  ok(await call('POST', `/cx/requests/${rq.id}/decide`, { decision: 'approve' }, 'proc'));
  const r1 = ok(await call('POST', `/cx/requests/${rq.id}/fulfil`, { po_number: 'PO-7781', amount: 2400, supplier: 'مؤسسة القطع' }, 'proc'));
  assert.equal(r1.rereview, true);
  const d = ok(await call('GET', `/cx/requests/${rq.id}`, undefined, 'admin')); assert.equal(d.request.status, 'pending'); assert.equal(d.request.amount_sar, 2400); assert.equal(d.request.revision, 3);
  // لوحة الإدارة: كل رقم له رابط
  const dash = ok(await call('GET', '/cx/dashboard', undefined, 'admin'));
  const t = (k) => dash.tiles.find((x) => x.key === k);
  assert.ok(t('overdue_returns').value >= 1); assert.ok(t('low_stock').value >= 1); assert.ok(t('pending').value >= 1); assert.ok(t('contracts_expiring').value >= 0);
  assert.ok(dash.waiting_on.some((w) => w.name === 'م. خالد الزهراني'));
  assert.equal(ok(await call('GET', '/cx/assets?overdue=1', undefined, 'admin')).length, t('overdue_returns').value);
  fail(await call('GET', '/cx/dashboard', undefined, 'emp'), 403);
  // الموظف يرى عهده فقط، والشركة الثانية لا ترى شيئًا
  assert.ok(ok(await call('GET', '/cx/assets', undefined, 'emp')).every((a) => a.holder_name === 'فهد السبيعي'));
  assert.equal(ok(await call('GET', '/cx/requests?box=all', undefined, 'client2')).length, 0);
  fail(await call('GET', `/cx/requests/${rq.id}`, undefined, 'client2'), 404);
  // استيراد Excel بمعاينة المكررات والأخطاء
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('a'); ws.addRow(X.IMPORT_COLS.assets.map((c) => c[1]));
  ws.addRow(['LT-010', 'لابتوب HP', 'لابتوب', 'فرع الرياض', 'المكتب', 'HP-1']); ws.addRow(['LT-001', 'مكرر', 'لابتوب']); ws.addRow(['X-1', 'خطأ', 'طائرة']);
  const fd = () => { const f = new FormData(); return wb.xlsx.writeBuffer().then((b) => { f.append('file', new Blob([b]), 'a.xlsx'); return f; }); };
  const chk = ok(await call('POST', '/cx/import/assets/check', undefined, 'store', { form: await fd() }));
  assert.deepEqual([chk.summary.new, chk.summary.duplicate, chk.summary.error], [1, 1, 1]);
  const cm = ok(await call('POST', '/cx/import/assets/commit', undefined, 'store', { form: await fd() })); assert.equal(cm.created, 1);
  assert.ok(q.get("SELECT qr_token FROM cx_assets WHERE code = 'LT-010'").qr_token);
  // التأخر عند المعتمد: تنبيه ومستوى أعلى
  q.run("UPDATE cx_requests SET step_since = ? WHERE id = ?", new Date(Date.now() - 30 * 3600e3).toISOString(), rq.id); X.tick();
  assert.ok(notesFor('mgr1@fuelapp.demo', /تأخر طلب/).length >= 1); assert.ok(notesFor('client1@fuelapp.demo', /طلب متأخر/).length >= 1);
  // سجل التدقيق باسم المستخدم الفعلي
  assert.ok(q.get("SELECT 1 FROM audit_log a JOIN users u ON u.id = a.user_id WHERE a.action = 'cx.request.approve' AND u.email = 'mgr1@fuelapp.demo'"));
});

test('٥) الأصول: رفع 500 أصل ← 500 رمز QR مستقل وملف PDF واحد، 501 مرفوض بالحد الأقصى، إعادة الرفع مكررة، وإضافة أصل مفرد', async () => {
  const H = X.IMPORT_COLS.assets.map((c) => c[1]);
  const book = async (n, start = 1, extra = []) => { const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('الأصول'); ws.addRow(H);
    for (let i = start; i < start + n; i++) ws.addRow([`AST-${String(i).padStart(4, '0')}`, `أصل رقم ${i}`, ['لابتوب', 'جوال', 'أداة', 'مولد', 'جهاز تتبع'][i % 5], i % 2 ? 'فرع الرياض' : 'فرع شمال الرياض', i % 2 ? 'PRJ-101' : 'مستودع الموقع الجنوبي', `SN-${i}`]);
    for (const r of extra) ws.addRow(r);
    return Buffer.from(await wb.xlsx.writeBuffer()); };
  const form = (buf) => { const f = new FormData(); f.append('file', new Blob([buf]), 'assets.xlsx'); return f; };
  // القالب العربي
  const tpl = await call('GET', '/cx/import/assets/template', undefined, 'admin', { raw: true }); assert.equal(tpl.status, 200);
  const twb = new ExcelJS.Workbook(); await twb.xlsx.load(tpl.buf); assert.deepEqual(twb.worksheets[0].getRow(1).values.slice(1), ['رقم الأصل', 'اسم الأصل', 'النوع', 'الفرع', 'المشروع أو الموقع', 'الرقم التسلسلي']);
  assert.ok(twb.getWorksheet('القوائم') && twb.getWorksheet('التعليمات'));
  // 501 صف: رسالة الحد الأقصى بعدد الأصول
  const big = await book(501, 5000);
  const r501 = await call('POST', '/cx/import/assets/check', undefined, 'admin', { form: form(big) });
  assert.equal(r501.status, 413); assert.match(r501.body.error, /501/); assert.match(r501.body.error, /الحد الأقصى 500/); assert.match(r501.body.error, /قسّم/);
  assert.equal((await call('POST', '/cx/import/assets/commit', undefined, 'admin', { form: form(big) })).status, 413);
  // 500 صالح + صفوف مكررة وخاطئة إضافية في ملف آخر
  const f500 = await book(500);
  const chk = ok(await call('POST', '/cx/import/assets/check', undefined, 'admin', { form: form(f500) }));
  assert.deepEqual([chk.summary.total, chk.summary.new, chk.summary.duplicate, chk.summary.error], [500, 500, 0, 0]);
  const t0 = Date.now(); const cm = ok(await call('POST', '/cx/import/assets/commit', undefined, 'admin', { form: form(f500) })); const ms = Date.now() - t0;
  assert.equal(cm.created, 500); assert.ok(cm.batch);
  const toks = q.all('SELECT qr_token FROM cx_assets WHERE import_batch = ?', cm.batch).map((x) => x.qr_token);
  assert.equal(toks.length, 500); assert.equal(new Set(toks).size, 500, '500 رمز مستقل');
  const a7 = q.get("SELECT * FROM cx_assets WHERE code = 'AST-0007'"); assert.equal(a7.project_id, 'prj_1'); assert.equal(a7.serial, 'SN-7');
  const a8 = q.get("SELECT * FROM cx_assets WHERE code = 'AST-0008'"); assert.equal(a8.location, 'مستودع الموقع الجنوبي'); assert.equal(a8.branch_id, 'br_2');
  // ملف PDF واحد لكل الرموز المضافة (21 ملصقًا في الصفحة)
  const pdf = await call('GET', `/cx/labels.pdf?batch=${cm.batch}&download=1`, undefined, 'admin', { raw: true });
  assert.equal(pdf.status, 200); assert.equal(pdf.type, 'application/pdf'); assert.equal(pdf.buf.subarray(0, 4).toString(), '%PDF');
  assert.equal((pdf.buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, Math.ceil(500 / 21));
  // إعادة رفع نفس الملف: يتعرف على الأصول المسجلة برقم الأصل
  const again = ok(await call('POST', '/cx/import/assets/check', undefined, 'admin', { form: form(f500) }));
  assert.equal(again.summary.duplicate, 500); assert.match(again.rows[0].existing, /مسجل مسبقًا/);
  // ملف به صحيح ومكرر وخاطئ ← اعتماد الصحيح فقط وتنزيل ملف الأخطاء
  const mixed = await book(2, 600, [['AST-0001', 'مكرر', 'لابتوب'], ['', 'بلا رقم', 'لابتوب'], ['AST-9001', 'نوع خطأ', 'طائرة'], ['AST-9002', 'فرع خطأ', 'جوال', 'فرع غير موجود'], ['AST-0600', 'مكرر داخل الملف', 'أداة']]);
  const mc = ok(await call('POST', '/cx/import/assets/check', undefined, 'admin', { form: form(mixed) }));
  assert.deepEqual([mc.summary.new, mc.summary.duplicate, mc.summary.error], [2, 2, 3]);
  const er = await call('POST', '/cx/import/assets/errors', undefined, 'admin', { raw: true, form: form(mixed) }); const erRows = await xlsxRows(er.buf);
  assert.equal(erRows.length, 5 + 1); assert.ok(erRows[0].includes('السبب')); assert.ok(erRows.some((r) => r.join(' ').includes('غير معروف')));
  assert.equal(ok(await call('POST', '/cx/import/assets/commit', undefined, 'admin', { form: form(mixed) })).created, 2);
  // إضافة أصل مفرد: الرمز فوري، والمسح يفتح بطاقة الأصل الصحيح حسب الصلاحية
  const one = ok(await call('POST', '/cx/assets', { code: 'AST-9100', name: 'جهاز تتبع للمركبة VH-HLX-05', type: 'tracker', branch_id: 'br_1', serial: 'GPS-77' }, 'admin'));
  assert.ok(one.qr_token);
  const svg = await call('GET', `/cx/assets/${one.id}/qr.svg`, undefined, 'admin', { raw: true }); assert.match(svg.buf.toString(), /<svg/);
  const sc = ok(await call('GET', `/cx/scan/${one.qr_token}`, undefined, 'admin')); assert.equal(sc.to, `/cx/assets/${one.id}`);
  assert.equal(ok(await call('GET', sc.to.replace('/cx', '/cx'), undefined, 'admin')).asset.code, 'AST-9100');
  fail(await call('GET', `/cx/scan/${one.qr_token}`, undefined, 'client2'), 404);
  fail(await call('GET', `/cx/scan/${one.qr_token}`, undefined, 'emp'), 404, /الأصل غير موجود/);
  const single = await call('GET', `/cx/labels.pdf?ids=${one.id}&single=1`, undefined, 'admin', { raw: true });
  const single2 = await call('GET', `/cx/labels.pdf?ids=${one.id}&single=1`, undefined, 'admin', { raw: true });
  assert.equal((single.buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 1);
  assert.equal(q.get('SELECT qr_token FROM cx_assets WHERE id = ?', one.id).qr_token, one.qr_token, 'إعادة الطباعة بنفس الرمز');
  fail(await call('POST', '/cx/assets', { code: 'ast-9100', name: 'مكرر', type: 'tool', branch_id: 'br_1' }, 'admin'), 409, /مسجل مسبقًا/);
  console.log(`    500 أصل في ${ms} مللي ثانية`);
});
