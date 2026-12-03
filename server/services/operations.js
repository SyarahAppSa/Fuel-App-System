// إعادة الهيكلة: تشغيل الموقع والمعدات، العمليات اليومية، والمالية
// كل الكميات بالملّيلتر وكل المبالغ بالهللة؛ الأوقات ISO بتوقيت UTC وتُعرض بتوقيت الرياض
import { q, tx, uid, now, audit, notify, HttpError, L, ML } from '../db.js';
import { tankBalance } from './inventory.js';
import { daysLeft } from './booking.js';
import { TRIP_STATUS_AR, ACTIVE_TRIP } from './trips.js';
import { PRODUCTS } from './documents.js';
import { fuelingRows } from './reports.js';
import { projectScope } from '../auth.js';
import { poAlerts, optionsFor } from './purchase.js';
import { clientRatings, carrierRatings } from './booking.js';

const riyadhDate = (d = new Date()) => new Date(d.getTime() + 3 * 3600e3).toISOString().slice(0, 10);
const addDaysStr = (s, n) => new Date(new Date(s + 'T12:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10);
const scopeSql = (ctx, col) => { const s = projectScope(ctx, col); return [s.sql, s.params]; };
const LEAD_DAYS = 2; // مهلة الطلب حتى التسليم

/* ================================================================== */
/* ١) توقع نفاد الخزانات والطلب المقترح                                 */
/* ================================================================== */
export function tankForecast(ctx) {
  const [sc, sp] = scopeSql(ctx, 's.project_id');
  const tanks = q.all(`SELECT t.*, s.name site_name, s.city, s.project_id, p.code project_code FROM tanks t JOIN sites s ON s.id = t.site_id LEFT JOIN projects p ON p.id = s.project_id
    WHERE t.company_id = ? AND t.mobile = 0${sc} ORDER BY s.name, t.code`, ctx.companyId, ...sp);
  const today = riyadhDate();
  return tanks.map((t) => {
    const book = tankBalance(t.id).book_ml;
    const d = daysLeft(t.id, book);
    // الكميات القادمة: رحلات نشطة لهذا الخزان لم تُسلّم بعد (حتى لا يُطلب مرتين)
    const incoming = q.all(`SELECT tr.id, tr.number, tr.status, tr.window_start, st.requested_ml FROM trip_stops st JOIN trips tr ON tr.id = st.trip_id
      WHERE st.tank_id = ? AND st.delivered_ml IS NULL AND tr.status IN ('awaiting_acceptance',${ACTIVE_TRIP.map(() => '?').join(',')}) ORDER BY tr.window_start`, t.id, ...ACTIVE_TRIP)
      .map((x) => ({ ...x, status_ar: TRIP_STATUS_AR[x.status] }));
    const incomingMl = incoming.reduce((a, x) => a + x.requested_ml, 0);
    const target = Math.round(t.capacity_ml * 0.9); // التعبئة حتى 90٪ من السعة
    const suggestMl = Math.max(0, Math.floor((target - book - incomingMl) / 1_000_000) * 1_000_000); // بالألف لتر
    const effDays = d.daily_ml > 0 ? (book + incomingMl - t.reorder_ml) / d.daily_ml : null; // أيام حتى حد إعادة الطلب
    const orderBy = effDays == null ? null : addDaysStr(today, Math.max(0, Math.floor(effDays) - LEAD_DAYS));
    const level = book <= t.reorder_ml && !incomingMl ? 'critical' : effDays != null && effDays <= LEAD_DAYS + 1 ? 'order_now' : effDays != null && effDays <= 7 ? 'soon' : 'ok';
    return { id: t.id, code: t.code, name: t.name, product: t.product, product_ar: PRODUCTS[t.product], site_id: t.site_id, site_name: t.site_name, city: t.city, project_code: t.project_code,
      capacity_ml: t.capacity_ml, reorder_ml: t.reorder_ml, book_ml: book, daily_ml: d.daily_ml, days_left: d.days_left, incoming, incoming_ml: incomingMl,
      suggest_ml: level === 'ok' ? 0 : suggestMl, order_by: orderBy, level,
      level_ar: { critical: 'تحت حد إعادة الطلب', order_now: 'اطلب اليوم', soon: 'خلال أسبوع', ok: 'مستقر' }[level] };
  }).sort((a, b) => ['critical', 'order_now', 'soon', 'ok'].indexOf(a.level) - ['critical', 'order_now', 'soon', 'ok'].indexOf(b.level));
}

/* ================================================================== */
/* ٢) الطلبات المتكررة للموقع                                           */
/* ================================================================== */
export function listRecurring(ctx) {
  const [sc, sp] = scopeSql(ctx, 's.project_id');
  const today = riyadhDate();
  return q.all(`SELECT r.*, s.name site_name, s.city, tk.code tank_code, lp.name loading_point_name, ca.name_ar carrier_name, o.number last_order_number
      FROM recurring_orders r JOIN sites s ON s.id = r.site_id LEFT JOIN tanks tk ON tk.id = r.tank_id JOIN loading_points lp ON lp.id = r.loading_point_id
      LEFT JOIN companies ca ON ca.id = r.carrier_id LEFT JOIN orders o ON o.id = r.last_order_id WHERE r.company_id = ?${sc} ORDER BY r.active DESC, r.next_date`, ctx.companyId, ...sp)
    .map((r) => ({ ...r, product_ar: PRODUCTS[r.product], due: !!r.active && r.next_date <= addDaysStr(today, LEAD_DAYS), overdue: !!r.active && r.next_date < today }));
}

export function saveRecurring(ctx, b, id) {
  const site = q.get('SELECT * FROM sites WHERE id = ? AND company_id = ?', b.site_id, ctx.companyId);
  if (!site) throw new HttpError(400, 'اختر موقع التسليم');
  if (ctx.scoped && !ctx.inScope(site.project_id)) throw new HttpError(403, 'الموقع خارج مشروعك');
  const mode = b.mode === 'direct' ? 'direct' : 'tank';
  const tank = mode === 'tank' ? q.get('SELECT * FROM tanks WHERE id = ? AND site_id = ?', b.tank_id, site.id) : null;
  if (mode === 'tank' && !tank) throw new HttpError(400, 'اختر خزان الموقع');
  if (!q.get('SELECT 1 FROM loading_points WHERE id = ?', b.loading_point_id)) throw new HttpError(400, 'اختر نقطة التحميل');
  const qty = ML(b.quantity_liters); const every = Number(b.every_days);
  if (!(qty > 0)) throw new HttpError(400, 'حدد الكمية');
  if (!(every >= 1 && every <= 60)) throw new HttpError(400, 'التكرار من يوم إلى 60 يومًا');
  if (tank && qty > tank.capacity_ml) throw new HttpError(400, 'الكمية أكبر من سعة الخزان');
  if (!b.next_date || b.next_date < riyadhDate()) throw new HttpError(400, 'حدد أول موعد من اليوم فصاعدًا');
  const carrier = b.carrier_id ? q.get("SELECT id FROM companies WHERE id = ? AND type = 'carrier' AND status = 'approved'", b.carrier_id)?.id : null;
  const product = tank?.product || b.product || 'diesel';
  const vals = [site.id, tank?.id || null, mode, b.loading_point_id, product, carrier, qty, every, b.window_start || '07:00', b.window_end || '15:00', b.next_date];
  if (id) {
    if (!q.get('SELECT 1 FROM recurring_orders WHERE id = ? AND company_id = ?', id, ctx.companyId)) throw new HttpError(404, 'غير موجود');
    q.run('UPDATE recurring_orders SET site_id=?, tank_id=?, mode=?, loading_point_id=?, product=?, carrier_id=?, quantity_ml=?, every_days=?, window_start=?, window_end=?, next_date=? WHERE id = ?', ...vals, id);
  } else {
    id = uid('rec_');
    q.run('INSERT INTO recurring_orders(id,company_id,site_id,tank_id,mode,loading_point_id,product,carrier_id,quantity_ml,every_days,window_start,window_end,next_date,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)', id, ctx.companyId, ...vals, ctx.userId);
  }
  audit(ctx, 'recurring.save', 'recurring_order', id, b);
  return { id };
}

export function toggleRecurring(ctx, id, active) {
  const r = q.get('SELECT * FROM recurring_orders WHERE id = ? AND company_id = ?', id, ctx.companyId);
  if (!r) throw new HttpError(404, 'غير موجود');
  q.run('UPDATE recurring_orders SET active = ? WHERE id = ?', active ? 1 : 0, id);
  audit(ctx, active ? 'recurring.resume' : 'recurring.pause', 'recurring_order', id);
  return { ok: true };
}

export function skipRecurring(ctx, id) {
  const r = q.get('SELECT * FROM recurring_orders WHERE id = ? AND company_id = ?', id, ctx.companyId);
  if (!r) throw new HttpError(404, 'غير موجود');
  q.run('UPDATE recurring_orders SET next_date = ? WHERE id = ?', addDaysStr(r.next_date, r.every_days), id);
  audit(ctx, 'recurring.skip', 'recurring_order', id, { skipped: r.next_date });
  return { ok: true };
}

/** بيانات تعبئة نموذج الطلب من طلب متكرر */
export function recurringPrefill(ctx, id) {
  const r = q.get('SELECT * FROM recurring_orders WHERE id = ? AND company_id = ?', id, ctx.companyId);
  if (!r) throw new HttpError(404, 'غير موجود');
  return { recurring_id: r.id, loading_point_id: r.loading_point_id, product: r.product, date: r.next_date < riyadhDate() ? riyadhDate() : r.next_date, window_start: r.window_start, window_end: r.window_end,
    carrier_id: r.carrier_id, stops: [{ site_id: r.site_id, mode: r.mode, tank_id: r.tank_id || '', quantity_liters: L(r.quantity_ml) }] };
}

/** بعد إنشاء طلب من التكرار: يُربط ويتقدم الموعد التالي */
export function onRecurringOrdered(ctx, recurringId, orderId) {
  const r = recurringId && q.get('SELECT * FROM recurring_orders WHERE id = ? AND company_id = ?', recurringId, ctx.companyId);
  if (!r) return;
  let next = r.next_date; const today = riyadhDate();
  do next = addDaysStr(next, r.every_days); while (next <= today);
  q.run('UPDATE recurring_orders SET next_date = ?, last_order_id = ? WHERE id = ?', next, orderId, r.id);
  q.run('UPDATE orders SET recurring_id = ? WHERE id = ?', r.id, orderId);
}

/** تنبيهات الطلبات المتكررة المستحقة (تعمل دوريًا) */
export function notifyDueRecurring() {
  const due = q.all('SELECT r.*, s.name site_name FROM recurring_orders r JOIN sites s ON s.id = r.site_id WHERE r.active = 1 AND r.next_date <= ?', addDaysStr(riyadhDate(), LEAD_DAYS));
  for (const r of due) notify(r.company_id, 'procurement', `طلب متكرر مستحق: ${s(r.site_name)}`, `${L(r.quantity_ml).toLocaleString('en')} لتر بتاريخ ${r.next_date}`, '/orders/new?recurring=' + r.id, `rec:${r.id}:${r.next_date}`);
  return due.length;
}
const s = (x) => x || '';

/* ================================================================== */
/* ٣) المعدات: الاستهلاك، الشذوذ، الحدود والميزانية، والصيانة            */
/* ================================================================== */
const RATE_UNIT = { hours: 'لتر/ساعة', km: 'لتر/100 كم' };

/** معدل الاستهلاك من قراءات العداد المتتالية: لترات العملية اللاحقة ÷ فرق العداد */
function consumption(assetId, meterType, sinceIso) {
  if (meterType === 'none') return null;
  const rows = q.all("SELECT quantity_ml, meter_value, created_at FROM fuelings WHERE asset_id = ? AND status = 'approved' AND meter_value IS NOT NULL AND created_at >= ? ORDER BY created_at", assetId, sinceIso);
  let liters = 0, units = 0;
  for (let i = 1; i < rows.length; i++) { const du = rows[i].meter_value - rows[i - 1].meter_value; if (du > 0) { liters += L(rows[i].quantity_ml); units += du; } }
  if (!units) return null;
  const rate = meterType === 'km' ? (liters / units) * 100 : liters / units;
  return { rate: Math.round(rate * 10) / 10, sample: rows.length - 1, units: Math.round(units), last_meter: rows[rows.length - 1].meter_value };
}

const lastMeter = (assetId) => q.get("SELECT MAX(meter_value) v FROM fuelings WHERE asset_id = ? AND status = 'approved' AND meter_value IS NOT NULL", assetId).v;

export function equipmentBoard(ctx, f = {}) {
  const [sc, sp] = scopeSql(ctx, 'a.project_id');
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
  const where = ['a.company_id = ?']; const p = [ctx.companyId];
  if (f.project_id) { where.push('a.project_id = ?'); p.push(f.project_id); }
  const assets = q.all(`SELECT a.*, p.code project_code, s.name site_name FROM assets a LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN sites s ON s.id = a.site_id
    WHERE ${where.join(' AND ')}${sc} ORDER BY a.code`, ...p, ...sp);
  const rows = assets.map((a) => {
    const used30 = q.get("SELECT COALESCE(SUM(quantity_ml),0) ml, COUNT(*) n, MAX(created_at) last FROM fuelings WHERE asset_id = ? AND status = 'approved' AND created_at >= ?", a.id, since);
    const month = q.get("SELECT COALESCE(SUM(quantity_ml),0) ml FROM fuelings WHERE asset_id = ? AND status = 'approved' AND created_at >= ?", a.id, monthStart).ml;
    const c = consumption(a.id, a.meter_type, new Date(Date.now() - 90 * 864e5).toISOString());
    const plans = q.all('SELECT * FROM maintenance_plans WHERE asset_id = ?', a.id);
    const meter = lastMeter(a.id);
    const due = plans.map((m) => ({ ...m, next_value: m.last_done_value + m.every_value, remaining: meter == null ? null : Math.round(m.last_done_value + m.every_value - meter) }))
      .filter((m) => m.remaining != null && m.remaining <= m.every_value * 0.1);
    return { id: a.id, code: a.code, name: a.name, category: a.category, status: a.status, project_code: a.project_code, site_name: a.site_name, meter_type: a.meter_type, meter,
      used_30d_ml: used30.ml, fuelings_30d: used30.n, last_fueling_at: used30.last, month_ml: month, monthly_limit_ml: a.monthly_limit_ml, daily_limit_ml: a.daily_limit_ml, per_tx_limit_ml: a.per_tx_limit_ml,
      budget_pct: a.monthly_limit_ml ? Math.round((month / a.monthly_limit_ml) * 100) : null, rate: c?.rate ?? null, rate_unit: RATE_UNIT[a.meter_type] || null, rate_sample: c?.sample || 0,
      maintenance_due: due.map((m) => ({ id: m.id, title: m.title, remaining: m.remaining })), plans: plans.length };
  });
  // الشذوذ: معدل أعلى بـ35٪ من وسيط نفس الفئة ونوع العداد (بعينة 3 قراءات على الأقل)
  const groups = {};
  for (const r of rows) if (r.rate != null && r.rate_sample >= 3) (groups[r.category + r.meter_type] ||= []).push(r.rate);
  const median = (a) => { const x = [...a].sort((m, n) => m - n); return x.length % 2 ? x[(x.length - 1) / 2] : (x[x.length / 2 - 1] + x[x.length / 2]) / 2; };
  for (const r of rows) {
    const g = groups[r.category + r.meter_type];
    r.peer_median = g && g.length >= 2 ? Math.round(median(g) * 10) / 10 : null;
    r.anomaly = r.peer_median != null && r.rate_sample >= 3 && r.rate > r.peer_median * 1.35;
    r.idle = r.status === 'active' && !r.last_fueling_at;
    r.flags = [r.anomaly && 'استهلاك أعلى من المعدات المماثلة', r.budget_pct != null && r.budget_pct >= 90 && `استهلك ${r.budget_pct}٪ من حد الشهر`, r.maintenance_due.length && 'صيانة مستحقة', r.idle && 'لا تزويد خلال 30 يومًا'].filter(Boolean);
  }
  const summary = { assets: rows.length, anomalies: rows.filter((r) => r.anomaly).length, near_budget: rows.filter((r) => r.budget_pct != null && r.budget_pct >= 90).length,
    maintenance_due: rows.filter((r) => r.maintenance_due.length).length, idle: rows.filter((r) => r.idle).length, used_30d_ml: rows.reduce((a, r) => a + r.used_30d_ml, 0) };
  return { summary, rows };
}

export function assetLimits(ctx, assetId, b) {
  const a = q.get('SELECT * FROM assets WHERE id = ? AND company_id = ?', assetId, ctx.companyId);
  if (!a) throw new HttpError(404, 'المعدة غير موجودة');
  const v = (x) => (x === '' || x == null ? null : ML(x));
  const per = v(b.per_tx_limit_liters), day = v(b.daily_limit_liters), month = v(b.monthly_limit_liters);
  if ([per, day, month].some((x) => x != null && !(x > 0))) throw new HttpError(400, 'الحدود يجب أن تكون أكبر من صفر');
  if (per && day && per > day) throw new HttpError(400, 'حد العملية أكبر من الحد اليومي');
  if (day && month && day > month) throw new HttpError(400, 'الحد اليومي أكبر من الحد الشهري');
  q.run('UPDATE assets SET per_tx_limit_ml = ?, daily_limit_ml = ?, monthly_limit_ml = ? WHERE id = ?', per, day, month, a.id);
  audit(ctx, 'asset.limits', 'asset', a.id, { per_tx: per, daily: day, monthly: month });
  return { ok: true };
}

export function maintenance(ctx, assetId) {
  const a = q.get('SELECT * FROM assets WHERE id = ? AND company_id = ?', assetId, ctx.companyId);
  if (!a) throw new HttpError(404, 'المعدة غير موجودة');
  const meter = lastMeter(a.id);
  const plans = q.all('SELECT * FROM maintenance_plans WHERE asset_id = ? ORDER BY title', a.id).map((m) => ({ ...m, next_value: m.last_done_value + m.every_value, remaining: meter == null ? null : Math.round(m.last_done_value + m.every_value - meter) }));
  const events = q.all('SELECT e.*, m.title, u.name done_by_name FROM maintenance_events e JOIN maintenance_plans m ON m.id = e.plan_id LEFT JOIN users u ON u.id = e.done_by WHERE e.asset_id = ? ORDER BY e.done_at DESC LIMIT 20', a.id);
  return { asset: { id: a.id, code: a.code, name: a.name, meter_type: a.meter_type }, meter, unit: a.meter_type === 'km' ? 'كم' : 'ساعة', plans, events };
}

export function addMaintenancePlan(ctx, assetId, b) {
  const a = q.get('SELECT * FROM assets WHERE id = ? AND company_id = ?', assetId, ctx.companyId);
  if (!a) throw new HttpError(404, 'المعدة غير موجودة');
  if (a.meter_type === 'none') throw new HttpError(400, 'خطة الصيانة تحتاج معدة بعداد ساعات أو كيلومترات');
  if (!b.title || !(Number(b.every_value) > 0)) throw new HttpError(400, 'حدد اسم الصيانة وفترتها');
  const id = uid('mp_');
  q.run('INSERT INTO maintenance_plans(id,company_id,asset_id,title,every_value,last_done_value,last_done_at) VALUES (?,?,?,?,?,?,?)', id, ctx.companyId, a.id, b.title, Number(b.every_value), Number(b.last_done_value ?? lastMeter(a.id) ?? 0), now());
  audit(ctx, 'maintenance.plan', 'asset', a.id, b);
  return { id };
}

export function completeMaintenance(ctx, planId, b) {
  const m = q.get('SELECT * FROM maintenance_plans WHERE id = ? AND company_id = ?', planId, ctx.companyId);
  if (!m) throw new HttpError(404, 'خطة الصيانة غير موجودة');
  const v = b.meter_value != null && b.meter_value !== '' ? Number(b.meter_value) : lastMeter(m.asset_id) ?? m.last_done_value;
  if (v < m.last_done_value) throw new HttpError(400, 'قراءة العداد أقل من آخر صيانة');
  return tx(() => {
    q.run('INSERT INTO maintenance_events(id,plan_id,company_id,asset_id,meter_value,note,done_by) VALUES (?,?,?,?,?,?,?)', uid('me_'), m.id, ctx.companyId, m.asset_id, v, b.note || null, ctx.userId);
    q.run('UPDATE maintenance_plans SET last_done_value = ?, last_done_at = ? WHERE id = ?', v, now(), m.id);
    audit(ctx, 'maintenance.done', 'asset', m.asset_id, { plan: m.title, meter: v });
    return { ok: true };
  });
}

/* ================================================================== */
/* ٤) الميزانيات: المطلوب مقابل المستلم مقابل المصروف لكل مشروع           */
/* ================================================================== */
export function budgets(ctx) {
  const [sc, sp] = scopeSql(ctx, 'p.id');
  return q.all(`SELECT p.* FROM projects p WHERE p.company_id = ?${sc} ORDER BY p.code`, ctx.companyId, ...sp).map((p) => {
    const requested = q.get("SELECT COALESCE(SUM(quantity_ml),0) ml, COALESCE(SUM(transport_halalas),0) tr FROM orders WHERE project_id = ? AND status NOT IN ('cancelled','rejected')", p.id);
    const received = q.get(`SELECT COALESCE(SUM(st.delivered_ml),0) ml FROM trip_stops st JOIN sites s ON s.id = st.site_id WHERE s.project_id = ? AND st.delivered_ml IS NOT NULL`, p.id).ml;
    const issued = q.get("SELECT COALESCE(SUM(quantity_ml),0) ml, COALESCE(SUM(cost_halalas),0) cost FROM fuelings WHERE project_id = ? AND status = 'approved'", p.id);
    const top = q.all("SELECT a.code, a.name, SUM(f.quantity_ml) ml FROM fuelings f JOIN assets a ON a.id = f.asset_id WHERE f.project_id = ? AND f.status = 'approved' GROUP BY a.id ORDER BY ml DESC LIMIT 5", p.id);
    const pct = p.budget_ml ? Math.round((issued.ml / p.budget_ml) * 100) : null;
    return { id: p.id, code: p.code, name: p.name, budget_ml: p.budget_ml, budget_halalas: ctx.can('price.view') ? p.budget_halalas : null,
      requested_ml: requested.ml, received_ml: received, issued_ml: issued.ml, transport_halalas: ctx.can('price.view') ? requested.tr : null, fuel_cost_halalas: ctx.can('price.view') ? issued.cost : null,
      in_stock_ml: received - issued.ml, budget_pct: pct, remaining_ml: p.budget_ml ? p.budget_ml - issued.ml : null, alert: pct != null && pct >= 85, top_assets: top };
  });
}

/* ================================================================== */
/* ٥) تقويم الأسطول للناقل                                              */
/* ================================================================== */
export function fleetCalendar(ctx, f = {}) {
  const from = f.from || riyadhDate();
  const days = Math.min(Math.max(Number(f.days) || 7, 1), 31);
  const startIso = new Date(from + 'T00:00:00+03:00').toISOString();
  const endIso = new Date(new Date(startIso).getTime() + days * 864e5).toISOString();
  const trips = q.all(`SELECT t.id, t.number, t.status, t.planned_start, t.planned_end, t.vehicle_id, t.driver_id, cl.name_ar client_name, (SELECT GROUP_CONCAT(s.city, '، ') FROM trip_stops ts JOIN sites s ON s.id = ts.site_id WHERE ts.trip_id = t.id) cities,
      o.quantity_ml FROM trips t JOIN orders o ON o.id = t.order_id JOIN companies cl ON cl.id = t.company_id
    WHERE t.carrier_id = ? AND t.accepted_at IS NOT NULL AND t.status NOT IN ('cancelled','rejected') AND t.planned_start < ? AND t.planned_end > ? ORDER BY t.planned_start`, ctx.companyId, endIso, startIso)
    .map((t) => ({ ...t, status_ar: TRIP_STATUS_AR[t.status], day: riyadhDate(new Date(t.planned_start)) }));
  const dayList = Array.from({ length: days }, (_, i) => addDaysStr(from, i));
  const vehicles = q.all('SELECT id, plate, capacity_ml, status, docs_valid_until FROM vehicles WHERE company_id = ? ORDER BY plate', ctx.companyId).map((v) => ({
    ...v, docs_expired: !!v.docs_valid_until && v.docs_valid_until < from,
    days: dayList.map((d) => ({ date: d, trips: trips.filter((t) => t.vehicle_id === v.id && t.day === d).map(({ id, number, status, status_ar, client_name, cities, planned_start, planned_end }) => ({ id, number, status, status_ar, client_name, cities, planned_start, planned_end })) })) }));
  const drivers = q.all('SELECT id, name, status, license_expiry FROM drivers WHERE company_id = ? ORDER BY name', ctx.companyId).map((d) => ({
    ...d, days: dayList.map((x) => ({ date: x, trips: trips.filter((t) => t.driver_id === d.id && t.day === x).map(({ id, number, status_ar }) => ({ id, number, status_ar })) })) }));
  const unassigned = trips.filter((t) => !t.vehicle_id);
  const usable = vehicles.filter((v) => v.status === 'active' && !v.docs_expired).length;
  const utilization = dayList.map((d) => ({ date: d, busy: new Set(trips.filter((t) => t.day === d && t.vehicle_id).map((t) => t.vehicle_id)).size, usable }));
  return { from, days: dayList, vehicles, drivers, unassigned, utilization };
}

/* ================================================================== */
/* ٦) حجز موعد دخول الصهريج للموقع                                       */
/* ================================================================== */
const hoursOf = (site) => {
  const m = String(site.receiving_hours || '').match(/(\d{1,2}):?(\d{2})?\s*[–\-—]\s*(\d{1,2}):?(\d{2})?/);
  return m ? { from: Number(m[1]), to: Number(m[3]) } : { from: 6, to: 18 };
};

export function siteSlots(ctx, siteId, date) {
  const site = q.get('SELECT * FROM sites WHERE id = ?', siteId);
  if (!site) throw new HttpError(404, 'الموقع غير موجود');
  const isOwner = site.company_id === ctx.companyId;
  const isCarrier = ctx.companyType === 'carrier' && q.get("SELECT 1 FROM trip_stops st JOIN trips t ON t.id = st.trip_id WHERE st.site_id = ? AND t.carrier_id = ? AND t.accepted_at IS NOT NULL", siteId, ctx.companyId);
  if (!isOwner && !isCarrier) throw new HttpError(404, 'الموقع غير موجود');
  const d = date || riyadhDate();
  const { from, to } = hoursOf(site);
  const dayStart = new Date(d + 'T00:00:00+03:00').toISOString(), dayEnd = new Date(d + 'T23:59:59+03:00').toISOString();
  const booked = q.all(`SELECT st.id stop_id, st.slot_start, t.id trip_id, t.number, t.carrier_id, ca.name_ar carrier_name, v.plate FROM trip_stops st JOIN trips t ON t.id = st.trip_id JOIN companies ca ON ca.id = t.carrier_id LEFT JOIN vehicles v ON v.id = t.vehicle_id
    WHERE st.site_id = ? AND st.slot_start BETWEEN ? AND ? AND t.status NOT IN ('cancelled','rejected')`, siteId, dayStart, dayEnd);
  const slots = [];
  for (let hr = from; hr < to; hr++) {
    const start = new Date(`${d}T${String(hr).padStart(2, '0')}:00:00+03:00`).toISOString();
    const inSlot = booked.filter((b) => new Date(b.slot_start).getTime() >= new Date(start).getTime() && new Date(b.slot_start).getTime() < new Date(start).getTime() + 3600e3);
    slots.push({ start, hour: `${String(hr).padStart(2, '0')}:00`, capacity: site.max_trucks_per_hour, used: inSlot.length, free: Math.max(0, site.max_trucks_per_hour - inSlot.length),
      trips: inSlot.map((b) => (isOwner || b.carrier_id === ctx.companyId ? { trip_id: b.trip_id, number: b.number, carrier_name: b.carrier_name, plate: b.plate } : { number: 'محجوز' })) });
  }
  return { site: { id: site.id, name: site.name, receiving_hours: site.receiving_hours, receiving_days: site.receiving_days, max_trucks_per_hour: site.max_trucks_per_hour }, date: d, slots };
}

export function bookSlot(ctx, tripId, stopId, startIso) {
  return tx(() => {
    const st = q.get('SELECT st.*, t.carrier_id, t.company_id, t.status, t.accepted_at, t.number FROM trip_stops st JOIN trips t ON t.id = st.trip_id WHERE st.id = ? AND st.trip_id = ?', stopId, tripId);
    if (!st) throw new HttpError(404, 'نقطة التسليم غير موجودة');
    const isClient = st.company_id === ctx.companyId, isCarrier = ctx.companyType === 'carrier' && st.carrier_id === ctx.companyId && st.accepted_at;
    if (!isClient && !isCarrier) throw new HttpError(404, 'نقطة التسليم غير موجودة');
    if (!['awaiting_assignment', 'assigned', 'to_loading', 'at_loading', 'loaded', 'to_delivery'].includes(st.status) || st.delivered_ml != null) throw new HttpError(409, 'لا يمكن حجز موعد لهذه المرحلة');
    const site = q.get('SELECT * FROM sites WHERE id = ?', st.site_id);
    const at = new Date(startIso); if (isNaN(at)) throw new HttpError(400, 'موعد غير صالح');
    const local = new Date(at.getTime() + 3 * 3600e3); const hr = local.getUTCHours();
    const { from, to } = hoursOf(site);
    if (hr < from || hr >= to) throw new HttpError(400, `خارج ساعات استلام الموقع (${site.receiving_hours || '06:00 – 18:00'})`);
    if (at.getTime() < Date.now() - 3600e3) throw new HttpError(400, 'الموعد في الماضي');
    const hourStart = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hr) - 3 * 3600e3).toISOString();
    const hourEnd = new Date(new Date(hourStart).getTime() + 3600e3 - 1).toISOString();
    const used = q.get("SELECT COUNT(*) n FROM trip_stops x JOIN trips t ON t.id = x.trip_id WHERE x.site_id = ? AND x.id <> ? AND x.slot_start BETWEEN ? AND ? AND t.status NOT IN ('cancelled','rejected')", site.id, st.id, hourStart, hourEnd).n;
    if (used >= site.max_trucks_per_hour) throw new HttpError(409, `الساعة ممتلئة (${site.max_trucks_per_hour} صهريج بالساعة)`);
    q.run('UPDATE trip_stops SET slot_start = ?, slot_set_by = ? WHERE id = ?', hourStart, ctx.userId, st.id);
    audit(ctx, 'slot.book', 'trip', tripId, { stop: st.id, slot: hourStart });
    const other = isClient ? st.carrier_id : st.company_id;
    notify(other, isClient ? 'dispatcher' : 'site_receiver', `موعد دخول ${st.number} لموقع ${site.name}`, new Date(hourStart).toLocaleString('ar-SA-u-nu-latn-ca-gregory', { timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short' }), '/trips/' + tripId, `slot:${st.id}:${hourStart}`);
    return { ok: true, slot_start: hourStart };
  });
}

/* ================================================================== */
/* ٧) كشف مستحقات الناقل لكل رحلة                                       */
/* ================================================================== */
export function carrierStatement(ctx, f = {}) {
  const from = f.from || addDaysStr(riyadhDate(), -90), to = f.to || riyadhDate();
  const rows = q.all(`SELECT s.number settlement_number, s.amount_halalas, s.status, s.due_at, s.paid_at, t.id trip_id, t.number trip_number, t.delivered_at, o.number order_number, cl.name_ar client_name,
      i.number invoice_number, i.platform_fee_halalas, i.vat_halalas invoice_vat, i.total_halalas invoice_total, i.status invoice_status,
      (SELECT COALESCE(SUM(delivered_ml),0) FROM trip_stops WHERE trip_id = t.id) delivered_ml, (SELECT COALESCE(SUM(requested_ml),0) FROM trip_stops WHERE trip_id = t.id) requested_ml,
      (SELECT GROUP_CONCAT(receiver_ack, ',') FROM trip_stops WHERE trip_id = t.id) acks
    FROM carrier_settlements s JOIN trips t ON t.id = s.trip_id JOIN orders o ON o.id = t.order_id JOIN companies cl ON cl.id = t.company_id LEFT JOIN invoices i ON i.trip_id = t.id
    WHERE s.carrier_id = ? AND substr(t.delivered_at,1,10) BETWEEN ? AND ? ORDER BY t.delivered_at DESC`, ctx.companyId, addDaysStr(from, -1), to)
    .map((r) => ({ ...r, status_ar: r.status === 'paid' ? 'مدفوع' : new Date(r.due_at) < new Date() ? 'متأخر' : 'مستحق', overdue: r.status !== 'paid' && new Date(r.due_at) < new Date(),
      receipt_ar: !r.acks || r.acks.split(',').some((a) => !a || a === 'null') ? 'بانتظار المستلم' : r.acks.includes('disputed') ? 'باعتراض' : 'مؤكد' }));
  const sum = (k, pred = () => true) => rows.filter(pred).reduce((a, r) => a + (r[k] || 0), 0);
  return { from, to, rows, totals: { trips: rows.length, earned_halalas: sum('amount_halalas'), paid_halalas: sum('amount_halalas', (r) => r.status === 'paid'), due_halalas: sum('amount_halalas', (r) => r.status !== 'paid'), overdue_halalas: sum('amount_halalas', (r) => r.overdue), delivered_ml: sum('delivered_ml') } };
}

/* ================================================================== */
/* ٨) سجل الشحنة القابل للتدقيق: من مستند أرامكو حتى تعبئة المعدة          */
/* ================================================================== */
export function shipmentChain(ctx, tripId) {
  const t = q.get('SELECT t.*, o.number order_number, o.created_at order_created_at, o.created_by order_by, o.aramco_document_id, o.quantity_ml order_ml, o.company_id client_id, o.project_id FROM trips t JOIN orders o ON o.id = t.order_id WHERE t.id = ?', tripId);
  // العميل: صلاحية عرض الطلبات ونطاق الفرع/المشروع للعضوية المقيدة (مثل تفاصيل الرحلة)
  const isClient = t && t.company_id === ctx.companyId && ctx.can('order.view') && ctx.inScope(t.project_id), isCarrier = t && ctx.companyType === 'carrier' && t.carrier_id === ctx.companyId, isAdmin = ctx.can('platform.view');
  if (!t || !(isClient || isCarrier || isAdmin)) throw new HttpError(404, 'الرحلة غير موجودة');
  const user = (id) => (id ? q.get('SELECT name FROM users WHERE id = ?', id)?.name : null);
  const ev = [];
  const add = (at, stage, title, detail, extra = {}) => at && ev.push({ at, stage, title, detail: detail || null, ...extra });
  const doc = t.aramco_document_id && q.get('SELECT * FROM aramco_documents WHERE id = ?', t.aramco_document_id);
  if (doc) {
    add(doc.created_at, 'document', `رفع مستند أرامكو ${doc.doc_number || ''}`, user(doc.created_by));
    add(doc.approved_at, 'document', 'اعتماد بيانات المستند', `${L(doc.authorized_ml || 0).toLocaleString('en')} لتر مصرح · ${user(doc.approved_by) || ''}`);
  }
  add(t.order_created_at, 'order', `إنشاء الطلب ${t.order_number}`, `${L(t.order_ml).toLocaleString('en')} لتر · ${user(t.order_by) || ''}`);
  for (const f of q.all('SELECT f.*, c.name_ar FROM order_offers f JOIN companies c ON c.id = f.carrier_id WHERE f.order_id = ? ORDER BY f.sent_at', t.order_id)) {
    add(f.sent_at, 'offer', `إرسال الطلب إلى ${f.name_ar}`, `مهلة الرد ${new Date(f.deadline).toISOString().slice(0, 16).replace('T', ' ')}`);
    if (f.responded_at) add(f.responded_at, 'offer', `${f.name_ar}: ${{ accepted: 'قبل', rejected: 'اعتذر', withdrawn: 'سُحب العرض' }[f.status] || f.status}`, f.reason);
  }
  for (const c of q.all('SELECT * FROM offer_counters WHERE order_id = ? ORDER BY created_at', t.order_id)) {
    add(c.created_at, 'offer', 'عرض بديل من الناقل', [c.proposed_date && `موعد ${c.proposed_date}`, c.proposed_ml && `${L(c.proposed_ml)} لتر`, `${c.price_halalas / 100} ر.س`].filter(Boolean).join(' · '));
    if (c.decided_at) add(c.decided_at, 'offer', c.status === 'accepted' ? 'قبل العميل العرض البديل' : 'رفض العميل العرض البديل', user(c.decided_by));
  }
  for (const h of q.all('SELECT h.*, v.plate, d.name driver_name FROM assignment_history h LEFT JOIN vehicles v ON v.id = h.vehicle_id LEFT JOIN drivers d ON d.id = h.driver_id WHERE h.trip_id = ? AND h.action IN (\'assigned\',\'reassigned\') ORDER BY h.at', t.id))
    add(h.at, 'assignment', h.action === 'assigned' ? 'إسناد الصهريج والسائق' : 'إعادة إسناد', `${h.plate || ''} · ${h.driver_name || ''}`);
  const PH = { before_loading: 'صورة قبل التحميل', after_loading: 'صورة بعد التحميل', before_unloading: 'صورة قبل التفريغ', after_unloading: 'صورة بعد التفريغ' };
  for (const e of q.all('SELECT * FROM trip_events WHERE trip_id = ? ORDER BY COALESCE(captured_at, received_at)', t.id)) {
    const at = e.captured_at || e.received_at;
    if (e.type === 'status' && e.to_status && !['awaiting_acceptance', 'awaiting_assignment', 'assigned', 'closed', 'under_review'].includes(e.to_status)) add(at, 'execution', TRIP_STATUS_AR[e.to_status] || e.to_status, e.note, { server_at: e.received_at, lat: e.lat, lng: e.lng });
    else if (e.type === 'photo') add(at, 'proof', PH[e.note] || 'صورة', null, { server_at: e.received_at, lat: e.lat, lng: e.lng });
  }
  if (t.loaded_ml) add(t.loaded_at || null, 'execution', 'الكمية المحملة', `${L(t.loaded_ml).toLocaleString('en')} لتر`);
  const stops = q.all('SELECT st.*, s.name site_name, tk.code tank_code FROM trip_stops st JOIN sites s ON s.id = st.site_id LEFT JOIN tanks tk ON tk.id = st.tank_id WHERE st.trip_id = ? ORDER BY st.seq', t.id);
  for (const st of stops) {
    if (st.delivered_at) add(st.delivered_at, 'delivery', `تسليم ${st.site_name}`, `${L(st.delivered_ml || 0).toLocaleString('en')} لتر ${st.mode === 'tank' ? 'إلى ' + st.tank_code : 'تزويد مباشر'}`);
    if (st.receiver_ack_at) add(st.receiver_ack_at, 'delivery', st.receiver_ack === 'confirmed' ? 'تأكيد المستلم للكمية' : 'اعتراض المستلم', `${st.receiver_ack_by || ''}${st.receiver_note ? ' — ' + st.receiver_note : ''}`);
    for (const m of q.all("SELECT * FROM fuel_movements WHERE ref_type = 'trip_stop' AND ref_id = ? ORDER BY effective_at", st.id))
      add(m.effective_at, 'inventory', m.tank_id ? `قيد استلام في المخزون (${st.tank_code})` : 'دفعة تزويد مباشر', `${L(m.quantity_ml).toLocaleString('en')} لتر`);
  }
  // التعبئة من هذه الشحنة: الصرف المباشر من الدفعة، أو الصرف من الخزان الذي كانت هذه الرحلة آخر استلام فيه
  const fuelings = isClient || isAdmin ? fuelingRows({ ...ctx, companyId: t.company_id, scopeProjects: isClient ? ctx.scopeProjects : null, can: ctx.can }, { limit: 5000 }).filter((r) => r.trip_ref_id === t.id && r.status === 'approved') : [];
  for (const f of fuelings.slice().reverse()) add(f.created_at, 'fueling', `تعبئة ${f.asset_code} — ${f.asset_name}`, `${L(f.quantity_ml).toLocaleString('en')} لتر · ${{ nfc: 'NFC', qr: 'QR', manual: 'يدوي' }[f.verification]} · ${f.operator_name}${f.source_via_tank ? ' · من الخزان ' + f.tank_code : ''}`, { fueling_id: f.id, number: f.number });
  if (t.status === 'closed') add(t.closed_at || null, 'close', 'إغلاق الرحلة', null);
  const inv = q.get('SELECT * FROM invoices WHERE trip_id = ?', t.id);
  if (inv && (isClient || isAdmin)) add(inv.issued_at, 'finance', `فاتورة ${inv.number}`, `${(inv.total_halalas / 100).toLocaleString('en', { minimumFractionDigits: 2 })} ر.س`);
  // تسلسل السلسلة: المرحلة أولًا ثم الوقت داخل المرحلة (التنفيذ والإثبات مرحلة واحدة)
  const RANK = { document: 0, order: 1, offer: 2, assignment: 3, execution: 4, proof: 4, delivery: 5, inventory: 6, finance: 7, close: 8, fueling: 9 };
  ev.sort((a, b) => RANK[a.stage] - RANK[b.stage] || a.at.localeCompare(b.at));
  const delivered = stops.reduce((a, s) => a + (s.delivered_ml || 0), 0);
  const issued = fuelings.reduce((a, f) => a + f.quantity_ml, 0);
  const STAGE_AR = { document: 'المستند', order: 'الطلب', offer: 'الناقل', assignment: 'الإسناد', execution: 'التنفيذ', proof: 'الإثبات', delivery: 'التسليم', inventory: 'المخزون', fueling: 'التعبئة', finance: 'الفوترة', close: 'الإغلاق' };
  return { trip: { id: t.id, number: t.number, order_number: t.order_number, status_ar: TRIP_STATUS_AR[t.status], doc_number: doc?.doc_number || null },
    totals: { authorized_ml: doc?.authorized_ml || null, ordered_ml: t.order_ml, loaded_ml: t.loaded_ml, delivered_ml: delivered, issued_ml: issued, fuelings: fuelings.length },
    events: ev.map((e) => ({ ...e, stage_ar: STAGE_AR[e.stage] })) };
}

/* ================================================================== */
/* ٩) المالية: الفواتير ومطابقة الطلب والتسليم والفاتورة                  */
/* ================================================================== */
export function financeView(ctx, f = {}) {
  const where = ['i.client_id = ?']; const p = [ctx.companyId];
  { const sc = projectScope(ctx, 'o.project_id'); if (sc.sql) { where.push(sc.sql.slice(5)); p.push(...sc.params); } }
  if (f.status) { where.push('i.status = ?'); p.push(f.status); }
  const rows = q.all(`SELECT i.*, t.number trip_number, t.status trip_status, o.number order_number, o.price_snapshot_json, o.quantity_ml order_ml, ca.name_ar carrier_name, pr.code project_code,
      (SELECT COALESCE(SUM(requested_ml),0) FROM trip_stops WHERE trip_id = t.id) requested_ml, (SELECT COALESCE(SUM(delivered_ml),0) FROM trip_stops WHERE trip_id = t.id) delivered_ml,
      (SELECT GROUP_CONCAT(COALESCE(receiver_ack,'none'), ',') FROM trip_stops WHERE trip_id = t.id) acks,
      (SELECT COUNT(DISTINCT kind || COALESCE(stop_id,'')) FROM trip_photos WHERE trip_id = t.id) photos, (SELECT COUNT(*) FROM trip_stops WHERE trip_id = t.id) stop_count
    FROM invoices i JOIN trips t ON t.id = i.trip_id JOIN orders o ON o.id = i.order_id JOIN companies ca ON ca.id = i.carrier_id LEFT JOIN projects pr ON pr.id = o.project_id
    WHERE ${where.join(' AND ')} ORDER BY i.issued_at DESC LIMIT 1000`, ...p).map((r) => {
    const snap = JSON.parse(r.price_snapshot_json || '{}');
    const share = r.order_ml ? r.requested_ml / r.order_ml : 1;
    const expected = Math.round((snap.base_halalas || 0) * share);
    const issues = [];
    if (Math.abs(expected - r.transport_halalas) > 1) issues.push(`الأجرة ${r.transport_halalas / 100} لا تطابق السعر المتفق ${expected / 100}`);
    const varPct = r.requested_ml ? Math.abs(r.requested_ml - r.delivered_ml) / r.requested_ml * 100 : 0;
    if (varPct > 0.5) issues.push(`فرق كمية ${(varPct).toFixed(1)}٪ (${L(r.requested_ml - r.delivered_ml)} لتر)`);
    if (r.acks?.includes('none')) issues.push('بانتظار تأكيد المستلم');
    if (r.acks?.includes('disputed')) issues.push('اعتراض من المستلم');
    if (r.photos < 2 + 2 * r.stop_count) issues.push('إثباتات صور ناقصة');
    const overdue = r.status !== 'paid' && r.due_at && new Date(r.due_at) < new Date();
    const { price_snapshot_json, acks, ...rest } = r;
    return { ...rest, expected_transport_halalas: expected, outstanding_halalas: r.total_halalas - r.paid_halalas, overdue, match: issues.length ? 'review' : 'matched', issues };
  });
  const sum = (k, pr = () => true) => rows.filter(pr).reduce((a, r) => a + (r[k] || 0), 0);
  const byCarrier = Object.values(rows.reduce((m, r) => { (m[r.carrier_id] ||= { carrier_id: r.carrier_id, carrier_name: r.carrier_name, invoices: 0, total_halalas: 0, outstanding_halalas: 0 }); m[r.carrier_id].invoices++; m[r.carrier_id].total_halalas += r.total_halalas; m[r.carrier_id].outstanding_halalas += r.outstanding_halalas; return m; }, {}));
  return { rows, by_carrier: byCarrier.sort((a, b) => b.total_halalas - a.total_halalas),
    totals: { invoices: rows.length, total_halalas: sum('total_halalas'), paid_halalas: sum('paid_halalas'), outstanding_halalas: sum('outstanding_halalas'), overdue_halalas: sum('outstanding_halalas', (r) => r.overdue),
      vat_halalas: sum('vat_halalas'), matched: rows.filter((r) => r.match === 'matched').length, review: rows.filter((r) => r.match === 'review').length } };
}

/* ================================================================== */
/* ١٠) الملخص الصباحي لكل دور                                            */
/* ================================================================== */
export function briefing(ctx) {
  const today = riyadhDate();
  const dayStart = new Date(today + 'T00:00:00+03:00').toISOString(), dayEnd = new Date(today + 'T23:59:59+03:00').toISOString();
  const items = []; // { tone, title, detail, link, count }
  const push = (cond, tone, title, detail, link, count) => cond && items.push({ tone, title, detail, link, count });
  if (ctx.companyType === 'client') {
    const fc = tankForecast(ctx);
    const crit = fc.filter((t) => ['critical', 'order_now'].includes(t.level));
    push(crit.length, 'bad', `${crit.length} خزان يحتاج طلبًا اليوم`, crit.map((t) => `${t.code} (${t.days_left ?? '—'} يوم)`).join('، '), '/forecast', crit.length);
    const toRate = clientRatings(ctx).stats.pending;
    push(toRate && (ctx.can('order.create') || ctx.can('receipt.confirm')), 'info', `${toRate} رحلة بانتظار تقييمك للناقل`, 'تقييمك يرفع جودة الناقلين ويظهر لبقية العملاء', '/ratings', toRate);
    const pos = poAlerts(ctx);
    push(pos.length, 'warn', `${pos.length} أمر شراء يحتاج متابعة`, pos.map((p) => `${p.po_ref}: متاح ${L(Math.max(0, p.available_ml)).toLocaleString('en')} لتر${p.level === 'expiring' ? ' · ينتهي ' + p.valid_to : ''}`).join('، '), '/purchase-orders', pos.length);
    const rec = listRecurring(ctx).filter((r) => r.due);
    push(rec.length, 'warn', `${rec.length} طلب متكرر مستحق`, rec.map((r) => `${r.site_name} ${r.next_date}`).join('، '), '/recurring', rec.length);
    const [sc, sp] = scopeSql(ctx, 'o.project_id');
    const todayTrips = q.get(`SELECT COUNT(*) n FROM trips t JOIN orders o ON o.id = t.order_id WHERE t.company_id = ? AND t.planned_start BETWEEN ? AND ? AND t.status NOT IN ('cancelled','rejected')${sc}`, ctx.companyId, dayStart, dayEnd, ...sp).n;
    push(true, 'info', `${todayTrips} رحلة مجدولة اليوم`, null, '/trips', todayTrips);
    const waiting = q.get(`SELECT COUNT(*) n FROM trip_stops st JOIN trips t ON t.id = st.trip_id JOIN orders o ON o.id = t.order_id WHERE t.company_id = ? AND st.delivered_ml IS NOT NULL AND st.receiver_ack IS NULL${sc}`, ctx.companyId, ...sp).n;
    push(waiting, 'warn', `${waiting} تسليم بانتظار تأكيد المستلم`, null, '/trips?status=delivered', waiting);
    const exc = q.get("SELECT COUNT(*) n FROM exceptions WHERE company_id = ? AND status = 'open'", ctx.companyId).n;
    push(exc && (ctx.can('exception.decide') || ctx.can('fueling.view')), 'bad', `${exc} استثناء مفتوح`, null, '/approvals', exc);
    const eq = equipmentBoard(ctx);
    push(eq.summary.maintenance_due, 'warn', `${eq.summary.maintenance_due} معدة صيانتها مستحقة`, eq.rows.filter((r) => r.maintenance_due.length).map((r) => r.code).join('، '), '/equipment', eq.summary.maintenance_due);
    push(eq.summary.anomalies, 'warn', `${eq.summary.anomalies} معدة باستهلاك غير طبيعي`, eq.rows.filter((r) => r.anomaly).map((r) => `${r.code} ${r.rate} ${r.rate_unit}`).join('، '), '/equipment', eq.summary.anomalies);
    const bud = budgets(ctx).filter((b) => b.alert);
    push(bud.length, 'warn', `${bud.length} مشروع تجاوز 85٪ من الميزانية`, bud.map((b) => `${b.code} ${b.budget_pct}٪`).join('، '), '/budgets', bud.length);
    if (ctx.can('finance.view')) { const fin = financeView(ctx); push(fin.totals.overdue_halalas, 'bad', 'فواتير متأخرة السداد', `${(fin.totals.overdue_halalas / 100).toLocaleString('en')} ر.س`, '/finance', null); push(fin.totals.review, 'warn', `${fin.totals.review} فاتورة تحتاج مراجعة المطابقة`, null, '/finance', fin.totals.review); }
    const pending = q.get(`SELECT COUNT(*) n FROM trips t JOIN orders o ON o.id = t.order_id WHERE t.company_id = ? AND t.status = 'awaiting_acceptance'${sc}`, ctx.companyId, ...sp).n;
    push(pending, 'info', `${pending} طلب بانتظار رد الناقل`, null, '/trips?status=awaiting_acceptance,awaiting_assignment', pending);
  } else if (ctx.companyType === 'carrier' && ctx.role !== 'driver') {
    const newReq = q.get("SELECT COUNT(*) n FROM order_offers WHERE carrier_id = ? AND status = 'pending' AND deadline >= ?", ctx.companyId, now()).n;
    push(newReq, 'bad', `${newReq} طلب جديد بانتظار ردك`, 'قبل انتهاء مهلة الرد', '/trips?status=awaiting_acceptance', newReq);
    const unassigned = q.get("SELECT COUNT(*) n FROM trips WHERE carrier_id = ? AND status = 'awaiting_assignment'", ctx.companyId).n;
    push(unassigned, 'warn', `${unassigned} رحلة مقبولة بلا صهريج`, null, '/trips?status=awaiting_assignment', unassigned);
    const todayTrips = q.get("SELECT COUNT(*) n FROM trips WHERE carrier_id = ? AND accepted_at IS NOT NULL AND planned_start BETWEEN ? AND ? AND status NOT IN ('cancelled','rejected')", ctx.companyId, dayStart, dayEnd).n;
    push(true, 'info', `${todayTrips} رحلة اليوم`, null, '/calendar', todayTrips);
    const in30 = addDaysStr(today, 30);
    const docs = q.all("SELECT plate FROM vehicles WHERE company_id = ? AND docs_valid_until IS NOT NULL AND docs_valid_until <= ?", ctx.companyId, in30).map((v) => v.plate)
      .concat(q.all("SELECT name FROM drivers WHERE company_id = ? AND license_expiry IS NOT NULL AND license_expiry <= ?", ctx.companyId, in30).map((d) => d.name));
    push(docs.length, 'warn', `${docs.length} وثيقة تنتهي خلال 30 يومًا`, docs.join('، '), '/fleet', docs.length);
    const qr = q.get("SELECT COUNT(*) n FROM quote_requests WHERE carrier_id = ? AND status = 'pending'", ctx.companyId).n;
    push(qr, 'warn', `${qr} طلب عرض سعر بانتظارك`, null, '/quotes', qr);
    const rt = carrierRatings(ctx);
    push(rt.unanswered_low, 'warn', `${rt.unanswered_low} تقييم منخفض بلا رد`, 'الرد يظهر للعميل بجانب تقييمه', '/ratings', rt.unanswered_low);
    const st = carrierStatement(ctx); push(st.totals.due_halalas, 'info', 'مستحقات لم تُدفع بعد', `${(st.totals.due_halalas / 100).toLocaleString('en')} ر.س`, '/statement', null);
  }
  const greeting = new Date(Date.now() + 3 * 3600e3).getUTCHours() < 12 ? 'صباح الخير' : 'مساء الخير';
  return { date: today, greeting, items };
}
