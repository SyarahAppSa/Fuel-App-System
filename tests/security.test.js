// إصلاحات المراجعة الأمنية (docs/handover/security-findings-raw.md): كل اختبار يعيد إنتاج الهجوم ويتحقق أنه صار مرفوضًا
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-sec-'));
process.env.FUELAPP_DB = path.join(tmp, 'sec.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
delete process.env.FUELAPP_OPEN_DEMO; delete process.env.FUELAPP_ENV; delete process.env.FUELAPP_PUBLIC_URL;
const { openDb, q, redactUrl } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');
const { hashPassword } = await import('../server/auth.js');
const { makePng } = await import('../server/samples.js');
const X = await import('../server/services/cx.js');
const Sec = await import('../server/services/security.js');
const rep = await import('../server/services/reports.js');
const { assertSafeXlsx } = await import('../server/routes/_http.js');

const LOCKED = /محاولات دخول فاشلة كثيرة — انتظر 15 دقيقة/;
const BLOCKED = /حساب الشركة موقوف — تواصل مع إدارة هجوم/;
let server, base, root; const tok = {}; const S = {};
let ipn = 0; const freshIp = () => `10.9.${Math.floor(++ipn / 250)}.${ipn % 250 + 1}`;
before(async () => {
  openDb(); await seedDemo(); X.seedDemo(DEMO_PASSWORD, hashPassword);
  server = createApp().listen(0); root = `http://127.0.0.1:${server.address().port}`; base = root + '/api';
  for (const [k, e] of Object.entries({ admin: 'admin@fuelapp.demo', reviewer: 'reviewer@fuelapp.demo', client: 'client1@fuelapp.demo', emp: 'emp1@fuelapp.demo', branch: 'branch2@fuelapp.demo', car1: 'carrier1@fuelapp.demo', fuel2: 'fuel2@fuelapp.demo' })) {
    const r = await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD }); assert.ok(r.body.token, `${e} ${JSON.stringify(r.body)}`); tok[k] = r.body.token;
  }
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
// كل اختبار يبدأ بعدّاد محاولات نظيف (القفل مدته 15 دقيقة)
beforeEach(() => { q.run('DELETE FROM login_attempts'); });

async function call(method, url, body, who, { form, raw, ip, headers: extra } = {}) {
  const headers = { 'X-Forwarded-For': ip || '127.0.0.1', ...extra }; if (who) headers.Authorization = 'Bearer ' + (tok[who] || who);
  let payload; if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(base + url, { method, headers, body: payload });
  if (raw) return { status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) };
  return { status: r.status, headers: r.headers, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const fail = (r, status, re, m = '') => { assert.equal(r.status, status, `${m} ${JSON.stringify(r.body).slice(0, 300)}`); if (re) assert.match(r.body.error, re); return r.body; };
const step = () => Math.floor(Date.now() / 30000);
const fileForm = (field, buf, name, type) => { const fd = new FormData(); fd.append(field, new Blob([buf], type ? { type } : {}), name); return fd; };
async function enable2fa(who) {
  const s = ok(await call('POST', '/security/2fa/setup', {}, who));
  ok(await call('POST', '/security/2fa/confirm', { code: Sec.totp(s.secret) }, who));
  return s.secret;
}
/** ملف ZIP يدوي: إدخالات بحجم معلن قابل للتزوير (لصنع قنبلة فك ضغط) */
function makeZip(entries) {
  const locals = [], centrals = []; let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name); const comp = zlib.deflateRawSync(e.data); const usize = e.declared ?? e.data.length; const crc = zlib.crc32(e.data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(usize, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(usize, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, name, comp); centrals.push(ch, name); off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals); const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10); eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, eocd]);
}
const zeros = (mb) => Buffer.alloc(mb * 1024 * 1024);

