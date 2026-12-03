// «سجل دخول المستخدمين»: جلسة مستقلة لكل جهاز (IP/جهاز/نظام/متصفح/آخر نشاط/الحالة)، محاولات الدخول،
// ونشاط المستخدم مرتبط بجلسته مع قبل/بعد — لمدير الشركة الرئيسي وللأدمن، مع موظف الدعم الفعلي
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-act-'));
process.env.FUELAPP_DB = path.join(tmp, 'act.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');
const { sanitize } = await import('../server/services/activity.js');

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
};
let server, base; const tok = {};
before(async () => { openDb(); await seedDemo(); server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function call(method, url, body, who, { ua, ip, raw } = {}) {
  const headers = { 'User-Agent': ua || 'node-test', 'X-Forwarded-For': ip || '10.0.0.1' }; if (who) headers.Authorization = 'Bearer ' + (tok[who] || who);
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (raw) return { status: r.status, buf: Buffer.from(await r.arrayBuffer()) };
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
async function login(key, email, opts) {
  const r = ok(await call('POST', '/auth/login', { email, password: DEMO_PASSWORD }, null, opts));
  const m = r.memberships.find((x) => x.company_type === 'client' || x.company_type === 'platform') || r.memberships[0];
  tok[key] = m.id === r.memberships[0].id ? r.token : ok(await call('POST', '/auth/login', { email, password: DEMO_PASSWORD, membership_id: m.id }, null, opts)).token;
}

test('اختبار التسليم: مستخدم من جهازين — مركبة من الأول ورصيد من الثاني، وكل إجراء بجلسته', async () => {
  // محاولة فاشلة ثم دخول من جهازين
  assert.equal((await call('POST', '/auth/login', { email: 'client1@fuelapp.demo', password: 'خطأ' }, null, { ua: UA.win, ip: '5.5.5.5' })).status, 401);
  await login('d1', 'client1@fuelapp.demo', { ua: UA.iphone, ip: '94.97.10.11' });
  await login('d2', 'client1@fuelapp.demo', { ua: UA.win, ip: '188.48.20.22' });
  // الجهاز الأول: إضافة سيارة (معدة من نوع مركبة)
  const car = ok(await call('POST', '/assets', { code: 'CAR-77', name: 'تويوتا هايلكس 2025', category: 'vehicle', fuel_type: 'gasoline91', plate_or_serial: 'أ ب ج 7788', site_id: 'sit_1', project_id: 'prj_1', meter_type: 'km' }, 'd1', { ua: UA.iphone, ip: '94.97.10.11' }));
  // الجهاز الثاني: تعديل رصيد معدة 150 → 300
  assert.equal(q.get("SELECT balance_ml FROM assets WHERE code = 'DZ-D8-09'").balance_ml, 150000);
  ok(await call('PUT', '/assets/ast_9/balance', { liters: 300, reason: 'تخصيص أسبوعي' }, 'd2', { ua: UA.win, ip: '188.48.20.22' }));

  const ss = ok(await call('GET', '/activity/sessions', undefined, 'd1'));
  const mine = ss.filter((s) => s.user_email === 'client1@fuelapp.demo' && ['94.97.10.11', '188.48.20.22'].includes(s.ip));
  const s1 = mine.find((s) => s.ip === '94.97.10.11'), s2 = mine.find((s) => s.ip === '188.48.20.22');
  assert.ok(s1 && s2 && s1.no !== s2.no, 'جلستان مستقلتان');
  assert.deepEqual([s1.device, s1.os, s1.browser], ['جوال', 'iOS 17.4', 'Safari 17.4']);
  assert.deepEqual([s2.device, s2.os, s2.browser], ['كمبيوتر', 'Windows 10/11', 'Chrome 124']);
  assert.equal(s1.status, 'active'); assert.equal(s1.status_ar, 'نشط الآن'); assert.equal(s1.role_ar, 'مدير حساب الشركة');
  const d1 = ok(await call('GET', '/activity/sessions/' + s1.no, undefined, 'd1'));
  const d2 = ok(await call('GET', '/activity/sessions/' + s2.no, undefined, 'd1'));
  assert.deepEqual(d1.activity.map((a) => a.action), ['أضاف مركبة']);
  assert.equal(d1.activity[0].ref, 'CAR-77'); assert.ok(d1.activity[0].changes.some((c) => c.field === 'اللوحة/التسلسلي' && c.to === 'أ ب ج 7788'));
  assert.deepEqual(d2.activity.map((a) => a.action), ['عدّل رصيد المعدة']);
  const b = d2.activity[0];
  assert.equal(b.ref, 'DZ-D8-09'); assert.deepEqual(b.changes, [{ field: 'الرصيد (لتر)', from: 150, to: 300 }]);
  assert.equal(b.summary, 'عدّل رصيد المعدة DZ-D8-09 من 150 إلى 300 لتر'); assert.equal(b.session_no, s2.no); assert.equal(b.user_name, 'م. عبدالرحمن الراشد');
  void car;
  // محاولات الدخول: الفاشلة والناجحة
  const at = ok(await call('GET', '/activity/attempts', undefined, 'd1'));
  assert.ok(at.some((x) => x.result === 'failed' && x.ip === '5.5.5.5' && x.reason === 'كلمة مرور غير صحيحة'));
  assert.ok(at.some((x) => x.result === 'success' && x.session_no === s1.no));
  // الخروج من الجهاز الأول
  ok(await call('POST', '/auth/logout', {}, 'd1'));
  const after1 = ok(await call('GET', '/activity/sessions/' + s1.no, undefined, 'd2'));
  assert.equal(after1.status, 'logged_out'); assert.equal(after1.status_ar, 'سجّل الخروج'); assert.ok(after1.ended_at);
  assert.equal(ok(await call('GET', '/activity/sessions/' + s2.no, undefined, 'd2')).status, 'active');
  // جلسة ثالثة لم تتفاعل منذ ٤٠ دقيقة: «غير نشط منذ مدة» مع وقت آخر نشاط
  await login('d3', 'client1@fuelapp.demo', { ua: UA.iphone, ip: '94.97.10.99' });
  const s3 = ok(await call('GET', '/activity/sessions', undefined, 'd2')).find((x) => x.ip === '94.97.10.99');
  const old = new Date(Date.now() - 40 * 60e3).toISOString();
  q.run('UPDATE login_sessions SET last_seen_at = ? WHERE no = ?', old, s3.no);
  const idle = ok(await call('GET', '/activity/sessions/' + s3.no, undefined, 'd2'));
  assert.equal(idle.status, 'idle'); assert.equal(idle.status_ar, 'غير نشط منذ 40 دقيقة'); assert.equal(idle.status_at, old);
  // انتهاء الجلسة
  q.run("UPDATE sessions SET expires_at = '2000-01-01T00:00:00Z' WHERE token = ?", tok.d3);
  assert.equal((await call('GET', '/me', undefined, 'd3')).status, 401);
  assert.equal(ok(await call('GET', '/activity/sessions/' + s3.no, undefined, 'd2')).status_ar, 'انتهت الجلسة');
});

test('موظف الدعم يعدّل سجلًا ضمن صلاحياته: اسمه في تقرير الشركة وتقرير الأدمن', async () => {
  await login('admin', 'admin@fuelapp.demo', { ua: UA.win, ip: '10.1.1.1' });
  await login('staff', 'support1@fuelapp.demo', { ua: UA.win, ip: '10.2.2.2' });
  await login('client', 'client1@fuelapp.demo', { ua: UA.win, ip: '188.48.20.22' });
  const staffId = q.get("SELECT id FROM users WHERE email = 'support1@fuelapp.demo'").id;
  ok(await call('POST', `/admin/support-staff/${staffId}/access`, { scope: 'company', company_id: 'co_cli1', template: 'view_only', perms: ['assets.view', 'assets.edit'], kind: 'permanent' }, 'admin'));
  const s = ok(await call('POST', '/admin/companies/co_cli1/support', { reason: 'مراجعة المعدات والأرصدة', note: 'بلاغ 77', minutes: 30 }, 'staff', { ua: UA.iphone, ip: '10.2.2.3' }));
  tok.sup = s.token;
  const a = q.get("SELECT * FROM assets WHERE id = 'ast_3'");
  ok(await call('PUT', '/assets/ast_3', { code: a.code, name: 'جريدر 14M (مُراجع)', category: a.category, fuel_type: a.fuel_type, plate_or_serial: a.plate_or_serial, project_id: a.project_id, site_id: a.site_id, cost_center_id: a.cost_center_id, status: a.status, meter_type: a.meter_type }, 'sup', { ua: UA.iphone, ip: '10.2.2.3' }));
  // تقرير الشركة
  const acts = ok(await call('GET', '/activity/actions', undefined, 'client'));
  const x = acts.find((y) => y.ref === 'GR-14M-03');
  assert.equal(x.user_name, 'سارة القحطاني'); assert.equal(x.who_ar, 'سارة القحطاني (دعم فيول آب)'); assert.equal(x.support_reason, 'مراجعة المعدات والأرصدة — بلاغ 77');
  assert.deepEqual(x.changes.find((c) => c.field === 'الاسم'), { field: 'الاسم', from: 'جريدر 14M', to: 'جريدر 14M (مُراجع)' });
  const cs = ok(await call('GET', '/activity/sessions', undefined, 'client')).find((y) => y.is_support);
  assert.equal(cs.who_ar, 'سارة القحطاني (دعم فيول آب)'); assert.equal(cs.company_name, q.get("SELECT name_ar FROM companies WHERE id='co_cli1'").name_ar); assert.equal(cs.kind_ar, 'دخول دعم لحساب العميل');
  // تقرير الأدمن (كل الشركات + فلاتر)
  const all = ok(await call('GET', '/activity/actions?company_id=co_cli1&category=assets', undefined, 'admin'));
  assert.ok(all.some((y) => y.ref === 'GR-14M-03' && y.user_name === 'سارة القحطاني'));
  assert.ok(!ok(await call('GET', '/activity/actions?category=assets', undefined, 'admin')).some((y) => y.category !== 'assets'));
  await login('carrier', 'carrier1@fuelapp.demo', { ua: UA.win, ip: '10.3.3.3' });
  const adminSessions = ok(await call('GET', '/activity/sessions', undefined, 'admin'));
  assert.ok(adminSessions.some((y) => y.user_email === 'admin@fuelapp.demo'), 'الأدمن يرى جلسات موظفي فيول آب');
  assert.ok(adminSessions.some((y) => y.company_id === 'co_car1'), 'وجلسات كل الشركات');
  // الشركة لا ترى جلسات شركات أخرى ولا جلسات الأدمن خارج حسابها
  assert.ok(ok(await call('GET', '/activity/sessions', undefined, 'client')).every((y) => y.company_id === 'co_cli1'));
  // الصلاحيات: مستخدم غير مدير الشركة لا يرى التقرير
  await login('pm', 'pm1@fuelapp.demo');
  assert.equal((await call('GET', '/activity/sessions', undefined, 'pm')).status, 403);
  assert.equal((await call('GET', '/activity/sessions', undefined, 'sup')).status, 403);
  // Excel بنفس الفلاتر
  for (const who of ['client', 'admin']) {
    const r = await call('GET', '/activity/export.xlsx?category=assets', undefined, who, { raw: true });
    assert.equal(r.status, 200);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(r.buf);
    const ws = wb.getWorksheet('نشاط المستخدمين'); const head = ws.getRow(3).values; let found = false;
    ws.eachRow((row, n) => { if (n > 3 && row.getCell(head.indexOf('السجل المتأثر')).value === 'GR-14M-03') found = /سارة القحطاني/.test(row.getCell(head.indexOf('المنفّذ')).value); });
    assert.ok(found, who);
  }
});

test('رفع Excel يظهر كعملية واحدة بعدد السجلات وتفاصيل كل سجل', async () => {
  q.run("UPDATE assets SET balance_ml = 150000 WHERE code = 'GEN-250-08'");
  ok(await call('POST', '/balances/import/commit', { items: [{ row: 4, code: 'EX-336-01', value: 100 }, { row: 5, code: 'GEN-250-08', value: 0 }], reason: 'تحديث' }, 'client'));
  const x = ok(await call('GET', '/activity/actions?category=excel', undefined, 'client'))[0];
  assert.equal(x.action, 'رفع تعديلات الأرصدة من Excel'); assert.equal(x.items_count, 2);
  assert.deepEqual(x.items.find((i) => i.ref === 'GEN-250-08'), { ref: 'GEN-250-08', before: { 'الرصيد (لتر)': 150 }, after: { 'الرصيد (لتر)': 0 } });
});

test('إخفاء كلمات المرور ورموز التحقق والقيم السرية', () => {
  assert.deepEqual(sanitize({ password: 'x', code: 'EX-336-01', activation_code: '123456', otp: '9911', nested: { token: 'abc', name: 'n' }, code2: 1 }),
    { password: '••••', code: 'EX-336-01', activation_code: '••••', otp: '••••', nested: { token: '••••', name: 'n' }, code2: 1 });
  assert.equal(sanitize({ code: '482913' }).code, '••••');
});
