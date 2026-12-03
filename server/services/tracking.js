// «التتبع»: خدمة اختيارية لأصول محددة (معدات، صهاريج العميل، صهاريج الناقل).
// طبقة استقبال موحدة لكل المزوّدين ← نقاط مرتبطة بالأصل حسب تاريخ الربط ← نطاقات وتنبيهات وأحداث رحلات.
import crypto from 'node:crypto';
import { q, uid, now, audit, notify, HttpError, L } from '../db.js';
import { ADAPTERS, validFix } from './tracking-adapters.js';
import { TRIP_STATUS_AR } from './trips.js';
import { PRODUCTS } from './documents.js';

export const STATUS_AR = { off: 'غير مفعّل', pending: 'بانتظار الربط', active: 'نشط', stale: 'منقطع التحديث' };
const TYPE_AR = { asset: 'معدة', tank: 'صهريج/خزان', vehicle: 'صهريج نقل' };
const ACTIVE_TRIP = ['assigned', 'to_loading', 'at_loading', 'loaded', 'to_delivery', 'at_site', 'on_hold'];
export const ALERT_AR = { geofence_enter: 'دخول موقع', geofence_exit: 'خروج من موقع', stale: 'انقطاع التحديث', after_hours: 'حركة خارج أوقات العمل', speeding: 'تجاوز حد السرعة' };

/** المسافة بالمتر بين نقطتين */
export function hav(a, b, c, d) {
  const R = 6371000, r = (x) => (x * Math.PI) / 180;
  const x = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const mins = (a, b) => (new Date(b) - new Date(a)) / 60000;
const riyadhHM = (iso) => new Date(new Date(iso).getTime() + 3 * 3600e3).toISOString().slice(11, 16);

/* ================================================================== */
/* الأصول القابلة للتتبع                                                */
/* ================================================================== */
export function targetInfo(type, id) {
  if (type === 'asset') {
    const a = q.get(`SELECT a.id, a.code, a.name, a.category, a.company_id, a.project_id, a.plate_or_serial, p.code project_code, p.branch_id, b.name branch_name, s.id site_id, s.name site_name, COALESCE(s.gate_lat, s.lat) site_lat, COALESCE(s.gate_lng, s.lng) site_lng
      FROM assets a LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN branches b ON b.id = p.branch_id LEFT JOIN sites s ON s.id = a.site_id WHERE a.id = ?`, id);
    return a && { ...a, type, kind_ar: a.category === 'vehicle' ? 'مركبة' : 'معدة', label: a.code };
  }
  if (type === 'tank') {
    const t = q.get(`SELECT t.id, t.code, t.name, t.mobile, t.plate plate_or_serial, t.company_id, s.project_id, p.code project_code, p.branch_id, b.name branch_name, s.id site_id, s.name site_name, COALESCE(s.gate_lat, s.lat) site_lat, COALESCE(s.gate_lng, s.lng) site_lng
      FROM tanks t JOIN sites s ON s.id = t.site_id LEFT JOIN projects p ON p.id = s.project_id LEFT JOIN branches b ON b.id = p.branch_id WHERE t.id = ?`, id);
    return t && { ...t, type, kind_ar: t.mobile ? 'صهريج' : 'خزان', label: t.code };
  }
  if (type === 'vehicle') {
    const v = q.get('SELECT v.id, v.plate code, v.plate, v.company_id, c.name_ar company_name FROM vehicles v JOIN companies c ON c.id = v.company_id WHERE v.id = ?', id);
    return v && { ...v, type, name: `صهريج ${v.plate}`, kind_ar: 'صهريج نقل', label: v.plate, plate_or_serial: v.plate, project_id: null, branch_id: null };
  }
  return null;
}
const activeLink = (type, id) => q.get('SELECT * FROM tracking_links WHERE target_type = ? AND target_id = ? AND linked_to IS NULL', type, id);
const linkAt = (deviceId, at) => q.get('SELECT * FROM tracking_links WHERE device_id = ? AND linked_from <= ? AND (linked_to IS NULL OR linked_to > ?) ORDER BY linked_from DESC LIMIT 1', deviceId, at, at);
const device = (id) => q.get('SELECT * FROM tracking_devices WHERE id = ?', id);
const pendingRequest = (type, id) => q.get("SELECT no, status FROM tracking_requests WHERE status IN ('pending','in_progress') AND targets_json LIKE ?", `%"${type}:${id}"%`);

/** حالة التتبع للأصل: غير مفعّل / بانتظار الربط / نشط / منقطع التحديث */
export function targetState(type, id) {
  const link = activeLink(type, id);
  if (!link) { const r = pendingRequest(type, id); return { status: r ? 'pending' : 'off', status_ar: STATUS_AR[r ? 'pending' : 'off'], request_no: r?.no || null }; }
  const d = device(link.device_id);
  const base = { link_id: link.id, linked_from: link.linked_from, device: { id: d.id, serial: d.serial, provider: d.provider, model: d.model, stale_after_min: d.stale_after_min } };
  // آخر نقطة صالحة لهذا الأصل (قد يكون الجهاز رُبط حديثًا أو نُقل من أصل آخر)
  const fix = d.last_fix_at && d.last_fix_at >= link.linked_from ? { measured_at: d.last_fix_at, lat: d.last_lat, lng: d.last_lng, speed_kmh: d.last_speed, heading: d.last_heading, accuracy_m: d.last_accuracy, ...JSON.parse(d.last_extra_json || '{}') }
    : q.get('SELECT measured_at, lat, lng, speed_kmh, heading, accuracy_m, ignition, battery_pct, engine_hours FROM tracking_points WHERE target_type = ? AND target_id = ? AND valid = 1 ORDER BY measured_at DESC LIMIT 1', type, id);
  const contact = d.last_contact_at && d.last_contact_at >= link.linked_from ? d.last_contact_at : null;
  if (!contact) return { ...base, status: 'pending', status_ar: STATUS_AR.pending, note: 'الجهاز مربوط وبانتظار أول إشارة', last_fix: fix || null, last_contact_at: null };
  const stale = mins(contact, now()) > d.stale_after_min;
  return { ...base, status: stale ? 'stale' : 'active', status_ar: STATUS_AR[stale ? 'stale' : 'active'], last_contact_at: contact, last_fix: fix || null,
    moving: !stale && fix && (fix.speed_kmh || 0) > 3, stale_for_min: stale ? Math.round(mins(contact, now())) : 0 };
}

/* ================================================================== */
/* الاستقبال الموحد                                                     */
/* ================================================================== */
function verify(provider, { rawBody, headers }) {
  const sig = String(headers['x-fuelapp-signature'] || '');
  if (sig) {
    const want = 'sha256=' + crypto.createHmac('sha256', provider.secret).update(rawBody || '').digest('hex');
    return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
  }
  const auth = String(headers.authorization || '');
  if (auth.startsWith('Bearer ')) { const t = auth.slice(7); return t.length === provider.secret.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(provider.secret)); }
  return false;
}

/**
 * يستقبل دفعة قراءات من مزوّد: تحقق من المصدر ← توحيد ← منع التكرار ← نسب القراءة للأصل حسب تاريخ الربط ←
 * تحديث آخر اتصال/آخر موقع (القراءة المتأخرة تُحفظ في مكانها دون أن تستبدل موقعًا أحدث) ← النطاقات والتنبيهات.
 */