test('SEC-01: قبول دعوة بكلمة المرور فقط لا يتجاوز التحقق بخطوتين، و/auth/switch يرفض جلسة بلا عامل ثانٍ', async () => {
  const tokA = ok(await call('POST', '/auth/login', { email: 'client2@fuelapp.demo', password: DEMO_PASSWORD })).token;
  const tokB = ok(await call('POST', '/auth/login', { email: 'client2@fuelapp.demo', password: DEMO_PASSWORD })).token; // جلسة قديمة قبل التفعيل
  const secret = await enable2fa(tokA); S.c2secret = secret;
  assert.equal(ok(await call('POST', '/auth/login', { email: 'client2@fuelapp.demo', password: DEMO_PASSWORD })).need_2fa, true);
  // المهاجم: يسجّل شركة (pending) ويدعو بريد الضحية
  ok(await call('POST', '/public/register', { type: 'client', company_name: 'شركة المهاجم', admin_name: 'مهاجم تجريبي', email: 'att@evil.test', password: 'Attacker#2026' }));
  tok.att = ok(await call('POST', '/auth/login', { email: 'att@evil.test', password: 'Attacker#2026' }), 'الشركة المعلّقة تعمل للتسجيل').token;
  const inv = ok(await call('POST', '/team/invite', { email: 'client2@fuelapp.demo', role: 'procurement' }, 'att'));
  const itok = inv.link.split('/').pop();
  fail(await call('POST', `/public/invite/${itok}/accept`, { password: 'wrong-password' }), 401);
  const acc = ok(await call('POST', `/public/invite/${itok}/accept`, { password: DEMO_PASSWORD }));
  assert.equal(acc.token, undefined, 'لا جلسة بكلمة المرور وحدها'); assert.equal(acc.need_2fa, true); assert.ok(acc.challenge);
  fail(await call('POST', '/auth/2fa', { challenge: acc.challenge, code: '000000' }), 401);
  const t2 = ok(await call('POST', '/auth/2fa', { challenge: acc.challenge, code: Sec.totp(secret, step() + 1) }));
  const me = ok(await call('GET', '/me', undefined, t2.token)); assert.equal(me.role, 'procurement');
  const cli2 = me.memberships.find((m) => m.role === 'client_admin');
  // الجلسة القديمة (بلا عامل ثانٍ) لا تنتقل لعضوية client_admin
  fail(await call('POST', '/auth/switch', { membership_id: cli2.id }, tokB), 403, /التحقق بخطوتين/);
  // جلسة اجتازت التحقق تنتقل، وحالة «اجتاز التحقق» تنتقل معها
  const sw = ok(await call('POST', '/auth/switch', { membership_id: cli2.id }, t2.token));
  assert.equal(ok(await call('GET', '/me', undefined, sw.token)).role, 'client_admin'); tok.c2 = sw.token;
  assert.equal(q.get('SELECT mfa FROM sessions WHERE token = ?', sw.token).mfa, 1);
});

test('SEC-02: الإلزام افتراضي لموظفي المنصة في الإنتاج ويسري على الجلسات المفتوحة، وتعطيل 2FA لغيرك يتطلب رمزك', async () => {
  assert.equal(Sec.required('platform_reviewer'), false, 'خارج الإنتاج: كما كان');
  assert.equal(ok(await call('GET', '/me', undefined, 'reviewer')).security.restricted, null);
  process.env.FUELAPP_ENV = 'production';
  try {
    assert.equal(Sec.required('platform_reviewer'), true, 'الافتراضي في الإنتاج: إلزامي');
    assert.equal(Sec.required('client_admin'), false, 'مديرو الشركات: الافتراضي غير إلزامي');
    const me = ok(await call('GET', '/me', undefined, 'reviewer')); assert.equal(me.security.restricted, '2fa_setup', 'جلسة مفتوحة قبل السياسة صارت مقيدة');
    assert.equal(fail(await call('GET', '/admin/overview', undefined, 'reviewer'), 403).details.code, '2fa_setup');
    assert.equal(Sec.flag('security.require_2fa_platform', Sec.platformDefault()), true, 'لوحة الأمان تعرض الإلزام مفعّلًا');
  } finally { delete process.env.FUELAPP_ENV; }
  ok(await call('GET', '/admin/overview', undefined, 'reviewer'), 'لم يُخرج المستخدم — عادت الجلسة بعد إطفاء السياسة');
  // تعطيل التحقق لمستخدم آخر: رمز المدير نفسه إلزامي ومسجّل في التدقيق
  const secret = await enable2fa('admin');
  const c2 = q.get("SELECT id FROM users WHERE email = 'client2@fuelapp.demo'").id;
  fail(await call('POST', '/security/2fa/disable', { user_id: c2 }, 'admin'), 401, /رمز التحقق/);
  fail(await call('POST', '/security/2fa/disable', { user_id: c2, code: '123456' }, 'admin'), 401);
  assert.equal(Sec.twoFaEnabled(c2), true);
  ok(await call('POST', '/security/2fa/disable', { user_id: c2, code: Sec.totp(secret, step() + 1) }, 'admin'));
  assert.equal(Sec.twoFaEnabled(c2), false);
  const a = q.get("SELECT * FROM audit_log WHERE action = 'security.2fa.disable' AND entity_id = ? ORDER BY id DESC LIMIT 1", c2); assert.ok(a); assert.equal(JSON.parse(a.data_json).by_admin, true);
});

