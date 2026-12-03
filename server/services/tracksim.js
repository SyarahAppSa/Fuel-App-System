// محاكاة أجهزة التتبع (بيانات محاكاة واضحة): ترسل قراءاتها عبر نفس طبقة الاستقبال الموحدة (مزوّد «simulator»)
// صهريج يتنقل بين نقطة التحميل وموقع التسليم لرحلته النشطة، ومعدات ثابتة ترسل نبضة دورية من موقع مشروعها.
import { q, uid, now } from '../db.js';
import { ingest, hav, ensureCompanyDefaults, ensureLoadingFences } from './tracking.js';
import crypto from 'node:crypto';

const ACTIVE = ['assigned', 'to_loading', 'at_loading', 'loaded', 'to_delivery', 'at_site', 'on_hold'];
// دورة الصهريج بالدقائق: تحميل ← طريق ← تسليم ← عودة
const CYCLE = [['load', 8], ['go', 26], ['unload', 12], ['back', 26]];
const CYCLE_MIN = CYCLE.reduce((a, [, m]) => a + m, 0);
const lerp = (a, b, t) => a + (b - a) * t;
const jitter = (seed, m) => ((Math.sin(seed * 12.9898) * 43758.5453) % 1) * m / 111000; // إزاحة صغيرة ثابتة شبه عشوائية

function routeFor(link) {
  const t = q.get(`SELECT t.id, o.loading_point_id FROM trips t JOIN orders o ON o.id = t.order_id WHERE t.vehicle_id = ? AND t.status IN (${ACTIVE.map(() => '?').join(',')}) ORDER BY t.planned_start LIMIT 1`, link.target_id, ...ACTIVE);
  if (!t) return null;
  const a = q.get('SELECT lat, lng FROM loading_points WHERE id = ?', t.loading_point_id);
  const b = q.get('SELECT COALESCE(s.gate_lat, s.lat) lat, COALESCE(s.gate_lng, s.lng) lng FROM trip_stops ts JOIN sites s ON s.id = ts.site_id WHERE ts.trip_id = ? ORDER BY ts.seq LIMIT 1', t.id);
  return a?.lat && b?.lat ? { a, b } : null;
}
/** موقع الصهريج في لحظة معينة من الدورة */
function vehicleAt(route, t0, atMs) {
  let m = ((atMs - t0) / 60000) % CYCLE_MIN; if (m < 0) m += CYCLE_MIN;
  const dist = hav(route.a.lat, route.a.lng, route.b.lat, route.b.lng) / 1000;
  for (const [phase, dur] of CYCLE) {
    if (m < dur) {
      const f = m / dur;
      if (phase === 'load') return { lat: route.a.lat + jitter(atMs / 9e4, 40), lng: route.a.lng + jitter(atMs / 7e4, 40), speed: 0, ignition: 1 };
      if (phase === 'unload') return { lat: route.b.lat + jitter(atMs / 9e4, 40), lng: route.b.lng + jitter(atMs / 7e4, 40), speed: 0, ignition: 1 };
      const [p, q2] = phase === 'go' ? [route.a, route.b] : [route.b, route.a];
      // انحناء بسيط للمسار حتى لا يكون خطًا مستقيمًا تمامًا
      const bend = Math.sin(f * Math.PI) * 0.03;
      return { lat: lerp(p.lat, q2.lat, f) + bend * (phase === 'go' ? 1 : -1), lng: lerp(p.lng, q2.lng, f) + bend * 0.5, speed: Math.round((dist / (dur / 60)) * (0.9 + 0.2 * Math.abs(Math.sin(atMs / 6e4)))), ignition: 1 };
    }
    m -= dur;
  }
  return { lat: route.a.lat, lng: route.a.lng, speed: 0, ignition: 0 };
}
function fixedAt(link, atMs) {
  const site = link.target_type === 'asset'
    ? q.get('SELECT COALESCE(s.gate_lat, s.lat) lat, COALESCE(s.gate_lng, s.lng) lng FROM assets a JOIN sites s ON s.id = a.site_id WHERE a.id = ?', link.target_id)
    : q.get('SELECT COALESCE(s.gate_lat, s.lat) lat, COALESCE(s.gate_lng, s.lng) lng FROM tanks t JOIN sites s ON s.id = t.site_id WHERE t.id = ?', link.target_id);
  if (!site?.lat) return null;
  const hour = new Date(atMs + 3 * 3600e3).getUTCHours(); const work = hour >= 6 && hour < 18;
  return { lat: site.lat + 0.0009 + jitter(atMs / 6e4, 6), lng: site.lng + 0.0011 + jitter(atMs / 5e4, 6), speed: 0, ignition: work ? 1 : 0 };
}

