// الدخول إلى حساب العميل من الأدمن: جلسة دعم مؤقتة للمشاهدة، مقيدة بالشركة، والتصدير والإجراءات بصلاحيات مستقلة، وسجل كامل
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

let server, base; const tok = {};
before(async () => {
  openDb(); await seedDemo();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ admin: 'admin@fuelapp.demo', ops: 'ops@fuelapp.demo', reviewer: 'reviewer@fuelapp.demo', client: 'client1@fuelapp.demo' })) {
    const r = await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD }); tok[k] = r.body.token;
  }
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

test('اختبار التسليم: دخول، تقرير المعدات، رفض تعديل الرصيد في وضع المشاهدة، ثم الظهور في السجل', async () => {
  // السبب إلزامي
  assert.equal((await call('POST', '/admin/companies/co_cli1/support', { minutes: 30 }, 'admin')).status, 400);
  const s = ok(await call('POST', '/admin/companies/co_cli1/support', { reason: 'مراجعة المعدات والأرصدة', note: 'بلاغ رقم 4512', minutes: 30 }, 'admin'));
  tok.sup = s.token;
  const me = ok(await call('GET', '/me', undefined, 'sup'));
  assert.equal(me.company.id, 'co_cli1'); assert.equal(me.company.type, 'client');
  assert.equal(me.support.company_name, q.get("SELECT name_ar FROM companies WHERE id='co_cli1'").name_ar);
  assert.equal(me.user.name, 'إدارة فيول آب', 'الجلسة باسم الأدمن نفسه');
  // نفس واجهة العميل: المعدات والأرصدة والطلبات والتقارير
  const assets = ok(await call('GET', '/assets', undefined, 'sup')); assert.ok(assets.length >= 9);
  ok(await call('GET', '/balances', undefined, 'sup')); ok(await call('GET', '/trips', undefined, 'sup')); ok(await call('GET', '/dashboard', undefined, 'sup'));
  ok(await call('GET', '/reports/asset/ast_1', undefined, 'sup'));
  // تعديل الرصيد مرفوض من الخادم
  const before = q.get("SELECT balance_ml FROM assets WHERE id = 'ast_1'").balance_ml;
  const r = await call('PUT', '/assets/ast_1/balance', { liters: 1, reason: 'تجربة' }, 'sup');
  assert.equal(r.status, 403); assert.match(r.body.error, /الأرصدة/);
  assert.equal(q.get("SELECT balance_ml FROM assets WHERE id = 'ast_1'").balance_ml, before);
  // أي تعديل آخر مرفوض في وضع المشاهدة، والتحويلات والصلاحيات لا تُمنح أبدًا
  assert.equal((await call('PUT', '/assets/ast_1', { code: 'EX-336-01', name: 'x', category: 'heavy_equipment', fuel_type: 'diesel' }, 'sup')).status, 403);
  assert.equal((await call('POST', '/wallet/topups', { amount: 10 }, 'sup')).status, 403);
  assert.equal((await call('POST', '/team/invite', { email: 'a@b.c', role: 'finance' }, 'sup')).status, 403);
  // التصدير يحتاج صلاحية منفصلة
  assert.equal((await call('GET', '/export/assets.xlsx', undefined, 'sup', true)).status, 403);
  // مقيدة بالشركة: لا مسارات الأدمن ولا بيانات شركة أخرى
  assert.equal((await call('GET', '/admin/companies', undefined, 'sup')).status, 403);
  assert.equal((await call('GET', '/assets/' + q.get("SELECT id FROM assets WHERE company_id <> 'co_cli1' LIMIT 1")?.id, undefined, 'sup')).status >= 403, true);
  // العودة إلى الأدمن الرئيسي
  ok(await call('POST', '/support/end', {}, 'sup'));
  assert.equal((await call('GET', '/me', undefined, 'sup')).status, 401, 'الجلسة انتهت');
  ok(await call('GET', '/me', undefined, 'admin'));
  // السجل
  const log = ok(await call('GET', '/admin/support-sessions?company_id=co_cli1', undefined, 'admin'));
  const x = log.find((l) => l.id === s.support_id);
  assert.equal(x.admin_name, 'إدارة فيول آب'); assert.equal(x.company_name, q.get("SELECT name_ar FROM companies WHERE id='co_cli1'").name_ar);
  assert.equal(x.reason, 'مراجعة المعدات والأرصدة — بلاغ رقم 4512'); assert.ok(x.started_at && x.ended_at); assert.equal(x.status, 'ended');
  assert.ok(x.actions.some((a) => a.kind === 'denied' && a.label === 'تعديل الأرصدة'));
  assert.ok(x.denied >= 5);
  assert.equal((await call('GET', '/admin/support-sessions?format=xlsx', undefined, 'admin', true)).status, 200);
});