test('SEC-03: قفل بعد 5 محاولات فاشلة لكل بريد/جوال و30 لكل IP، وسقف محاولات رمز التحقق عبر كل التحديات', async () => {
  const ip = freshIp();
  for (let i = 0; i < 5; i++) fail(await call('POST', '/auth/login', { email: 'procure1@fuelapp.demo', password: 'wrong' + i }, undefined, { ip }), 401);
  fail(await call('POST', '/auth/login', { email: 'procure1@fuelapp.demo', password: DEMO_PASSWORD }, undefined, { ip: freshIp() }), 429, LOCKED, 'حتى كلمة المرور الصحيحة من عنوان آخر');
  // انتظار 15 دقيقة (بتقديم وقت المحاولات) يفك القفل
  q.run("UPDATE login_attempts SET at = ? WHERE email = 'procure1@fuelapp.demo'", new Date(Date.now() - 16 * 60e3).toISOString());
  ok(await call('POST', '/auth/login', { email: 'procure1@fuelapp.demo', password: DEMO_PASSWORD }, undefined, { ip: freshIp() }));
  // 30 محاولة فاشلة من نفس العنوان لحسابات مختلفة تقفل العنوان
  const bad = freshIp();
  for (let i = 0; i < 30; i++) fail(await call('POST', '/auth/login', { email: `nobody${i}@x.test`, password: 'x' }, undefined, { ip: bad }), 401);
  fail(await call('POST', '/auth/login', { email: 'finance1@fuelapp.demo', password: DEMO_PASSWORD }, undefined, { ip: bad }), 429, LOCKED);
  ok(await call('POST', '/auth/login', { email: 'finance1@fuelapp.demo', password: DEMO_PASSWORD }, undefined, { ip: freshIp() }));
  // كود السائق: 5 محاولات لكل جوال
  const d = q.get("SELECT phone, activation_code FROM drivers WHERE company_id = 'co_car1' AND status = 'active' AND user_id IS NOT NULL LIMIT 1");
  const wrong = d.activation_code === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) fail(await call('POST', '/auth/driver', { phone: d.phone, code: wrong }, undefined, { ip: freshIp() }), 401);
  fail(await call('POST', '/auth/driver', { phone: d.phone, code: d.activation_code }, undefined, { ip: freshIp() }), 429, LOCKED);
  // التحقق بخطوتين: «بانتظار الرمز» لا يُحسب فشلًا، لكن الرموز الخاطئة تُحسب عبر التحديات
  await enable2fa('client');
  const ch = [];
  for (let i = 0; i < 6; i++) ch.push(ok(await call('POST', '/auth/login', { email: 'client1@fuelapp.demo', password: DEMO_PASSWORD }, undefined, { ip: freshIp() })).challenge);
  assert.ok(ch.every(Boolean), 'ستة دخولات صحيحة متتالية لا تقفل الحساب');
  for (let i = 0; i < 3; i++) fail(await call('POST', '/auth/2fa', { challenge: ch[0], code: '000000' }, undefined, { ip: freshIp() }), 401);
  for (let i = 0; i < 2; i++) fail(await call('POST', '/auth/2fa', { challenge: ch[1], code: '000000' }, undefined, { ip: freshIp() }), 401);
  fail(await call('POST', '/auth/2fa', { challenge: ch[2], code: '000000' }, undefined, { ip: freshIp() }), 429, LOCKED, 'تحدٍّ جديد لا يصفّر العداد');
  fail(await call('POST', '/auth/login', { email: 'client1@fuelapp.demo', password: DEMO_PASSWORD }, undefined, { ip: freshIp() }), 429, LOCKED, 'ولا يُصدر تحدٍّ جديد أثناء القفل');
  q.run("DELETE FROM user_2fa WHERE user_id = (SELECT id FROM users WHERE email = 'client1@fuelapp.demo')");
});

test('SEC-04: كود السائق لا يظهر في تصدير Excel، وإعادة الإصدار تبطل الكود القديم وجلساته', async () => {
  const r = await call('GET', '/carrier/drivers?format=xlsx', undefined, 'car1', { raw: true }); assert.equal(r.status, 200);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(r.buf);
  const cells = []; wb.worksheets[0].eachRow((row) => row.eachCell((c) => cells.push(String(c.value))));
  assert.ok(!cells.includes('كود التفعيل'), 'لا عمود كود التفعيل');
  const codes = q.all("SELECT activation_code FROM drivers WHERE company_id = 'co_car1'").map((x) => x.activation_code);
  assert.ok(!cells.some((c) => codes.includes(c)), 'ولا قيمة أي كود');
  const d = q.get("SELECT id, phone, activation_code FROM drivers WHERE company_id = 'co_car1' AND status = 'active' LIMIT 1 OFFSET 1");
  const old = ok(await call('POST', '/auth/driver', { phone: d.phone, code: d.activation_code })).token;
  ok(await call('POST', '/auth/driver', { phone: d.phone, code: d.activation_code }), 'قبل الإبطال يعمل');
  const nc = ok(await call('POST', `/carrier/drivers/${d.id}/code`, {}, 'car1')).activation_code;
  fail(await call('POST', '/auth/driver', { phone: d.phone, code: d.activation_code }), 401, null, 'الكود القديم لا يعمل بعد التدوير');
  assert.equal((await call('GET', '/me', undefined, old)).status, 401, 'وجلسة الكود القديم انتهت');
  ok(await call('POST', '/auth/driver', { phone: d.phone, code: nc }));
});