export function ingest(providerKey, body, req = {}, { internal = false } = {}) {
  const provider = q.get('SELECT * FROM tracking_providers WHERE key = ? AND active = 1', providerKey);
  if (!provider) throw new HttpError(404, 'مزوّد غير معروف');
  if (!internal && !verify(provider, req)) { q.run('UPDATE tracking_providers SET rejected = rejected + 1 WHERE key = ?', providerKey); throw new HttpError(401, 'توقيع غير صالح'); }
  const adapter = ADAPTERS[provider.adapter]; if (!adapter) throw new HttpError(500, 'لا يوجد محوّل لهذا المزوّد');
  let pts; try { pts = adapter(body); } catch { throw new HttpError(400, 'صيغة البيانات غير مفهومة'); }
  const res = { accepted: 0, duplicates: 0, late: 0, invalid_position: 0, rejected_time: 0, unknown_devices: [] };
  const recv = now(); const future = new Date(Date.now() + 5 * 60e3).toISOString();
  for (const p of pts) {
    const dev = q.get("SELECT * FROM tracking_devices WHERE provider = ? AND serial = ? AND status = 'active'", providerKey, p.serial);
    if (!dev) { if (p.serial && !res.unknown_devices.includes(p.serial)) res.unknown_devices.push(p.serial); continue; }
    const at = p.measured_at || recv;
    if (at > future) { res.rejected_time++; continue; }
    if (p.msg_id && q.get('SELECT 1 FROM tracking_points WHERE device_id = ? AND msg_id = ?', dev.id, String(p.msg_id))) { res.duplicates++; continue; }
    const valid = validFix(p);
    const link = linkAt(dev.id, at);
    const r = q.run(`INSERT OR IGNORE INTO tracking_points(device_id,target_type,target_id,company_id,measured_at,received_at,lat,lng,valid,speed_kmh,heading,accuracy_m,ignition,battery_pct,engine_hours,extra_json,msg_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, dev.id, link?.target_type || null, link?.target_id || null, link?.company_id || null, at, recv, valid ? p.lat : null, valid ? p.lng : null, valid ? 1 : 0,
      p.speed_kmh, p.heading, p.accuracy_m, p.ignition, p.battery_pct, p.engine_hours, p.extra ? JSON.stringify(p.extra) : null, p.msg_id != null ? String(p.msg_id) : null);
    if (!r.changes) { res.duplicates++; continue; }
    res.accepted++;
    const extra = { ignition: p.ignition, battery_pct: p.battery_pct, engine_hours: p.engine_hours };
    q.run('UPDATE tracking_devices SET last_contact_at = ? WHERE id = ? AND (last_contact_at IS NULL OR last_contact_at < ?)', recv, dev.id, recv);
    if (!valid) { res.invalid_position++; q.run('UPDATE tracking_devices SET last_extra_json = ? WHERE id = ?', JSON.stringify(extra), dev.id); continue; }
    if (dev.last_fix_at && at <= dev.last_fix_at) { res.late++; continue; } // متأخرة: تُحفظ في مكانها فقط
    q.run('UPDATE tracking_devices SET last_fix_at = ?, last_lat = ?, last_lng = ?, last_speed = ?, last_heading = ?, last_accuracy = ?, last_extra_json = ? WHERE id = ?', at, p.lat, p.lng, p.speed_kmh, p.heading, p.accuracy_m, JSON.stringify(extra), dev.id);
    dev.last_fix_at = at;
    if (link) live(link, { ...p, measured_at: at });
  }
  q.run('UPDATE tracking_providers SET last_seen_at = ?, received = received + ? WHERE key = ?', recv, res.accepted, providerKey);
  return res;
}

/* ---------------- المعالجة الحية: النطاقات والتنبيهات وأحداث الرحلة ---------------- */
const activeTrip = (vehicleId) => q.get(`SELECT t.*, o.loading_point_id FROM trips t JOIN orders o ON o.id = t.order_id WHERE t.vehicle_id = ? AND t.status IN (${ACTIVE_TRIP.map(() => '?').join(',')}) ORDER BY t.planned_start LIMIT 1`, vehicleId, ...ACTIVE_TRIP);
function fencesFor(link) {
  const fences = q.all('SELECT * FROM geofences WHERE active = 1 AND company_id = ?', link.company_id).map((g) => ({ ...g, trip: null }));
  if (link.target_type === 'vehicle') {
    const t = activeTrip(link.target_id);
    if (t) {
      const lp = q.get("SELECT * FROM geofences WHERE active = 1 AND ref_type = 'loading_point' AND ref_id = ?", t.loading_point_id);
      if (lp) fences.push({ ...lp, trip: t, role: 'loading' });
      for (const st of q.all('SELECT site_id FROM trip_stops WHERE trip_id = ?', t.id)) {
        const g = q.get("SELECT * FROM geofences WHERE active = 1 AND ref_type = 'site' AND ref_id = ? ORDER BY company_id = ? DESC LIMIT 1", st.site_id, t.company_id);
        if (g) fences.push({ ...g, trip: t, role: 'delivery' });
      }
    }
  }
  return fences;
}
function rulesFor(link, type) {
  const t = targetInfo(link.target_type, link.target_id);
  return q.all('SELECT * FROM tracking_alert_rules WHERE company_id = ? AND type = ? AND active = 1', link.company_id, type)
    .filter((r) => r.scope_type === 'company' || (r.scope_type === 'branch' && r.scope_id === t?.branch_id) || (r.scope_type === 'asset' && r.scope_id === `${link.target_type}:${link.target_id}`))
    .map((r) => ({ ...r, params: JSON.parse(r.params_json || '{}') }));
}
function fire(rule, link, type, message, extra = {}) {
  if (rule.cooldown_min > 0) {
    const last = q.get('SELECT at FROM tracking_alerts WHERE rule_id = ? AND target_type = ? AND target_id = ? AND type = ? ORDER BY at DESC LIMIT 1', rule.id, link.target_type, link.target_id, type);
    if (last && mins(last.at, extra.at || now()) < rule.cooldown_min) return;
  }
  const r = q.get('INSERT INTO tracking_alerts(company_id,rule_id,type,target_type,target_id,device_id,at,message,lat,lng,geofence_id) VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id',
    link.company_id, rule.id, type, link.target_type, link.target_id, link.device_id, extra.at || now(), message, extra.lat ?? null, extra.lng ?? null, extra.geofence_id || null);
  for (const role of String(rule.notify_roles || '').split(',').filter(Boolean)) notify(link.company_id, role, `تنبيه تتبع: ${ALERT_AR[type]}`, message, '/tracking?tab=alerts', `trk:${r.id}:${role}`);
}
function live(link, p) {
  const t = targetInfo(link.target_type, link.target_id); if (!t) return;
  for (const g of fencesFor(link)) {
    const inside = hav(p.lat, p.lng, g.lat, g.lng) <= g.radius_m;
    const open = q.get('SELECT * FROM geofence_visits WHERE geofence_id = ? AND target_type = ? AND target_id = ? AND exited_at IS NULL', g.id, link.target_type, link.target_id);
    if (inside && !open) {
      const vid = uid('gv_');
      q.run('INSERT INTO geofence_visits(id,geofence_id,target_type,target_id,company_id,device_id,entered_at,trip_id) VALUES (?,?,?,?,?,?,?,?)', vid, g.id, link.target_type, link.target_id, link.company_id, link.device_id, p.measured_at, g.trip?.id || null);
      if (g.trip) q.run("INSERT OR IGNORE INTO trip_events(trip_id,type,note,lat,lng,captured_at,actor_role,client_op_id) VALUES (?,'geofence',?,?,?,?,'tracking',?)",
        g.trip.id, `${g.role === 'loading' ? 'دخل الصهريج نطاق التحميل' : 'دخل الصهريج نطاق التسليم'}: ${g.name}`, p.lat, p.lng, p.measured_at, `geo:${vid}:in`);
      if (g.company_id === link.company_id) for (const r of rulesFor(link, 'geofence_enter')) if (!r.params.geofence_id || r.params.geofence_id === g.id) fire(r, link, 'geofence_enter', `${t.label} دخل ${g.name}`, { at: p.measured_at, lat: p.lat, lng: p.lng, geofence_id: g.id });
    } else if (!inside && open) {
      q.run('UPDATE geofence_visits SET exited_at = ? WHERE id = ?', p.measured_at, open.id);
      if (g.trip) q.run("INSERT OR IGNORE INTO trip_events(trip_id,type,note,lat,lng,captured_at,actor_role,client_op_id) VALUES (?,'geofence',?,?,?,?,'tracking',?)",
        g.trip.id, `${g.role === 'loading' ? 'خرج الصهريج من نطاق التحميل' : 'خرج الصهريج من نطاق التسليم'}: ${g.name} (بقي ${Math.round(mins(open.entered_at, p.measured_at))} دقيقة)`, p.lat, p.lng, p.measured_at, `geo:${open.id}:out`);
      if (g.company_id === link.company_id) for (const r of rulesFor(link, 'geofence_exit')) if (!r.params.geofence_id || r.params.geofence_id === g.id) fire(r, link, 'geofence_exit', `${t.label} خرج من ${g.name} بعد ${Math.round(mins(open.entered_at, p.measured_at))} دقيقة`, { at: p.measured_at, lat: p.lat, lng: p.lng, geofence_id: g.id });
    }
  }
  for (const r of rulesFor(link, 'speeding')) if (p.speed_kmh != null && p.speed_kmh > Number(r.params.limit_kmh || 100)) fire(r, link, 'speeding', `${t.label} بسرعة ${Math.round(p.speed_kmh)} كم/س (الحد ${r.params.limit_kmh || 100})`, { at: p.measured_at, lat: p.lat, lng: p.lng });
  for (const r of rulesFor(link, 'after_hours')) {
    const hm = riyadhHM(p.measured_at), from = r.params.from || '05:00', to = r.params.to || '20:00';
    const outside = from < to ? hm < from || hm >= to : hm >= to && hm < from;
    if (outside && ((p.speed_kmh || 0) > 5 || p.ignition === 1)) fire(r, link, 'after_hours', `${t.label} يتحرك خارج أوقات العمل (${hm})`, { at: p.measured_at, lat: p.lat, lng: p.lng });
  }
}

/** فحص الانقطاع (كل دقيقة): يعتمد مهلة كل جهاز */
export function checkStale() {
  for (const link of q.all('SELECT * FROM tracking_links WHERE linked_to IS NULL')) {
    const d = device(link.device_id); if (!d?.last_contact_at || d.last_contact_at < link.linked_from) continue;
    if (mins(d.last_contact_at, now()) <= d.stale_after_min) continue;
    const t = targetInfo(link.target_type, link.target_id); if (!t) continue;
    for (const r of rulesFor(link, 'stale')) {
      if (q.get("SELECT 1 FROM tracking_alerts WHERE rule_id = ? AND target_type = ? AND target_id = ? AND type = 'stale' AND at >= ?", r.id, link.target_type, link.target_id, d.last_contact_at)) continue;
      fire(r, link, 'stale', `انقطع تحديث ${t.label} منذ ${Math.round(mins(d.last_contact_at, now()))} دقيقة — آخر موقع معروف ${d.last_fix_at ? new Date(d.last_fix_at).toLocaleString('ar-SA-u-nu-latn', { timeZone: 'Asia/Riyadh', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' }) : 'غير متوفر'}`, { lat: d.last_lat, lng: d.last_lng });
    }
  }
}

/* ================================================================== */
/* الصلاحيات والقوائم                                                   */
/* ================================================================== */
function own(ctx) { if (!['client', 'carrier'].includes(ctx.companyType) || ctx.role === 'driver') throw new HttpError(403, 'التتبع لحسابات الشركات'); }
const visible = (ctx, t) => t && t.company_id === ctx.companyId && (!ctx.scoped || !t.project_id || ctx.inScope(t.project_id));
const companyTargets = (ctx) => ctx.companyType === 'carrier'
  ? q.all('SELECT id FROM vehicles WHERE company_id = ? ORDER BY plate', ctx.companyId).map((x) => ['vehicle', x.id])
  : [...q.all('SELECT id FROM assets WHERE company_id = ? ORDER BY code', ctx.companyId).map((x) => ['asset', x.id]), ...q.all('SELECT id FROM tanks WHERE company_id = ? ORDER BY code', ctx.companyId).map((x) => ['tank', x.id])];
function row(t, st) {
  return { key: `${t.type}:${t.id}`, type: t.type, id: t.id, code: t.code, label: t.label, name: t.name, kind_ar: t.kind_ar, plate: t.plate_or_serial, branch_id: t.branch_id, branch_name: t.branch_name, project_id: t.project_id, project_code: t.project_code,
    site_name: t.site_name, site_lat: t.site_lat, site_lng: t.site_lng, ...st };
}
/** كل أصول الشركة مع حالة التتبع (لشاشة التفعيل) */
export function assetsWithState(ctx) {
  own(ctx);
  return companyTargets(ctx).map(([type, id]) => targetInfo(type, id)).filter((t) => visible(ctx, t)).map((t) => row(t, targetState(t.type, t.id)));
}
/** خريطة الأسطول: الأصول المفعّلة + صهاريج الناقلين في رحلات الشركة النشطة */
export function fleet(ctx, f = {}) {
  own(ctx);
  let rows = assetsWithState(ctx).filter((r) => r.status !== 'off' && r.link_id);
  if (ctx.companyType === 'client' && ctx.can('order.view')) {
    for (const t of q.all(`SELECT t.id, t.number, t.vehicle_id, t.status, o.project_id FROM trips t JOIN orders o ON o.id = t.order_id WHERE t.company_id = ? AND t.vehicle_id IS NOT NULL AND t.status IN (${ACTIVE_TRIP.map(() => '?').join(',')})`, ctx.companyId, ...ACTIVE_TRIP)) {
      if (ctx.scoped && !ctx.inScope(t.project_id)) continue;
      const st = targetState('vehicle', t.vehicle_id); if (!st.link_id) continue;
      const v = targetInfo('vehicle', t.vehicle_id);
      rows.push(row({ ...v, project_id: t.project_id }, { ...st, trip: { id: t.id, number: t.number, status_ar: TRIP_STATUS_AR[t.status] }, carrier_name: v.company_name, device: undefined }));
    }
  }
  const term = String(f.q || '').trim().toLowerCase();
  rows = rows.filter((r) => (!f.branch_id || r.branch_id === f.branch_id) && (!f.project_id || r.project_id === f.project_id) && (!f.status || r.status === f.status) && (!f.type || r.type === f.type)
    && (!term || `${r.code} ${r.name} ${r.plate || ''}`.toLowerCase().includes(term)));
  return { rows, counts: { total: rows.length, active: rows.filter((r) => r.status === 'active').length, stale: rows.filter((r) => r.status === 'stale').length, moving: rows.filter((r) => r.moving).length } };
}
/** بطاقة أصل للعميل: الحالة وآخر نقطة وآخر اتصال وآخر 24 ساعة للخريطة المصغّرة */
export function assetCard(ctx, type, id) {
  own(ctx); const t = targetInfo(type, id);
  if (!visible(ctx, t)) throw new HttpError(404, 'الأصل غير موجود');
  const st = targetState(type, id);
  return { ...row(t, st), recent: st.link_id ? q.all('SELECT measured_at, lat, lng, speed_kmh FROM tracking_points WHERE target_type = ? AND target_id = ? AND valid = 1 AND measured_at >= ? ORDER BY measured_at', type, id, new Date(Date.now() - 24 * 3600e3).toISOString()) : [] };
}

/* ---------------- سجل المسار وتحليله ---------------- */
export function analyze(points, staleMin = 15) {
  const segs = []; let dist = 0;
  const push = (kind, a, b, extra = {}) => { const last = segs[segs.length - 1]; if (last && last.kind === kind && kind !== 'gap') { last.to = b.measured_at; last.minutes = Math.round(mins(last.from, last.to)); Object.keys(extra).forEach((k) => { last[k] = (last[k] || 0) + extra[k]; }); } else segs.push({ kind, from: a.measured_at, to: b.measured_at, minutes: Math.round(mins(a.measured_at, b.measured_at)), lat: a.lat, lng: a.lng, ...extra }); };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]; const dt = mins(a.measured_at, b.measured_at); const d = hav(a.lat, a.lng, b.lat, b.lng);
    if (dt > Math.max(staleMin, 3)) { push('gap', a, b); continue; }
    const kmh = dt > 0 ? (d / 1000) / (dt / 60) : 0;
    if (kmh > 250) continue; // قفزة غير منطقية
    const moving = (b.speed_kmh ?? kmh) > 3 && d > 15;
    if (moving) { dist += d; push('move', a, b, { distance_m: Math.round(d) }); } else push('stop', a, b);
  }
  // التوقف الأقل من 3 دقائق يُدمج في الحركة (إشارات مرور)
  const clean = segs.map((s) => (s.kind === 'stop' && s.minutes < 3 ? { ...s, kind: 'move', distance_m: s.distance_m || 0 } : s)).reduce((acc, s) => {
    const last = acc[acc.length - 1]; if (last && last.kind === s.kind && s.kind !== 'gap') { last.to = s.to; last.minutes = Math.round(mins(last.from, last.to)); last.distance_m = (last.distance_m || 0) + (s.distance_m || 0); } else acc.push({ ...s }); return acc; }, []);
  const sum = (k) => clean.filter((s) => s.kind === k).reduce((x, s) => x + s.minutes, 0);
  return { segments: clean, distance_km: points.length >= 2 ? Math.round(dist / 100) / 10 : null, moving_min: sum('move'), stopped_min: sum('stop'), gap_min: sum('gap'), enough: points.length >= 2 };
}
function nearestFence(companyId, lat, lng) {
  let best = null;
  for (const g of q.all('SELECT * FROM geofences WHERE active = 1 AND (company_id = ? OR company_id IS NULL)', companyId)) { const d = hav(lat, lng, g.lat, g.lng); if (d <= g.radius_m && (!best || d < best.d)) best = { name: g.name, d }; }
  return best?.name || null;
}
export function history(ctx, type, id, { from, to } = {}) {
  own(ctx); const t = targetInfo(type, id);
  if (!visible(ctx, t)) throw new HttpError(404, 'الأصل غير موجود');
  const f = from ? new Date(from).toISOString() : new Date(Date.now() - 6 * 3600e3).toISOString(); const tt = to ? new Date(to).toISOString() : new Date(Date.now() + 5 * 60e3).toISOString();
  const pts = q.all('SELECT measured_at, received_at, lat, lng, speed_kmh, heading, ignition, battery_pct, engine_hours FROM tracking_points WHERE target_type = ? AND target_id = ? AND valid = 1 AND measured_at BETWEEN ? AND ? ORDER BY measured_at', type, id, f, tt);
  const link = activeLink(type, id) || q.get('SELECT * FROM tracking_links WHERE target_type = ? AND target_id = ? ORDER BY linked_from DESC LIMIT 1', type, id);
  const staleMin = link ? device(link.device_id).stale_after_min : 15;
  const a = analyze(pts, staleMin);
  a.segments = a.segments.map((s) => (s.kind === 'stop' ? { ...s, place: nearestFence(t.company_id, s.lat, s.lng) } : s));
  const visits = q.all('SELECT v.*, g.name FROM geofence_visits v JOIN geofences g ON g.id = v.geofence_id WHERE v.target_type = ? AND v.target_id = ? AND v.entered_at BETWEEN ? AND ? ORDER BY v.entered_at', type, id, f, tt);
  return { target: row(t, targetState(type, id)), from: f, to: tt, points: pts, ...a, visits };
}

/* ---------------- الصهريج في الرحلة ---------------- */
export function tripTrack(ctx, tripId) {
  const t = q.get('SELECT t.*, o.project_id, o.loading_point_id FROM trips t JOIN orders o ON o.id = t.order_id WHERE t.id = ?', tripId);
  if (!t) throw new HttpError(404, 'الرحلة غير موجودة');
  const isClient = ctx.companyType === 'client' && t.company_id === ctx.companyId && ctx.can('order.view') && (!ctx.scoped || ctx.inScope(t.project_id));
  const isCarrier = ctx.companyType === 'carrier' && t.carrier_id === ctx.companyId;
  if (!isClient && !isCarrier && !(ctx.companyType === 'platform' && ctx.can('platform.view'))) throw new HttpError(404, 'الرحلة غير موجودة');
  const geo = q.all("SELECT note, captured_at, lat, lng FROM trip_events WHERE trip_id = ? AND type = 'geofence' ORDER BY captured_at", t.id);
  if (!t.vehicle_id) return { enabled: false, reason: 'لم يُسند صهريج بعد', events: geo };
  const st = targetState('vehicle', t.vehicle_id);
  if (!st.link_id && !q.get("SELECT 1 FROM tracking_points WHERE target_type='vehicle' AND target_id = ? LIMIT 1", t.vehicle_id)) return { enabled: false, reason: 'التتبع غير مفعّل لهذا الصهريج', events: geo };
  // العميل يرى الصهريج خلال الرحلة فقط (من الإسناد حتى التسليم)
  const from = t.assigned_at || t.accepted_at || t.planned_start; const to = t.delivered_at || t.closed_at || new Date(Date.now() + 5 * 60e3).toISOString();
  const pts = q.all("SELECT measured_at, lat, lng, speed_kmh, heading FROM tracking_points WHERE target_type = 'vehicle' AND target_id = ? AND valid = 1 AND measured_at BETWEEN ? AND ? ORDER BY measured_at", t.vehicle_id, from, to);
  const lp = q.get("SELECT name, lat, lng, radius_m FROM geofences WHERE ref_type = 'loading_point' AND ref_id = ?", t.loading_point_id);
  const sites = q.all("SELECT g.name, g.lat, g.lng, g.radius_m FROM trip_stops s JOIN geofences g ON g.ref_type = 'site' AND g.ref_id = s.site_id WHERE s.trip_id = ?", t.id);
  const active = ACTIVE_TRIP.includes(t.status);
  return { enabled: true, status: st.status, status_ar: active ? st.status_ar : 'انتهت الرحلة', live: active, last: pts[pts.length - 1] || null, last_contact_at: active ? st.last_contact_at : null,
    points: pts, events: geo, fences: [...(lp ? [{ ...lp, role: 'loading' }] : []), ...sites.map((s) => ({ ...s, role: 'delivery' }))], ...analyze(pts) };
}

/* ---------------- موقع المعدة وقت التزويد ---------------- */
export function fuelingLocation(f, windowMin = 20) {
  if (!q.get("SELECT 1 FROM tracking_links WHERE target_type = 'asset' AND target_id = ? AND linked_from <= ?", f.asset_id, f.captured_at || f.created_at)) return { status: 'untracked', status_ar: 'غير متتبعة' };
  const at = f.captured_at || f.created_at; const lo = new Date(new Date(at).getTime() - windowMin * 60e3).toISOString(), hi = new Date(new Date(at).getTime() + windowMin * 60e3).toISOString();
  const pts = q.all("SELECT measured_at, lat, lng FROM tracking_points WHERE target_type = 'asset' AND target_id = ? AND valid = 1 AND measured_at BETWEEN ? AND ?", f.asset_id, lo, hi);
  if (!pts.length) return { status: 'none', status_ar: 'لا توجد نقطة تتبع قريبة من وقت العملية' };
  const p = pts.sort((a, b) => Math.abs(new Date(a.measured_at) - new Date(at)) - Math.abs(new Date(b.measured_at) - new Date(at)))[0];
  const site = q.get('SELECT s.name, COALESCE(s.gate_lat, s.lat) lat, COALESCE(s.gate_lng, s.lng) lng, (SELECT radius_m FROM geofences WHERE ref_type = \'site\' AND ref_id = s.id LIMIT 1) radius FROM sites s WHERE s.id = ?', f.site_id);
  const diff = Math.round(Math.abs(mins(p.measured_at, at)));
  if (!site?.lat) return { status: 'match', status_ar: 'موقع متاح', lat: p.lat, lng: p.lng, point_at: p.measured_at, diff_min: diff };
  const dist = Math.round(hav(p.lat, p.lng, site.lat, site.lng)); const ok = dist <= (site.radius || 500) + 300;
  return { status: ok ? 'match' : 'review', status_ar: ok ? 'داخل موقع المشروع' : `بعيد عن موقع المشروع ${dist >= 1000 ? (dist / 1000).toFixed(1) + ' كم' : dist + ' م'} — للمراجعة`,
    lat: p.lat, lng: p.lng, point_at: p.measured_at, diff_min: diff, distance_m: dist, site_name: site.name };
}

/* ================================================================== */
/* طلبات التفعيل                                                        */
/* ================================================================== */
export function requestActivation(ctx, { targets, branch_id, note }) {
  own(ctx);
  if (!['client_admin', 'carrier_admin'].includes(ctx.role) && !ctx.can('asset.manage') && !ctx.can('carrier.fleet')) throw new HttpError(403, 'طلب التفعيل لمدير الحساب أو مدير الأصول');
  const list = [...new Set((targets || []).map(String))];
  if (!list.length) throw new HttpError(400, 'اختر الأصول المطلوب تتبعها');
  for (const k of list) { const [type, id] = k.split(':'); const t = targetInfo(type, id); if (!visible(ctx, t)) throw new HttpError(400, 'أصل غير تابع لشركتك أو خارج نطاقك'); if (activeLink(type, id)) throw new HttpError(409, `${t.label} مفعّل مسبقًا`); if (pendingRequest(type, id)) throw new HttpError(409, `${t.label} له طلب قيد المعالجة`); }
  const id = uid('trq_'); const no = 'TRK-' + (1000 + q.get("INSERT INTO counters(name,value) VALUES('tracking_request',1) ON CONFLICT(name) DO UPDATE SET value=value+1 RETURNING value").value);
  q.run('INSERT INTO tracking_requests(id,no,company_id,branch_id,requested_by,targets_json,note,created_at) VALUES (?,?,?,?,?,?,?,?)', id, no, ctx.companyId, branch_id || ctx.scopeBranchId || null, ctx.userId, JSON.stringify(list), note || null, now());
  audit(ctx, 'tracking.request', 'tracking_request', id, { targets: list });
  notify('co_fuelapp', 'platform_admin', `طلب تفعيل تتبع ${no}`, `${ctx.companyName}: ${list.length} أصل`, '/admin/tracking', `trq:${id}`);
  return requestRow(q.get('SELECT * FROM tracking_requests WHERE id = ?', id));
}
const REQ_AR = { pending: 'بانتظار المراجعة', in_progress: 'قيد التركيب والربط', active: 'مفعّل', rejected: 'مرفوض', cancelled: 'ملغى' };
function requestRow(r) {
  const targets = JSON.parse(r.targets_json).map((k) => { const [type, id] = k.split(':'); const t = targetInfo(type, id); return t && { key: k, type, id, label: t.label, name: t.name, kind_ar: t.kind_ar, linked: !!activeLink(type, id) }; }).filter(Boolean);
  return { ...r, targets, status_ar: REQ_AR[r.status], linked_count: targets.filter((x) => x.linked).length,
    company_name: q.get('SELECT name_ar FROM companies WHERE id = ?', r.company_id)?.name_ar, branch_name: r.branch_id ? q.get('SELECT name FROM branches WHERE id = ?', r.branch_id)?.name : null,
    requested_by_name: q.get('SELECT name FROM users WHERE id = ?', r.requested_by)?.name };
}
export const myRequests = (ctx) => { own(ctx); return q.all('SELECT * FROM tracking_requests WHERE company_id = ? ORDER BY created_at DESC LIMIT 50', ctx.companyId).map(requestRow); };
export const allRequests = () => q.all("SELECT * FROM tracking_requests ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, created_at DESC LIMIT 200").map(requestRow);
export function decideRequest(ctx, id, { status, note }) {
  const r = q.get('SELECT * FROM tracking_requests WHERE id = ?', id); if (!r) throw new HttpError(404, 'الطلب غير موجود');
  if (!REQ_AR[status]) throw new HttpError(400, 'حالة غير صحيحة');
  q.run('UPDATE tracking_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?', status, ctx.userId, now(), note || null, id);
  audit(ctx, 'tracking.request.' + status, 'tracking_request', id, { note });
  notify(r.company_id, 'client_admin', `طلب التتبع ${r.no}: ${REQ_AR[status]}`, note || '', '/tracking?tab=activation', `trq-d:${id}:${status}`);
  notify(r.company_id, 'carrier_admin', `طلب التتبع ${r.no}: ${REQ_AR[status]}`, note || '', '/tracking?tab=activation', `trq-dc:${id}:${status}`);
  return requestRow(q.get('SELECT * FROM tracking_requests WHERE id = ?', id));
}
function settleRequests(type, id) {
  for (const r of q.all("SELECT * FROM tracking_requests WHERE status IN ('pending','in_progress') AND targets_json LIKE ?", `%"${type}:${id}"%`)) {
    const all = JSON.parse(r.targets_json).every((k) => { const [tt, ii] = k.split(':'); return !!activeLink(tt, ii); });
    q.run('UPDATE tracking_requests SET status = ? WHERE id = ?', all ? 'active' : 'in_progress', r.id);
    if (all) { notify(r.company_id, 'client_admin', `فُعّل التتبع ${r.no}`, 'الأصول تظهر الآن على خريطة الأسطول', '/tracking', `trq-a:${r.id}`); notify(r.company_id, 'carrier_admin', `فُعّل التتبع ${r.no}`, 'الأصول تظهر الآن على خريطة الأسطول', '/tracking', `trq-ac:${r.id}`); }
  }
}

/* ================================================================== */
/* الأجهزة (الأدمن)                                                     */
/* ================================================================== */
export function devices() {
  return q.all('SELECT d.*, c.name_ar company_name FROM tracking_devices d LEFT JOIN companies c ON c.id = d.company_id ORDER BY d.created_at DESC').map((d) => {
    const link = q.get('SELECT * FROM tracking_links WHERE device_id = ? AND linked_to IS NULL', d.id);
    const t = link && targetInfo(link.target_type, link.target_id);
    return { ...d, sim: d.sim_json ? JSON.parse(d.sim_json) : null, sim_json: undefined, extra: JSON.parse(d.last_extra_json || '{}'),
      link: link && { id: link.id, target_type: link.target_type, target_id: link.target_id, label: t?.label, name: t?.name, kind_ar: t?.kind_ar, company_name: q.get('SELECT name_ar FROM companies WHERE id = ?', link.company_id)?.name_ar, linked_from: link.linked_from },
      status: !link ? 'unlinked' : !d.last_contact_at || d.last_contact_at < link.linked_from ? 'waiting' : mins(d.last_contact_at, now()) > d.stale_after_min ? 'stale' : 'online',
      history: q.all('SELECT * FROM tracking_links WHERE device_id = ? ORDER BY linked_from DESC', d.id).map((l) => ({ ...l, label: targetInfo(l.target_type, l.target_id)?.label })) };
  });
}
export function createDevice(ctx, b) {
  if (!q.get('SELECT 1 FROM tracking_providers WHERE key = ?', b.provider)) throw new HttpError(400, 'اختر المزوّد');
  const serial = String(b.serial || '').trim(); if (!serial) throw new HttpError(400, 'الرقم التسلسلي أو معرّف الجهاز مطلوب');
  if (q.get('SELECT 1 FROM tracking_devices WHERE provider = ? AND serial = ?', b.provider, serial)) throw new HttpError(409, 'الجهاز مسجّل مسبقًا');
  const id = uid('tdv_');
  q.run('INSERT INTO tracking_devices(id,provider,model,serial,label,installed_at,stale_after_min) VALUES (?,?,?,?,?,?,?)', id, b.provider, b.model || null, serial, b.label || null, b.installed_at || null, Math.max(1, Number(b.stale_after_min) || 15));
  audit(ctx, 'tracking.device.create', 'tracking_device', id, { provider: b.provider, serial });
  return devices().find((d) => d.id === id);
}
export function updateDevice(ctx, id, b) {
  const d = device(id); if (!d) throw new HttpError(404, 'الجهاز غير موجود');
  q.run('UPDATE tracking_devices SET model = COALESCE(?, model), label = COALESCE(?, label), stale_after_min = COALESCE(?, stale_after_min), installed_at = COALESCE(?, installed_at) WHERE id = ?',
    b.model ?? null, b.label ?? null, b.stale_after_min ? Math.max(1, Number(b.stale_after_min)) : null, b.installed_at ?? null, id);
  audit(ctx, 'tracking.device.update', 'tracking_device', id, b);
  return devices().find((x) => x.id === id);
}
/** ربط الجهاز بأصل (يغلق أي ربط سابق للجهاز أو للأصل ويحفظ التاريخ) */
export function linkDevice(ctx, id, { target_type, target_id, installed_at }) {
  const d = device(id); if (!d || d.status !== 'active') throw new HttpError(404, 'الجهاز غير موجود');
  const t = targetInfo(target_type, target_id); if (!t) throw new HttpError(400, 'الأصل غير موجود');
  const at = now();
  q.run('UPDATE tracking_links SET linked_to = ?, unlinked_by = ?, unlink_reason = ? WHERE (device_id = ? OR (target_type = ? AND target_id = ?)) AND linked_to IS NULL', at, ctx.userId, 'ربط جديد', id, target_type, target_id);
  const lid = uid('tlk_');
  q.run('INSERT INTO tracking_links(id,device_id,target_type,target_id,company_id,linked_from,linked_by) VALUES (?,?,?,?,?,?,?)', lid, id, target_type, target_id, t.company_id, at, ctx.userId);
  q.run('UPDATE tracking_devices SET company_id = ?, installed_at = COALESCE(?, installed_at, ?) WHERE id = ?', t.company_id, installed_at || null, at.slice(0, 10), id);
  ensureCompanyDefaults(t.company_id, q.get('SELECT type FROM companies WHERE id = ?', t.company_id)?.type);
  audit(ctx, 'tracking.link', 'tracking_device', id, { target: `${target_type}:${target_id}`, label: t.label });
  settleRequests(target_type, target_id);
  return devices().find((x) => x.id === id);
}
export function unlinkDevice(ctx, id, { reason }) {
  if (!String(reason || '').trim()) throw new HttpError(400, 'سبب إيقاف الربط مطلوب');
  const l = q.get('SELECT * FROM tracking_links WHERE device_id = ? AND linked_to IS NULL', id); if (!l) throw new HttpError(400, 'الجهاز غير مربوط');
  q.run('UPDATE tracking_links SET linked_to = ?, unlinked_by = ?, unlink_reason = ? WHERE id = ?', now(), ctx.userId, reason, l.id);
  q.run("UPDATE geofence_visits SET exited_at = ? WHERE target_type = ? AND target_id = ? AND exited_at IS NULL", now(), l.target_type, l.target_id);
  audit(ctx, 'tracking.unlink', 'tracking_device', id, { target: `${l.target_type}:${l.target_id}`, reason });
  return devices().find((x) => x.id === id);
}
/** استبدال جهاز: الجديد يتولى نفس الأصل والقديم يبقى تاريخه */
export function replaceDevice(ctx, id, { new_device_id, reason }) {
  const l = q.get('SELECT * FROM tracking_links WHERE device_id = ? AND linked_to IS NULL', id); if (!l) throw new HttpError(400, 'الجهاز غير مربوط');
  unlinkDevice(ctx, id, { reason: reason || 'استبدال الجهاز' });
  return linkDevice(ctx, new_device_id, { target_type: l.target_type, target_id: l.target_id });
}
export const providers = () => q.all('SELECT * FROM tracking_providers ORDER BY key').map((p) => ({ ...p, secret_hint: p.secret.slice(0, 4) + '…' + p.secret.slice(-4), secret: undefined, endpoint: `/api/tracking/ingest/${p.key}` }));
export function rotateSecret(ctx, key) {
  const s = crypto.randomBytes(24).toString('hex'); const r = q.run('UPDATE tracking_providers SET secret = ? WHERE key = ?', s, key);
  if (!r.changes) throw new HttpError(404, 'المزوّد غير موجود');
  audit(ctx, 'tracking.provider.rotate', 'tracking_provider', key, {});
  return { key, secret: s };
}

/* ================================================================== */
/* النطاقات والتنبيهات                                                  */
/* ================================================================== */
export function geofences(ctx) {
  own(ctx);
  return q.all('SELECT g.*, b.name branch_name FROM geofences g LEFT JOIN branches b ON b.id = g.branch_id WHERE g.company_id = ? ORDER BY g.name', ctx.companyId)
    .map((g) => ({ ...g, inside_now: q.all('SELECT target_type, target_id, entered_at FROM geofence_visits WHERE geofence_id = ? AND exited_at IS NULL', g.id).map((v) => ({ ...v, label: targetInfo(v.target_type, v.target_id)?.label })) }));
}
export function saveGeofence(ctx, b, id) {
  own(ctx);
  const lat = Number(b.lat), lng = Number(b.lng), radius = Math.round(Number(b.radius_m));
  if (!String(b.name || '').trim()) throw new HttpError(400, 'اسم الموقع مطلوب');
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180) || (!lat && !lng)) throw new HttpError(400, 'حدد مركز الموقع على الخريطة');
  if (!(radius >= 50 && radius <= 20000)) throw new HttpError(400, 'نصف القطر بين 50 و20,000 متر');
  const kind = ['project', 'depot', 'delivery', 'custom'].includes(b.kind) ? b.kind : 'custom';
  if (id) {
    if (!q.get('SELECT 1 FROM geofences WHERE id = ? AND company_id = ?', id, ctx.companyId)) throw new HttpError(404, 'الموقع غير موجود');
    q.run('UPDATE geofences SET name = ?, kind = ?, lat = ?, lng = ?, radius_m = ?, branch_id = ?, active = ? WHERE id = ?', b.name.trim(), kind, lat, lng, radius, b.branch_id || null, b.active === false ? 0 : 1, id);
  } else { id = uid('gf_'); q.run('INSERT INTO geofences(id,company_id,branch_id,name,kind,ref_type,ref_id,lat,lng,radius_m,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, ctx.companyId, b.branch_id || null, b.name.trim(), kind, b.site_id ? 'site' : null, b.site_id || null, lat, lng, radius, ctx.userId); }
  audit(ctx, 'tracking.geofence.save', 'geofence', id, { name: b.name, radius });
  return geofences(ctx).find((g) => g.id === id);
}
export function visits(ctx, f = {}) {
  own(ctx);
  const rows = q.all(`SELECT v.*, g.name geofence_name, g.kind FROM geofence_visits v JOIN geofences g ON g.id = v.geofence_id WHERE (v.company_id = ? OR g.company_id = ?)${f.from ? ' AND v.entered_at >= ?' : ''}${f.to ? ' AND v.entered_at <= ?' : ''} ORDER BY v.entered_at DESC LIMIT 2000`,
    ctx.companyId, ctx.companyId, ...(f.from ? [new Date(f.from + 'T00:00:00+03:00').toISOString()] : []), ...(f.to ? [new Date(f.to + 'T23:59:59+03:00').toISOString()] : []));
  return rows.map((v) => { const t = targetInfo(v.target_type, v.target_id); return { ...v, label: t?.label, name: t?.name, project_id: t?.project_id, project_code: t?.project_code, minutes: Math.round(mins(v.entered_at, v.exited_at || now())), open: !v.exited_at,
    trip_number: v.trip_id ? q.get('SELECT number FROM trips WHERE id = ?', v.trip_id)?.number : null }; })
    .filter((v) => (v.company_id === ctx.companyId ? visible(ctx, targetInfo(v.target_type, v.target_id)) : true) && (!f.target || f.target === `${v.target_type}:${v.target_id}`) && (!f.project_id || v.project_id === f.project_id));
}
export function alerts(ctx, f = {}) {
  own(ctx);
  return q.all(`SELECT a.*, u.name ack_by_name FROM tracking_alerts a LEFT JOIN users u ON u.id = a.ack_by WHERE a.company_id = ?${f.from ? ' AND a.at >= ?' : ''}${f.to ? ' AND a.at <= ?' : ''} ORDER BY a.at DESC LIMIT 2000`,
    ctx.companyId, ...(f.from ? [new Date(f.from + 'T00:00:00+03:00').toISOString()] : []), ...(f.to ? [new Date(f.to + 'T23:59:59+03:00').toISOString()] : []))
    .map((a) => { const t = targetInfo(a.target_type, a.target_id); return { ...a, type_ar: ALERT_AR[a.type], label: t?.label, project_id: t?.project_id, project_code: t?.project_code }; })
    .filter((a) => visible(ctx, targetInfo(a.target_type, a.target_id)) && (!f.type || a.type === f.type) && (!f.target || f.target === `${a.target_type}:${a.target_id}`) && (!f.project_id || a.project_id === f.project_id));
}
export function ackAlert(ctx, id) { own(ctx); q.run('UPDATE tracking_alerts SET ack_by = ?, ack_at = ? WHERE id = ? AND company_id = ? AND ack_at IS NULL', ctx.userId, now(), id, ctx.companyId); return { ok: true }; }
export function rules(ctx) {
  own(ctx);
  return q.all('SELECT * FROM tracking_alert_rules WHERE company_id = ? ORDER BY type', ctx.companyId).map((r) => ({ ...r, params: JSON.parse(r.params_json || '{}'), type_ar: ALERT_AR[r.type],
    scope_ar: r.scope_type === 'company' ? 'كل الشركة' : r.scope_type === 'branch' ? `فرع ${q.get('SELECT name FROM branches WHERE id = ?', r.scope_id)?.name || ''}` : targetInfo(...r.scope_id.split(':'))?.label || r.scope_id }));
}
export function saveRule(ctx, b, id) {
  own(ctx);
  if (!ALERT_AR[b.type]) throw new HttpError(400, 'نوع التنبيه غير معروف');
  const scope_type = ['company', 'branch', 'asset'].includes(b.scope_type) ? b.scope_type : 'company';
  if (scope_type === 'branch' && !q.get('SELECT 1 FROM branches WHERE id = ? AND company_id = ?', b.scope_id, ctx.companyId)) throw new HttpError(400, 'اختر الفرع');
  if (scope_type === 'asset') { const [tt, ii] = String(b.scope_id || '').split(':'); if (!visible(ctx, targetInfo(tt, ii))) throw new HttpError(400, 'اختر الأصل'); }
  const params = b.params || {};
  if (b.type === 'speeding' && !(Number(params.limit_kmh) >= 20 && Number(params.limit_kmh) <= 200)) throw new HttpError(400, 'حد السرعة بين 20 و200 كم/س');
  if (b.type === 'after_hours' && !(/^\d{2}:\d{2}$/.test(params.from || '') && /^\d{2}:\d{2}$/.test(params.to || ''))) throw new HttpError(400, 'حدد بداية ونهاية أوقات العمل');
  const roles = (Array.isArray(b.notify_roles) ? b.notify_roles : String(b.notify_roles || '').split(',')).filter((r) => ['client_admin', 'carrier_admin', 'project_manager', 'fuel_supervisor', 'dispatcher', 'finance'].includes(r)).join(',');
  const vals = [scope_type, scope_type === 'company' ? null : b.scope_id, b.type, JSON.stringify(params), Math.max(0, Number(b.cooldown_min) || 0), roles, b.active === false ? 0 : 1];
  if (id) { if (!q.get('SELECT 1 FROM tracking_alert_rules WHERE id = ? AND company_id = ?', id, ctx.companyId)) throw new HttpError(404, 'القاعدة غير موجودة'); q.run('UPDATE tracking_alert_rules SET scope_type=?, scope_id=?, type=?, params_json=?, cooldown_min=?, notify_roles=?, active=? WHERE id = ?', ...vals, id); }
  else { id = uid('tar_'); q.run('INSERT INTO tracking_alert_rules(id,scope_type,scope_id,type,params_json,cooldown_min,notify_roles,active,company_id,created_by) VALUES (?,?,?,?,?,?,?,?,?,?)', id, ...vals, ctx.companyId, ctx.userId); }
  audit(ctx, 'tracking.rule.save', 'tracking_alert_rule', id, { type: b.type, scope_type });
  return rules(ctx).find((r) => r.id === id);
}
/** قواعد افتراضية ونطاقات المواقع عند أول تفعيل لشركة */
export function ensureCompanyDefaults(companyId, type) {
  if (!companyId) return;
  if (type === 'client') for (const s of q.all('SELECT s.id, s.name, COALESCE(s.gate_lat, s.lat) lat, COALESCE(s.gate_lng, s.lng) lng, p.branch_id FROM sites s LEFT JOIN projects p ON p.id = s.project_id WHERE s.company_id = ? AND s.lat IS NOT NULL', companyId))
    if (!q.get("SELECT 1 FROM geofences WHERE ref_type = 'site' AND ref_id = ?", s.id)) q.run("INSERT INTO geofences(id,company_id,branch_id,name,kind,ref_type,ref_id,lat,lng,radius_m) VALUES (?,?,?,?,'project','site',?,?,?,400)", uid('gf_'), companyId, s.branch_id, s.name, s.id, s.lat, s.lng);
  if (q.get('SELECT 1 FROM tracking_alert_rules WHERE company_id = ?', companyId)) return;
  const role = type === 'carrier' ? 'carrier_admin' : 'client_admin';
  for (const [t, params, cd] of [['stale', {}, 60], ['geofence_enter', {}, 0], ['geofence_exit', {}, 0], ['speeding', { limit_kmh: 100 }, 30], ['after_hours', { from: '05:00', to: '20:00' }, 120]])
    q.run('INSERT INTO tracking_alert_rules(id,company_id,scope_type,type,params_json,cooldown_min,notify_roles) VALUES (?,?,?,?,?,?,?)', uid('tar_'), companyId, 'company', t, JSON.stringify(params), cd, role);
}
/** نطاقات نقاط التحميل (عامة لكل الشركات) */
export function ensureLoadingFences() {
  for (const lp of q.all('SELECT * FROM loading_points WHERE lat IS NOT NULL'))
    if (!q.get("SELECT 1 FROM geofences WHERE ref_type = 'loading_point' AND ref_id = ?", lp.id)) q.run("INSERT INTO geofences(id,company_id,name,kind,ref_type,ref_id,lat,lng,radius_m) VALUES (?,NULL,?,'loading','loading_point',?,?,?,700)", uid('gf_'), lp.name, lp.id, lp.lat, lp.lng);
}

/* ================================================================== */
/* التقارير                                                            */
/* ================================================================== */
const range = (f) => ({ from: f.from ? new Date(f.from + 'T00:00:00+03:00').toISOString() : new Date(Date.now() - 7 * 864e5).toISOString(), to: f.to ? new Date(f.to + 'T23:59:59.999+03:00').toISOString() : now() });
function reportTargets(ctx, f) {
  return assetsWithState(ctx).filter((r) => (r.link_id || q.get('SELECT 1 FROM tracking_points WHERE target_type = ? AND target_id = ? LIMIT 1', r.type, r.id)) && (!f.target || f.target === r.key) && (!f.project_id || r.project_id === f.project_id) && (!f.branch_id || r.branch_id === f.branch_id));
}
export function report(ctx, kind, f = {}) {
  own(ctx); const { from, to } = range(f);
  if (kind === 'routes' || kind === 'stops') {
    const out = [];
    for (const r of reportTargets(ctx, f)) {
      const h = history(ctx, r.type, r.id, { from, to });
      if (kind === 'routes') out.push({ label: r.label, name: r.name, kind_ar: r.kind_ar, project_code: r.project_code, points: h.points.length, first_at: h.points[0]?.measured_at || null, last_at: h.points[h.points.length - 1]?.measured_at || null,
        distance_km: h.distance_km, moving_min: h.moving_min, stopped_min: h.stopped_min, gap_min: h.gap_min, gaps: h.segments.filter((s) => s.kind === 'gap').length, status_ar: r.status_ar });
      else for (const s of h.segments.filter((x) => x.kind === 'stop' && x.minutes >= 5)) out.push({ label: r.label, name: r.name, project_code: r.project_code, from: s.from, to: s.to, minutes: s.minutes, place: s.place || 'خارج المواقع المحددة', lat: s.lat, lng: s.lng });
    }
    return out;
  }
  if (kind === 'visits') return visits(ctx, { ...f, from: f.from, to: f.to });
  if (kind === 'alerts') return alerts(ctx, f);
  if (kind === 'fuel_match') {
    if (ctx.companyType !== 'client') return [];
    const tracked = new Set(reportTargets(ctx, f).filter((r) => r.type === 'asset').map((r) => r.id));
    return q.all("SELECT f.id, f.number, f.asset_id, f.site_id, f.captured_at, f.created_at, f.quantity_ml, f.verification, f.qr_code_id, a.code, a.name, p.code project_code FROM fuelings f JOIN assets a ON a.id = f.asset_id LEFT JOIN projects p ON p.id = f.project_id WHERE f.company_id = ? AND f.status = 'approved' AND f.created_at BETWEEN ? AND ? ORDER BY f.created_at DESC", ctx.companyId, from, to)
      .filter((x) => tracked.has(x.asset_id)).map((x) => ({ ...x, verification_ar: x.verification === 'nfc' ? 'NFC' : x.verification === 'qr' ? (x.qr_code_id ? 'QR' : 'QR بديل') : 'يدوي', ...fuelingLocation(x) }));
  }
  throw new HttpError(404, 'تقرير غير معروف');
}
export { TYPE_AR, PRODUCTS, L };