test('صلاحية مستقلة لإجراء محدد (تصحيح بيانات معدة) تُسجَّل باسم الأدمن، والأرصدة تبقى مرفوضة', async () => {
  // مسؤول العمليات يدخل للمشاهدة فقط ولا يمنح إجراءات أو تصدير
  assert.equal((await call('POST', '/admin/companies/co_cli1/support', { reason: 'x', minutes: 30, grants: ['asset_data'] }, 'ops')).status, 403);
  assert.equal((await call('POST', '/admin/companies/co_cli1/support', { reason: 'x', minutes: 30, can_export: true }, 'ops')).status, 403);
  assert.equal((await call('POST', '/admin/companies/co_cli1/support', { reason: 'x', minutes: 30 }, 'reviewer')).status, 403, 'المراجع بلا صلاحية الدخول');
  assert.equal((await call('POST', '/admin/companies/co_car1/support', { reason: 'x', minutes: 30 }, 'admin')).status, 404, 'الشركات العميلة فقط');
  const s = ok(await call('POST', '/admin/companies/co_cli1/support', { reason: 'تصحيح بيانات معدة', minutes: 15, grants: ['asset_data'], can_export: true }, 'admin'));
  tok.sup2 = s.token;
  const a = q.get("SELECT * FROM assets WHERE id = 'ast_2'");
  ok(await call('PUT', '/assets/ast_2', { code: a.code, name: 'شيول كاتربيلر 950 GC', category: a.category, fuel_type: a.fuel_type, plate_or_serial: a.plate_or_serial, project_id: a.project_id, site_id: a.site_id, cost_center_id: a.cost_center_id, status: a.status, meter_type: a.meter_type }, 'sup2'));
  assert.equal(q.get("SELECT name FROM assets WHERE id = 'ast_2'").name, 'شيول كاتربيلر 950 GC');
  const adminId = q.get("SELECT id FROM users WHERE email = 'admin@fuelapp.demo'").id;
  const au = q.get("SELECT * FROM audit_log WHERE support_id = ? ORDER BY id DESC LIMIT 1", s.support_id);
  assert.equal(au.user_id, adminId, 'الإجراء باسم الأدمن');
  assert.equal((await call('PUT', '/assets/ast_2/balance', { liters: 1, reason: 'x' }, 'sup2')).status, 403);
  assert.equal((await call('GET', '/export/assets.xlsx', undefined, 'sup2', true)).status, 200, 'التصدير الممنوح');
  // انتهاء المدة يغلق الجلسة
  q.run("UPDATE support_sessions SET expires_at = '2000-01-01T00:00:00Z' WHERE id = ?", s.support_id);
  assert.equal((await call('GET', '/assets', undefined, 'sup2')).status, 401);
  const x = ok(await call('GET', '/admin/support-sessions', undefined, 'admin')).find((l) => l.id === s.support_id);
  assert.equal(x.end_reason, 'انتهت المدة');
  assert.ok(x.actions.some((a) => a.kind === 'allowed' && a.label === 'تصحيح بيانات معدة'));
  assert.ok(x.actions.some((a) => a.kind === 'export'));
  // العميل نفسه لا يتأثر
  ok(await call('PUT', '/assets/ast_2/balance', { liters: 500, reason: 'تخصيص' }, 'client'));
});