test('SEC-05: الإنتاج لا يزرع بيانات العرض ويرفض دخول حسابات العرض بكلمة المرور (والعرض خارج الإنتاج كما هو)', async () => {
  const run = (env, waitFor) => new Promise((resolve) => {
    const e = { ...process.env, FUELAPP_ENV: 'production', PORT: '0', FUELAPP_BACKUPS: 'off', ...env };
    for (const k of ['FUELAPP_SEED_DEMO', 'FUELAPP_ADMIN_EMAIL', 'FUELAPP_ADMIN_PASSWORD']) if (!(k in env)) delete e[k];
    const p = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { env: e, cwd: path.resolve(import.meta.dirname, '..') });
    let out = ''; const done = (code) => { clearTimeout(t); resolve({ code, out }); };
    const t = setTimeout(() => { p.kill(); }, 20000);
    p.stdout.on('data', (b) => { out += b; if (waitFor && out.includes(waitFor)) p.kill(); }); p.stderr.on('data', (b) => { out += b; });
    p.on('exit', (code) => done(code));
  });
  const dbA = path.join(tmp, 'prodA', 'a.db');
  const a = await run({ FUELAPP_DB: dbA, FUELAPP_UPLOADS: path.join(tmp, 'prodA', 'up') });
  assert.equal(a.code, 1, a.out); assert.match(a.out, /FUELAPP_ADMIN_EMAIL/);
  const dA = new DatabaseSync(dbA); assert.equal(dA.prepare("SELECT COUNT(*) n FROM users WHERE email LIKE '%@fuelapp.demo'").get().n, 0); dA.close();
  const dbB = path.join(tmp, 'prodB', 'b.db');
  const b = await run({ FUELAPP_DB: dbB, FUELAPP_UPLOADS: path.join(tmp, 'prodB', 'up'), FUELAPP_ADMIN_EMAIL: 'ops-lead@hojoom.test', FUELAPP_ADMIN_PASSWORD: 'A-Strong#Pass-2026' }, 'يعمل على');
  assert.match(b.out, /يعمل على/, b.out);
  const dB = new DatabaseSync(dbB);
  assert.equal(dB.prepare('SELECT COUNT(*) n FROM companies WHERE is_demo = 1').get().n, 0, 'لا شركات عرض');
  assert.equal(dB.prepare("SELECT COUNT(*) n FROM users WHERE email LIKE '%@fuelapp.demo'").get().n, 0, 'لا حسابات عرض');
  assert.equal(dB.prepare('SELECT COUNT(*) n FROM users').get().n, 1); dB.close();
  // الدخول بكلمة المرور المنشورة لحسابات العرض مرفوض في الإنتاج
  const drv = q.get("SELECT phone, activation_code FROM drivers WHERE company_id = 'co_car2' AND status = 'active' LIMIT 1");
  process.env.FUELAPP_ENV = 'production';
  try {
    fail(await call('POST', '/auth/login', { email: 'finance1@fuelapp.demo', password: DEMO_PASSWORD }), 403, /العرض التجريبي/);
    fail(await call('POST', '/auth/login', { email: 'admin@fuelapp.demo', password: DEMO_PASSWORD }), 403, /العرض التجريبي/);
    if (drv) fail(await call('POST', '/auth/driver', { phone: drv.phone, code: drv.activation_code }), 403, /العرض التجريبي/);
  } finally { delete process.env.FUELAPP_ENV; }
  ok(await call('POST', '/auth/login', { email: 'finance1@fuelapp.demo', password: DEMO_PASSWORD }), 'خارج الإنتاج: العرض يعمل كما هو');
});

