// تقييم الشركة للناقل: رحلات بانتظار التقييم، أربعة معايير وسؤال «تتعامل معه مجددًا»، رد الناقل، والعزل
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-rt-'));
process.env.FUELAPP_DB = path.join(tmp, 'rt.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');

let server, base; const tok = {}; const S = {};
before(async () => {
  openDb(); await seedDemo();
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ client: 'client1@fuelapp.demo', procure: 'procure1@fuelapp.demo', branch: 'branch2@fuelapp.demo', other: 'client2@fuelapp.demo', car1: 'carrier1@fuelapp.demo', car2: 'carrier2@fuelapp.demo' })) {
    const r = await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD });
    const want = k.startsWith('car') ? 'carrier' : 'client';
    const m = r.body.memberships.find((x) => x.company_type === want);
    tok[k] = m.id === r.body.memberships[0].id ? r.body.token : (await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD, membership_id: m.id })).body.token;
  }
  // رحلتان مسلّمتان ومؤكدتان لناقلات الوسطى بلا تقييم: واحدة لكل مشروع
  const pick = (pid) => q.get(`SELECT r.trip_id FROM trip_ratings r JOIN trips t ON t.id = r.trip_id JOIN orders o ON o.id = t.order_id WHERE r.carrier_id = 'co_car1' AND o.project_id = ? LIMIT 1`, pid)?.trip_id;
  S.t1 = pick('prj_1'); S.t2 = pick('prj_2');
  q.run('DELETE FROM trip_ratings WHERE trip_id IN (?, ?)', S.t1, S.t2);
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function call(method, url, body, who) {
  const headers = {}; if (who) headers.Authorization = 'Bearer ' + tok[who];
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };

test('صفحة التقييم تجمع الرحلات المسلّمة المؤكدة التي لم تُقيَّم، والملخص الصباحي ينبه بها', async () => {
  assert.ok(S.t1 && S.t2, 'رحلات تجريبية');
  const r = ok(await call('GET', '/ratings', undefined, 'procure'));
  assert.ok(r.pending.some((t) => t.id === S.t1) && r.pending.some((t) => t.id === S.t2));
  assert.equal(r.stats.pending, r.pending.length); assert.equal(r.stats.given, r.given.length);
  assert.ok(r.pending.every((t) => t.carrier_name && t.delivered_ml > 0));
  const b = ok(await call('GET', '/briefing', undefined, 'procure'));
  assert.ok(b.items.some((i) => i.link === '/ratings'), 'تنبيه في الملخص');
  const br = ok(await call('GET', '/ratings', undefined, 'branch'));
  assert.ok(br.pending.some((t) => t.id === S.t2) && !br.pending.some((t) => t.id === S.t1), 'مستخدم الفرع يرى رحلات مشروعه فقط');
  assert.equal((await call('GET', '/ratings', undefined, 'car1')).status, 403);
});

test('التقييم بأربعة معايير وسؤال التعامل مجددًا، والمنخفض يتطلب سببًا', async () => {
  assert.equal((await call('POST', `/trips/${S.t1}/rating`, { on_time: 2, communication: 4, documentation: 5, safety: 4, would_rehire: 0 }, 'procure')).status, 400, 'سبب التقييم المنخفض مطلوب');
  assert.equal((await call('POST', `/trips/${S.t1}/rating`, { on_time: 5, communication: 5, documentation: 5, safety: 9 }, 'procure')).status, 400);
  assert.equal((await call('POST', `/trips/${S.t1}/rating`, { on_time: 5, communication: 5, documentation: 5, safety: 5 }, 'other')).status, 404, 'شركة أخرى');
  assert.equal((await call('POST', `/trips/${S.t1}/rating`, { on_time: 5, communication: 5, documentation: 5, safety: 5 }, 'branch')).status, 404, 'خارج نطاق الفرع');
  const before = ok(await call('GET', '/carriers/co_car1', undefined, 'procure')).rating;
  const r = ok(await call('POST', `/trips/${S.t1}/rating`, { on_time: 2, communication: 3, documentation: 4, safety: 3, would_rehire: 0, comment: 'تأخر ساعتين عن النافذة دون إشعار' }, 'procure'));
  assert.equal(r.overall, 3);
  assert.equal((await call('POST', `/trips/${S.t1}/rating`, { on_time: 5, communication: 5, documentation: 5, safety: 5 }, 'procure')).status, 409, 'مرة واحدة');
  ok(await call('POST', `/trips/${S.t2}/rating`, { on_time: 5, communication: 5, documentation: 5, safety: 5, would_rehire: 1 }, 'branch'));
  const after = ok(await call('GET', '/carriers/co_car1', undefined, 'procure')).rating;
  assert.equal(after.count, before.count + 2); assert.ok(after.safety != null); assert.ok(after.rehire_pct != null);
  const n = q.get("SELECT COUNT(*) n FROM notifications WHERE company_id = 'co_car1' AND source_key = ?", 'rate:' + S.t1).n;
  assert.equal(n, 1, 'الناقل يُبلَّغ');
  assert.match(q.get("SELECT title FROM notifications WHERE source_key = ?", 'rate:' + S.t1).title, /تقييم منخفض/);
  const mine = ok(await call('GET', '/ratings', undefined, 'procure'));
  assert.ok(!mine.pending.some((t) => t.id === S.t1)); assert.ok(mine.given.some((g) => g.trip_id === S.t1 && g.safety === 3 && g.would_rehire === 0));
  assert.ok(mine.by_carrier.find((c) => c.carrier_id === 'co_car1').count >= 2);
});

test('الناقل يرى تقييماته ويرد مرة واحدة، والعميل يرى الرد', async () => {
  const c = ok(await call('GET', '/carrier/ratings', undefined, 'car1'));
  assert.equal(c.rows.length, c.summary.count); assert.equal(c.distribution.reduce((a, d) => a + d.count, 0), c.rows.length);
  assert.ok(c.unanswered_low >= 1); assert.ok(c.by_driver.length >= 1);
  assert.ok(ok(await call('GET', '/briefing', undefined, 'car1')).items.some((i) => i.link === '/ratings'), 'تنبيه التقييم المنخفض بلا رد');
  assert.ok(!ok(await call('GET', '/carrier/ratings', undefined, 'car2')).rows.some((x) => x.trip_id === S.t1), 'عزل الناقلين');
  assert.equal((await call('POST', `/carrier/ratings/${S.t1}/reply`, { reply: 'نعتذر عن التأخير' }, 'car2')).status, 404);
  assert.equal((await call('POST', `/carrier/ratings/${S.t1}/reply`, { reply: 'لا' }, 'car1')).status, 400);
  ok(await call('POST', `/carrier/ratings/${S.t1}/reply`, { reply: 'نعتذر عن التأخير بسبب ازدحام نقطة التحميل، وأضفنا تنبيهًا مسبقًا للعميل عند أي تأخير.' }, 'car1'));
  assert.equal((await call('POST', `/carrier/ratings/${S.t1}/reply`, { reply: 'رد ثانٍ' }, 'car1')).status, 409, 'رد واحد');
  const g = ok(await call('GET', '/ratings', undefined, 'procure')).given.find((x) => x.trip_id === S.t1);
  assert.match(g.reply, /نعتذر/);
  assert.ok(ok(await call('GET', '/carriers/co_car1', undefined, 'procure')).reviews.some((x) => x.reply && x.reply.includes('نعتذر')), 'الرد في ملف الناقل');
  assert.equal(ok(await call('GET', '/trips/' + S.t1, undefined, 'procure')).rating.reply.includes('نعتذر'), true);
});
