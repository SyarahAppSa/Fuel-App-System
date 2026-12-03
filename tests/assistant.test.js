// «مساعد فيول آب»: فهم الأسئلة باللهجة السعودية، البيانات حسب الصلاحية، التحويل لموظف، وصندوق الدعم في الأدمن
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-as-'));
process.env.FUELAPP_DB = path.join(tmp, 'as.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');
const { detect } = await import('../server/services/assistant.js');

let server, base; const tok = {};
before(async () => {
  openDb(); await seedDemo(); server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ client: 'client1@fuelapp.demo', admin: 'admin@fuelapp.demo', carrier: 'carrier1@fuelapp.demo', fuel: 'fuel1@fuelapp.demo', staff: 'support1@fuelapp.demo' })) {
    const r = await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD });
    const m = r.body.memberships.find((x) => ['client', 'platform'].includes(x.company_type)) || r.body.memberships[0];
    tok[k] = m.id === r.body.memberships[0].id ? r.body.token : (await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD, membership_id: m.id })).body.token;
  }
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function call(method, url, body, who, opts = {}) {
  const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/124.0' }; if (who) headers.Authorization = 'Bearer ' + tok[who];
  let payload; if (opts.file) { const fd = new FormData(); fd.append('file', new Blob([opts.file]), opts.name || 'f.xlsx'); payload = fd; } else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(base + url, { method, headers, body: payload });
  if (opts.raw) return { status: r.status };
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const lastBot = (th) => [...th.messages].reverse().find((m) => m.sender === 'bot');

test('يفهم الأسئلة باللهجة السعودية', () => {
  const cases = { 'وين طلبي؟': 'trip', 'وين الصهريج؟': 'trip', 'متى يوصل الوايت': 'trip', 'السواق تأخر علينا': 'trip', 'ليش رصيد المعدة ما تعدّل؟': 'balance', 'ملف الإكسل ما انرفع': 'excel',
    'رفعت ملف المعدات وانرفض': 'excel', 'الكيو ار ما يشتغل': 'qr', 'الشريحة ما تقرا': 'qr', 'أبي فاتورة الشهر': 'docs', 'أحتاج تقرير التزويد': 'docs', 'أبي أكلم موظف': 'human',
    'ابي احد يرد علي': 'human', 'عدّل لي الرصيد': 'modify', 'وش صار على تذكرتي': 'ticket', 'السلام عليكم': 'greet', 'يعطيك العافية': 'thanks' };
  for (const [t, want] of Object.entries(cases)) assert.equal(detect(t), want, t);
});

test('اختبار التسليم: رحلة متأخرة ← «وين الصهريج؟» ← «أبي أكلم موظف» ← رد الموظف يظهر للعميل', async () => {
  const trip = q.get("SELECT * FROM trips WHERE number = 'FA-TRP-000012'");
  assert.ok(trip.window_end < new Date().toISOString(), 'الرحلة متأخرة في البيانات');
  // يفتح المساعد من داخل الرحلة: رقم الرحلة جاهز في المحادثة
  const th0 = ok(await call('POST', '/assist/threads', { context_type: 'trip', context_id: trip.id }, 'client'));
  assert.equal(th0.context_label, 'رحلة FA-TRP-000012'); assert.match(th0.messages[0].body, /رحلة FA-TRP-000012/);
  const th1 = ok(await call('POST', `/assist/threads/${th0.id}/messages`, { text: 'وين الصهريج؟' }, 'client'));
  const r = lastBot(th1);
  assert.equal(r.intent, 'trip'); assert.match(r.body, /حالتها «مسندة»/); assert.match(r.body, /آخر تحديث مسجّل/);
  const card = r.cards[0]; assert.equal(card.title, `رحلة FA-TRP-000012 · طلب ${q.get('SELECT number FROM orders WHERE id = ?', trip.order_id).number}`);
  const lines = Object.fromEntries(card.lines); assert.equal(lines['الحالة'], 'مسندة'); assert.ok(lines['آخر تحديث'] && lines['الناقل']); assert.match(card.note, /متأخرة عن نهاية نافذة التسليم/);
  assert.ok(r.actions.some((a) => a.type === 'link' && a.to === `/trips/${trip.id}`), 'زر فتح الرحلة');
  // التحويل لموظف
  const th2 = ok(await call('POST', `/assist/threads/${th0.id}/messages`, { action: 'human', text: 'أبي أكلم موظف' }, 'client'));
  const tno = th2.ticket.no; assert.match(tno, /^T-\d+$/); assert.match(lastBot(th2).body, new RegExp(tno));
  // وصلت للأدمن ومعها رقم الرحلة والمحادثة
  const list = ok(await call('GET', '/admin/tickets', undefined, 'admin'));
  const t = list.rows.find((x) => x.no === tno);
  assert.equal(t.ref_type, 'trip'); assert.equal(t.ref_label, 'FA-TRP-000012'); assert.equal(t.priority, 'high', 'رحلة متأخرة ← أولوية عالية'); assert.equal(t.subject, 'وين الصهريج؟'); assert.equal(t.category, 'trip'); assert.equal(t.status, 'new');
  assert.equal(t.company_name, q.get("SELECT name_ar FROM companies WHERE id='co_cli1'").name_ar); assert.equal(t.user_name, 'م. عبدالرحمن الراشد');
  assert.ok(list.kpis.open >= 1 && list.kpis.new >= 1);
  const d = ok(await call('GET', '/admin/tickets/' + t.id, undefined, 'admin'));
  assert.ok(d.messages.some((m) => m.sender === 'user' && m.body === 'وين الصهريج؟')); assert.ok(d.messages.some((m) => m.sender === 'bot' && m.cards?.length));
  assert.equal(d.open_record.kind, 'admin');
  // الموظف يرد من الأدمن ← يظهر للعميل في نفس المحادثة + إشعار
  const adminId = q.get("SELECT id FROM users WHERE email='admin@fuelapp.demo'").id;
  ok(await call('POST', `/admin/tickets/${t.id}/update`, { assigned_to: adminId }, 'admin'));
  const fd = new FormData(); fd.append('text', 'تواصلنا مع الناقل، الصهريج بيوصل خلال ساعة.'); fd.append('status', 'waiting_customer');
  const rr = await fetch(base + `/admin/tickets/${t.id}/reply`, { method: 'POST', headers: { Authorization: 'Bearer ' + tok.admin }, body: fd }); assert.equal(rr.status, 200, await rr.clone().text());
  assert.equal(ok(await call('GET', '/assist/unread', undefined, 'client')).n, 2, 'رد + تغيير حالة');
  const th3 = ok(await call('GET', `/assist/threads/${th0.id}`, undefined, 'client'));
  const ag = th3.messages.find((m) => m.sender === 'agent');
  assert.equal(ag.body, 'تواصلنا مع الناقل، الصهريج بيوصل خلال ساعة.'); assert.equal(ag.author_name, 'إدارة فيول آب');
  assert.equal(th3.ticket.status, 'waiting_customer');
  assert.ok(ok(await call('GET', '/notifications', undefined, 'client')).some((n) => n.title.includes(tno)));
  assert.equal(ok(await call('GET', '/assist/unread', undefined, 'client')).n, 0, 'قُرئت');
  // رد العميل يصل للموظف (لا يرد المساعد) ويعيد التذكرة «قيد المعالجة»
  const th4 = ok(await call('POST', `/assist/threads/${th0.id}/messages`, { text: 'تمام شكرًا، بنتظر' }, 'client'));
  assert.equal(th4.messages.at(-1).sender, 'user'); assert.equal(th4.ticket.status, 'in_progress');
  const after = ok(await call('GET', '/admin/tickets', undefined, 'admin')).rows.find((x) => x.no === tno);
  assert.ok(after.first_response_at); assert.equal(after.assignee_name, 'إدارة فيول آب');
  ok(await call('POST', `/admin/tickets/${t.id}/update`, { status: 'closed' }, 'admin'));
  const k = ok(await call('GET', '/admin/tickets', undefined, 'admin')).kpis;
  assert.ok(k.avg_first_response_min != null && k.avg_resolution_min != null);
});

test('رفع Excel مرفوض: المساعد يحدد العملية والصفوف والسبب ويتيح ملف الأخطاء', async () => {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('x');
  ws.addRow(['رقم المعدة *', 'اسم المعدة *', 'النوع *', 'رقم اللوحة أو الرقم التسلسلي', 'الفرع', 'المشروع', 'الموقع', 'نوع الوقود *', 'سعة الخزان باللتر']);
  ws.addRow(['EQ-1', 'معدة', 'طائرة', '', '', 'PRJ-101', '', 'ديزل', '']); ws.addRow(['EX-336-01', 'مكرر', 'مولد', '', '', 'PRJ-101', '', 'ديزل', '']);
  ok(await call('POST', '/assets/import/check', undefined, 'client', { file: Buffer.from(await wb.xlsx.writeBuffer()), name: 'equip.xlsx' }));
  const th = ok(await call('POST', '/assist/threads', {}, 'client'));
  const r = lastBot(ok(await call('POST', `/assist/threads/${th.id}/messages`, { text: 'ملف Excel ما انرفع' }, 'client')));
  assert.equal(r.intent, 'excel'); assert.match(r.body, /2 صف مرفوض/);
  assert.match(r.cards[0].note, /الصف 2 \(EQ-1\): نوع غير معروف/); assert.match(r.cards[0].note, /الصف 3 \(EX-336-01\): رقم المعدة موجود مسبقًا/);
  const dl = r.actions.find((a) => a.type === 'download');
  assert.equal((await call('GET', dl.href.replace('/api', ''), undefined, 'client', { raw: true })).status, 200);
});

test('رصيد المعدة وQR/NFC من صفحة المعدة، والتعديل لا يتم من المحادثة', async () => {
  const th = ok(await call('POST', '/assist/threads', { context_type: 'asset', context_id: 'ast_9' }, 'client'));
  ok(await call('PUT', '/assets/ast_9/balance', { liters: 300, reason: 'تخصيص' }, 'client'));
  const b = lastBot(ok(await call('POST', `/assist/threads/${th.id}/messages`, { text: 'ليش رصيد المعدة ما تعدّل؟' }, 'client')));
  assert.equal(b.intent, 'balance'); assert.match(b.body, /DZ-D8-09/); assert.equal(Object.fromEntries(b.cards[0].lines)['آخر حركة'], 'تعديل يدوي: 150 ← 300 لتر');
  const qr = lastBot(ok(await call('POST', `/assist/threads/${th.id}/messages`, { text: 'الشريحة ما تشتغل' }, 'client')));
  assert.equal(qr.intent, 'qr'); assert.match(qr.body, /ما فيه رمز QR صادر/); assert.match(qr.body, /الشريحة بانتظار التفعيل/);
  assert.ok(qr.actions.some((a) => a.type === 'human' && a.ref_type === 'asset'), 'تذكرة مرتبطة بالأصل');
  const mod = lastBot(ok(await call('POST', `/assist/threads/${th.id}/messages`, { text: 'عدّل لي الرصيد إلى 500' }, 'client')));
  assert.equal(mod.intent, 'modify'); assert.match(mod.body, /ما أقدر أسويه من المحادثة/);
  assert.equal(q.get("SELECT balance_ml FROM assets WHERE id='ast_9'").balance_ml, 300000, 'لم يتغير الرصيد');
  // تذكرة مرتبطة بالمعدة
  const th2 = ok(await call('POST', `/assist/threads/${th.id}/messages`, { action: 'human', ref_type: 'asset', ref_id: 'ast_9' }, 'client'));
  const t = ok(await call('GET', '/admin/tickets', undefined, 'admin')).rows.find((x) => x.no === th2.ticket.no);
  assert.equal(t.ref_label, 'DZ-D8-09'); assert.equal(t.ref_type, 'asset');
  assert.equal(ok(await call('GET', '/admin/tickets/' + t.id, undefined, 'admin')).open_record.kind, 'enter');
});

test('الصلاحيات: التقارير والفواتير حسب صلاحية المستخدم، والناقل يرى رحلاته فقط', async () => {
  const th = ok(await call('POST', '/assist/threads', {}, 'fuel'));
  const r = lastBot(ok(await call('POST', `/assist/threads/${th.id}/messages`, { text: 'أبي الفاتورة' }, 'fuel')));
  assert.ok(!r.actions.some((a) => a.to === '/invoices'), 'مشرف الوقود بلا صلاحية المالية');
  const thc = ok(await call('POST', '/assist/threads', {}, 'client'));
  assert.ok(lastBot(ok(await call('POST', `/assist/threads/${thc.id}/messages`, { text: 'أبي الفاتورة' }, 'client'))).actions.some((a) => a.to === '/invoices'));
  const tc = ok(await call('POST', '/assist/threads', {}, 'carrier'));
  const cr = lastBot(ok(await call('POST', `/assist/threads/${tc.id}/messages`, { text: 'وين الرحلة؟' }, 'carrier')));
  const tripNo = cr.cards?.[0]?.title.match(/FA-TRP-\d+/)?.[0];
  if (tripNo) assert.equal(q.get('SELECT carrier_id FROM trips WHERE number = ?', tripNo).carrier_id, 'co_car1');
  // محادثة مستخدم آخر غير متاحة
  assert.equal((await call('GET', `/assist/threads/${thc.id}`, undefined, 'fuel')).status, 404);
  // موظف الدعم بلا منحة لا يرى التذاكر، ومع منحة لشركة يرى تذاكرها فقط
  assert.equal(ok(await call('GET', '/admin/tickets', undefined, 'staff')).rows.length, 0);
  const sid = q.get("SELECT id FROM users WHERE email='support1@fuelapp.demo'").id;
  ok(await call('POST', `/admin/support-staff/${sid}/access`, { scope: 'company', company_id: 'co_cli1', template: 'view_only', kind: 'permanent' }, 'admin'));
  const st = ok(await call('GET', '/admin/tickets', undefined, 'staff')).rows;
  assert.ok(st.length >= 1 && st.every((x) => x.company_id === 'co_cli1'));
  assert.equal((await call('GET', '/admin/tickets', undefined, 'client')).status, 403);
});

test('سؤال بلا بيانات مباشرة: مقالات المساعدة المعتمدة أو فتح تذكرة', async () => {
  const th = ok(await call('POST', '/assist/threads', {}, 'client'));
  const r = lastBot(ok(await call('POST', `/assist/threads/${th.id}/messages`, { text: 'كيف أضيف مستخدم جديد لفرع الشمال؟' }, 'client')));
  assert.equal(r.intent, 'unknown'); assert.ok(r.articles.some((a) => a.title === 'إضافة مستخدم وتعديل الصلاحيات')); assert.ok(r.actions.some((a) => a.type === 'human'));
  const r2 = lastBot(ok(await call('POST', `/assist/threads/${th.id}/messages`, { text: 'بكم سعر اللتر في جدة اليوم' }, 'client')));
  assert.ok(/مو متوفرة|مقالات المساعدة/.test(r2.body)); assert.ok(r2.actions.some((a) => a.type === 'human'));
});