test('SEC-06: الشركة الموقوفة/المرفوضة: الجلسات تبطل، الدخول 403، ودعواتها مرفوضة؛ المعلّقة تعمل', async () => {
  const inv = ok(await call('POST', '/team/invite', { email: 'new.member@cli2.test', role: 'procurement' }, 'c2'));
  const itok = inv.link.split('/').pop();
  ok(await call('GET', '/fuelings', undefined, 'fuel2'));
  ok(await call('POST', '/admin/companies/co_cli2/suspend', { reason: 'اختبار' }, 'admin'));
  assert.equal((await call('GET', '/fuelings', undefined, 'fuel2')).status, 401, 'الجلسة المفتوحة بطلت فورًا');
  fail(await call('POST', '/auth/login', { email: 'fuel2@fuelapp.demo', password: DEMO_PASSWORD }), 403, BLOCKED);
  fail(await call('GET', '/public/invite/' + itok), 403, BLOCKED);
  fail(await call('POST', `/public/invite/${itok}/accept`, { name: 'موظف جديد', password: 'Strong#Pass1' }), 403, BLOCKED);
  ok(await call('POST', '/admin/companies/co_cli2/reject', { reason: 'اختبار' }, 'admin'));
  fail(await call('POST', '/auth/login', { email: 'fuel2@fuelapp.demo', password: DEMO_PASSWORD }), 403, BLOCKED);
  ok(await call('POST', '/admin/companies/co_cli2/approve', {}, 'admin'));
  tok.fuel2 = ok(await call('POST', '/auth/login', { email: 'fuel2@fuelapp.demo', password: DEMO_PASSWORD })).token;
  ok(await call('GET', '/fuelings', undefined, 'fuel2'));
  // سائق ناقل موقوف لا يدخل بالكود
  const d = q.get("SELECT phone, activation_code FROM drivers WHERE company_id = 'co_car2' AND status = 'active' LIMIT 1");
  if (d) {
    q.run("UPDATE companies SET status = 'suspended' WHERE id = 'co_car2'");
    fail(await call('POST', '/auth/driver', { phone: d.phone, code: d.activation_code }), 403, BLOCKED);
    q.run("UPDATE companies SET status = 'approved' WHERE id = 'co_car2'");
  }
  // المعلّقة (pending) تستمر للتسجيل والتهيئة
  assert.equal(q.get("SELECT status FROM companies WHERE id = (SELECT company_id FROM memberships WHERE user_id = (SELECT id FROM users WHERE email = 'att@evil.test'))").status, 'pending');
  ok(await call('GET', '/me', undefined, 'att'));
});

test('SEC-07: رمز رابط الاستلام لا يظهر لعضو بلا صلاحية تأكيد الاستلام، ويبقى الرابط العام يعمل للمستلم', async () => {
  const s = q.get("SELECT s.trip_id, s.receipt_token FROM trip_stops s JOIN trips t ON t.id = s.trip_id WHERE t.company_id = 'co_cli1' AND s.receipt_token IS NOT NULL AND s.status = 'delivered' AND s.receiver_ack IS NULL LIMIT 1")
    || q.get("SELECT s.trip_id, s.receipt_token FROM trip_stops s JOIN trips t ON t.id = s.trip_id WHERE t.company_id = 'co_cli1' AND s.receipt_token IS NOT NULL LIMIT 1");
  const emp = ok(await call('GET', '/trips/' + s.trip_id, undefined, 'emp'));
  assert.ok(emp.stops.length && emp.stops.every((x) => x.receipt_token === undefined), 'الموظف بلا صلاحيات لا يرى الرمز');
  assert.ok(!JSON.stringify(emp).includes(s.receipt_token));
  const adm = ok(await call('GET', '/trips/' + s.trip_id, undefined, 'client'));
  assert.ok(adm.stops.some((x) => x.receipt_token === s.receipt_token), 'مدير الحساب يرى الرابط ليرسله للمستلم');
  const pub = ok(await call('GET', '/public/receipt/' + s.receipt_token)); assert.ok(pub.trip_number);
});

