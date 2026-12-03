// رحلات توزيع الوقود الداخلية: صهريج الشركة يُحمَّل من خزان المستودع، يصرف على المعدات في المشاريع (عبر NFC)، ثم يُرجع الباقي
// المطابقة: المحمل = المزود + المرتجع + الفرق. الفرق ضمن نسبة السماح ← «مغلقة - مطابقة»، وإلا «مغلقة - تحتاج مراجعة» يعتمدها مشرف بسبب
// فصل المهام: من يحمّل لا يصرف، ومن يصرف لا يغلق، ومن يعتمد لا ينفذ
import { q, tx, uid, now, nextNumber, audit, notify, HttpError, L, ML } from '../db.js';
import { tankBalance } from './inventory.js';
import { companySettings } from './fueling.js';
import { PRODUCTS } from './documents.js';

export const STATUS_AR = { open: 'مفتوحة', closed_ok: 'مغلقة - مطابقة', closed_review: 'مغلقة - تحتاج مراجعة', approved: 'مغلقة - معتمدة بعد المراجعة', cancelled: 'ملغاة' };
const r1 = (x) => Math.round(x * 100) / 100;

function getTrip(ctx, id) {
  const t = q.get('SELECT * FROM dist_trips WHERE id = ? AND company_id = ?', id, ctx.companyId);
  if (!t || (ctx.scoped && t.project_id && !ctx.inScope(t.project_id))) throw new HttpError(404, 'الرحلة غير موجودة');
  return t;
}

/** صهاريج الشركة (خزانات متنقلة) مع حالتها */
export function bowsers(ctx) {
  return q.all('SELECT t.*, s.name site_name FROM tanks t JOIN sites s ON s.id = t.site_id WHERE t.company_id = ? AND t.mobile = 1 ORDER BY t.code', ctx.companyId)
    .map((b) => { const open = q.get("SELECT id, number FROM dist_trips WHERE bowser_id = ? AND status = 'open'", b.id); return { ...b, book_ml: tankBalance(b.id).book_ml, open_trip: open || null }; });
}

export function createBowser(ctx, b) {
  const site = q.get('SELECT * FROM sites WHERE id = ? AND company_id = ?', b.site_id, ctx.companyId);
  if (!site) throw new HttpError(400, 'اختر موقع المستودع الذي يتبعه الصهريج');
  if (!String(b.code || '').trim()) throw new HttpError(400, 'رمز الصهريج مطلوب');
  if (!(Number(b.capacity_liters) >= 500)) throw new HttpError(400, 'السعة 500 لتر على الأقل');
  if (q.get('SELECT 1 FROM tanks WHERE company_id = ? AND code = ?', ctx.companyId, b.code.trim())) throw new HttpError(409, 'الرمز مستخدم');
  const id = uid('tnk_');
  q.run('INSERT INTO tanks(id,company_id,site_id,code,name,product,capacity_ml,reorder_ml,mobile,plate) VALUES (?,?,?,?,?,?,?,0,1,?)', id, ctx.companyId, site.id, b.code.trim(), b.name || 'صهريج توزيع', b.product || 'diesel', ML(b.capacity_liters), b.plate || null);
  audit(ctx, 'bowser.create', 'tank', id, b);
  return { id };
}

