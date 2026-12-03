// تعبئة نسخة العرض: تنجح كل خطواتها على قاعدة جديدة، والتشغيل الثاني لا يكرر شيئًا
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-fill-'));
process.env.FUELAPP_DB = path.join(tmp, 'fill.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');
const { hashPassword } = await import('../server/auth.js');
const X = await import('../server/services/cx.js');
const O = await import('../server/services/opstatus.js');
const { fillDemo } = await import('../server/demo-fill.js');

let server, base;
before(async () => {
  openDb(); await seedDemo(); X.seedDemo(DEMO_PASSWORD, hashPassword); O.seedDemoOps(DEMO_PASSWORD);
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('التعبئة تنجح كاملة وتملأ الشاشات الرئيسية، والإعادة لا تكرر', async () => {
  const s0 = q.get('SELECT COUNT(*) n FROM sessions').n;
  const log = await fillDemo(base);
  const failed = log.filter((l) => l.startsWith('✗'));
  assert.deepEqual(failed, [], failed.join('\n'));
  const n = (sql) => q.get(sql).n;
  assert.ok(n('SELECT COUNT(*) n FROM qr_codes') > 0, 'رموز QR');
  assert.ok(n('SELECT COUNT(*) n FROM support_tickets') >= 3, 'تذاكر الدعم');
  assert.ok(n("SELECT COUNT(*) n FROM cx_requests WHERE status = 'pending'") >= 1, 'طلب بانتظار موافقة');
  assert.ok(n('SELECT COUNT(*) n FROM ops_holds') >= 3, 'إيقافات');
  assert.ok(n('SELECT COUNT(*) n FROM ops_requests') >= 1, 'طلب تفعيل');
  assert.ok(n('SELECT COUNT(*) n FROM promo_codes') >= 3, 'كوبونات');
  assert.ok(n("SELECT COUNT(*) n FROM companies WHERE status = 'pending'") >= 1, 'شركة بانتظار المراجعة');
  assert.equal(n('SELECT COUNT(*) n FROM sessions'), s0, 'لا تبقى جلسات التعبئة مفتوحة');
  const counts = () => ['support_tickets', 'cx_requests', 'ops_holds', 'promo_codes', 'invitations', 'qr_codes'].map((t) => n(`SELECT COUNT(*) n FROM ${t}`));
  const before2 = counts();
  const log2 = await fillDemo(base);
  assert.deepEqual(log2.filter((l) => l.startsWith('✗')), []);
  assert.deepEqual(counts(), before2, 'التشغيل الثاني لا يضيف شيئًا');
});