/** نبضة المحاكاة: لكل جهاز محاكاة مربوط وغير موقوف، قراءة جديدة إذا حان موعدها */
export function tick(atMs = Date.now()) {
  let sent = 0;
  for (const d of q.all("SELECT * FROM tracking_devices WHERE provider = 'simulator' AND status = 'active'")) {
    const sim = JSON.parse(d.sim_json || '{}'); if (sim.paused) continue;
    const link = q.get('SELECT * FROM tracking_links WHERE device_id = ? AND linked_to IS NULL', d.id); if (!link) continue;
    const every = (sim.interval_s || (link.target_type === 'vehicle' ? 30 : 60)) * 1000;
    if (sim.last_ms && atMs - sim.last_ms < every - 500) continue;
    const pos = link.target_type === 'vehicle' ? (() => { const r = routeFor(link); return r ? vehicleAt(r, sim.t0 || atMs, atMs) : null; })() : fixedAt(link, atMs);
    if (!pos) continue;
    const eh = (sim.engine_hours ?? 1200) + (pos.ignition ? every / 3600000 : 0);
    ingest('simulator', { device_id: d.serial, lat: +pos.lat.toFixed(6), lng: +pos.lng.toFixed(6), measured_at: new Date(atMs).toISOString(), speed_kmh: pos.speed, heading: null, accuracy_m: 8,
      ignition: pos.ignition, battery_pct: 92 - ((atMs / 6e5) % 10), engine_hours: +eh.toFixed(2), extra: { source: 'محاكاة' } }, {}, { internal: true });
    q.run('UPDATE tracking_devices SET sim_json = ? WHERE id = ?', JSON.stringify({ ...sim, t0: sim.t0 || atMs, last_ms: atMs, engine_hours: eh }), d.id);
    sent++;
  }
  return sent;
}
/** تعبئة سجل سابق لجهاز محاكاة (لتظهر مسارات فورًا في النسخة التجريبية) */
export function backfill(deviceId, fromMs, toMs = Date.now()) {
  const d = q.get('SELECT * FROM tracking_devices WHERE id = ?', deviceId); const sim = JSON.parse(d.sim_json || '{}');
  const link = q.get('SELECT * FROM tracking_links WHERE device_id = ? AND linked_to IS NULL', deviceId);
  const every = (sim.interval_s || (link?.target_type === 'vehicle' ? 30 : 60)) * 1000;
  q.run('UPDATE tracking_devices SET sim_json = ? WHERE id = ?', JSON.stringify({ ...sim, last_ms: null }), deviceId);
  for (let t = fromMs; t <= toMs; t += every) tick(t);
}
export function setSim(deviceId, patch) {
  const d = q.get("SELECT * FROM tracking_devices WHERE id = ? AND provider = 'simulator'", deviceId); if (!d) return null;
  const sim = { ...JSON.parse(d.sim_json || '{}'), ...patch }; q.run('UPDATE tracking_devices SET sim_json = ? WHERE id = ?', JSON.stringify(sim), deviceId); return sim;
}