test('SEC-08: الاستيراد يفحص الصلاحية قبل التحليل، ويرفض قنبلة فك الضغط وغير ZIP وما فوق 5MB', async () => {
  const bomb = makeZip([{ name: '[Content_Types].xml', data: Buffer.from('<x/>') }, { name: 'xl/worksheets/sheet1.xml', data: zeros(30) }]);
  assert.ok(bomb.length < 200 * 1024, 'الملف المضغوط صغير');
  const liar = makeZip([{ name: 'xl/worksheets/sheet1.xml', data: zeros(30), declared: 1000 }]);
  const many = makeZip(Array.from({ length: 2001 }, (_, i) => ({ name: `f${i}.xml`, data: Buffer.from('a') })));
  assert.throws(() => assertSafeXlsx(bomb), (e) => e.status === 413);
  assert.throws(() => assertSafeXlsx(liar), (e) => e.status === 413, 'الحجم المعلن الكاذب لا يمر');
  assert.throws(() => assertSafeXlsx(many), (e) => e.status === 413);
  assert.throws(() => assertSafeXlsx(Buffer.from('a,b\n1,2')), (e) => e.status === 400);
  // موظف بلا صلاحية: 403 قبل قراءة الملف (حتى لو كان قنبلة)
  for (const p of ['check', 'commit', 'errors']) fail(await call('POST', `/cx/import/assets/${p}`, undefined, 'emp', { form: fileForm('file', bomb, 'a.xlsx') }), 403, null, p);
  fail(await call('POST', '/cx/import/assets/check', undefined, 'client', { form: fileForm('file', bomb, 'a.xlsx') }), 413);
  fail(await call('POST', '/cx/import/assets/check', undefined, 'client', { form: fileForm('file', liar, 'a.xlsx') }), 413);
  fail(await call('POST', '/cx/import/assets/check', undefined, 'client', { form: fileForm('file', Buffer.from('not,a,zip\n'), 'a.xlsx') }), 400);
  fail(await call('POST', '/cx/import/assets/check', undefined, 'client', { form: fileForm('file', Buffer.alloc(6 * 1024 * 1024, 1), 'a.xlsx') }), 413, /حجم الملف/);
  fail(await call('POST', '/carrier/drivers-import', undefined, 'car1', { form: fileForm('file', bomb, 'd.xlsx') }), 413);
  fail(await call('POST', '/carrier/drivers-import', undefined, 'car1', { form: fileForm('file', Buffer.from('اسم السائق,رقم الجوال\n'), 'd.xlsx') }), 400, null, 'xlsx بمحتوى غير ZIP');
  fail(await call('POST', '/assets/import/check', undefined, 'client', { form: fileForm('file', bomb, 'e.xlsx') }), 413);
  fail(await call('POST', '/balances/import/check', undefined, 'client', { form: fileForm('file', bomb, 'b.xlsx') }), 413);
  // ملف Excel سليم ما زال يعمل
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('البيانات'); ws.addRow(X.IMPORT_COLS.assets.map((c) => c[1])); ws.addRow(['SEC-AST-1', 'لابتوب اختبار', 'لابتوب']);
  const okr = ok(await call('POST', '/cx/import/assets/check', undefined, 'client', { form: fileForm('file', Buffer.from(await wb.xlsx.writeBuffer()), 'a.xlsx') }));
  assert.equal(okr.summary.total, 1);
});

test('SEC-09: مبالغ غير منتهية أو ضخمة مرفوضة، وصفحات المحفظة والأدمن لا تسقط بسجل قديم فاسد', async () => {
  const bank = ok(await call('GET', '/wallet/bank-accounts', undefined, 'client'))[0].id;
  let n = 0; const top = (amount_sar) => call('POST', '/wallet/topups', { amount_sar, bank_ref: 'SEC-REF-' + (++n), bank_account_id: bank }, 'client');
  for (const v of ['1e400', 'Infinity', '-Infinity', 'NaN', '1e15', 10_000_001, 0, -5, '']) fail(await top(v), 400, null, String(v));
  const good = ok(await top('100.126')); assert.equal(q.get('SELECT amount_halalas FROM wallet_topups WHERE id = ?', good.id).amount_halalas, 10013, 'التقريب لخانتين');
  ok(await top(10_000_000), 'الحد الأعلى نفسه مقبول');
  fail(await call('POST', '/wallet/withdraw', { amount_sar: '1e400', iban: 'SA0380000000608010167519' }, 'client'), 400);
  fail(await call('PUT', '/admin/companies/co_cli1/credit', { limit_sar: '1e400', terms_days: 30 }, 'admin'), 400);
  // سجل فاسد قديم (قبل الإصلاح): عدد صحيح يتجاوز MAX_SAFE_INTEGER
  q.run('UPDATE wallet_topups SET amount_halalas = 100000000000000000 WHERE id = ?', good.id);
  const mine = ok(await call('GET', '/wallet/topups', undefined, 'client'), 'صفحة شحن العميل');
  assert.equal(mine.find((t) => t.id === good.id).amount_halalas, Number.MAX_SAFE_INTEGER, 'القيمة مقصوصة بدل الإسقاط');
  ok(await call('GET', '/admin/payments', undefined, 'admin'), 'صفحة مدفوعات الأدمن');
  ok(await call('GET', '/wallet', undefined, 'client'));
  q.run("UPDATE wallet_topups SET status = 'rejected' WHERE id = ?", good.id);
});