/** فتح الرحلة عند التحميل: تحويل الكمية من خزان المستودع إلى الصهريج */
export function openTrip(ctx, b) {
  return tx(() => {
    const bw = q.get('SELECT * FROM tanks WHERE id = ? AND company_id = ? AND mobile = 1', b.bowser_id, ctx.companyId);
    if (!bw) throw new HttpError(400, 'اختر الصهريج');
    if (q.get("SELECT 1 FROM dist_trips WHERE bowser_id = ? AND status = 'open'", bw.id)) throw new HttpError(409, `للصهريج ${bw.code} رحلة مفتوحة — أغلقها أولًا`);
    const src = q.get('SELECT * FROM tanks WHERE id = ? AND company_id = ? AND mobile = 0', b.source_tank_id, ctx.companyId);
    if (!src) throw new HttpError(400, 'اختر خزان المستودع');
    if (src.product !== bw.product) throw new HttpError(409, 'نوع الوقود مختلف بين خزان المستودع والصهريج');
    const ml = ML(b.loaded_liters);
    if (!(ml > 0)) throw new HttpError(400, 'أدخل الكمية المحملة');
    const left = tankBalance(bw.id).book_ml;
    if (left + ml > bw.capacity_ml) throw new HttpError(409, `الكمية تتجاوز سعة الصهريج (${L(bw.capacity_ml).toLocaleString('en')} لتر)`);
    const avail = tankBalance(src.id).available_ml;
    if (ml > avail) throw new HttpError(409, `المتاح في ${src.code} ${L(avail).toLocaleString('en')} لتر`);
    const driver = b.driver_user_id ? q.get('SELECT u.id FROM users u JOIN memberships m ON m.user_id = u.id WHERE u.id = ? AND m.company_id = ? AND m.active = 1', b.driver_user_id, ctx.companyId) : null;
    if (!driver) throw new HttpError(400, 'اختر سائق الصهريج');
    if (driver.id === ctx.userId) throw new HttpError(409, 'من يحمّل لا يكون سائق الرحلة نفسها');
    if (b.project_id && !q.get('SELECT 1 FROM projects WHERE id = ? AND company_id = ?', b.project_id, ctx.companyId)) throw new HttpError(400, 'مشروع غير صالح');
    const id = uid('dtr_'), number = nextNumber('dist_trip', 'TR');
    move(ctx, src.id, bw.id, ml, `تحميل رحلة ${number}`, 'dist_trip', id);
    q.run('INSERT INTO dist_trips(id,number,company_id,bowser_id,source_tank_id,driver_user_id,project_id,product,loaded_ml,out_at,status,opened_by,note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, number, ctx.companyId, bw.id, src.id, driver.id, b.project_id || null, bw.product, ml, b.out_at || now(), 'open', ctx.userId, b.note || null);
    audit(ctx, 'dist.open', 'dist_trip', id, { bowser: bw.code, loaded_ml: ml });
    return { id, number };
  });
}

/** حركتا تحويل متقابلتان بتكلفة المتوسط المرجّح للمصدر */
function move(ctx, fromId, toId, ml, note, refType, refId) {
  if (!(ml > 0)) return;
  const bal = tankBalance(fromId);
  const cost = bal.avg_cost_per_ml == null ? null : Math.round(bal.avg_cost_per_ml * ml);
  const outId = uid('mov_'), inId = uid('mov_');
  q.run(`INSERT INTO fuel_movements(id,company_id,kind,tank_id,quantity_ml,cost_halalas,ref_type,ref_id,related_movement_id,note,created_by,approved_by) VALUES (?,?,'transfer_out',?,?,?,?,?,?,?,?,?)`,
    outId, ctx.companyId, fromId, -ml, cost == null ? null : -cost, refType, refId, inId, note, ctx.userId, ctx.userId);
  q.run(`INSERT INTO fuel_movements(id,company_id,kind,tank_id,quantity_ml,cost_halalas,ref_type,ref_id,related_movement_id,note,created_by,approved_by) VALUES (?,?,'transfer_in',?,?,?,?,?,?,?,?,?)`,
    inId, ctx.companyId, toId, ml, cost, refType, refId, outId, note, ctx.userId, ctx.userId);
}

const dispensedOf = (tripId) => q.get("SELECT COALESCE(SUM(quantity_ml),0) s, COUNT(*) n FROM fuelings WHERE dist_trip_id = ? AND status = 'approved'", tripId);

/** العودة والإقفال: إرجاع المتبقي للمستودع، واحتساب الفرق، وتصفير دفتر الصهريج بقيد تسوية موثّق */
export function returnTrip(ctx, id, b) {
  return tx(() => {
    const t = getTrip(ctx, id);
    if (t.status !== 'open') throw new HttpError(409, 'الرحلة ليست مفتوحة');
    if (t.driver_user_id === ctx.userId) throw new HttpError(409, 'السائق لا يغلق رحلته — يستلم المرتجعَ أمينُ المستودع');
    const ret = b.returned_liters === '' || b.returned_liters == null ? null : ML(b.returned_liters);
    if (ret == null || ret < 0) throw new HttpError(400, 'أدخل الكمية المرتجعة (صفر إن لم يبقَ شيء)');
    const disp = dispensedOf(t.id).s;
    const book = tankBalance(t.bowser_id).book_ml;
    if (ret > t.loaded_ml) throw new HttpError(400, 'المرتجع أكبر من المحمل');
    // المرتجع يعود للمستودع؛ ما زاد عن دفتر الصهريج أو نقص عنه هو فرق الرحلة
    move(ctx, t.bowser_id, t.source_tank_id, Math.min(ret, Math.max(0, book)), `مرتجع رحلة ${t.number}`, 'dist_trip', t.id);
    const variance = t.loaded_ml - disp - ret;
    const after = tankBalance(t.bowser_id).book_ml;
    const adjust = (ret > book ? ret - book : 0) - after; // تصفير دفتر الصهريج
    if (adjust) q.run(`INSERT INTO fuel_movements(id,company_id,kind,tank_id,quantity_ml,ref_type,ref_id,note,created_by,approved_by) VALUES (?,?,'adjustment',?,?,'dist_trip',?,?,?,?)`,
      uid('mov_'), ctx.companyId, t.bowser_id, adjust, t.id, `فرق رحلة ${t.number}: ${L(variance)} لتر`, ctx.userId, ctx.userId);
    if (ret > book && ret - book > 0) { // زيادة غير مفسرة عادت للمستودع
      q.run(`INSERT INTO fuel_movements(id,company_id,kind,tank_id,quantity_ml,ref_type,ref_id,note,created_by,approved_by) VALUES (?,?,'adjustment',?,?,'dist_trip',?,?,?,?)`,
        uid('mov_'), ctx.companyId, t.source_tank_id, ret - book, t.id, `زيادة مرتجع رحلة ${t.number}`, ctx.userId, ctx.userId);
    }
    const pct = t.loaded_ml ? variance / t.loaded_ml : 0;
    const tol = Number(companySettings(ctx.companyId).dist_tolerance_pct) / 100;
    const status = Math.abs(pct) <= tol ? 'closed_ok' : 'closed_review';
    q.run('UPDATE dist_trips SET returned_ml = ?, return_at = ?, dispensed_ml = ?, variance_ml = ?, variance_pct = ?, status = ?, closed_by = ?, note = COALESCE(?, note) WHERE id = ?',
      ret, b.return_at || now(), disp, variance, pct, status, ctx.userId, b.note || null, t.id);
    audit(ctx, 'dist.close', 'dist_trip', t.id, { returned_ml: ret, dispensed_ml: disp, variance_ml: variance, status });
    if (status === 'closed_review') notify(ctx.companyId, 'project_manager', `رحلة توزيع ${t.number} تحتاج مراجعة`, `فرق ${L(variance).toLocaleString('en')} لتر (${(pct * 100).toFixed(1)}٪) يتجاوز نسبة السماح`, '/distribution/' + t.id, `dist-review:${t.id}`);
    return { ok: true, status, status_ar: STATUS_AR[status], dispensed_ml: disp, variance_ml: variance, variance_pct: r1(pct * 100) };
  });
}

/** اعتماد رحلة تحتاج مراجعة: المعتمد لا يكون من حمّل أو استلم أو صرف */
export function approveTrip(ctx, id, reason) {
  const t = getTrip(ctx, id);
  if (t.status !== 'closed_review') throw new HttpError(409, 'الرحلة لا تحتاج اعتمادًا');
  if ([t.opened_by, t.closed_by, t.driver_user_id].includes(ctx.userId)) throw new HttpError(409, 'المعتمد لا يكون من حمّل أو استلم المرتجع أو نفّذ الصرف');
  if (String(reason || '').trim().length < 5) throw new HttpError(400, 'اكتب سبب الفرق وقرار الاعتماد');
  q.run("UPDATE dist_trips SET status = 'approved', approved_by = ?, approved_at = ?, approve_reason = ? WHERE id = ?", ctx.userId, now(), reason, t.id);
  audit(ctx, 'dist.approve', 'dist_trip', t.id, { reason, variance_ml: t.variance_ml });
  return { ok: true };
}

/** إلغاء رحلة لم يُصرف منها شيء: إعادة المحمل للمستودع */
export function cancelTrip(ctx, id, reason) {
  return tx(() => {
    const t = getTrip(ctx, id);
    if (t.status !== 'open') throw new HttpError(409, 'تُلغى الرحلة المفتوحة فقط');
    if (dispensedOf(t.id).n) throw new HttpError(409, 'سُجّل صرف على الرحلة — أغلقها بالمرتجع بدل الإلغاء');
    if (!String(reason || '').trim()) throw new HttpError(400, 'اكتب سبب الإلغاء');
    move(ctx, t.bowser_id, t.source_tank_id, Math.min(t.loaded_ml, tankBalance(t.bowser_id).book_ml), `إلغاء رحلة ${t.number}`, 'dist_trip', t.id);
    q.run("UPDATE dist_trips SET status = 'cancelled', closed_by = ?, return_at = ?, note = ? WHERE id = ?", ctx.userId, now(), reason, t.id);
    audit(ctx, 'dist.cancel', 'dist_trip', t.id, { reason });
    return { ok: true };
  });
}

/* ------------------------------------------------------------------ */
/* القراءة: القائمة ولوحة المتابعة وتفاصيل الرحلة ونموذج الصرف            */
/* ------------------------------------------------------------------ */
const tripSelect = `SELECT d.*, b.code bowser_code, b.plate bowser_plate, s.code source_code, u.name driver_name, p.code project_code, p.name project_name,
    ob.name opened_by_name, cb.name closed_by_name, ab.name approved_by_name
  FROM dist_trips d JOIN tanks b ON b.id = d.bowser_id JOIN tanks s ON s.id = d.source_tank_id LEFT JOIN users u ON u.id = d.driver_user_id LEFT JOIN projects p ON p.id = d.project_id
  LEFT JOIN users ob ON ob.id = d.opened_by LEFT JOIN users cb ON cb.id = d.closed_by LEFT JOIN users ab ON ab.id = d.approved_by`;
function decorate(t) {
  const live = t.status === 'open' ? dispensedOf(t.id) : null;
  const disp = live ? live.s : t.dispensed_ml ?? 0;
  const count = live ? live.n : q.get("SELECT COUNT(*) n FROM fuelings WHERE dist_trip_id = ? AND status = 'approved'", t.id).n;
  const hours = t.status === 'open' ? (Date.now() - new Date(t.out_at).getTime()) / 3600e3 : null;
  return { ...t, product_ar: PRODUCTS[t.product], status_ar: STATUS_AR[t.status], dispensed_ml: disp, fuelings: count, remaining_ml: t.status === 'open' ? t.loaded_ml - disp : null,
    variance_pct: t.variance_pct == null ? null : r1(t.variance_pct * 100), open_hours: hours == null ? null : Math.round(hours * 10) / 10, overdue: hours != null && hours > 12 };
}

export function listTrips(ctx, f = {}) {
  const where = ['d.company_id = ?']; const p = [ctx.companyId];
  if (f.status) { if (f.status === 'review') where.push("d.status = 'closed_review'"); else { where.push('d.status = ?'); p.push(f.status); } }
  if (f.project_id) { where.push('d.project_id = ?'); p.push(f.project_id); }
  if (f.bowser_id) { where.push('d.bowser_id = ?'); p.push(f.bowser_id); }
  if (f.from) { where.push('d.out_at >= ?'); p.push(new Date(f.from + 'T00:00:00+03:00').toISOString()); }
  if (f.to) { where.push('d.out_at <= ?'); p.push(new Date(f.to + 'T23:59:59+03:00').toISOString()); }
  if (ctx.role === 'fuel_supervisor' && f.mine) { where.push('d.driver_user_id = ?'); p.push(ctx.userId); }
  const rows = q.all(`${tripSelect} WHERE ${where.join(' AND ')} ORDER BY d.out_at DESC LIMIT 1000`, ...p).filter((t) => !ctx.scoped || !t.project_id || ctx.inScope(t.project_id)).map(decorate);
  const closed = rows.filter((t) => ['closed_ok', 'closed_review', 'approved'].includes(t.status));
  const sum = (a, k) => a.reduce((s, t) => s + (t[k] || 0), 0);
  const loadedClosed = sum(closed, 'loaded_ml'), varianceClosed = sum(closed, 'variance_ml');
  const byProject = Object.values(rows.filter((t) => t.status !== 'cancelled').reduce((m, t) => { const k = t.project_id || '_';
    const x = (m[k] ||= { project_id: t.project_id, code: t.project_code || '—', name: t.project_name || 'بلا مشروع', trips: 0, loaded_ml: 0, dispensed_ml: 0, returned_ml: 0, variance_ml: 0, closed_loaded_ml: 0, review: 0 });
    x.trips++; x.loaded_ml += t.loaded_ml; x.dispensed_ml += t.dispensed_ml; x.returned_ml += t.returned_ml || 0; if (t.variance_ml != null) { x.variance_ml += t.variance_ml; x.closed_loaded_ml += t.loaded_ml; } if (t.status === 'closed_review') x.review++; return m; }, {}))
    .map((x) => ({ ...x, variance_pct: x.closed_loaded_ml ? r1((x.variance_ml / x.closed_loaded_ml) * 100) : null, state: x.review ? 'تحتاج مراجعة' : 'مطابقة' }));
  const set = companySettings(ctx.companyId);
  return { settings: { tolerance_pct: Number(set.dist_tolerance_pct), high_factor: Number(set.high_consumption_factor) },
    stats: { trips: rows.filter((t) => t.status !== 'cancelled').length, open: rows.filter((t) => t.status === 'open').length, review: rows.filter((t) => t.status === 'closed_review').length,
      overdue: rows.filter((t) => t.overdue).length, loaded_ml: sum(rows.filter((t) => t.status !== 'cancelled'), 'loaded_ml'), dispensed_ml: sum(rows, 'dispensed_ml'), returned_ml: sum(rows, 'returned_ml'),
      variance_ml: varianceClosed, variance_pct: loadedClosed ? r1((varianceClosed / loadedClosed) * 100) : 0 },
    by_project: byProject, open_trips: rows.filter((t) => t.status === 'open'), rows };
}

/** سطور الصرف مع تنبيهات كل سطر (نفس منطق كشف التزويد) */
function lines(ctx, t) {
  const set = companySettings(ctx.companyId);
  return q.all(`SELECT f.*, a.code asset_code, a.name asset_name, a.tank_capacity_ml, a.per_tx_limit_ml, a.monthly_limit_ml, a.ref_rate, a.meter_type a_meter_type, p.code project_code, u.name operator_name
      FROM fuelings f JOIN assets a ON a.id = f.asset_id LEFT JOIN projects p ON p.id = f.project_id JOIN users u ON u.id = f.operator_user_id
      WHERE f.dist_trip_id = ? AND f.status = 'approved' ORDER BY COALESCE(f.captured_at, f.created_at)`, t.id).map((f) => {
    const prev = q.get("SELECT meter_value FROM fuelings WHERE asset_id = ? AND status = 'approved' AND meter_value IS NOT NULL AND COALESCE(captured_at, created_at) < COALESCE(?, ?) ORDER BY COALESCE(captured_at, created_at) DESC LIMIT 1", f.asset_id, f.captured_at, f.created_at)?.meter_value ?? null;
    const rate = prev != null && f.meter_value != null && f.meter_value > prev ? r1(L(f.quantity_ml) / (f.meter_value - prev)) : null;
    const monthStart = new Date((f.captured_at || f.created_at).slice(0, 7) + '-01T00:00:00+03:00').toISOString();
    const cum = q.get("SELECT COALESCE(SUM(quantity_ml),0) s FROM fuelings WHERE asset_id = ? AND status = 'approved' AND COALESCE(captured_at, created_at) >= ? AND COALESCE(captured_at, created_at) <= COALESCE(?, ?)", f.asset_id, monthStart, f.captured_at, f.created_at).s;
    const alerts = [];
    if (t.project_id && f.project_id !== t.project_id) alerts.push('المعدة تتبع مشروعًا آخر وقت التزويد');
    if (f.per_tx_limit_ml && f.quantity_ml > f.per_tx_limit_ml) alerts.push('تجاوز الحد الأعلى للتزويد');
    if (f.tank_capacity_ml && f.quantity_ml > f.tank_capacity_ml) alerts.push('تجاوز سعة الخزان');
    if (prev != null && f.meter_value != null && f.meter_value < prev) alerts.push('قراءة عداد أقل من السابقة');
    if (!f.receiver_name) alerts.push('بدون مستلم');
    if (f.monthly_limit_ml && cum > f.monthly_limit_ml) alerts.push('تجاوز الحصة الشهرية');
    if (rate != null && f.ref_rate && rate > Number(set.high_consumption_factor) * f.ref_rate) alerts.push('استهلاك مرتفع');
    return { id: f.id, number: f.number, at: f.captured_at || f.created_at, asset_id: f.asset_id, asset_code: f.asset_code, asset_name: f.asset_name, project_code: f.project_code, meter_value: f.meter_value, prev_meter: prev,
      quantity_ml: f.quantity_ml, rate, ref_rate: f.ref_rate, month_cum_ml: cum, receiver_name: f.receiver_name, receiver_staff_no: f.receiver_staff_no, operator_name: f.operator_name, verification: f.verification, alerts, ok: !alerts.length };
  });
}

export function tripDetail(ctx, id) {
  const t = getTrip(ctx, id);
  const d = decorate(q.get(`${tripSelect} WHERE d.id = ?`, t.id));
  const l = lines(ctx, t);
  return { ...d, lines: l, alerts: l.filter((x) => !x.ok).length, settings: { tolerance_pct: Number(companySettings(ctx.companyId).dist_tolerance_pct) },
    can: { close: d.status === 'open' && ctx.can('inventory.manage') && d.driver_user_id !== ctx.userId, approve: d.status === 'closed_review' && ctx.can('exception.decide') && ![d.opened_by, d.closed_by, d.driver_user_id].includes(ctx.userId),
      cancel: d.status === 'open' && ctx.can('inventory.manage') && !d.fuelings, dispense: d.status === 'open' && ctx.can('fueling.create') && d.opened_by !== ctx.userId } };
}

/** نموذج صرف رحلة للطباعة والتوقيع */
export function tripFormHtml(ctx, id) {
  const d = tripDetail(ctx, id);
  const company = q.get('SELECT name_ar FROM companies WHERE id = ?', ctx.companyId).name_ar;
  const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const n = (ml) => (ml == null ? '—' : L(ml).toLocaleString('en'));
  const dt = (x) => (x ? new Date(x).toLocaleString('ar-SA-u-nu-latn-ca-gregory', { timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const FACE = "@font-face{font-family:'Readex Pro';font-weight:160 700;src:url(/fonts/readex-pro-arabic-wght-normal.woff2) format('woff2');unicode-range:U+0600-06FF,U+FB50-FDFF,U+FE70-FEFC}@font-face{font-family:'Readex Pro';font-weight:160 700;src:url(/fonts/readex-pro-latin-wght-normal.woff2) format('woff2')}";
  const rows = d.lines.map((x, i) => `<tr><td>${i + 1}</td><td>${dt(x.at)}</td><td><b>${esc(x.asset_code)}</b><br><small>${esc(x.asset_name)}</small></td><td class="num">${x.meter_value ?? '—'}</td><td class="num">${n(x.quantity_ml)}</td><td>${esc(x.receiver_staff_no || '')}</td><td>${esc(x.receiver_name || '')}</td><td class="sig"></td>${x.alerts.length ? `<td class="al">${esc(x.alerts.join('، '))}</td>` : '<td></td>'}</tr>`).join('');
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>نموذج صرف ${esc(d.number)}</title>
<style>${FACE}@page{size:A4;margin:12mm}body{font-family:'Readex Pro',Tahoma,sans-serif;color:#14163a;margin:0;padding:20px;font-size:12.5px}h1{font-size:19px;color:#000098;margin:0}.muted{color:#6b6f8e}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px 14px;margin:14px 0;border:1px solid #e3e5f0;border-radius:10px;padding:12px}.grid div b{display:block;font-size:13px}
table{width:100%;border-collapse:collapse;margin-top:6px}th{background:#000098;color:#fff;padding:7px;text-align:right;font-weight:600}td{padding:7px;border-bottom:1px solid #e3e5f0;vertical-align:top}.num{direction:ltr;text-align:left}
.sig{width:90px}.al{color:#b3261e;font-size:11px}.rec{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-top:14px}.rec div{border:1px solid #e3e5f0;border-radius:8px;padding:8px;text-align:center}.rec b{display:block;font-size:16px}
.signs{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:28px}.signs div{border-top:1px solid #999;padding-top:6px}.bar{text-align:center;margin-bottom:12px}.bar button{padding:8px 18px;border-radius:9px;border:0;background:#000098;color:#fff;font:inherit;cursor:pointer}@media print{.bar{display:none}}</style></head><body>
<div class="bar"><button onclick="print()">طباعة / حفظ PDF</button></div>
<div style="display:flex;justify-content:space-between"><div><h1>نموذج صرف رحلة توزيع وقود</h1><div class="muted">${esc(company)}</div></div><div style="text-align:left"><b style="font-size:18px">${esc(d.number)}</b><div class="muted">${esc(d.status_ar)}</div></div></div>
<div class="grid"><div><span class="muted">الصهريج</span><b>${esc(d.bowser_code)} ${esc(d.bowser_plate || '')}</b></div><div><span class="muted">السائق</span><b>${esc(d.driver_name || '—')}</b></div><div><span class="muted">المشروع</span><b>${esc(d.project_code || '—')} ${esc(d.project_name || '')}</b></div><div><span class="muted">نوع الوقود</span><b>${esc(d.product_ar)}</b></div>
<div><span class="muted">التحميل من</span><b>${esc(d.source_code)}</b></div><div><span class="muted">وقت الخروج</span><b>${dt(d.out_at)}</b></div><div><span class="muted">وقت العودة</span><b>${dt(d.return_at)}</b></div><div><span class="muted">عدد المعدات المزودة</span><b>${d.lines.length}</b></div></div>
<b>كشف الصرف على المعدات</b>
<table><thead><tr><th>#</th><th>وقت التزويد</th><th>المعدة</th><th>العداد</th><th>الكمية لتر</th><th>رقم المستلم</th><th>اسم المستلم</th><th>توقيع المستلم</th><th>تنبيه</th></tr></thead><tbody>${rows || '<tr><td colspan="9" class="muted">لا يوجد صرف</td></tr>'}</tbody></table>
<b style="display:block;margin-top:16px">مطابقة الكمية وإقفالها</b>
<div class="rec"><div>المحملة<b>${n(d.loaded_ml)}</b></div><div>إجمالي المزود<b>${n(d.dispensed_ml)}</b></div><div>المرتجع للمستودع<b>${n(d.returned_ml)}</b></div><div>الفرق<b>${n(d.variance_ml)}</b></div><div>نسبة الفرق<b>${d.variance_pct == null ? '—' : d.variance_pct + '٪'}</b></div></div>
${d.approve_reason ? `<p><b>اعتماد الفرق:</b> ${esc(d.approve_reason)} — ${esc(d.approved_by_name)} · ${dt(d.approved_at)}</p>` : ''}
<div class="signs"><div>السائق: ${esc(d.driver_name || '')}<br><br>التوقيع ............</div><div>أمين المستودع (التحميل): ${esc(d.opened_by_name || '')}<br><br>التوقيع ............</div><div>أمين المستودع (المرتجع): ${esc(d.closed_by_name || '')}<br><br>التوقيع ............</div></div>
</body></html>`;
}

/* ------------------------------------------------------------------ */
/* حصص الاستهلاك الشهرية لكل معدة                                       */
/* ------------------------------------------------------------------ */
export function monthlyQuotas(ctx, month) {
  const m = /^\d{4}-\d{2}$/.test(month || '') ? month : new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 7);
  const start = new Date(m + '-01T00:00:00+03:00').toISOString();
  const [y, mo] = m.split('-').map(Number);
  const end = new Date(`${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, '0')}-01T00:00:00+03:00`).toISOString();
  const rows = q.all(`SELECT a.id, a.code, a.name, a.category, a.monthly_limit_ml, a.per_tx_limit_ml, a.status, p.code project_code,
      COALESCE(SUM(f.quantity_ml),0) drawn_ml, COUNT(f.id) fills, COALESCE(MAX(f.quantity_ml),0) max_fill_ml
    FROM assets a LEFT JOIN projects p ON p.id = a.project_id
      LEFT JOIN fuelings f ON f.asset_id = a.id AND f.status = 'approved' AND COALESCE(f.captured_at, f.created_at) >= ? AND COALESCE(f.captured_at, f.created_at) < ?
    WHERE a.company_id = ? GROUP BY a.id ORDER BY a.code`, start, end, ctx.companyId)
    .filter((a) => !ctx.scoped || ctx.inScope(q.get('SELECT project_id FROM assets WHERE id = ?', a.id).project_id))
    .map((a) => {
      const use = a.monthly_limit_ml ? a.drawn_ml / a.monthly_limit_ml : null;
      const state = !a.monthly_limit_ml ? 'بلا حصة' : use > 1 ? 'تجاوز الحصة' : a.per_tx_limit_ml && a.max_fill_ml > a.per_tx_limit_ml ? 'تجاوز حد التزويد' : use >= 0.9 ? 'قريبة من الحصة' : 'ضمن الحصة';
      return { ...a, remaining_ml: a.monthly_limit_ml ? a.monthly_limit_ml - a.drawn_ml : null, use_pct: use == null ? null : Math.round(use * 1000) / 10, state };
    });
  const sum = (k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
  return { month: m, rows, stats: { assets: rows.length, over: rows.filter((r) => r.state === 'تجاوز الحصة').length, near: rows.filter((r) => r.state === 'قريبة من الحصة').length,
    over_fill: rows.filter((r) => r.state === 'تجاوز حد التزويد').length, drawn_ml: sum('drawn_ml'), quota_ml: sum('monthly_limit_ml') } };
}

export function updateSettings(ctx, b) {
  const tol = Number(b.dist_tolerance_pct), hf = Number(b.high_consumption_factor);
  if (!(tol >= 0 && tol <= 10)) throw new HttpError(400, 'نسبة السماح من 0 إلى 10٪');
  if (!(hf >= 1 && hf <= 3)) throw new HttpError(400, 'مضاعف الاستهلاك المرتفع من 1 إلى 3');
  const c = q.get('SELECT settings_json FROM companies WHERE id = ?', ctx.companyId);
  q.run('UPDATE companies SET settings_json = ? WHERE id = ?', JSON.stringify({ ...JSON.parse(c.settings_json || '{}'), dist_tolerance_pct: tol, high_consumption_factor: hf }), ctx.companyId);
  audit(ctx, 'dist.settings', 'company', ctx.companyId, { tol, hf });
  return { ok: true };
}

export function setRefRate(ctx, assetId, rate) {
  const a = q.get('SELECT id FROM assets WHERE id = ? AND company_id = ?', assetId, ctx.companyId);
  if (!a) throw new HttpError(404, 'المعدة غير موجودة');
  const v = rate === '' || rate == null ? null : Number(rate);
  if (v != null && !(v > 0 && v < 500)) throw new HttpError(400, 'معدل مرجعي غير صالح');
  q.run('UPDATE assets SET ref_rate = ? WHERE id = ?', v, a.id);
  audit(ctx, 'asset.ref_rate', 'asset', a.id, { ref_rate: v });
  return { ok: true };
}
