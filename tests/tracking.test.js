// «التتبع»: التفعيل والربط، الاستقبال الموحد (توقيع، تكرار، تأخير، مزوّدون)، الرحلة، الانقطاع، موقع التزويد، وعزل الشركات
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fuelapp-trk-'));
process.env.FUELAPP_DB = path.join(tmp, 'trk.db');
process.env.FUELAPP_UPLOADS = path.join(tmp, 'uploads');
const { openDb, q } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { seedDemo, DEMO_PASSWORD } = await import('../server/seed.js');
const T = await import('../server/services/tracking.js');
const SIM = await import('../server/services/tracksim.js');

let server, base; const tok = {};
before(async () => {
  openDb(); await seedDemo(); server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, e] of Object.entries({ client: 'client1@fuelapp.demo', client2: 'client2@fuelapp.demo', admin: 'admin@fuelapp.demo', carrier: 'carrier1@fuelapp.demo', fuel: 'fuel1@fuelapp.demo', pm: 'pm1@fuelapp.demo' })) {
    const r = await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD });
    const m = r.body.memberships.find((x) => ['client', 'platform'].includes(x.company_type)) || r.body.memberships[0];
    tok[k] = m.id === r.body.memberships[0].id ? r.body.token : (await call('POST', '/auth/login', { email: e, password: DEMO_PASSWORD, membership_id: m.id })).body.token;
  }
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function call(method, url, body, who, { headers = {}, raw } = {}) {
  const h = { ...headers }; if (who) h.Authorization = 'Bearer ' + tok[who];
  const payload = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
  if (payload !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, headers: h, body: payload });
  if (raw) return { status: r.status, buf: Buffer.from(await r.arrayBuffer()) };
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
}
const ok = (r, m = '') => { assert.ok(r.status < 300, `${m} → ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const dev = (serial) => q.get('SELECT * FROM tracking_devices WHERE serial = ?', serial);
const signed = (provider, body) => { const s = JSON.stringify(body); const sec = q.get('SELECT secret FROM tracking_providers WHERE key = ?', provider).secret;
  return call('POST', `/tracking/ingest/${provider}`, s, null, { headers: { 'X-FuelApp-Signature': 'sha256=' + crypto.createHmac('sha256', sec).update(s).digest('hex') } }); };

test('١) تفعيل التتبع للصهريج والمعدة ثم ظهورهما على الخريطة', async () => {
  const assets = ok(await call('GET', '/tracking/assets', undefined, 'client'));
  const eq = assets.find((a) => a.code === 'EX-336-01'), bw = assets.find((a) => a.code === 'T-01');
  assert.equal(eq.status, 'off'); assert.equal(eq.status_ar, 'غير مفعّل'); assert.equal(bw.status, 'off');
  assert.equal((await call('POST', '/tracking/requests', { targets: [eq.key] }, 'fuel')).status, 403, 'المشغّل لا يطلب التفعيل');
  const req = ok(await call('POST', '/tracking/requests', { targets: [eq.key, bw.key], branch_id: 'br_1', note: 'تركيب في الموقع' }, 'client'));
  assert.equal(req.status, 'pending');
  assert.equal(ok(await call('GET', '/tracking/assets', undefined, 'client')).find((a) => a.key === eq.key).status_ar, 'بانتظار الربط');
  assert.equal((await call('POST', '/tracking/requests', { targets: [eq.key] }, 'client')).status, 409, 'لا طلب مكرر');
  // الأدمن يرى الطلب ويربط الأجهزة
  const adm = ok(await call('GET', '/admin/tracking', undefined, 'admin'));
  assert.ok(adm.requests.some((r) => r.no === req.no));
  ok(await call('POST', `/admin/tracking/devices/${dev('SIM-EQ-001').id}/link`, { target_type: 'asset', target_id: eq.id }, 'admin'));
  assert.equal(ok(await call('GET', '/tracking/requests', undefined, 'client'))[0].status, 'in_progress', 'ربط أصل من اثنين');
  ok(await call('POST', `/admin/tracking/devices/${dev('SIM-BW-001').id}/link`, { target_type: 'tank', target_id: bw.id }, 'admin'));
  assert.equal(ok(await call('GET', '/tracking/requests', undefined, 'client'))[0].status, 'active');
  assert.equal(ok(await call('GET', '/tracking/assets', undefined, 'client')).find((a) => a.key === eq.key).status_ar, 'بانتظار الربط', 'مربوط بانتظار أول إشارة');
  SIM.tick(Date.now());
  const fleet = ok(await call('GET', '/tracking/fleet', undefined, 'client'));
  const e = fleet.rows.find((r) => r.key === eq.key), b = fleet.rows.find((r) => r.key === bw.key), tk = fleet.rows.find((r) => r.type === 'vehicle');
  assert.equal(e.status, 'active'); assert.ok(e.last_fix.lat && e.last_contact_at); assert.equal(b.status, 'active');
  assert.ok(tk && tk.trip, 'صهريج الناقل في رحلة الشركة يظهر على خريطتها'); assert.equal(fleet.counts.active, fleet.rows.filter((r) => r.status === 'active').length);
  // الأصول غير المتتبعة تبقى تعمل كالمعتاد
  assert.equal(ok(await call('GET', '/tracking/assets', undefined, 'client')).find((a) => a.code === 'LD-950-02').status, 'off');
});

test('٢) رحلة الصهريج: المسار ووقت دخول موقع التسليم (عبر الاستقبال الموحد بتوقيع)', async () => {
  const trip = q.get("SELECT t.id, t.number FROM trips t JOIN tracking_links l ON l.target_type = 'vehicle' AND l.target_id = t.vehicle_id AND l.linked_to IS NULL WHERE t.company_id = 'co_cli1' AND t.status = 'assigned' LIMIT 1");
  const site = q.get("SELECT g.lat, g.lng, g.name FROM trip_stops ts JOIN geofences g ON g.ref_type = 'site' AND g.ref_id = ts.site_id WHERE ts.trip_id = ?", trip.id);
  const serial = 'SIM-TK-001'; const t0 = Date.now() + 1000;
  const pts = [[site.lat + 0.03, site.lng + 0.03], [site.lat + 0.01, site.lng + 0.01], [site.lat + 0.001, site.lng + 0.001], [site.lat + 0.0005, site.lng]].map(([lat, lng], i) =>
    ({ device_id: serial, lat, lng, measured_at: new Date(t0 + i * 30000).toISOString(), speed_kmh: i < 3 ? 40 : 0, msg_id: `tk-${t0}-${i}` }));
  assert.equal((await call('POST', '/tracking/ingest/simulator', JSON.stringify({ points: pts }), null, { headers: { 'X-FuelApp-Signature': 'sha256=bad' } })).status, 401, 'توقيع غير صالح');
  assert.equal((await call('POST', '/tracking/ingest/simulator', JSON.stringify({ points: pts }))).status, 401, 'بلا توقيع');
  const r = ok(await signed('simulator', { points: pts }));
  assert.equal(r.accepted, 4);
  assert.equal(ok(await signed('simulator', { points: pts })).duplicates, 4, 'التكرار يُتجاهل');
  const tr = ok(await call('GET', '/tracking/trips/' + trip.id, undefined, 'client'));
  assert.ok(tr.enabled && tr.points.length >= 4 && tr.live);
  const ev = tr.events.find((e) => e.note.startsWith('دخل الصهريج نطاق التسليم'));
  assert.ok(ev, 'حدث دخول موقع التسليم في سجل الرحلة'); assert.equal(ev.note, `دخل الصهريج نطاق التسليم: ${site.name}`);
  assert.equal(ev.captured_at, pts[2].measured_at, 'وقت الدخول = وقت القراءة');
  assert.ok(tr.events.some((e) => e.note.startsWith('دخل الصهريج نطاق التحميل')), 'حدث التحميل من المحاكاة');
  assert.ok(q.get("SELECT 1 FROM trip_events WHERE trip_id = ? AND type = 'geofence' AND note LIKE 'دخل الصهريج نطاق التسليم%'", trip.id));
  // قراءة متأخرة تُحفظ في مكانها ولا تستبدل آخر موقع
  const lastBefore = dev(serial).last_fix_at;
  const late = ok(await signed('simulator', { device_id: serial, lat: 24.6, lng: 46.7, measured_at: new Date(Date.now() - 20 * 60e3 - 7000).toISOString(), speed_kmh: 60 }));
  assert.equal(late.late, 1); assert.equal(dev(serial).last_fix_at, lastBefore);
  // صلاحيات: الشركة الثانية لا ترى رحلة غيرها، والناقل يرى رحلته
  assert.equal((await call('GET', '/tracking/trips/' + trip.id, undefined, 'client2')).status, 404);
  ok(await call('GET', '/tracking/trips/' + trip.id, undefined, 'carrier'));
});

test('٣) إيقاف إرسال المعدة ← «منقطع التحديث» مع آخر موقع معروف وتنبيه', async () => {
  const d = dev('SIM-EQ-001'); const eq = q.get("SELECT id FROM assets WHERE code = 'EX-336-01'").id;
  ok(await call('POST', `/admin/tracking/devices/${d.id}/sim`, { paused: true }, 'admin'));
  const last = dev('SIM-EQ-001');
  // مرور أكثر من مهلة الجهاز (3 دقائق) دون إشارة
  // نحاكي مرور الوقت: الربط قبل 30 دقيقة، وآخر اتصال وآخر نقطة قبل 6 دقائق
  const t6 = new Date(Date.now() - 6 * 60e3).toISOString();
  q.run('UPDATE tracking_links SET linked_from = ? WHERE device_id = ? AND linked_to IS NULL', new Date(Date.now() - 30 * 60e3).toISOString(), d.id);
  q.run("UPDATE tracking_points SET measured_at = ?, received_at = ? WHERE device_id = ?", t6, t6, d.id);
  q.run('UPDATE tracking_devices SET last_contact_at = ?, last_fix_at = ? WHERE id = ?', t6, t6, d.id);
  SIM.tick(Date.now()); // الجهاز موقوف: لا قراءة جديدة
  const card = ok(await call('GET', `/tracking/targets/asset/${eq}`, undefined, 'client'));
  assert.equal(card.status, 'stale'); assert.equal(card.status_ar, 'منقطع التحديث'); assert.equal(card.last_fix.measured_at, t6); assert.ok(card.last_fix.lat === last.last_lat); assert.ok(card.stale_for_min >= 5);
  T.checkStale();
  const al = ok(await call('GET', '/tracking/alerts?type=stale', undefined, 'client'));
  assert.ok(al.some((a) => a.label === 'EX-336-01' && /آخر موقع معروف/.test(a.message)));
  T.checkStale(); assert.equal(ok(await call('GET', '/tracking/alerts?type=stale', undefined, 'client')).filter((a) => a.label === 'EX-336-01').length, 1, 'لا تكرار للتنبيه');
  // المهلة قابلة للضبط حسب الجهاز
  ok(await call('PUT', `/admin/tracking/devices/${d.id}`, { stale_after_min: 120 }, 'admin'));
  assert.equal(ok(await call('GET', `/tracking/targets/asset/${eq}`, undefined, 'client')).status, 'active');
  ok(await call('PUT', `/admin/tracking/devices/${d.id}`, { stale_after_min: 3 }, 'admin'));
  ok(await call('POST', `/admin/tracking/devices/${d.id}/sim`, { paused: false }, 'admin'));
});

test('٤) تزويد المعدة عبر NFC: الموقع وقت العملية وتقرير التطابق Excel', async () => {
  const eq = q.get("SELECT * FROM assets WHERE code = 'EX-336-01'");
  q.run('UPDATE assets SET per_tx_limit_ml = NULL, daily_limit_ml = NULL, monthly_limit_ml = NULL WHERE id = ?', eq.id);
  SIM.setSim(dev('SIM-EQ-001').id, { last_ms: null }); SIM.tick(Date.now());
  const meter = (q.get("SELECT MAX(meter_value) v FROM fuelings WHERE asset_id = ? AND status = 'approved'", eq.id).v || 1000) + 10;
  const f = ok(await call('POST', '/fuelings', { client_op_id: 'trk-op-1', uid: '04A1B2C3D4E501', source_type: 'tank', source_id: 'tnk_1', quantity_liters: 50, meter_value: meter }, 'fuel'));
  const loc = ok(await call('GET', `/tracking/fuelings/${f.id}`, undefined, 'client'));
  assert.equal(loc.status, 'match'); assert.ok(loc.lat && loc.diff_min <= 1); assert.ok(loc.distance_m < 700);
  const rep = ok(await call('GET', `/reports/asset/${eq.id}`, undefined, 'client'));
  assert.equal(rep.rows.find((r) => r.id === f.id).loc.status, 'match');
  // نقطة بعيدة عن المشروع قرب وقت عملية أخرى ← تنبيه للمراجعة
  const far = Date.now() + 2000;
  ok(await signed('simulator', { device_id: 'SIM-EQ-001', lat: eq ? 24.9 : 0, lng: 46.4, measured_at: new Date(far).toISOString() }));
  q.run('UPDATE tracking_devices SET sim_json = ? WHERE serial = ?', JSON.stringify({ paused: true }), 'SIM-EQ-001');
  const f2 = ok(await call('POST', '/fuelings', { client_op_id: 'trk-op-2', uid: '04A1B2C3D4E501', source_type: 'tank', source_id: 'tnk_1', quantity_liters: 40, meter_value: meter + 10, captured_at: new Date(far + 1000).toISOString() }, 'fuel'));
  const l2 = ok(await call('GET', `/tracking/fuelings/${f2.id}`, undefined, 'client'));
  assert.equal(l2.status, 'review'); assert.match(l2.status_ar, /للمراجعة/);
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const x = await call('GET', `/tracking/reports/fuel_match?from=${today}&to=${today}&target=asset:${eq.id}&format=xlsx`, undefined, 'client', { raw: true });
  assert.equal(x.status, 200);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.buf); const ws = wb.worksheets[0]; const head = ws.getRow(3).values;
  const rows = []; ws.eachRow((r, i) => { if (i > 3) rows.push(r); });
  assert.ok(rows.some((r) => r.getCell(head.indexOf('العملية')).value === f.number && r.getCell(head.indexOf('نتيجة المطابقة')).value === 'داخل موقع المشروع'));
  assert.ok(rows.some((r) => r.getCell(head.indexOf('العملية')).value === f2.number && /للمراجعة/.test(r.getCell(head.indexOf('نتيجة المطابقة')).value)));
  for (const k of ['routes', 'stops', 'visits', 'alerts']) assert.equal((await call('GET', `/tracking/reports/${k}?format=xlsx`, undefined, 'client', { raw: true })).status, 200, k);
});

test('٥) عزل الشركات والنطاقات: كل شركة ترى أصولها المصرّح لها فقط', async () => {
  const f2 = ok(await call('GET', '/tracking/fleet', undefined, 'client2'));
  assert.deepEqual(f2.rows.map((r) => r.code), [q.get("SELECT code FROM assets WHERE company_id = 'co_cli2' LIMIT 1").code]);
  const f1 = ok(await call('GET', '/tracking/fleet', undefined, 'client'));
  assert.ok(!f1.rows.some((r) => r.code === 'GEN-1000'));
  const eq = q.get("SELECT id FROM assets WHERE code = 'EX-336-01'").id; const gen = q.get("SELECT id FROM assets WHERE company_id = 'co_cli2' LIMIT 1").id;
  assert.equal((await call('GET', `/tracking/history/asset/${eq}`, undefined, 'client2')).status, 404);
  assert.equal((await call('GET', `/tracking/history/asset/${gen}`, undefined, 'client')).status, 404);
  assert.equal((await call('GET', '/tracking/reports/routes', undefined, 'client2')).body.some?.((r) => r.label === 'EX-336-01'), false);
  // مدير مشروع ١ لا يرى أصول مشروع ٢
  const p = ok(await call('GET', '/tracking/assets', undefined, 'pm'));
  assert.ok(p.every((a) => !a.project_id || a.project_id === 'prj_1'));
  // الناقل يرى صهاريجه فقط
  const c = ok(await call('GET', '/tracking/fleet', undefined, 'carrier'));
  assert.ok(c.rows.length >= 1 && c.rows.every((r) => r.type === 'vehicle'));
  assert.equal((await call('GET', '/admin/tracking', undefined, 'client')).status, 403);
});

test('سجل المسار والتحليل، والاستبدال يحفظ نسبة القراءات القديمة', async () => {
  const gen = q.get("SELECT id FROM assets WHERE company_id = 'co_cli2' LIMIT 1").id;
  const h = ok(await call('GET', `/tracking/history/asset/${gen}`, undefined, 'client2'));
  assert.ok(h.points.length > 30 && h.enough); assert.ok(h.segments.length >= 1); assert.equal(h.distance_km != null, true);
  const before = q.get("SELECT COUNT(*) n FROM tracking_points WHERE target_type = 'asset' AND target_id = ?", gen).n;
  ok(await call('POST', `/admin/tracking/devices/${dev('SIM-EQ-201').id}/replace`, { new_device_id: dev('SIM-EQ-002').id, reason: 'عطل' }, 'admin'));
  SIM.setSim(dev('SIM-EQ-002').id, { last_ms: null }); SIM.tick(Date.now() + 1500);
  const after = q.get("SELECT COUNT(*) n FROM tracking_points WHERE target_type = 'asset' AND target_id = ?", gen).n;
  assert.equal(after, before + 1, 'القراءات القديمة باقية والجديدة تُنسب للأصل');
  assert.equal(q.get("SELECT COUNT(*) n FROM tracking_links WHERE target_type = 'asset' AND target_id = ?", gen).n, 2);
  // قراءة من الجهاز القديم بعد فكّه لا تُنسب لأي أصل
  const at = new Date(Date.now() + 2500).toISOString();
  ok(await signed('simulator', { device_id: 'SIM-EQ-201', lat: 24.55, lng: 46.9, measured_at: at }));
  assert.equal(q.get('SELECT target_id FROM tracking_points WHERE device_id = ? AND measured_at = ?', dev('SIM-EQ-201').id, at).target_id, null);
});

test('محوّلات المزوّدين: Traccar (عقدة ← كم/س) وFlespi، وجهاز غير مسجل', async () => {
  ok(await call('POST', '/admin/tracking/devices', { provider: 'traccar', serial: '865432101234567', model: 'Teltonika FMC130', stale_after_min: 10 }, 'admin'));
  const d = dev('865432101234567');
  ok(await call('POST', `/admin/tracking/devices/${d.id}/link`, { target_type: 'asset', target_id: q.get("SELECT id FROM assets WHERE code = 'LD-950-02'").id }, 'admin'));
  const sec = q.get("SELECT secret FROM tracking_providers WHERE key = 'traccar'").secret;
  const body = { position: { id: 991, deviceId: 7, latitude: 24.301, longitude: 47.181, fixTime: new Date().toISOString(), speed: 10, course: 90, accuracy: 6, attributes: { ignition: true, batteryLevel: 77, hours: 3600000 * 12.5 } }, device: { uniqueId: '865432101234567' } };
  const r = ok(await call('POST', '/tracking/ingest/traccar', body, null, { headers: { Authorization: 'Bearer ' + sec } }));
  assert.equal(r.accepted, 1);
  const p = q.get('SELECT * FROM tracking_points WHERE device_id = ?', d.id);
  assert.equal(p.speed_kmh, 18.5); assert.equal(p.ignition, 1); assert.equal(p.battery_pct, 77); assert.equal(p.engine_hours, 12.5);
  const u = ok(await call('POST', '/tracking/ingest/traccar', { position: { latitude: 1, longitude: 1, fixTime: new Date().toISOString() }, device: { uniqueId: 'NOPE' } }, null, { headers: { Authorization: 'Bearer ' + sec } }));
  assert.deepEqual(u.unknown_devices, ['NOPE']);
  // نقطة بلا موقع صالح: تحدّث آخر اتصال فقط
  const inv = ok(await call('POST', '/tracking/ingest/traccar', { position: { id: 992, latitude: 0, longitude: 0, fixTime: new Date(Date.now() + 1000).toISOString(), attributes: { batteryLevel: 70 } }, device: { uniqueId: '865432101234567' } }, null, { headers: { Authorization: 'Bearer ' + sec } }));
  assert.equal(inv.invalid_position, 1); assert.equal(dev('865432101234567').last_lat, 24.301);
});
