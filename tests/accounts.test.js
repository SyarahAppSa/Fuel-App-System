// متطلبات مراجعة المنصة: المستخدمون والصلاحيات (شركة/فرع/مشروع)، خريطة نقاط أرامكو المؤهلة، محفظة الشركة والفروع،
// الدفع الآجل وسقوف الفروع، حجز أرامكو بالتفويض أو من العميل، التقرير الموحد، وفصل العرض عن الإنتاج
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-acc-'));
process.env.FUELAPP_DB = path.join(tmp, 'acc.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
process.env.FUELAPP_OPEN_DEMO = '1';
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');
const { sampleAramcoPdf, makePng } = await import('../server/samples.js');
const { resetDemoCache } = await import('../server/routes/core.js');

let server, base; const tok = {}; const S = {};
const day = (n) => new Date(Date.now() + n * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
let opn = 0; const op = () => `op_acc_${++opn}`;
before(async () => {
  openDb(); await seedDemo();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ client: 'client1@fuelapp.demo', procure: 'procure1@fuelapp.demo', fin: 'finance1@fuelapp.demo', branch: 'branch2@fuelapp.demo', other: 'client2@fuelapp.demo', admin: 'admin@fuelapp.demo', ops: 'ops@fuelapp.demo', car1: 'carrier1@fuelapp.demo', driver: 'driver1@fuelapp.demo' }))
    tok[k] = await login(e);
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function login(email, password = DEMO_PASSWORD) {
  const r = await call('POST', '/auth/login', { email, password });
  const m = r.body.memberships?.find((x) => x.company_type !== 'carrier' || !email.startsWith('client')) || r.body.memberships?.[0];
  if (r.body.token && m && r.body.memberships.length > 1) return (await call('POST', '/auth/login', { email, password, membership_id: m.id })).body.token;
  return r.body.token;
}
async function call(method, url, body, who, form, raw) {
  const headers = {}; if (who) headers.Authorization = 'Bearer ' + (tok[who] || who);
  let payload; if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(base + url, { method, headers, body: payload });
  if (raw) return { status: r.status, buf: Buffer.from(await r.arrayBuffer()) };
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };

test('دعوة موظف بنطاق فرع: الرابط، القبول، وما يراه داخل فرعه فقط', async () => {
  assert.equal((await call('POST', '/team/invite', { email: 'x@y.co', role: 'procurement' }, 'procure')).status, 403, 'المشتريات لا تدير الفريق');
  assert.equal((await call('POST', '/team/invite', { email: 'new.pm@rasikh.sa', role: 'carrier_admin' }, 'client')).status, 400, 'دور غير متاح للعميل');
  assert.equal((await call('POST', '/team/invite', { email: 'new.pm@rasikh.sa', role: 'project_manager', scope_branch_id: 'br_1', scope_project_id: 'prj_2' }, 'client')).status, 400, 'المشروع ليس ضمن الفرع');
  const inv = ok(await call('POST', '/team/invite', { email: 'New.PM@rasikh.sa', name: 'سارة القحطاني', role: 'project_manager', scope_branch_id: 'br_2' }, 'client'));
  assert.match(inv.link, /^\/invite\/[0-9a-f]{48}$/); assert.equal(inv.existing_user, false);
  assert.equal((await call('POST', '/team/invite', { email: 'new.pm@rasikh.sa', role: 'project_manager' }, 'client')).status, 409, 'دعوة سارية مكررة');
  const token = inv.link.split('/').pop();
  const info = ok(await call('GET', '/public/invite/' + token));
  assert.equal(info.scope_ar, 'فرع فرع شمال الرياض'); assert.equal(info.email, 'new.pm@rasikh.sa');
  assert.equal((await call('POST', `/public/invite/${token}/accept`, { name: 'سارة القحطاني', password: 'short' })).status, 400);
  const acc = ok(await call('POST', `/public/invite/${token}/accept`, { name: 'سارة القحطاني', password: 'Strong#Pass1' }));
  tok.pm = acc.token;
  assert.equal((await call('POST', `/public/invite/${token}/accept`, { name: 'س', password: 'Strong#Pass1' })).status, 410, 'تُستخدم مرة واحدة');
  const me = ok(await call('GET', '/me', undefined, 'pm'));
  assert.equal(me.role, 'project_manager'); assert.equal(me.scope_branch_id, 'br_2');
  const org = ok(await call('GET', '/org', undefined, 'pm'));
  assert.deepEqual(org.projects.map((p) => p.id), ['prj_2']); assert.ok(org.sites.every((x) => x.project_id === 'prj_2'));
  assert.equal((await call('GET', '/projects/prj_1', undefined, 'pm')).status, 404);
  const trips = ok(await call('GET', '/trips', undefined, 'pm'));
  assert.ok(trips.length > 0 && trips.every((t) => q.get('SELECT o.project_id FROM trips t JOIN orders o ON o.id = t.order_id WHERE t.id = ?', t.id).project_id === 'prj_2'), 'رحلات فرعه فقط');
  const team = ok(await call('GET', '/team', undefined, 'client'));
  S.pm = team.members.find((m) => m.email === 'new.pm@rasikh.sa');
  assert.equal(S.pm.scope_ar, 'فرع فرع شمال الرياض'); assert.equal(S.pm.invited_by_name, 'م. عبدالرحمن الراشد');
});

test('تعديل الصلاحيات يسري فورًا، والإيقاف يخرج الموظف من كل الأجهزة', async () => {
  ok(await call('PUT', '/team/' + S.pm.id, { role: 'project_manager', scope_project_id: 'prj_1' }, 'client'));
  assert.equal((await call('GET', '/me', undefined, 'pm')).status, 401, 'الجلسة القديمة أُلغيت');
  tok.pm = await login('new.pm@rasikh.sa', 'Strong#Pass1');
  assert.deepEqual(ok(await call('GET', '/org', undefined, 'pm')).projects.map((p) => p.id), ['prj_1']);
  assert.equal((await call('POST', `/team/${S.pm.id}/suspend`, {}, 'client')).status, 400, 'السبب مطلوب');
  ok(await call('POST', `/team/${S.pm.id}/suspend`, { reason: 'انتهاء التعاقد' }, 'client'));
  assert.equal((await call('GET', '/me', undefined, 'pm')).status, 401);
  assert.equal((await call('POST', '/auth/login', { email: 'new.pm@rasikh.sa', password: 'Strong#Pass1' })).status, 403, 'لا دخول لموقوف');
  ok(await call('POST', `/team/${S.pm.id}/reactivate`, {}, 'client'));
  assert.ok(await login('new.pm@rasikh.sa', 'Strong#Pass1'));
  const meId = ok(await call('GET', '/team', undefined, 'client')).members.find((m) => m.is_me).id;
  assert.equal((await call('POST', `/team/${meId}/suspend`, { reason: 'x' }, 'client')).status, 409, 'لا يوقف نفسه');
  assert.equal((await call('PUT', `/team/${S.pm.id}`, { role: 'project_manager' }, 'other')).status, 404, 'شركة أخرى');
  const i2 = ok(await call('POST', '/team/invite', { email: 'temp@rasikh.sa', role: 'finance' }, 'client'));
  ok(await call('POST', `/team/invites/${i2.id}/revoke`, {}, 'client'));
  assert.equal((await call('GET', '/public/invite/' + i2.link.split('/').pop())).status, 410);
  const i3 = ok(await call('POST', '/team/invite', { email: 'old@rasikh.sa', role: 'finance' }, 'client'));
  q.run("UPDATE invitations SET expires_at = '2000-01-01T00:00:00Z' WHERE id = ?", i3.id);
  assert.equal((await call('POST', `/public/invite/${i3.link.split('/').pop()}/accept`, { name: 'قديم', password: 'Strong#Pass1' })).status, 410, 'منتهية');
});

test('خريطة أرامكو: النقاط المؤهلة لحساب العميل ونوع الوقود', async () => {
  const pts = ok(await call('GET', '/loading-map', undefined, 'client'));
  assert.ok(pts.length >= 8 && pts.every((p) => p.lat && p.lng));
  const ryd = pts.find((p) => p.id === 'lp_ryd'), jed = pts.find((p) => p.id === 'lp_jed'), qsm = pts.find((p) => p.id === 'lp_qsm');
  assert.equal(ryd.eligible, true); assert.deepEqual(ryd.eligible_products, ['diesel', 'gasoline91']); assert.equal(ryd.aramco_customer_no, 'ARC-778120');
  assert.equal(jed.eligible, false); assert.deepEqual(qsm.eligible_products, ['diesel']);
});

test('المحفظة: التوزيع على الفروع والاسترجاع، وفرع لا يرى إلا محفظته', async () => {
  const w = ok(await call('GET', '/wallet', undefined, 'client')).wallet;
  assert.equal(w.main.available_halalas, 8_000_000); assert.equal(w.branches.find((b) => b.branch_id === 'br_2').available_halalas, 4_000_000);
  ok(await call('POST', '/wallet/allocate', { branch_id: 'br_2', amount_sar: 10000 }, 'client'));
  assert.equal((await call('POST', '/wallet/allocate', { branch_id: 'br_2', amount_sar: 999999 }, 'client')).status, 409, 'أكثر من المتاح');
  ok(await call('POST', '/wallet/allocate', { branch_id: 'br_1', direction: 'return', amount_sar: 5000 }, 'client'));
  const w2 = ok(await call('GET', '/wallet', undefined, 'client')).wallet;
  assert.equal(w2.main.available_halalas, 8_000_000 - 1_000_000 + 500_000);
  assert.equal(w2.branches.find((b) => b.branch_id === 'br_2').available_halalas, 5_000_000);
  assert.equal(w2.totals.balance_halalas, w.totals.balance_halalas, 'التوزيع لا يغير الإجمالي');
  const bw = ok(await call('GET', '/wallet', undefined, 'branch')).wallet;
  assert.equal(bw.main, null); assert.deepEqual(bw.branches.map((b) => b.branch_id), ['br_2']);
  assert.equal((await call('POST', '/wallet/allocate', { branch_id: 'br_2', amount_sar: 1 }, 'branch')).status, 403);
  // الشحن يمر بمطابقة مالية فيول آب
  // العميل يرى حسابات فيول آب البنكية، ويختار الحساب الذي حوّل له
  const banks = ok(await call('GET', '/wallet/bank-accounts', undefined, 'client'));
  assert.ok(banks.length >= 1 && banks.every((b) => /^SA\d{22}$/.test(b.iban) && b.beneficiary && b.iban_fmt.includes(' ')));
  assert.equal((await call('GET', '/wallet/bank-accounts', undefined, 'driver')).status, 403);
  assert.equal((await call('POST', '/wallet/topups', { amount_sar: 25000, bank_ref: 'ALR-TRF-1001' }, 'client')).status, 400, 'يلزم اختيار الحساب');
  const t = ok(await call('POST', '/wallet/topups', { amount_sar: 25000, bank_ref: 'ALR-TRF-1001', bank_account_id: banks[0].id, transfer_date: new Date().toISOString().slice(0, 10) }, 'client'));
  assert.equal((await call('POST', '/wallet/topups', { amount_sar: 100, bank_ref: 'ALR-TRF-1001', bank_account_id: banks[0].id }, 'client')).status, 409, 'مرجع مكرر');
  const mine = ok(await call('GET', '/wallet/topups', undefined, 'client'));
  assert.equal(mine[0].number, t.number); assert.equal(mine[0].bank_name, banks[0].bank_name); assert.equal(mine[0].status, 'pending');
  // الأدمن يدير الحسابات: آيبان سعودي صحيح فقط، والإيقاف يخفيه عن العميل
  assert.equal((await call('POST', '/admin/bank-accounts', { bank_name: 'بنك', beneficiary: 'فيول آب', iban: 'SA12' }, 'admin')).status, 400);
  assert.equal((await call('POST', '/admin/bank-accounts', { bank_name: 'بنك', beneficiary: 'فيول آب', iban: 'SA0000000000000000000009' }, 'ops')).status, 403);
  const nb = ok(await call('POST', '/admin/bank-accounts', { bank_name: 'بنك البلاد', beneficiary: 'شركة فيول آب', iban: 'sa00 1500 0000 0000 0000 0009', account_no: '9' }, 'admin'));
  assert.equal(nb.iban, 'SA0015000000000000000009');
  assert.ok(ok(await call('GET', '/wallet/bank-accounts', undefined, 'client')).some((b) => b.id === nb.id));
  ok(await call('PUT', '/admin/bank-accounts/' + nb.id, { ...nb, active: false }, 'admin'));
  assert.ok(!ok(await call('GET', '/wallet/bank-accounts', undefined, 'client')).some((b) => b.id === nb.id));
  assert.equal(ok(await call('GET', '/wallet', undefined, 'client')).wallet.main.balance_halalas, w2.main.balance_halalas, 'لا يُضاف قبل المطابقة');
  assert.equal((await call('POST', `/admin/topups/${t.id}/approve`, {}, 'ops')).status, 403, 'العمليات بلا صلاحية مالية');
  ok(await call('POST', `/admin/topups/${t.id}/approve`, {}, 'admin'));
  assert.equal(ok(await call('GET', '/wallet', undefined, 'client')).wallet.main.balance_halalas, w2.main.balance_halalas + 2_500_000);
  assert.equal((await call('POST', `/admin/topups/${t.id}/approve`, {}, 'admin')).status, 404, 'لا اعتماد مرتين');
  assert.equal((await call('POST', '/wallet/withdraw', { amount_sar: 100, iban: '123' }, 'client')).status, 400);
  ok(await call('POST', '/wallet/withdraw', { amount_sar: 1000, iban: 'SA03 8000 0000 6080 1016 7519' }, 'client'));
  S.mainAvail = ok(await call('GET', '/wallet', undefined, 'client')).wallet.main.available_halalas;
});

async function document(n, liters = 80000) {
  const fd = new FormData(); fd.append('file', new Blob([sampleAramcoPdf({ docNumber: 'SA-ACC-' + n, lpCode: 'RBP', lpName: 'Riyadh', liters, issue: day(0), valid: day(40) })], { type: 'application/pdf' }), 'd.pdf');
  const d = ok(await call('POST', '/documents', undefined, 'client', fd));
  ok(await call('POST', `/documents/${d.id}/approve`, { doc_number: 'SA-ACC-' + n, loading_point_id: 'lp_ryd', product: 'diesel', quantity_liters: liters }, 'client'));
  return d.id;
}
async function deliver(tripId, liters) {
  const tr = ok(await call('GET', '/trips/' + tripId, undefined, 'client'));
  if (tr.status === 'awaiting_acceptance') ok(await call('POST', `/carrier/trips/${tripId}/accept`, {}, 'car1'));
  ok(await call('POST', `/carrier/trips/${tripId}/assign`, { vehicle_id: 'veh_1', driver_id: 'drv_1' }, 'car1'));
  const photo = async (kind, stop) => { const fd = new FormData(); fd.append('photo', new Blob([makePng(40, 30)], { type: 'image/png' }), kind + '.png'); fd.append('kind', kind); if (stop) fd.append('stop_id', stop); fd.append('client_op_id', op()); ok(await call('POST', `/driver/trips/${tripId}/photos`, undefined, 'driver', fd)); };
  for (const to of ['to_loading', 'at_loading']) ok(await call('POST', `/driver/trips/${tripId}/advance`, { to, client_op_id: op() }, 'driver'), to);
  await photo('before_loading'); ok(await call('POST', `/driver/trips/${tripId}/advance`, { to: 'loaded', loaded_liters: liters, client_op_id: op() }, 'driver')); await photo('after_loading');
  ok(await call('POST', `/driver/trips/${tripId}/advance`, { to: 'to_delivery', client_op_id: op() }, 'driver'));
  const stop = ok(await call('POST', `/driver/trips/${tripId}/advance`, { to: 'at_site', client_op_id: op() }, 'driver')).stop_id;
  await photo('before_unloading', stop); ok(await call('POST', `/driver/trips/${tripId}/stops/${stop}/deliver`, { delivered_liters: liters, client_op_id: op() }, 'driver')); await photo('after_unloading', stop);
}

test('طلب من محفظة الفرع: يُحجز المبلغ، يتحرر بالإلغاء، ويُسدَّد تلقائيًا بالتسليم', async () => {
  S.doc = await document('0001');
  const opt = ok(await call('GET', '/payment-options?project_id=prj_2&total_halalas=100000', undefined, 'client'));
  assert.equal(opt.branch_id, 'br_2'); assert.equal(opt.wallet.enough, true); assert.equal(opt.credit.booking_by_ops, false, 'التفويض لا يشمل هذا الفرع');
  const body = (qty, extra = {}) => ({ route_price_id: 'rp_c1_ryd', aramco_document_id: S.doc, date: day(2), stops: [{ site_id: 'sit_2', mode: 'tank', tank_id: 'tnk_2', quantity_liters: qty }], payment_method: 'wallet', ...extra });
  const before = ok(await call('GET', '/wallet', undefined, 'client')).wallet.branches.find((b) => b.branch_id === 'br_2');
  const o = ok(await call('POST', '/orders', body(5000), 'client'));
  const total = JSON.parse(q.get('SELECT price_snapshot_json FROM orders WHERE id = ?', o.order_id).price_snapshot_json).total_halalas;
  const mid = ok(await call('GET', '/wallet', undefined, 'client')).wallet.branches.find((b) => b.branch_id === 'br_2');
  assert.equal(mid.reserved_halalas, before.reserved_halalas + total); assert.equal(mid.available_halalas, before.available_halalas - total); assert.equal(mid.balance_halalas, before.balance_halalas);
  // الاسترجاع لا يمس المحجوز
  assert.equal((await call('POST', '/wallet/allocate', { branch_id: 'br_2', direction: 'return', amount_sar: before.available_halalas / 100 }, 'client')).status, 409);
  ok(await call('POST', `/trips/${o.trip_id}/cancel`, { reason: 'اختبار التحرير' }, 'client'));
  assert.equal(ok(await call('GET', '/wallet', undefined, 'client')).wallet.branches.find((b) => b.branch_id === 'br_2').available_halalas, before.available_halalas, 'الإلغاء يحرر المبلغ');
  // رصيد غير كافٍ يرفض الطلب كاملًا
  q.run("INSERT INTO wallet_ledger(id,company_id,branch_id,kind,amount_halalas,note) VALUES ('wl_drain','co_cli1','br_2','return',?, 'اختبار')", -(before.available_halalas - 100));
  const n0 = q.get('SELECT COUNT(*) n FROM orders').n;
  const r = await call('POST', '/orders', body(5000), 'client');
  assert.equal(r.status, 409); assert.match(r.body.error, /رصيد/); assert.equal(q.get('SELECT COUNT(*) n FROM orders').n, n0, 'لا طلب يتيم');
  q.run("DELETE FROM wallet_ledger WHERE id = 'wl_drain'");
  // التسليم يسدد الفاتورة من المحفظة
  const o2 = ok(await call('POST', '/orders', body(5000), 'client'));
  await deliver(o2.trip_id, 5000);
  const inv = q.get('SELECT * FROM invoices WHERE trip_id = ?', o2.trip_id);
  assert.equal(inv.status, 'paid'); assert.equal(inv.paid_halalas, inv.total_halalas);
  const cap = q.get("SELECT * FROM wallet_ledger WHERE ref_type = 'invoice' AND ref_id = ?", inv.id);
  assert.equal(cap.kind, 'capture'); assert.equal(cap.amount_halalas, -inv.total_halalas); assert.equal(cap.branch_id, 'br_2');
  const after = ok(await call('GET', '/wallet', undefined, 'client')).wallet.branches.find((b) => b.branch_id === 'br_2');
  assert.equal(after.reserved_halalas, before.reserved_halalas, 'لا محجوز بعد السداد');
  assert.equal(after.balance_halalas, before.balance_halalas - inv.total_halalas);
});

test('الدفع الآجل: حد فيول آب، سقوف الفروع، وحجز أرامكو بالتفويض قبل التحميل', async () => {
  assert.equal((await call('PUT', '/admin/companies/co_cli1/credit', { limit_sar: 400000, terms_days: 30 }, 'ops')).status, 403);
  assert.equal((await call('PUT', '/admin/companies/co_cli1/credit', { limit_sar: 100000, terms_days: 30 }, 'admin')).status, 409, 'أقل من سقوف الفروع');
  ok(await call('PUT', '/admin/companies/co_cli1/credit', { limit_sar: 500000, terms_days: 45 }, 'admin'));
  assert.equal((await call('PUT', '/credit/caps', { caps: [{ branch_id: 'br_1', cap_sar: 400000 }, { branch_id: 'br_2', cap_sar: 200000 }] }, 'client')).status, 409, 'يتجاوز الحد');
  ok(await call('PUT', '/credit/caps', { caps: [{ branch_id: 'br_1', cap_sar: 300000 }, { branch_id: 'br_2', cap_sar: 1000 }] }, 'client'));
  assert.equal((await call('PUT', '/credit/caps', { caps: [] }, 'branch')).status, 403);
  // فرع الرياض مشمول بالتفويض: بلا مستند → حجز فريق العمليات
  const o = ok(await call('POST', '/orders', { route_price_id: 'rp_c1_ryd', date: day(3), stops: [{ site_id: 'sit_1', mode: 'tank', tank_id: 'tnk_1', quantity_liters: 6000 }], payment_method: 'credit' }, 'client'));
  S.credit = o;
  const row = q.get('SELECT * FROM orders WHERE id = ?', o.order_id);
  assert.equal(row.payment_method, 'credit'); assert.equal(row.aramco_booking_status, 'pending_ops'); assert.equal(row.aramco_document_id, null);
  assert.equal((await call('POST', '/orders', { route_price_id: 'rp_c1_ryd', date: day(3), stops: [{ site_id: 'sit_1', mode: 'tank', tank_id: 'tnk_1', quantity_liters: 6000 }], payment_method: 'wallet' }, 'client')).status, 400, 'غير الآجل يحتاج مستندًا');
  const cv = ok(await call('GET', '/wallet', undefined, 'client')).credit;
  const total = JSON.parse(row.price_snapshot_json).total_halalas;
  assert.equal(cv.reserved_halalas, total); assert.equal(cv.available_halalas, 50_000_000 - cv.used_halalas - total);
  // السقف الصغير لفرع الشمال يمنع الطلب
  const r = await call('POST', '/orders', { route_price_id: 'rp_c1_ryd', date: day(3), stops: [{ site_id: 'sit_2', mode: 'tank', tank_id: 'tnk_2', quantity_liters: 6000 }], payment_method: 'credit' }, 'client');
  assert.equal(r.status, 409); assert.match(r.body.error, /سقف الفرع/);
  // لا تحميل قبل الحجز
  ok(await call('POST', `/carrier/trips/${o.trip_id}/accept`, {}, 'car1'));
  ok(await call('POST', `/carrier/trips/${o.trip_id}/assign`, { vehicle_id: 'veh_1', driver_id: 'drv_1' }, 'car1'));
  const blocked = await call('POST', `/driver/trips/${o.trip_id}/advance`, { to: 'to_loading', client_op_id: op() }, 'driver');
  assert.equal(blocked.status, 409); assert.match(blocked.body.error, /أرامكو/);
  assert.equal((await call('POST', `/orders/${o.order_id}/aramco-booking`, { ref: 'ARB-5501' }, 'client')).status, 409, 'العمليات تتولى حجز هذا الطلب');
  const queue = ok(await call('GET', '/admin/payments', undefined, 'ops')).bookings;
  const item = queue.find((x) => x.id === o.order_id); assert.ok(item); assert.equal(item.aramco_customer_no, 'ARC-778120');
  ok(await call('POST', `/orders/${o.order_id}/aramco-booking`, { ref: 'ARB-2026-55018' }, 'ops'));
  const t = ok(await call('GET', '/trips/' + o.trip_id, undefined, 'car1'));
  assert.equal(t.aramco_booking_status, 'booked'); assert.equal(t.aramco_booking_ref, 'ARB-2026-55018');
  await deliver(o.trip_id, 6000);
  const inv = q.get('SELECT * FROM invoices WHERE trip_id = ?', o.trip_id);
  assert.equal(inv.status, 'issued');
  assert.equal(Math.round((new Date(inv.due_at) - new Date(inv.issued_at)) / 864e5), 45, 'استحقاق حسب أيام الآجل');
  const cv2 = ok(await call('GET', '/wallet', undefined, 'client')).credit;
  assert.equal(cv2.used_halalas, cv.used_halalas + inv.total_halalas); assert.equal(cv2.reserved_halalas, 0, 'المحجوز تحول لمستخدم');
});

test('بلا تفويض يغطي الفرع: يحجز العميل ويرفع المرجع، والعمليات تحوّل المتعذر للعميل', async () => {
  ok(await call('PUT', '/credit/caps', { caps: [{ branch_id: 'br_2', cap_sar: 100000 }] }, 'client'));
  const o = ok(await call('POST', '/orders', { route_price_id: 'rp_c1_ryd', date: day(4), stops: [{ site_id: 'sit_2', mode: 'tank', tank_id: 'tnk_2', quantity_liters: 4000 }], payment_method: 'credit' }, 'client'));
  assert.equal(q.get('SELECT aramco_booking_status FROM orders WHERE id = ?', o.order_id).aramco_booking_status, 'client_booking');
  assert.equal((await call('POST', `/orders/${o.order_id}/aramco-booking`, { ref: 'X' }, 'client')).status, 400, 'مرجع قصير');
  assert.equal((await call('POST', `/orders/${o.order_id}/aramco-booking`, { ref: 'ARB-2026-55018' }, 'client')).status, 409, 'مرجع مستخدم');
  ok(await call('POST', `/orders/${o.order_id}/aramco-booking`, { ref: 'ARB-2026-77311' }, 'client'));
  assert.equal(q.get('SELECT aramco_booking_status FROM orders WHERE id = ?', o.order_id).aramco_booking_status, 'booked');
  assert.equal((await call('POST', `/orders/${o.order_id}/aramco-booking`, { ref: 'ARB-2026-77311' }, 'other')).status, 404);
  // تعذّر الحجز بالنيابة
  const o2 = ok(await call('POST', '/orders', { route_price_id: 'rp_c1_ryd', date: day(5), stops: [{ site_id: 'sit_1', mode: 'tank', tank_id: 'tnk_1', quantity_liters: 3000 }], payment_method: 'credit' }, 'client'));
  ok(await call('POST', `/orders/${o2.order_id}/aramco-booking`, { failed: true, note: 'رقم العميل موقوف مؤقتًا لدى أرامكو' }, 'ops'));
  const row = q.get('SELECT * FROM orders WHERE id = ?', o2.order_id);
  assert.equal(row.aramco_booking_status, 'client_booking'); assert.match(row.aramco_booking_note, /موقوف/);
  ok(await call('POST', `/orders/${o2.order_id}/aramco-booking`, { ref: 'ARB-2026-80001' }, 'client'));
  // التفويض الجديد يُراجع قبل التفعيل
  const a = ok(await call('POST', '/aramco/authorizations', { aramco_customer_no: 'ARC-778120', authorized_name: 'م. عبدالرحمن الراشد', valid_until: day(200), branches: ['br_2'] }, 'client'));
  assert.equal(ok(await call('GET', '/payment-options?project_id=prj_2', undefined, 'client')).credit.booking_by_ops, false, 'قبل الاعتماد');
  ok(await call('POST', `/admin/aramco-authorizations/${a.id}/approve`, {}, 'ops'));
  assert.equal(ok(await call('GET', '/payment-options?project_id=prj_2', undefined, 'client')).credit.booking_by_ops, true);
});

test('التقرير الموحد داخل المنصة: نفس الأرقام في المعاينة وExcel، وفرع يرى فرعه فقط', async () => {
  const r = ok(await call('GET', '/reports/unified', undefined, 'client'));
  assert.equal(r.can_money, true);
  assert.equal(r.summary.orders, q.get("SELECT COUNT(*) n FROM orders WHERE company_id = 'co_cli1'").n);
  assert.ok(r.bookings.some((b) => b.ref === 'ARB-2026-55018' && b.by_ar === 'فريق العمليات'));
  assert.ok(r.ledger.some((l) => l.kind === 'capture')); assert.ok(r.dues.some((d) => d.payment_ar === 'آجل'));
  const x = await call('GET', '/reports/unified?format=xlsx', undefined, 'client', undefined, true);
  assert.equal(x.status, 200);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.buf);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['الملخص', 'الطلبات', 'الرحلات', 'حجوزات أرامكو', 'حركات المحافظ', 'الاستحقاقات']);
  const rows = (name) => wb.getWorksheet(name).rowCount - 3;
  assert.equal(rows('الطلبات'), r.summary.orders); assert.equal(rows('الرحلات'), r.summary.trips); assert.equal(rows('حركات المحافظ'), r.ledger.length); assert.equal(rows('الاستحقاقات'), r.dues.length);
  // فلتر الفرع
  const b = ok(await call('GET', '/reports/unified?branch_id=br_2', undefined, 'client'));
  assert.ok(b.orders.length && b.orders.every((o) => o.branch_name === 'فرع شمال الرياض'));
  // مستخدم الفرع: فرعه فقط، وبلا أرقام مالية
  const br = ok(await call('GET', '/reports/unified', undefined, 'branch'));
  assert.ok(br.orders.every((o) => o.project_id === 'prj_2')); assert.equal(br.can_money, false); assert.deepEqual(br.ledger, []);
  assert.equal((await call('GET', '/reports/unified?branch_id=br_1', undefined, 'branch')).status, 403);
  const bx = await call('GET', '/reports/unified?format=xlsx', undefined, 'branch', undefined, true);
  const bwb = new ExcelJS.Workbook(); await bwb.xlsx.load(bx.buf);
  assert.ok(!bwb.worksheets.some((w) => w.name === 'حركات المحافظ'), 'لا أوراق مالية لغير المالية');
});

test('فصل العرض عن الإنتاج: الدخول بلا كلمة مرور ينطفئ في الإنتاج وعند وجود شركة حقيقية', async () => {
  resetDemoCache();
  assert.equal(ok(await call('GET', '/demo/config')).open, true);
  assert.ok(ok(await call('POST', '/demo/enter', { email: 'client1@fuelapp.demo' })).token);
  process.env.FUELAPP_ENV = 'production';
  assert.equal(ok(await call('GET', '/demo/config')).open, false);
  assert.equal((await call('POST', '/demo/enter', {})).status, 404);
  assert.deepEqual(ok(await call('GET', '/demo-accounts')), []);
  delete process.env.FUELAPP_ENV;
  q.run("UPDATE companies SET is_demo = 0 WHERE id = 'co_cli2'"); resetDemoCache();
  assert.equal(ok(await call('GET', '/demo/config')).open, false, 'شركة حقيقية واحدة تطفئ وضع العرض');
  assert.equal((await call('POST', '/demo/enter', { email: 'admin@fuelapp.demo' })).status, 404);
  q.run("UPDATE companies SET is_demo = 1 WHERE id = 'co_cli2'"); resetDemoCache();
});
