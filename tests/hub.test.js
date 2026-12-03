// منافع لوحة الإدارة: التحقق بخطوتين، لوحة الطوارئ، القنوات وروابط الاعتماد، الذكاء بسقف، مساعد الدعم، القمع والتفعيل، الإيرادات، الكوبونات والدعوة، طوابير العمل
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-hub-'));
process.env.FUELAPP_DB = path.join(tmp, 'hub.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
delete process.env.ANTHROPIC_API_KEY;
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');
const { hashPassword } = await import('../server/auth.js');
const X = await import('../server/services/cx.js');
const Sec = await import('../server/services/security.js');
const Msg = await import('../server/services/messaging.js');
const G = await import('../server/services/growth.js');
const Fin = await import('../server/services/finance.js');

let server, base; const tok = {};
before(async () => {
  openDb(); await seedDemo(); X.seedDemo(DEMO_PASSWORD, hashPassword);
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ admin: 'admin@fuelapp.demo', client: 'client1@fuelapp.demo', mgr: 'mgr1@fuelapp.demo', emp: 'emp1@fuelapp.demo', support: 'support1@fuelapp.demo' })) {
    const r = await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD });
    if (r.status === 200) tok[k] = r.body.token;
  }
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function call(method, url, body, who, { raw } = {}) {
  const h = {}; if (who) h.Authorization = 'Bearer ' + (tok[who] || who);
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  if (raw) return { status: r.status, buf: Buffer.from(await r.arrayBuffer()) };
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`); return r.body; };
const fail = (r, status, re) => { assert.equal(r.status, status, JSON.stringify(r.body).slice(0, 300)); if (re) assert.match(r.body.error, re); return r.body; };
const step = () => Math.floor(Date.now() / 30000);

test('١) التحقق بخطوتين: التفعيل، الدخول برمز التطبيق، منع إعادة الرمز، رموز الاسترداد، والإلزام', async () => {
  const s = ok(await call('POST', '/security/2fa/setup', {}, 'admin')); assert.match(s.uri, /^otpauth:\/\/totp\//); assert.match(s.qr_svg, /<svg/);
  fail(await call('POST', '/security/2fa/confirm', { code: '000000' }, 'admin'), 400);
  const c = ok(await call('POST', '/security/2fa/confirm', { code: Sec.totp(s.secret) }, 'admin'));
  assert.equal(c.recovery_codes.length, 10);
  const enc = q.get("SELECT secret_enc FROM user_2fa WHERE user_id = (SELECT id FROM users WHERE email = 'admin@fuelapp.demo')").secret_enc; assert.ok(!enc.includes(s.secret), 'السر مشفّر');
  // كلمة المرور وحدها لا تكفي
  const l = ok(await call('POST', '/auth/login', { email: 'admin@fuelapp.demo', password: DEMO_PASSWORD })); assert.equal(l.need_2fa, true); assert.ok(!l.token);
  fail(await call('POST', '/auth/2fa', { challenge: l.challenge, code: '123456' }), 401);
  fail(await call('POST', '/auth/2fa', { challenge: l.challenge, code: Sec.totp(s.secret) }), 401, /استُخدم|غير صحيح/); // نفس رمز التفعيل
  const t = ok(await call('POST', '/auth/2fa', { challenge: l.challenge, code: Sec.totp(s.secret, step() + 1) }), 'رمز الخطوة التالية'); assert.ok(t.token);
  assert.equal(ok(await call('GET', '/me', undefined, t.token)).security.twofa, true);
  // رمز استرداد يعمل مرة واحدة
  const l2 = ok(await call('POST', '/auth/login', { email: 'admin@fuelapp.demo', password: DEMO_PASSWORD }));
  const t2 = ok(await call('POST', '/auth/2fa', { challenge: l2.challenge, code: c.recovery_codes[0].toLowerCase() })); assert.equal(t2.recovery_remaining, 9);
  const l3 = ok(await call('POST', '/auth/login', { email: 'admin@fuelapp.demo', password: DEMO_PASSWORD }));
  fail(await call('POST', '/auth/2fa', { challenge: l3.challenge, code: c.recovery_codes[0] }), 401);
  assert.ok(q.get("SELECT 1 FROM login_attempts WHERE method = '2fa_recovery' AND result = 'success'"));
  tok.admin = t.token;
  // الإلزام لموظفي هجوم: من لم يفعّل يدخل بجلسة مقيدة بصفحة التفعيل فقط
  ok(await call('PUT', '/admin/security/policy', { require_platform: true }, 'admin'));
  const sp = ok(await call('POST', '/auth/login', { email: 'support1@fuelapp.demo', password: DEMO_PASSWORD })); assert.equal(sp.setup_2fa, true);
  const r403 = fail(await call('GET', '/admin/support-inbox/tickets', undefined, sp.token), 403); assert.equal(r403.details.code, '2fa_setup');
  assert.equal(ok(await call('GET', '/me', undefined, sp.token)).security.restricted, '2fa_setup');
  const s2 = ok(await call('POST', '/security/2fa/setup', {}, sp.token)); ok(await call('POST', '/security/2fa/confirm', { code: Sec.totp(s2.secret) }, sp.token));
  assert.equal(ok(await call('GET', '/me', undefined, sp.token)).security.restricted, null, 'رُفع القيد بعد التفعيل');
  const ov = ok(await call('GET', '/admin/security', undefined, 'admin')); assert.ok(ov.staff.find((x) => x.email === 'support1@fuelapp.demo').enabled);
  fail(await call('POST', '/security/2fa/disable', { code: Sec.totp(s.secret, step() + 2) }, 'admin'), 409, /إلزامي/);
  ok(await call('PUT', '/admin/security/policy', { require_platform: false }, 'admin'));
});

test('٢) لوحة الطوارئ: الصحة، ما يحتاج تدخل، المهام، ومفاتيح الطوارئ', async () => {
  const b = ok(await call('GET', '/admin/ops-board', undefined, 'admin'));
  assert.ok(b.health.db_ms >= 0 && b.health.rss_mb > 0); assert.ok(b.interventions.length >= 8); assert.ok(b.flags.some((f) => f.key === 'orders.paused'));
  fail(await call('GET', '/admin/ops-board', undefined, 'client'), 403);
  ok(await call('PUT', '/admin/ops-board/flags/orders.paused', { value: true }, 'admin'));
  fail(await call('POST', '/orders', { product: 'diesel' }, 'client'), 503, /موقوف/);
  ok(await call('PUT', '/admin/ops-board/flags/orders.paused', { value: false }, 'admin'));
  ok(await call('PUT', '/admin/ops-board/flags/maintenance.read_only', { value: true }, 'admin'));
  fail(await call('POST', '/cx/requests', { type: 'custody_new' }, 'emp'), 503, /الصيانة/);
  ok(await call('PUT', '/admin/ops-board/flags/maintenance.read_only', { value: false }, 'admin'));
  ok(await call('PUT', '/admin/ops-board/flags/maintenance.banner', { value: 'صيانة مجدولة الليلة 2–3 ص' }, 'admin'));
  assert.equal(ok(await call('GET', '/me', undefined, 'client')).banner, 'صيانة مجدولة الليلة 2–3 ص');
  const h = ok(await call('GET', '/health')); assert.equal(typeof h.ok, 'boolean');
  assert.ok(q.get("SELECT 1 FROM audit_log WHERE action = 'platform.flag'"));
});

test('٣) القنوات: تفضيلات الموظف، رسالة واتساب/إيميل للمعتمد برابط اعتماد بضغطة، المحاكاة، والإعدادات المشفّرة', async () => {
  // المعتمد يفعّل الواتساب
  fail(await call('PUT', '/me/notify-prefs', { whatsapp: true, whatsapp_phone: '123' }, 'mgr'), 400);
  const p = ok(await call('PUT', '/me/notify-prefs', { email: true, whatsapp: true, whatsapp_phone: '0553000001', categories: { approvals: { email: 1, whatsapp: 1 }, trips: { whatsapp: 1 } }, quiet: false }, 'mgr'));
  assert.equal(p.whatsapp_phone, '966553000001');
  const rq = ok(await call('POST', '/cx/requests', { type: 'custody_new', asset_type: 'phone', branch_id: 'br_1', reason: 'جوال للعمل الميداني' }, 'emp'));
  const ms = q.all("SELECT * FROM messages WHERE user_id = (SELECT id FROM users WHERE email = 'mgr1@fuelapp.demo') AND subject LIKE ?", `%${rq.no}%`);
  assert.deepEqual(ms.map((m) => m.channel).sort(), ['email', 'whatsapp']); assert.ok(ms.every((m) => m.category === 'approvals' && /\/a\/[a-f0-9]{48}$/.test(m.link)));
  await Msg.tick();
  assert.ok(q.all('SELECT status FROM messages WHERE id IN (' + ms.map(() => '?').join(',') + ')', ...ms.map((m) => m.id)).every((m) => m.status === 'simulated'), 'محاكاة بلا مفاتيح');
  // رابط الاعتماد: العرض لا يعتمد شيئًا، والاعتماد بضغطة، ولمرة واحدة
  const token = ms[0].link.split('/a/')[1];
  const v = ok(await call('GET', `/public/action/${token}`)); assert.equal(v.usable, true); assert.equal(v.item.no, rq.no); assert.equal(q.get('SELECT status FROM cx_requests WHERE id = ?', rq.id).status, 'pending');
  const d = ok(await call('POST', `/public/action/${token}`, { decision: 'approve', comment: 'من الواتساب' })); assert.equal(d.result, 'اعتُمد');
  assert.equal(q.get('SELECT status FROM cx_requests WHERE id = ?', rq.id).status, 'approved');
  assert.equal(q.get("SELECT u.email FROM cx_decisions d JOIN users u ON u.id = d.user_id WHERE d.request_id = ?", rq.id).email, 'mgr1@fuelapp.demo', 'مسجل باسم المعتمد الفعلي');
  fail(await call('POST', `/public/action/${token}`, { decision: 'approve' }), 409, /استُخدم/);
  assert.equal(ms[0].link, ms[1].link, 'رابط واحد للمستخدم على القناتين');
  const rq2 = ok(await call('POST', '/cx/requests', { type: 'custody_new', asset_type: 'tool', branch_id: 'br_1', reason: 'أداة قياس' }, 'emp'));
  const l2 = q.get("SELECT link FROM messages WHERE subject LIKE ? AND channel = 'email'", `%${rq2.no}%`).link.split('/a/')[1];
  ok(await call('POST', `/cx/requests/${rq2.id}/decide`, { decision: 'approve' }, 'mgr'));
  fail(await call('POST', `/public/action/${l2}`, { decision: 'approve' }), 409, /تغيّرت حالة/);
  fail(await call('GET', '/public/action/deadbeef'), 404);
  // إعداد الإيميل: المفتاح يُحفظ مشفّرًا ويظهر مخفيًا
  fail(await call('PUT', '/admin/integrations/email', { api_key: 're_test_1234567890', from_email: 'x', enabled: true }, 'admin'), 400);
  const ie = ok(await call('PUT', '/admin/integrations/email', { api_key: 're_test_1234567890', from_email: 'notify@fuelapp.sa', from_name: 'هجوم' }, 'admin'));
  assert.equal(ie.fields.find((f) => f.key === 'api_key').value, '••••7890'); assert.ok(!q.get("SELECT config_enc FROM integrations WHERE key = 'email'").config_enc.includes('re_test'));
  fail(await call('PUT', '/admin/integrations/email', { api_key: 'x' }, 'client'), 403);
  // Webhook التحقق
  ok(await call('PUT', '/admin/integrations/whatsapp', { phone_number_id: '1234', token: 'EAAG-test', verify_token: 'vt-1' }, 'admin'));
  assert.equal((await call('GET', '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=vt-1&hub.challenge=42')).body, '42');
  fail(await call('GET', '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=no&hub.challenge=42'), 403);
  const lg = ok(await call('GET', '/admin/messages', undefined, 'admin')); assert.ok(lg.stats.whatsapp.total >= 1); assert.match(lg.rows.find((r) => r.channel === 'whatsapp').to_addr, /••••/);
});

test('٤) مساعد الدعم والذكاء بسقف: بدون مفتاح يعمل المحرك القاعدي ويُسجل الاستهلاك', async () => {
  const th = ok(await call('POST', '/assist/threads', {}, 'client'));
  ok(await call('POST', `/assist/threads/${th.id}/messages`, { text: 'الصهريج ما وصل الموقع والمعدات متوقفة، عاجل' }, 'client'));
  const tk = ok(await call('POST', `/assist/threads/${th.id}/messages`, { action: 'human' }, 'client'));
  const ticket = q.get('SELECT * FROM support_tickets ORDER BY created_at DESC LIMIT 1'); assert.ok(ticket, JSON.stringify(tk).slice(0, 200));
  const a = ok(await call('GET', `/admin/tickets/${ticket.id}/ai`, undefined, 'admin'));
  assert.equal(a.engine, 'rules'); assert.equal(a.priority, 'urgent'); assert.ok(a.suggested_reply.length > 40); assert.match(a.summary, /شركة/);
  assert.ok(q.get("SELECT 1 FROM ai_usage WHERE feature = 'support_assist' AND engine = 'rules'"));
  const c = ok(await call('GET', '/admin/ai', undefined, 'admin')); assert.equal(c.available.ok, false); assert.ok(c.fallback_calls >= 1);
  ok(await call('PUT', '/admin/ai/cap', { usd: 5 }, 'admin')); assert.equal(ok(await call('GET', '/admin/ai', undefined, 'admin')).config.daily_cap_usd, 5);
  const m = ok(await call('GET', '/admin/support/metrics', undefined, 'admin')); assert.ok(m.need_reply >= 1);
});

test('٥) القمع والتفعيل والإيرادات والكوبونات و«ادعُ شركة» وطوابير العمل', async () => {
  // تسجيل شركة عميلة برمز دعوة ومصدر حملة
  const code = G.referralCode('co_cli1');
  ok(await call('POST', '/public/register', { type: 'client', company_name: 'مقاولات الأفق (اختبار)', admin_name: 'سامي', email: 'ofq@test.local', password: 'Passw0rd!!', ref: code, source: { utm_source: 'snapchat', utm_campaign: 'riyadh-1', referrer: 'https://www.snapchat.com/' } }));
  const co = q.get("SELECT * FROM companies WHERE name_ar = 'مقاولات الأفق (اختبار)'"); assert.equal(co.type, 'client'); assert.equal(co.referred_by, 'co_cli1');
  const f = ok(await call('GET', '/admin/funnel?range=all', undefined, 'admin'));
  assert.ok(f.sources.some((s) => s.source === 'snapchat')); assert.equal(f.steps[0].key, 'registered');
  const act = ok(await call('GET', '/admin/activation', undefined, 'admin')); assert.ok(act.rows.some((r) => r.id === co.id && r.stage === 'pending_review'));
  // التذكير الآلي بعد الاعتماد بـ24 ساعة (مرة واحدة)
  q.run("UPDATE companies SET status = 'approved', created_at = ? WHERE id = ?", new Date(Date.now() - 30 * 3600e3).toISOString(), co.id);
  assert.ok(G.remindTick() >= 1); const n1 = q.get("SELECT COUNT(*) n FROM notifications WHERE company_id = ? AND source_key LIKE 'act:%'", co.id).n; G.remindTick();
  assert.equal(q.get("SELECT COUNT(*) n FROM notifications WHERE company_id = ? AND source_key LIKE 'act:%'", co.id).n, n1);
  // كوبون 50% على رسوم المنصة لطلب قائم ثم الفوترة
  ok(await call('POST', '/admin/promos', { code: 'FUEL50', kind: 'percent', value: 50, max_uses: 10, note: 'حملة الافتتاح' }, 'admin'));
  fail(await call('GET', '/promos/check?code=NOPE', undefined, 'client'), 404);
  assert.match(ok(await call('GET', '/promos/check?code=fuel50', undefined, 'client')).label, /50%/);
  const trip = q.get("SELECT * FROM trips WHERE company_id = 'co_cli1' AND status NOT IN ('delivered','closed','cancelled') AND id NOT IN (SELECT trip_id FROM invoices) LIMIT 1");
  const ctx = { companyId: 'co_cli1', userId: q.get("SELECT id FROM users WHERE email = 'client1@fuelapp.demo'").id, role: 'client_admin' };
  G.attachPromo(ctx, trip.order_id, 'FUEL50');
  fail(await call('GET', '/promos/check?code=FUEL50', undefined, 'client'), 409, /مسبقًا/);
  const snap = JSON.parse(q.get('SELECT price_snapshot_json FROM orders WHERE id = ?', trip.order_id).price_snapshot_json);
  Fin.onTripDelivered(trip);
  const inv = q.get('SELECT * FROM invoices WHERE trip_id = ?', trip.id);
  if (snap.platform_fee_halalas) { assert.ok(inv.discount_halalas > 0); assert.equal(inv.platform_fee_halalas + inv.discount_halalas >= inv.discount_halalas * 2 - 1, true); }
  assert.equal(q.get('SELECT status FROM promo_redemptions WHERE order_id = ?', trip.order_id).status, 'applied');
  // الدعوة: أول فاتورة للمدعوة تؤهل المكافأة، وتُصرف بعد فترة الانتظار رصيدًا في محفظة الداعي
  q.run('PRAGMA foreign_keys = OFF');
  q.run("INSERT INTO invoices(id,number,client_id,carrier_id,order_id,trip_id,transport_halalas,platform_fee_halalas,vat_halalas,total_halalas,issued_at) VALUES ('inv_ref','FA-INV-REF',?, 'co_car1', ?, 'trp_fake_ref', 100000, 5000, 15750, 120750, ?)", co.id, trip.order_id, new Date().toISOString());
  q.run('PRAGMA foreign_keys = ON');
  G.onInvoice({ id: 'inv_ref', client_id: co.id });
  assert.equal(q.get('SELECT status FROM referrals WHERE invitee_company_id = ?', co.id).status, 'qualified');
  q.run('UPDATE referrals SET reward_due_at = ? WHERE invitee_company_id = ?', new Date(Date.now() - 1000).toISOString(), co.id);
  assert.equal(G.rewardTick(), 1);
  ok(await call('POST', `/public/ref/${code}/visit`, { visitor: 'dev-1' })); ok(await call('POST', `/public/ref/${code}/visit`, { visitor: 'dev-1' })); ok(await call('POST', `/public/ref/${code}/visit`, { visitor: 'dev-2' }));
  const mr = ok(await call('GET', '/referrals', undefined, 'client')); assert.equal(mr.code, code); assert.equal(mr.path, `/i/${code}`);
  assert.deepEqual([mr.stats.visits, mr.stats.registered, mr.stats.subscribed, mr.stats.next_discount_pct], [2, 1, 1, 10]); assert.deepEqual([mr.progress.steps, mr.progress.done], [5, 1]);
  // خصم الداعي يُطبق على رسوم فاتورته الجاية ويُستهلك
  const trip2 = q.get("SELECT * FROM trips WHERE company_id = 'co_cli1' AND status NOT IN ('delivered','closed','cancelled') AND id NOT IN (SELECT trip_id FROM invoices) LIMIT 1");
  if (trip2 && JSON.parse(q.get('SELECT price_snapshot_json FROM orders WHERE id = ?', trip2.order_id).price_snapshot_json).platform_fee_halalas) {
    Fin.onTripDelivered(trip2); const inv2 = q.get('SELECT * FROM invoices WHERE trip_id = ?', trip2.id);
    const use = q.get('SELECT * FROM referral_uses WHERE invoice_id = ?', inv2.id); assert.equal(use.pct, 10); assert.ok(use.discount_halalas > 0); assert.equal(inv2.discount_halalas >= use.discount_halalas, true);
    assert.equal(ok(await call('GET', '/referrals', undefined, 'client')).stats.next_discount_pct, 0);
  }
  // الإيرادات
  const rv = ok(await call('GET', '/admin/revenue?range=all', undefined, 'admin')); assert.ok(rv.kpis.fee_halalas > 0); assert.ok(rv.daily.length >= 1);
  const x = await call('GET', '/admin/revenue?range=all&format=xlsx', undefined, 'admin', { raw: true }); assert.equal(x.status, 200);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.buf); assert.equal(wb.worksheets.length, 3);
  fail(await call('GET', '/admin/revenue', undefined, 'support'), 403);
  // طوابير العمل بمهلة
  const qb = ok(await call('GET', '/admin/queues', undefined, 'admin'));
  const reg = qb.items.find((i) => i.kind === 'company_review'); assert.ok(qb.summary.length === 5);
  if (reg) { ok(await call('POST', `/admin/queues/company_review/${reg.id}/claim`, {}, 'admin')); assert.ok(ok(await call('GET', '/admin/queues?mine=1', undefined, 'admin')).items.some((i) => i.id === reg.id)); }
  ok(await call('PUT', '/admin/queues/sla', { topup: 2 }, 'admin')); assert.equal(ok(await call('GET', '/admin/queues', undefined, 'admin')).sla.topup, 2);
});

test('الفحص العميق للمراقبة: سليم 200، وعند تعطل مهمة أو كثرة الأخطاء 503 بلا بيانات حساسة', async () => {
  const ok = await call('GET', '/health/deep');
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.ok, true);
  for (const k of ['database', 'jobs', 'backup', 'uploads', 'server_errors', 'integrations']) assert.ok(ok.body.checks[k], k);
  // البسيط لفحص المنصة المستضيفة يبقى 200
  assert.equal((await call('GET', '/health')).status, 200);
  for (let i = 0; i < 10; i++) q.run("INSERT INTO server_errors(method,path,status,message) VALUES ('GET','/x',500,'boom')");
  const bad = await call('GET', '/health/deep');
  assert.equal(bad.status, 503);
  assert.equal(bad.body.checks.server_errors.ok, false);
  assert.ok(!JSON.stringify(bad.body).includes('boom'), 'لا تظهر رسائل الأخطاء في الفحص العام');
  q.run("DELETE FROM server_errors WHERE message = 'boom'");
});