/** بيانات تجريبية: مزوّدون، أجهزة محاكاة، صهريج في رحلة نشطة، ومعدة لشركة ثانية */
export function seedTracking() {
  if (q.get('SELECT 1 FROM tracking_providers LIMIT 1')) return;
  for (const [key, name, adapter, note] of [['simulator', 'محاكاة فيول آب (تجريبي)', 'simulator', 'بيانات محاكاة للنسخة التجريبية'], ['traccar', 'Traccar (خادم تتبع مفتوح المصدر)', 'traccar', 'يدعم أغلب أجهزة السوق عبر إعادة توجيه المواقع'], ['flespi', 'Flespi / Teltonika', 'flespi', 'أجهزة Teltonika وغيرها عبر flespi stream'], ['generic', 'صيغة فيول آب العامة', 'generic', 'لأي مزوّد يرسل بصيغتنا']])
    q.run('INSERT INTO tracking_providers(key,name,adapter,secret,note) VALUES (?,?,?,?,?)', key, name, adapter, crypto.randomBytes(24).toString('hex'), note);
  ensureLoadingFences();
  // موقع شركة الصفوة بلا إحداثيات في البيانات التجريبية
  q.run("UPDATE sites SET lat = 24.555, lng = 46.905 WHERE id = 'sit_21' AND lat IS NULL");
  for (const c of q.all("SELECT id, type FROM companies WHERE id IN ('co_cli1','co_cli2','co_car1')")) ensureCompanyDefaults(c.id, c.type);
  const dev = (serial, label, model, stale) => { const id = uid('tdv_'); q.run("INSERT INTO tracking_devices(id,provider,model,serial,label,stale_after_min,installed_at,sim_json) VALUES (?, 'simulator', ?, ?, ?, ?, ?, '{}')", id, model, serial, label, stale, now().slice(0, 10)); return id; };
  const link = (id, type, target, companyId, fromMs) => q.run('INSERT INTO tracking_links(id,device_id,target_type,target_id,company_id,linked_from) VALUES (?,?,?,?,?,?)', uid('tlk_'), id, type, target, companyId, new Date(fromMs).toISOString());
  const tk = dev('SIM-TK-001', 'جهاز صهريج (محاكاة)', 'محاكاة — صهريج نقل', 10);
  dev('SIM-EQ-001', 'جهاز معدة (محاكاة)', 'محاكاة — معدة ثابتة', 3);
  dev('SIM-EQ-002', 'جهاز احتياطي (محاكاة)', 'محاكاة — معدة ثابتة', 3);
  dev('SIM-BW-001', 'جهاز صهريج توزيع (محاكاة)', 'محاكاة — صهريج توزيع', 5);
  const eq2 = dev('SIM-EQ-201', 'جهاز مولد الصفوة (محاكاة)', 'محاكاة — معدة ثابتة', 3);
  const nowMs = Date.now();
  const veh = q.get(`SELECT t.vehicle_id, t.carrier_id FROM trips t WHERE t.vehicle_id IS NOT NULL AND t.status IN (${ACTIVE.map(() => '?').join(',')}) AND t.company_id = 'co_cli1' ORDER BY t.planned_start DESC LIMIT 1`, ...ACTIVE);
  if (veh) {
    link(tk, 'vehicle', veh.vehicle_id, veh.carrier_id, nowMs - 45 * 60e3);
    q.run('UPDATE tracking_devices SET company_id = ?, sim_json = ? WHERE id = ?', veh.carrier_id, JSON.stringify({ t0: nowMs - 30 * 60e3 }), tk);
    backfill(tk, nowMs - 40 * 60e3, nowMs);
  }
  const gen = q.get("SELECT id FROM assets WHERE company_id = 'co_cli2' LIMIT 1");
  if (gen) { link(eq2, 'asset', gen.id, 'co_cli2', nowMs - 3 * 3600e3); q.run("UPDATE tracking_devices SET company_id = 'co_cli2' WHERE id = ?", eq2); backfill(eq2, nowMs - 2 * 3600e3, nowMs); }
}
