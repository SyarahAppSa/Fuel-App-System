// موظفو الدعم وصلاحيات الوصول للعملاء: نطاق (شركة/فرع)، مفاتيح إجراءات مستقلة، فحص على الخادم،
// سحب الصلاحية ينعكس على الجلسة المفتوحة، وسجل باسم موظف الدعم مع قبل/بعد
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-sup-'));
process.env.FUELAPP_DB = path.join(tmp, 'sup.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');

let server, base; const tok = {}; let staffId;
before(async () => {
  openDb(); await seedDemo();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ admin: 'admin@fuelapp.demo', ops: 'ops@fuelapp.demo', staff: 'support1@fuelapp.demo', client: 'client1@fuelapp.demo' })) {
    const r = await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD }); tok[k] = r.body.token;
  }
  staffId = q.get("SELECT id FROM users WHERE email = 'support1@fuelapp.demo'").id;
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function call(method, url, body, who, raw) {
  const headers = {}; if (who) headers.Authorization = 'Bearer ' + (tok[who] || who);
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (raw) return { status: r.status };
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const assetBody = (id, patch = {}) => { const a = q.get('SELECT * FROM assets WHERE id = ?', id); return { code: a.code, name: a.name, category: a.category, fuel_type: a.fuel_type, plate_or_serial: a.plate_or_serial, project_id: a.project_id, site_id: a.site_id, cost_center_id: a.cost_center_id, status: a.status, meter_type: a.meter_type, ...patch }; };

test('القسم للأدمن فقط، والقوالب جاهزة', async () => {
  assert.equal((await call('GET', '/admin/support-staff', undefined, 'ops')).status, 403);
  assert.equal((await call('GET', '/admin/support-staff', undefined, 'staff')).status, 403);
  const cat = ok(await call('GET', '/admin/support/catalog', undefined, 'admin'));
  assert.deepEqual(cat.sections.map((s) => s.label), ['المعدات والمركبات', 'الخزانات والمخزون', 'أرصدة المعدات والمحافظ', 'الطلبات والرحلات', 'QR وNFC', 'التقارير', 'العقود والمالية', 'مستخدمو العميل']);
  assert.deepEqual(cat.templates.map((t) => t.label), ['مشاهدة فقط', 'دعم تشغيلي', 'وصول كامل']);
  // بدون منحة: لا شركات ولا دخول
  assert.deepEqual(ok(await call('GET', '/admin/support/companies', undefined, 'staff')), []);
  assert.equal((await call('POST', '/admin/companies/co_cli1/support', { reason: 'x', minutes: 30 }, 'staff')).status, 403);
});

test('اختبار التسليم: فرع الرياض لشركة محددة + تعديل المعدات وطباعة QR، ثم سحب الصلاحية أثناء الجلسة', async () => {
  const listed = ok(await call('GET', '/admin/support-staff', undefined, 'admin'));
  assert.ok(listed.some((s) => s.id === staffId));
  const brRiyadh = q.get("SELECT id, name FROM branches WHERE company_id = 'co_cli1' AND id = 'br_1'");
  // قالب «مشاهدة فقط» مع تعديل يدوي قبل الحفظ: تعديل المعدات وطباعة QR
  const cat = ok(await call('GET', '/admin/support/catalog', undefined, 'admin'));
  const perms = [...cat.templates.find((t) => t.key === 'view_only').perms, 'assets.edit', 'qrnfc.issue'];
  const acc = ok(await call('POST', `/admin/support-staff/${staffId}/access`, { scope: 'company', company_id: 'co_cli1', branch_ids: [brRiyadh.id], perms, template: 'view_only', kind: 'temporary', days: 7, note: 'متابعة بلاغ' }, 'admin'));
  assert.equal(acc.scope_ar, `${q.get("SELECT name_ar FROM companies WHERE id='co_cli1'").name_ar} — ${brRiyadh.name}`);
  // يظهر له زر الدخول لهذه الشركة فقط
  const mine = ok(await call('GET', '/admin/support/companies', undefined, 'staff'));
  assert.deepEqual(mine.map((c) => c.id), ['co_cli1']);
  assert.equal((await call('POST', '/admin/companies/co_cli2/support', { reason: 'x', minutes: 30 }, 'staff')).status, 403);
  const s = ok(await call('POST', '/admin/companies/co_cli1/support', { reason: 'مراجعة المعدات والأرصدة', minutes: 60 }, 'staff'));
  tok.sup = s.token;
  const me = ok(await call('GET', '/me', undefined, 'sup'));
  assert.equal(me.user.name, 'سارة القحطاني'); assert.equal(me.support.branches[0], brRiyadh.name);
  assert.ok(me.support.perms.includes('assets.edit') && !me.support.perms.includes('balances.edit'));
  // ١) تعديل معدة في فرع الرياض: مسموح
  ok(await call('PUT', '/assets/ast_2', assetBody('ast_2', { name: 'شيول كاتربيلر 950 GC' }), 'sup'), 'تعديل المعدة');
  assert.equal(q.get("SELECT name FROM assets WHERE id = 'ast_2'").name, 'شيول كاتربيلر 950 GC');
  // ٢) طباعة QR: مسموح
  const labels = await call('GET', '/qr/labels?items=asset:ast_2', undefined, 'sup');
  assert.equal(labels.status, 200); assert.match(labels.body, /معدة LD-950-02/);
  // ٣) تعديل الرصيد يحتاج صلاحيته
  const bal = await call('PUT', '/assets/ast_2/balance', { liters: 1, reason: 'x' }, 'sup');
  assert.equal(bal.status, 403); assert.match(bal.body.error, /أرصدة المعدات/);
  // ٤) تصدير التقارير يحتاج صلاحيته
  assert.equal((await call('GET', '/export/fuelings.xlsx', undefined, 'sup', true)).status, 403);
  assert.equal((await call('GET', '/export/assets.xlsx', undefined, 'sup', true)).status, 403);
  // ٥) الفروع الأخرى خارج النطاق (معدة مشروع فرع شمال الرياض)
  assert.equal((await call('GET', '/assets/ast_7', undefined, 'sup')).status, 404);
  assert.ok(!ok(await call('GET', '/assets', undefined, 'sup')).some((a) => a.id === 'ast_7'));
  assert.equal((await call('PUT', '/assets/ast_7', assetBody('ast_7', { name: 'x' }), 'sup')).status >= 400, true);
  assert.equal((await call('GET', '/export/fuelings.xlsx?branch_id=br_2', undefined, 'sup', true)).status, 403);
  // إيقاف المعدة يحتاج مفتاح «إيقاف» المستقل
  assert.equal((await call('PUT', '/assets/ast_2', assetBody('ast_2', { status: 'inactive' }), 'sup')).status, 403);
  // ٦) سحب صلاحية تعديل المعدات وهو داخل الحساب: ينعكس فورًا
  ok(await call('PUT', `/admin/support-access/${acc.id}`, { perms: perms.filter((k) => k !== 'assets.edit') }, 'admin'));
  const r2 = await call('PUT', '/assets/ast_2', assetBody('ast_2', { name: 'محاولة بعد السحب' }), 'sup');
  assert.equal(r2.status, 403); assert.equal(q.get("SELECT name FROM assets WHERE id = 'ast_2'").name, 'شيول كاتربيلر 950 GC');
  assert.ok(!ok(await call('GET', '/me', undefined, 'sup')).support.perms.includes('assets.edit'));
  ok(await call('GET', '/assets', undefined, 'sup'), 'المشاهدة مستمرة');
  // ٧) السجل: من دخل وماذا غيّر (قبل/بعد) والمحاولات المرفوضة
  const log = ok(await call('GET', '/admin/support-sessions', undefined, 'admin')).find((l) => l.id === s.support_id);
  assert.equal(log.admin_name, 'سارة القحطاني'); assert.equal(log.role_ar, 'موظف دعم'); assert.equal(log.reason, 'مراجعة المعدات والأرصدة');
  const edit = log.actions.find((a) => a.kind === 'allowed' && a.label === 'تعديل معدة');
  assert.deepEqual(edit.changes.find((c) => c.field === 'الاسم'), { field: 'الاسم', from: 'شيول كاتربيلر 950', to: 'شيول كاتربيلر 950 GC' });
  assert.ok(log.actions.some((a) => a.kind === 'allowed' && a.label === 'طباعة ملصقات QR'));
  assert.ok(log.actions.some((a) => a.kind === 'denied' && a.label === 'تعديل رصيد معدة'));
  assert.ok(log.actions.filter((a) => a.kind === 'denied' && a.label === 'تعديل معدة').length >= 1);
  // سجل التدقيق: الإجراء باسم موظف الدعم الفعلي، وتعديل الصلاحية بقيمها قبل/بعد
  assert.ok(q.get('SELECT 1 FROM audit_log WHERE support_id = ? AND user_id = ?', s.support_id, staffId));
  const au = JSON.parse(q.get("SELECT data_json FROM audit_log WHERE action = 'support.access.update' AND entity_id = ? ORDER BY id DESC", acc.id).data_json);
  assert.deepEqual(au.removed, ['المعدات والمركبات: تعديل']);
  // ٨) إيقاف المنحة من الأدمن يُنهي الجلسة
  ok(await call('POST', `/admin/support-access/${acc.id}/suspend`, {}, 'admin'));
  assert.equal((await call('GET', '/assets', undefined, 'sup')).status, 401);
  const ended = ok(await call('GET', '/admin/support-sessions', undefined, 'admin')).find((l) => l.id === s.support_id);
  assert.equal(ended.end_reason, 'أوقف الأدمن الصلاحية');
  assert.equal((await call('GET', '/admin/support-sessions?format=xlsx', undefined, 'admin', true)).status, 200);
});

test('صلاحية مستمرة لكل العملاء بقالب «دعم تشغيلي»، وتعديل الرصيد بصلاحيته يُسجل قبل/بعد', async () => {
  const acc = ok(await call('POST', `/admin/support-staff/${staffId}/access`, { scope: 'all', template: 'ops_support', kind: 'permanent' }, 'admin'));
  assert.equal(acc.scope_ar, 'كل العملاء'); assert.ok(acc.perms.includes('reports.excel'));
  const s = ok(await call('POST', '/admin/companies/co_cli2/support', { reason: 'تدريب ومساعدة العميل', minutes: 15 }, 'staff')); tok.s2 = s.token;
  assert.equal((await call('GET', '/export/assets.xlsx', undefined, 's2', true)).status, 200, 'التصدير ضمن القالب');
  assert.equal((await call('POST', '/team/invite', { email: 'n@x.sa', role: 'finance' }, 's2')).status, 403, 'مستخدمو العميل يحتاجون صلاحيتهم');
  // منح «تعديل أو تصفير» الرصيد
  ok(await call('PUT', `/admin/support-access/${acc.id}`, { perms: [...acc.perms, 'balances.edit'] }, 'admin'));
  const a = q.get("SELECT id, balance_ml FROM assets WHERE company_id = 'co_cli2' LIMIT 1");
  q.run('UPDATE assets SET balance_ml = 200000 WHERE id = ?', a.id);
  ok(await call('PUT', `/assets/${a.id}/balance`, { liters: 0, reason: 'تصفير بطلب العميل' }, 's2'));
  assert.equal((await call('PUT', `/assets/${a.id}/balance`, { liters: 50, reason: 'زيادة' }, 's2')).status, 403, 'الإضافة مفتاح مستقل');
  const log = ok(await call('GET', '/admin/support-sessions', undefined, 'admin')).find((l) => l.id === s.support_id);
  const ch = log.actions.find((x) => x.label === 'تعديل رصيد معدة' && x.kind === 'allowed').changes.find((c) => c.field === 'الرصيد (لتر)');
  assert.deepEqual([ch.from, ch.to], [200, 0]);
  // سحب المنحة كاملة
  ok(await call('POST', `/admin/support-access/${acc.id}/revoke`, {}, 'admin'));
  assert.equal((await call('GET', '/me', undefined, 's2')).status, 401);
});

test('الأدمن الرئيسي يدخل بقالب يختاره (مشاهدة فقط افتراضيًا)', async () => {
  const s = ok(await call('POST', '/admin/companies/co_cli1/support', { reason: 'مراجعة مشكلة أبلغ عنها العميل', minutes: 30 }, 'admin')); tok.a1 = s.token;
  assert.equal((await call('PUT', '/assets/ast_1/balance', { liters: 1, reason: 'x' }, 'a1')).status, 403);
  assert.equal((await call('PUT', '/assets/ast_1', assetBody('ast_1'), 'a1')).status, 403);
  ok(await call('GET', '/reports/asset/ast_1', undefined, 'a1'));
  ok(await call('POST', '/support/end', {}, 'a1'));
  assert.equal((await call('GET', '/me', undefined, 'a1')).status, 401);
  // العميل نفسه لا يتأثر
  ok(await call('PUT', '/assets/ast_1/balance', { liters: 500, reason: 'تخصيص' }, 'client'));
});