test('SEC-10: نطاق الفرع/المشروع يُطبق على سلسلة الشحنة والملفات', async () => {
  const p = q.get(`SELECT ph.trip_id, ph.file_id FROM trip_photos ph JOIN trips t ON t.id = ph.trip_id JOIN orders o ON o.id = t.order_id JOIN projects pr ON pr.id = o.project_id
    WHERE t.company_id = 'co_cli1' AND pr.branch_id <> (SELECT scope_branch_id FROM memberships WHERE user_id = (SELECT id FROM users WHERE email = 'branch2@fuelapp.demo')) LIMIT 1`);
  assert.ok(p, 'رحلة بصور خارج فرع المستخدم');
  fail(await call('GET', '/trips/' + p.trip_id, undefined, 'branch'), 404);
  fail(await call('GET', `/trips/${p.trip_id}/chain`, undefined, 'branch'), 404, null, 'السلسلة خارج النطاق');
  fail(await call('GET', '/files/' + p.file_id, undefined, 'branch'), 404, null, 'صورة رحلة خارج النطاق');
  fail(await call('GET', `/trips/${p.trip_id}/chain`, undefined, 'emp'), 404, null, 'عضو بلا صلاحية عرض الطلبات');
  ok(await call('GET', `/trips/${p.trip_id}/chain`, undefined, 'client'));
  assert.equal((await call('GET', '/files/' + p.file_id, undefined, 'client', { raw: true })).status, 200);
});

test('SEC-11: رمز الجلسة لا يُحفظ في سجل التدقيق أو مسارات السجلات', async () => {
  const r = await call('GET', `/admin/records?metric=orders.total&period=all&format=xlsx&token=${tok.admin}`, undefined, undefined, { raw: true });
  assert.equal(r.status, 200, 'التنزيل بـ?token= ما زال يعمل');
  const a = q.get("SELECT data_json FROM audit_log WHERE action = 'admin.export' ORDER BY id DESC LIMIT 1");
  assert.ok(a && !a.data_json.includes(tok.admin), a?.data_json);
  for (const t of ['audit_log', 'activity_log', 'server_errors', 'support_events']) {
    const cols = q.all(`PRAGMA table_info(${t})`).map((c) => c.name).filter((c) => /json|path|data/.test(c));
    for (const c of cols) assert.equal(q.get(`SELECT COUNT(*) n FROM ${t} WHERE ${c} LIKE ?`, `%${tok.admin}%`).n, 0, `${t}.${c}`);
  }
  assert.equal(redactUrl('/api/x?a=1&token=abc&b=2&token=def'), '/api/x?a=1&token=…&b=2&token=…');
});

test('SEC-12: ترويسات منع التأطير، وHSTS في الإنتاج', async () => {
  for (const u of ['/api/health', '/api/public/receipt/none']) {
    const r = await fetch(root + u);
    assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN'); assert.equal(r.headers.get('content-security-policy'), "frame-ancestors 'self'");
    assert.equal(r.headers.get('strict-transport-security'), null, 'خارج الإنتاج بلا HSTS');
  }
  process.env.FUELAPP_ENV = 'production';
  try { assert.equal((await fetch(root + '/api/health')).headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains'); } finally { delete process.env.FUELAPP_ENV; }
});

test('SEC-16: الإيصالات والمرفقات تُفحص ببصمة المحتوى، والامتداد من النوع المكتشف، وكاش خاص', async () => {
  const bank = ok(await call('GET', '/wallet/bank-accounts', undefined, 'client'))[0].id;
  const form = (buf, name, type) => { const fd = fileForm('receipt', buf, name, type); fd.append('amount_sar', '50'); fd.append('bank_ref', 'SEC16-' + name + Math.random()); fd.append('bank_account_id', bank); return fd; };
  fail(await call('POST', '/wallet/topups', undefined, 'client', { form: form(Buffer.from('<html><script>alert(1)</script></html>'), 'evil.html', 'image/png') }), 400);
  const t = ok(await call('POST', '/wallet/topups', undefined, 'client', { form: form(makePng(20, 20), 'evil.html', 'text/html') }));
  const row = q.get('SELECT receipt_path, receipt_type FROM wallet_topups WHERE id = ?', t.id);
  assert.match(row.receipt_path, /\.png$/); assert.equal(row.receipt_type, 'image/png');
  const dl = await call('GET', `/topups/${t.id}/receipt`, undefined, 'client', { raw: true });
  assert.equal(dl.status, 200); assert.equal(dl.headers.get('cache-control'), 'private, no-store'); assert.equal(dl.headers.get('content-type'), 'image/png');
  const th = ok(await call('POST', '/assist/threads', {}, 'client')); const tid = th.id || th.thread?.id;
  const chat = (buf, name, type) => { const fd = fileForm('file', buf, name, type); fd.append('text', 'مرفق'); return call('POST', `/assist/threads/${tid}/messages`, undefined, 'client', { form: fd }); };
  fail(await chat(Buffer.from('<svg onload=alert(1)>'), 'x.pdf', 'application/pdf'), 400);
  ok(await chat(makePng(10, 10), 'shot.exe', 'image/png'));
  const m = q.get("SELECT id, attachment_path, attachment_type FROM chat_messages WHERE attachment_path IS NOT NULL ORDER BY rowid DESC LIMIT 1");
  assert.match(m.attachment_path, /\.png$/); assert.equal(m.attachment_type, 'image/png');
  const a = await call('GET', `/assist/attachments/${m.id}`, undefined, 'client', { raw: true });
  assert.equal(a.status, 200); assert.equal(a.headers.get('cache-control'), 'private, no-store');
});

test('SEC-18: عنوان IP في سجل الدخول هو قفزة الموازن الأخيرة لا القيمة التي يزوّرها العميل', async () => {
  ok(await call('POST', '/auth/login', { email: 'pm1@fuelapp.demo', password: DEMO_PASSWORD }, undefined, { ip: '6.6.6.6, 7.7.7.7' }));
  const r = q.get("SELECT ip FROM login_attempts WHERE email = 'pm1@fuelapp.demo' ORDER BY id DESC LIMIT 1");
  assert.equal(r.ip, '7.7.7.7');
});

test('SEC-21: تصدير CSV يعادل الخلايا التي تبدأ بصيغة', async () => {
  const csv = rep.toCsv([{ a: '=HYPERLINK("http://x")' }, { a: '+1' }, { a: '-2+3' }, { a: '@SUM(A1)' }, { a: '\tx' }, { a: '\rcmd' }, { a: 'آمن' }, { a: 12 }], [['a', 'A']]);
  const lines = csv.replace(/^﻿/, '').split('\r\n');
  assert.equal(lines[1], `"'=HYPERLINK(""http://x"")"`); assert.equal(lines[2], "'+1"); assert.equal(lines[3], "'-2+3"); assert.equal(lines[4], "'@SUM(A1)");
  assert.equal(lines[5], "'\tx"); assert.ok(csv.includes(`"'\rcmd"`)); assert.ok(lines.includes('آمن')); assert.ok(lines.includes('12'));
  q.run("UPDATE assets SET name = '=cmd|'' /C calc''!A0' WHERE id = (SELECT asset_id FROM fuelings WHERE company_id = 'co_cli1' LIMIT 1)");
  const r = await call('GET', '/reports/fuelings.csv', undefined, 'client'); assert.equal(r.status, 200);
  assert.ok(r.body.includes("'=cmd"), 'الخلية مُعادلة'); assert.ok(!/(^|,)"?=cmd/m.test(r.body), 'لا خلية تبدأ بـ=');
});

test('SEC-22: رابط ملصقات QR من FUELAPP_PUBLIC_URL لا من ترويسات الطلب', async () => {
  const a = q.get("SELECT id FROM assets WHERE company_id = 'co_cli1' LIMIT 1");
  process.env.FUELAPP_PUBLIC_URL = 'https://app.hojoom.test/';
  try {
    const r = await call('GET', '/qr/labels?items=asset:' + a.id, undefined, 'client', { headers: { 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-Proto': 'http' } });
    assert.equal(r.status, 200); assert.ok(!r.body.includes('evil.example'));
    const tk = q.get("SELECT token FROM qr_codes WHERE ref_id = ? AND status = 'active'", a.id)?.token;
    const QR = await import('qrcode'); assert.ok(r.body.includes(await QR.toString(`https://app.hojoom.test/q/${tk}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })), 'الرمز يشير للنطاق المضبوط');
  } finally { delete process.env.FUELAPP_PUBLIC_URL; }
});

test('SEC-24: إنشاء المواقع والخزانات يُسجَّل في التدقيق', async () => {
  const s = ok(await call('POST', '/sites', { name: 'موقع اختبار أمني', city: 'الرياض' }, 'client'));
  const t = ok(await call('POST', '/tanks', { site_id: s.id, code: 'SEC-TK-1', capacity_liters: 5000 }, 'client'));
  const a1 = q.get("SELECT * FROM audit_log WHERE action = 'site.create' AND entity_id = ?", s.id); assert.ok(a1); assert.equal(a1.company_id, 'co_cli1');
  const a2 = q.get("SELECT * FROM audit_log WHERE action = 'tank.create' AND entity_id = ?", t.id); assert.ok(a2); assert.equal(JSON.parse(a2.data_json).site_id, s.id);
});
