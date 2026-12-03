// قوائم الأسطول بنمط موحد (إحصاءات + فلاتر + جدول + Excel)، رفع السائقين والمركبات من ملف، كود تفعيل السائق،
// وفواتير العميل بنمط فواتير الزكاة مع رمز QR (المرحلة الأولى: توليد الفاتورة)
import crypto from 'node:crypto';
import { q, tx, uid, now, audit, HttpError, L, ML } from '../db.js';
import { createSession, hashPassword, loginAttempt, loginIdOf, assertNotLocked, BLOCKED_COMPANY, COMPANY_BLOCKED_MSG } from '../auth.js';
import { PRODUCTS } from './documents.js';
import { ACTIVE_TRIP, TRIP_STATUS_AR } from './trips.js';
import * as OpsF from './opstatus.js';
import { assertSafeXlsx } from '../routes/_http.js';

const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const in30 = () => new Date(Date.now() + 33 * 864e5).toISOString().slice(0, 10);
const code6 = () => String(crypto.randomInt(100000, 1000000));
const newCode = (companyId) => { let c; do c = code6(); while (q.get('SELECT 1 FROM drivers WHERE company_id = ? AND activation_code = ?', companyId, c)); return c; };

/* ------------------------------------------------------------------ */
/* أدوات الملفات                                                        */
/* ------------------------------------------------------------------ */
/** يقرأ xlsx أو csv ويعيد صفوفًا بمفاتيح العناوين */
export async function readSheet(buf, filename = '', headerHint = null) {
  if (/\.xlsx$/i.test(filename) || (buf[0] === 0x50 && buf[1] === 0x4b)) {
    assertSafeXlsx(buf); // ليس ZIP أو قنبلة فك ضغط: يُرفض قبل exceljs
    const { default: ExcelJS } = await import('exceljs');
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
    const ws = wb.worksheets[0]; if (!ws) return [];
    let head = null; const rows = [];
    ws.eachRow({ includeEmpty: false }, (row, rowNo) => {
      const vals = row.values.slice(1).map((v) => (v && typeof v === 'object' ? (v instanceof Date ? v.toISOString().slice(0, 10) : v.text ?? v.result ?? '') : v ?? ''));
      if (!head) { if (headerHint ? vals.some((v) => String(v).replace(/\*/g, '').trim() === headerHint) : vals.some((v) => String(v).trim())) head = vals.map((v) => String(v).trim()); return; }
      if (vals.every((v) => String(v).trim() === '')) return;
      rows.push({ ...Object.fromEntries(head.map((h, i) => [h, vals[i] ?? ''])), ...(headerHint ? { __row: rowNo } : {}) });
    });
    return rows;
  }
  const text = buf.toString('utf8').replace(/^﻿/, '');
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const split = (l) => { const out = []; let cur = '', qd = false; for (const ch of l) { if (ch === '"') qd = !qd; else if (ch === ',' && !qd) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()); };
  const head = split(lines[0] || '');
  return lines.slice(1).map((l) => { const v = split(l); return Object.fromEntries(head.map((h, i) => [h, v[i] ?? ''])); });
}
const pick = (row, ...keys) => { for (const k of keys) { const hit = Object.keys(row).find((h) => h.replace(/\s/g, '').toLowerCase() === k.replace(/\s/g, '').toLowerCase()); if (hit && String(row[hit]).trim() !== '') return String(row[hit]).trim(); } return ''; };
const AR_DIGITS = (s) => String(s).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
export function normPhone(p) {
  let x = AR_DIGITS(p).replace(/[\s\-()]/g, '');
  if (x.startsWith('+966')) x = '0' + x.slice(4); else if (x.startsWith('00966')) x = '0' + x.slice(5); else if (x.startsWith('966')) x = '0' + x.slice(3); else if (/^5\d{8}$/.test(x)) x = '0' + x;
  return /^05\d{8}$/.test(x) ? x : null;
}
export function normDate(v) {
  const s = AR_DIGITS(String(v || '').trim()); if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if (/^\d{5}$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Number(s) * 864e5).toISOString().slice(0, 10); // رقم تاريخ Excel
  return 'invalid';
}
const PRODUCT_IN = { 'ديزل': 'diesel', diesel: 'diesel', 'بنزين 91': 'gasoline91', '91': 'gasoline91', gasoline91: 'gasoline91', 'بنزين 95': 'gasoline95', '95': 'gasoline95', gasoline95: 'gasoline95' };

async function template(columns, sample, note) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook(); wb.creator = 'هجوم';
  const ws = wb.addWorksheet('البيانات', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  const hr = ws.addRow(columns.map((c) => c[0])); hr.font = { bold: true, color: { argb: 'FFFFFFFF' } }; hr.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1240' } }; });
  for (const r of sample) ws.addRow(r);
  columns.forEach((c, i) => { ws.getColumn(i + 1).width = Math.max(16, c[0].length + 6); });
  const help = wb.addWorksheet('التعليمات', { views: [{ rightToLeft: true }] });
  help.addRow(['العمود', 'مطلوب', 'الشرح']).font = { bold: true };
  for (const c of columns) help.addRow([c[0], c[1] ? 'نعم' : 'لا', c[2]]);
  help.addRow([]); help.addRow([note]); help.getColumn(1).width = 22; help.getColumn(3).width = 70;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ------------------------------------------------------------------ */
/* السائقون                                                             */
/* ------------------------------------------------------------------ */
export const DRIVER_COLS = [['اسم السائق', true, 'الاسم الكامل كما في الرخصة'], ['رقم الجوال', true, '05XXXXXXXX أو +9665XXXXXXXX — يُستخدم مع كود التفعيل لدخول تطبيق السائق'],
  ['رقم الهوية', false, 'هوية وطنية أو إقامة (10 أرقام)'], ['رقم الرخصة', false, 'رقم رخصة القيادة'], ['تاريخ انتهاء الرخصة', false, 'YYYY-MM-DD أو DD/MM/YYYY'], ['الرقم الداخلي', false, 'رقم السائق لديكم']];
export const driversTemplate = () => template(DRIVER_COLS, [['محمد عبدالله القحطاني', '0551234567', '1012345678', 'L-120045', '2028-05-30', 'D-101'], ['خالد سعد الزهراني', '+966559876543', '', 'L-330912', '15/09/2027', '']],
  'يُرفض الصف إذا تكرر رقم الجوال أو الهوية أو الرخصة داخل الملف أو مع سائق مسجل. كل سائق جديد يحصل على كود تفعيل من 6 أرقام.');

export function driverList(ctx, f = {}) {
  const busy = new Set(q.all(`SELECT driver_id FROM trips WHERE carrier_id = ? AND status IN (${ACTIVE_TRIP.map(() => '?').join(',')}) AND driver_id IS NOT NULL`, ctx.companyId, ...ACTIVE_TRIP).map((x) => x.driver_id));
  let rows = q.all(`SELECT d.*, u.email, (SELECT COUNT(*) FROM trips t WHERE t.driver_id = d.id AND t.status IN ('delivered','under_review','closed')) trips_done,
      (SELECT v.plate FROM trips t JOIN vehicles v ON v.id = t.vehicle_id WHERE t.driver_id = d.id ORDER BY t.planned_start DESC LIMIT 1) last_plate,
      (SELECT t.number FROM trips t WHERE t.driver_id = d.id AND t.status IN (${ACTIVE_TRIP.map(() => '?').join(',')}) ORDER BY t.planned_start LIMIT 1) current_trip
    FROM drivers d LEFT JOIN users u ON u.id = d.user_id WHERE d.company_id = ? ORDER BY d.created_at DESC, d.name`, ...ACTIVE_TRIP, ctx.companyId)
    .map((d) => ({ ...d, ops_blockers: OpsF.assignBlockers('driver', d.id), license_state: !d.license_expiry ? 'missing' : d.license_expiry < today() ? 'expired' : d.license_expiry <= in30() ? 'expiring' : 'valid', on_trip: busy.has(d.id), activated: !!d.user_id }));
  const stats = { total: rows.length, active: rows.filter((d) => d.status === 'active').length, inactive: rows.filter((d) => d.status !== 'active').length, on_trip: rows.filter((d) => d.on_trip).length,
    not_activated: rows.filter((d) => !d.activated).length, license_issues: rows.filter((d) => ['expired', 'expiring', 'missing'].includes(d.license_state)).length };
  if (f.status) rows = rows.filter((d) => (f.status === 'on_trip' ? d.on_trip : f.status === 'not_activated' ? !d.activated : d.status === f.status));
  if (f.license) rows = rows.filter((d) => d.license_state === f.license);
  if (f.q) { const s = String(f.q).trim().toLowerCase(); rows = rows.filter((d) => [d.name, d.phone, d.license_no, d.national_id, d.internal_no, d.activation_code, d.last_plate].some((x) => x && String(x).toLowerCase().includes(s))); }
  if (f.from) rows = rows.filter((d) => (d.created_at || '') >= f.from);
  if (f.to) rows = rows.filter((d) => (d.created_at || '').slice(0, 10) <= f.to);
  return { stats, rows };
}

export function saveDriver(ctx, b, id) {
  const name = String(b.name || '').trim(); if (name.length < 3) throw new HttpError(400, 'اكتب اسم السائق');
  const phone = normPhone(b.phone || ''); if (!phone) throw new HttpError(400, 'رقم جوال سعودي غير صالح');
  const exp = normDate(b.license_expiry); if (exp === 'invalid') throw new HttpError(400, 'تاريخ انتهاء الرخصة غير صالح');
  const dup = q.get('SELECT name FROM drivers WHERE company_id = ? AND phone = ? AND id <> ?', ctx.companyId, phone, id || '');
  if (dup) throw new HttpError(409, `الجوال مسجل للسائق ${dup.name}`);
  if (id) {
    if (!q.get('SELECT 1 FROM drivers WHERE id = ? AND company_id = ?', id, ctx.companyId)) throw new HttpError(404, 'السائق غير موجود');
    q.run('UPDATE drivers SET name = ?, phone = ?, national_id = ?, license_no = ?, license_expiry = ?, internal_no = ? WHERE id = ?', name, phone, b.national_id || null, b.license_no || null, exp, b.internal_no || null, id);
    audit(ctx, 'driver.update', 'driver', id); return { id };
  }
  id = uid('drv_'); const code = newCode(ctx.companyId);
  q.run('INSERT INTO drivers(id,company_id,name,phone,national_id,license_no,license_expiry,internal_no,activation_code,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)', id, ctx.companyId, name, phone, b.national_id || null, b.license_no || null, exp, b.internal_no || null, code, now());
  audit(ctx, 'driver.create', 'driver', id); return { id, activation_code: code };
}

export function setDriverStatus(ctx, id, status) {
  const d = q.get('SELECT * FROM drivers WHERE id = ? AND company_id = ?', id, ctx.companyId);
  if (!d) throw new HttpError(404, 'السائق غير موجود');
  if (!['active', 'suspended'].includes(status)) throw new HttpError(400, 'حالة غير صالحة');
  if (status === 'suspended' && q.get(`SELECT 1 FROM trips WHERE driver_id = ? AND status IN (${ACTIVE_TRIP.map(() => '?').join(',')})`, id, ...ACTIVE_TRIP)) throw new HttpError(409, 'السائق مسند لرحلة نشطة — أعد الإسناد أولًا');
  q.run('UPDATE drivers SET status = ? WHERE id = ?', status, id);
  if (status === 'suspended' && d.user_id) q.run("DELETE FROM sessions WHERE membership_id IN (SELECT id FROM memberships WHERE user_id = ? AND company_id = ? AND role = 'driver')", d.user_id, ctx.companyId);
  audit(ctx, 'driver.' + status, 'driver', id); return { ok: true };
}

export function deleteDriver(ctx, id) {
  const d = q.get('SELECT * FROM drivers WHERE id = ? AND company_id = ?', id, ctx.companyId);
  if (!d) throw new HttpError(404, 'السائق غير موجود');
  if (q.get('SELECT 1 FROM trips WHERE driver_id = ?', id)) throw new HttpError(409, 'للسائق رحلات مسجلة — أوقفه بدل الحذف للحفاظ على السجل');
  q.run('DELETE FROM drivers WHERE id = ?', id); audit(ctx, 'driver.delete', 'driver', id, { name: d.name }); return { ok: true };
}

export function regenerateCode(ctx, id) {
  const d = q.get('SELECT * FROM drivers WHERE id = ? AND company_id = ?', id, ctx.companyId);
  if (!d) throw new HttpError(404, 'السائق غير موجود');
  const c = newCode(ctx.companyId); q.run('UPDATE drivers SET activation_code = ? WHERE id = ?', c, id);
  // إعادة الإصدار تعني غالبًا أن الكود القديم تسرّب: الكود القديم لا يعمل بعدها، وتُنهى جلسات السائق المفتوحة به
  if (d.user_id) q.run("DELETE FROM sessions WHERE membership_id IN (SELECT id FROM memberships WHERE user_id = ? AND company_id = ? AND role = 'driver')", d.user_id, ctx.companyId);
  audit(ctx, 'driver.code', 'driver', id); return { activation_code: c };
}

/** فحص ملف السائقين: كل صف بحالته (جديد/مكرر/خطأ) قبل الاعتماد */
export function checkDrivers(ctx, rows) {
  const seen = { phone: new Map(), nid: new Map(), lic: new Map() };
  const out = rows.map((r, i) => {
    const d = { name: pick(r, 'اسم السائق', 'الاسم', 'name'), phone_raw: pick(r, 'رقم الجوال', 'الجوال', 'phone'), national_id: AR_DIGITS(pick(r, 'رقم الهوية', 'الهوية', 'national_id')), license_no: pick(r, 'رقم الرخصة', 'الرخصة', 'license_no'),
      license_expiry_raw: pick(r, 'تاريخ انتهاء الرخصة', 'انتهاء الرخصة', 'license_expiry'), internal_no: pick(r, 'الرقم الداخلي', 'internal_no') };
    const errors = [];
    if (d.name.length < 3) errors.push('الاسم مطلوب');
    d.phone = normPhone(d.phone_raw); if (!d.phone) errors.push('رقم جوال غير صالح');
    if (d.national_id && !/^[12]\d{9}$/.test(d.national_id)) errors.push('رقم الهوية 10 أرقام يبدأ بـ1 أو 2');
    d.license_expiry = normDate(d.license_expiry_raw); if (d.license_expiry === 'invalid') { errors.push('تاريخ الرخصة غير مفهوم'); d.license_expiry = null; }
    const warnings = []; if (d.license_expiry && d.license_expiry < today()) warnings.push('الرخصة منتهية — يُضاف موقوفًا عن الإسناد حتى التجديد');
    for (const [k, v, label] of [['phone', d.phone, 'الجوال'], ['nid', d.national_id, 'الهوية'], ['lic', d.license_no, 'الرخصة']]) {
      if (!v) continue;
      if (seen[k].has(v)) errors.push(`${label} مكرر في الصف ${seen[k].get(v)}`); else seen[k].set(v, i + 2);
    }
    const ex = (d.phone && q.get('SELECT name FROM drivers WHERE company_id = ? AND phone = ?', ctx.companyId, d.phone)) || (d.national_id && q.get('SELECT name FROM drivers WHERE company_id = ? AND national_id = ?', ctx.companyId, d.national_id)) || (d.license_no && q.get('SELECT name FROM drivers WHERE company_id = ? AND license_no = ?', ctx.companyId, d.license_no));
    return { row: i + 2, data: d, errors, warnings, status: errors.length ? 'error' : ex ? 'duplicate' : 'new', existing: ex?.name || null };
  });
  return { rows: out, summary: { total: out.length, new: out.filter((r) => r.status === 'new').length, duplicate: out.filter((r) => r.status === 'duplicate').length, error: out.filter((r) => r.status === 'error').length } };
}

export function importDrivers(ctx, rows) {
  const chk = checkDrivers(ctx, rows);
  return tx(() => {
    const created = [];
    for (const r of chk.rows.filter((x) => x.status === 'new')) {
      const id = uid('drv_'), code = newCode(ctx.companyId), d = r.data;
      q.run('INSERT INTO drivers(id,company_id,name,phone,national_id,license_no,license_expiry,internal_no,activation_code,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        id, ctx.companyId, d.name, d.phone, d.national_id || null, d.license_no || null, d.license_expiry, d.internal_no || null, code, d.license_expiry && d.license_expiry < today() ? 'suspended' : 'active', now());
      created.push({ id, name: d.name, phone: d.phone, activation_code: code });
    }
    audit(ctx, 'driver.import', 'company', ctx.companyId, { created: created.length, skipped: chk.rows.length - created.length });
    return { ...chk.summary, created };
  });
}

/** دخول السائق بالجوال وكود التفعيل (أول مرة ينشئ حسابه تلقائيًا) */
export function driverLogin(b) {
  const phone = normPhone(b.phone || ''), code = AR_DIGITS(String(b.code || '').trim());
  if (!phone || !/^\d{6}$/.test(code)) throw new HttpError(400, 'أدخل رقم الجوال وكود التفعيل المكون من 6 أرقام');
  // الحماية من التخمين: 5 محاولات فاشلة لكل جوال و30 لكل عنوان خلال 15 دقيقة
  assertNotLocked({ email: phone, method: 'driver_code' });
  const d = q.get("SELECT d.*, c.status company_status, c.is_demo FROM drivers d JOIN companies c ON c.id = d.company_id WHERE d.phone = ? AND d.activation_code = ?", phone, code);
  if (!d) { loginAttempt({ email: phone, method: 'driver_code', result: 'failed', reason: 'الجوال أو الكود غير صحيح' }); throw new HttpError(401, 'الجوال أو كود التفعيل غير صحيح'); }
  if (BLOCKED_COMPANY.includes(d.company_status)) { loginAttempt({ email: phone, userId: d.user_id, companyId: d.company_id, method: 'driver_code', result: 'failed', reason: 'حساب الشركة موقوف' }); throw new HttpError(403, COMPANY_BLOCKED_MSG); }
  if (process.env.FUELAPP_ENV === 'production' && d.is_demo) { loginAttempt({ email: phone, userId: d.user_id, companyId: d.company_id, method: 'driver_code', result: 'failed', reason: 'حساب عرض تجريبي في بيئة التشغيل' }); throw new HttpError(403, 'حسابات العرض التجريبي غير متاحة في بيئة التشغيل'); }
  if (d.status !== 'active') { loginAttempt({ email: phone, userId: d.user_id, companyId: d.company_id, method: 'driver_code', result: 'failed', reason: 'السائق موقوف' }); throw new HttpError(403, 'حسابك موقوف لدى شركة النقل'); }
  return tx(() => {
    let userId = d.user_id;
    if (!userId) {
      userId = uid('usr_');
      q.run('INSERT INTO users(id,name,email,phone,password_hash) VALUES (?,?,?,?,?)', userId, d.name, `driver.${d.id}@drivers.fuelapp.local`, phone, hashPassword(crypto.randomBytes(24).toString('hex')));
      q.run('UPDATE drivers SET user_id = ? WHERE id = ?', userId, d.id);
    }
    let m = q.get("SELECT id FROM memberships WHERE user_id = ? AND company_id = ? AND role = 'driver'", userId, d.company_id);
    if (!m) { const mid = uid('mem_'); q.run("INSERT INTO memberships(id,user_id,company_id,role,created_at) VALUES (?,?,?,'driver',?)", mid, userId, d.company_id, now()); m = { id: mid }; }
    audit({ userId, companyId: d.company_id, role: 'driver' }, 'auth.driver_code', 'driver', d.id);
    const token = createSession(userId, m.id, { kind: 'driver' });
    loginAttempt({ email: phone, userId, companyId: d.company_id, method: 'driver_code', result: 'success', loginId: loginIdOf(token) });
    return { token };
  });
}

/* ------------------------------------------------------------------ */
/* المركبات                                                             */
/* ------------------------------------------------------------------ */
export const VEHICLE_COLS = [['لوحة المركبة', true, 'مثال: أ ب ج 1234'], ['السعة باللتر', true, 'من 1,000 إلى 60,000'], ['نوع الوقود', true, 'ديزل أو بنزين 91 أو بنزين 95 — أكثر من نوع مفصول بفاصلة'],
  ['انتهاء الوثائق', false, 'أقرب تاريخ انتهاء للاستمارة أو التأمين أو التشغيل'], ['نوع المركبة', false, 'صهريج، صهريج مقطورة...'], ['الماركة', false, ''], ['الموديل', false, ''], ['الرقم الداخلي', false, 'رقم المركبة لديكم']];
export const vehiclesTemplate = () => template(VEHICLE_COLS, [['أ ب ج 4512', '36000', 'ديزل', '2027-12-31', 'صهريج مقطورة', 'مرسيدس', 'أكتروس', 'T-01'], ['د ر س 7781', '32000', 'ديزل، بنزين 91', '30/06/2027', 'صهريج', 'فولفو', 'FH', '']],
  'يُرفض الصف إذا تكررت اللوحة داخل الملف أو مع مركبة مسجلة.');

export function vehicleList(ctx, f = {}) {
  const live = Object.fromEntries(q.all(`SELECT vehicle_id, number FROM trips WHERE carrier_id = ? AND status IN (${ACTIVE_TRIP.map(() => '?').join(',')}) AND vehicle_id IS NOT NULL`, ctx.companyId, ...ACTIVE_TRIP).map((x) => [x.vehicle_id, x.number]));
  let rows = q.all(`SELECT v.*, (SELECT COUNT(*) FROM trips t WHERE t.vehicle_id = v.id AND t.status IN ('delivered','under_review','closed')) trips_done,
      (SELECT COALESCE(SUM(st.delivered_ml),0) FROM trips t JOIN trip_stops st ON st.trip_id = t.id WHERE t.vehicle_id = v.id) delivered_ml FROM vehicles v WHERE v.company_id = ? ORDER BY v.created_at DESC, v.plate`, ctx.companyId)
    .map((v) => ({ ...v, products_ar: v.products.split(',').map((p) => PRODUCTS[p] || p).join('، '), docs_state: !v.docs_valid_until ? 'missing' : v.docs_valid_until < today() ? 'expired' : v.docs_valid_until <= in30() ? 'expiring' : 'valid', current_trip: live[v.id] || null, ops_blockers: OpsF.assignBlockers('vehicle', v.id) }));
  const stats = { total: rows.length, active: rows.filter((v) => v.status === 'active').length, inactive: rows.filter((v) => v.status !== 'active').length, on_trip: rows.filter((v) => v.current_trip).length,
    docs_issues: rows.filter((v) => ['expired', 'expiring', 'missing'].includes(v.docs_state)).length, capacity_ml: rows.filter((v) => v.status === 'active').reduce((a, v) => a + v.capacity_ml, 0) };
  if (f.status) rows = rows.filter((v) => (f.status === 'on_trip' ? v.current_trip : v.status === f.status));
  if (f.product) rows = rows.filter((v) => v.products.split(',').includes(f.product));
  if (f.docs) rows = rows.filter((v) => v.docs_state === f.docs);
  if (f.q) { const s = String(f.q).trim().toLowerCase(); rows = rows.filter((v) => [v.plate, v.internal_no, v.make, v.model, v.vehicle_type].some((x) => x && String(x).toLowerCase().includes(s))); }
  return { stats, rows };
}

function vehicleData(r) {
  const errors = [];
  const plate = String(r.plate || '').replace(/\s+/g, ' ').trim(); if (plate.length < 4) errors.push('اللوحة مطلوبة');
  const cap = Number(AR_DIGITS(String(r.capacity_liters || '')).replace(/,/g, '')); if (!(cap >= 1000 && cap <= 60000)) errors.push('السعة من 1,000 إلى 60,000 لتر');
  const products = [...new Set(String(r.products || '').split(/[،,]/).map((x) => PRODUCT_IN[x.trim().toLowerCase()] || PRODUCT_IN[x.trim()]).filter(Boolean))];
  if (!products.length) errors.push('نوع الوقود غير معروف');
  const docs = normDate(r.docs_valid_until); if (docs === 'invalid') errors.push('تاريخ الوثائق غير مفهوم');
  return { data: { plate, capacity_liters: cap, products, docs_valid_until: docs === 'invalid' ? null : docs, vehicle_type: r.vehicle_type || null, make: r.make || null, model: r.model || null, internal_no: r.internal_no || null }, errors };
}

export function saveVehicle(ctx, b, id) {
  const { data: v, errors } = vehicleData({ ...b, products: Array.isArray(b.products) ? b.products.map((p) => PRODUCTS[p] || p).join(',') : b.products });
  if (errors.length) throw new HttpError(400, errors.join('، '));
  if (q.get('SELECT 1 FROM vehicles WHERE company_id = ? AND plate = ? AND id <> ?', ctx.companyId, v.plate, id || '')) throw new HttpError(409, 'اللوحة مسجلة مسبقًا');
  if (id) {
    if (!q.get('SELECT 1 FROM vehicles WHERE id = ? AND company_id = ?', id, ctx.companyId)) throw new HttpError(404, 'المركبة غير موجودة');
    q.run('UPDATE vehicles SET plate = ?, capacity_ml = ?, products = ?, docs_valid_until = ?, vehicle_type = ?, make = ?, model = ?, internal_no = ? WHERE id = ?', v.plate, ML(v.capacity_liters), v.products.join(','), v.docs_valid_until, v.vehicle_type, v.make, v.model, v.internal_no, id);
    audit(ctx, 'vehicle.update', 'vehicle', id); return { id };
  }
  id = uid('veh_');
  q.run('INSERT INTO vehicles(id,company_id,plate,capacity_ml,products,docs_valid_until,vehicle_type,make,model,internal_no,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, ctx.companyId, v.plate, ML(v.capacity_liters), v.products.join(','), v.docs_valid_until, v.vehicle_type, v.make, v.model, v.internal_no, now());
  audit(ctx, 'vehicle.create', 'vehicle', id); return { id };
}

export function bulkVehicleStatus(ctx, ids, status) {
  if (!['active', 'maintenance', 'suspended'].includes(status)) throw new HttpError(400, 'حالة غير صالحة');
  if (!Array.isArray(ids) || !ids.length) throw new HttpError(400, 'اختر مركبة واحدة على الأقل');
  return tx(() => {
    let n = 0; const blocked = [];
    for (const id of ids) {
      const v = q.get('SELECT * FROM vehicles WHERE id = ? AND company_id = ?', id, ctx.companyId); if (!v) continue;
      if (status !== 'active' && q.get(`SELECT 1 FROM trips WHERE vehicle_id = ? AND status IN (${ACTIVE_TRIP.map(() => '?').join(',')})`, id, ...ACTIVE_TRIP)) { blocked.push(v.plate); continue; }
      q.run('UPDATE vehicles SET status = ? WHERE id = ?', status, id); n++;
    }
    audit(ctx, 'vehicle.bulk_status', 'company', ctx.companyId, { status, n, blocked });
    return { updated: n, blocked };
  });
}

export function deleteVehicle(ctx, id) {
  const v = q.get('SELECT * FROM vehicles WHERE id = ? AND company_id = ?', id, ctx.companyId);
  if (!v) throw new HttpError(404, 'المركبة غير موجودة');
  if (q.get('SELECT 1 FROM trips WHERE vehicle_id = ?', id)) throw new HttpError(409, 'للمركبة رحلات مسجلة — أوقفها بدل الحذف للحفاظ على السجل');
  q.run('DELETE FROM vehicles WHERE id = ?', id); audit(ctx, 'vehicle.delete', 'vehicle', id, { plate: v.plate }); return { ok: true };
}

export function checkVehicles(ctx, rows) {
  const seen = new Map();
  const out = rows.map((r, i) => {
    const { data, errors } = vehicleData({ plate: pick(r, 'لوحة المركبة', 'اللوحة', 'plate'), capacity_liters: pick(r, 'السعة باللتر', 'السعة', 'capacity_liters'), products: pick(r, 'نوع الوقود', 'الوقود', 'products'),
      docs_valid_until: pick(r, 'انتهاء الوثائق', 'docs_valid_until'), vehicle_type: pick(r, 'نوع المركبة', 'vehicle_type'), make: pick(r, 'الماركة', 'make'), model: pick(r, 'الموديل', 'model'), internal_no: pick(r, 'الرقم الداخلي', 'internal_no') });
    if (data.plate) { if (seen.has(data.plate)) errors.push(`اللوحة مكررة في الصف ${seen.get(data.plate)}`); else seen.set(data.plate, i + 2); }
    const ex = data.plate && q.get('SELECT plate FROM vehicles WHERE company_id = ? AND plate = ?', ctx.companyId, data.plate);
    const warnings = data.docs_valid_until && data.docs_valid_until < today() ? ['الوثائق منتهية — تُضاف موقوفة حتى التجديد'] : [];
    return { row: i + 2, data: { ...data, products_ar: data.products.map((p) => PRODUCTS[p]).join('، ') }, errors, warnings, status: errors.length ? 'error' : ex ? 'duplicate' : 'new', existing: ex?.plate || null };
  });
  return { rows: out, summary: { total: out.length, new: out.filter((r) => r.status === 'new').length, duplicate: out.filter((r) => r.status === 'duplicate').length, error: out.filter((r) => r.status === 'error').length } };
}

export function importVehicles(ctx, rows) {
  const chk = checkVehicles(ctx, rows);
  return tx(() => {
    let n = 0; const items = [];
    for (const r of chk.rows.filter((x) => x.status === 'new')) {
      const v = r.data; items.push({ ref: v.plate, after: { 'اللوحة': v.plate, 'السعة (لتر)': v.capacity_liters, 'الوقود': v.products.join('، ') } });
      q.run('INSERT INTO vehicles(id,company_id,plate,capacity_ml,products,docs_valid_until,vehicle_type,make,model,internal_no,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', uid('veh_'), ctx.companyId, v.plate, ML(v.capacity_liters), v.products.join(','), v.docs_valid_until, v.vehicle_type, v.make, v.model, v.internal_no,
        v.docs_valid_until && v.docs_valid_until < today() ? 'suspended' : 'active', now());
      n++;
    }
    audit(ctx, 'vehicle.import', 'company', ctx.companyId, { created: n });
    return { ...chk.summary, created: n, created_items: items };
  });
}

/* ------------------------------------------------------------------ */
/* الفواتير بنمط فواتير الزكاة                                           */
/* ------------------------------------------------------------------ */
const INV_STATUS = (i) => (i.status === 'paid' ? 'مسددة' : i.status === 'void' ? 'ملغاة' : i.due_at && i.due_at < now() ? 'متأخرة' : i.status === 'partially_paid' ? 'مسددة جزئيًا' : 'صادرة');
export function invoiceList(ctx, f = {}) {
  const where = ['i.client_id = ?']; const p = [ctx.companyId];
  if (f.from) { where.push('i.issued_at >= ?'); p.push(new Date(f.from + 'T00:00:00+03:00').toISOString()); }
  if (f.to) { where.push('i.issued_at <= ?'); p.push(new Date(f.to + 'T23:59:59+03:00').toISOString()); }
  if (f.carrier_id) { where.push('i.carrier_id = ?'); p.push(f.carrier_id); }
  let rows = q.all(`SELECT i.*, t.number trip_number, o.number order_number, o.payment_method, ca.name_ar carrier_name, pr.code project_code, b.name branch_name
    FROM invoices i JOIN trips t ON t.id = i.trip_id JOIN orders o ON o.id = i.order_id JOIN companies ca ON ca.id = i.carrier_id LEFT JOIN projects pr ON pr.id = o.project_id LEFT JOIN branches b ON b.id = pr.branch_id
    WHERE ${where.join(' AND ')} ORDER BY i.issued_at DESC`, ...p)
    .filter((i) => ctx.inScope(q.get('SELECT project_id FROM orders WHERE id = ?', i.order_id).project_id))
    .map((i) => ({ ...i, invoice_type: 'فاتورة ضريبية', document_type: 'نقل وقود', before_vat_halalas: i.transport_halalas + i.platform_fee_halalas, status_ar: INV_STATUS(i), payment_ar: { wallet: 'المحفظة', credit: 'آجل' }[i.payment_method] || 'فاتورة' }));
  if (f.status) rows = rows.filter((i) => i.status_ar === f.status);
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  return { stats: { count: rows.length, before_vat_halalas: sum('before_vat_halalas'), vat_halalas: sum('vat_halalas'), total_halalas: sum('total_halalas'), outstanding_halalas: rows.reduce((a, r) => a + r.total_halalas - r.paid_halalas, 0) }, rows,
    carriers: q.all('SELECT DISTINCT ca.id, ca.name_ar FROM invoices i JOIN companies ca ON ca.id = i.carrier_id WHERE i.client_id = ? ORDER BY ca.name_ar', ctx.companyId) };
}

/** رمز QR بصيغة TLV (اسم البائع، الرقم الضريبي، الوقت، الإجمالي، الضريبة) مرمّز Base64 */
export function zatcaTlv(seller, vat, at, total, tax) {
  const parts = [seller, vat, at, total, tax].map((v, i) => { const b = Buffer.from(String(v), 'utf8'); return Buffer.concat([Buffer.from([i + 1, b.length]), b]); });
  return Buffer.concat(parts).toString('base64');
}

export async function invoiceHtml(ctx, id) {
  const i = q.get(`SELECT i.*, t.number trip_number, o.number order_number, o.product, o.project_id, cl.name_ar client_name, cl.vat_number client_vat, cl.cr_number client_cr, cl.city client_city, ca.name_ar carrier_name,
      (SELECT COALESCE(SUM(delivered_ml),0) FROM trip_stops WHERE trip_id = t.id) delivered_ml FROM invoices i JOIN trips t ON t.id = i.trip_id JOIN orders o ON o.id = i.order_id
      JOIN companies cl ON cl.id = i.client_id JOIN companies ca ON ca.id = i.carrier_id WHERE i.id = ?`, id);
  const allowed = i && ((i.client_id === ctx.companyId && ctx.inScope(i.project_id) && (ctx.can('finance.view') || ctx.can('order.view'))) || ctx.can('platform.finance'));
  if (!allowed) throw new HttpError(404, 'الفاتورة غير موجودة');
  const seller = q.get("SELECT name_ar, vat_number, cr_number, city FROM companies WHERE type = 'platform' ORDER BY rowid LIMIT 1") || { name_ar: 'هجوم' };
  const sar = (h) => (h / 100).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const tlv = zatcaTlv(seller.name_ar, seller.vat_number || '-', new Date(i.issued_at).toISOString(), sar(i.total_halalas).replace(/,/g, ''), sar(i.vat_halalas).replace(/,/g, ''));
  const { default: QR } = await import('qrcode');
  const qr = await QR.toString(tlv, { type: 'svg', margin: 1, width: 150 });
  const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const dt = (x) => new Date(x).toLocaleString('ar-SA-u-nu-latn-ca-gregory', { timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short' });
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>فاتورة ضريبية ${esc(i.number)}</title>
<style>@font-face{font-family:'Readex Pro';font-weight:160 700;font-display:swap;src:url(/fonts/readex-pro-arabic-wght-normal.woff2) format('woff2');unicode-range:U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE70-FEFC}@font-face{font-family:'Readex Pro';font-weight:160 700;font-display:swap;src:url(/fonts/readex-pro-latin-wght-normal.woff2) format('woff2')}body{font-family:'Readex Pro',system-ui,Tahoma,sans-serif;margin:0;background:#f3f4f9;color:#14163a}.page{max-width:820px;margin:24px auto;background:#fff;border-radius:14px;padding:32px;box-shadow:0 4px 24px rgba(0,0,40,.08)}
h1{margin:0;font-size:22px;color:#0b1240}.muted{color:#6b6f8e;font-size:13px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:20px 0}.box{border:1px solid #e3e5f0;border-radius:10px;padding:12px 14px;font-size:13px;line-height:1.9}
table{width:100%;border-collapse:collapse;font-size:13px;margin-top:8px}th{background:#0b1240;color:#fff;padding:9px;text-align:right}td{padding:9px;border-bottom:1px solid #eceef6}.num{direction:ltr;text-align:left;font-variant-numeric:tabular-nums}
.tot td{font-weight:700}.grand td{font-size:16px;color:#0b1240;font-weight:800}.head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}.qr svg{width:130px;height:130px}
.bar{display:flex;gap:8px;justify-content:center;margin:16px}.bar button{padding:9px 18px;border-radius:9px;border:1px solid #0b1240;background:#0b1240;color:#fff;font:inherit;cursor:pointer}@media print{body{background:#fff}.page{box-shadow:none;margin:0}.bar{display:none}}</style></head>
<body><div class="bar"><button onclick="print()">طباعة / حفظ PDF</button></div><div class="page">
<div class="head"><div><h1>فاتورة ضريبية</h1><div class="muted">Tax Invoice</div><div style="margin-top:10px;font-size:14px"><b>رقم الفاتورة:</b> <span class="num">${esc(i.number)}</span><br><b>تاريخ الإصدار:</b> ${dt(i.issued_at)}<br><b>تاريخ الاستحقاق:</b> ${i.due_at ? dt(i.due_at) : '—'}</div></div><div class="qr">${qr}</div></div>
<div class="grid"><div class="box"><b>البائع</b><br>${esc(seller.name_ar)}<br>الرقم الضريبي: <span class="num">${esc(seller.vat_number || '—')}</span><br>السجل التجاري: <span class="num">${esc(seller.cr_number || '—')}</span><br>${esc(seller.city || '')}</div>
<div class="box"><b>المشتري</b><br>${esc(i.client_name)}<br>الرقم الضريبي: <span class="num">${esc(i.client_vat || '—')}</span><br>السجل التجاري: <span class="num">${esc(i.client_cr || '—')}</span><br>${esc(i.client_city || '')}</div></div>
<table><thead><tr><th>البيان</th><th>الكمية</th><th class="num">المبلغ قبل الضريبة</th><th class="num">نسبة الضريبة</th><th class="num">الضريبة</th><th class="num">الإجمالي</th></tr></thead><tbody>
<tr><td>نقل وقود (${esc(PRODUCTS[i.product] || i.product)}) — الرحلة ${esc(i.trip_number)} — الناقل ${esc(i.carrier_name)}</td><td class="num">${L(i.delivered_ml).toLocaleString('en')} لتر</td><td class="num">${sar(i.transport_halalas)}</td><td class="num">15%</td><td class="num">${sar(Math.round(i.transport_halalas * 0.15))}</td><td class="num">${sar(i.transport_halalas + Math.round(i.transport_halalas * 0.15))}</td></tr>
<tr><td>رسوم خدمة المنصة — الطلب ${esc(i.order_number)}</td><td class="num">1</td><td class="num">${sar(i.platform_fee_halalas)}</td><td class="num">15%</td><td class="num">${sar(i.vat_halalas - Math.round(i.transport_halalas * 0.15))}</td><td class="num">${sar(i.platform_fee_halalas + i.vat_halalas - Math.round(i.transport_halalas * 0.15))}</td></tr>
<tr class="tot"><td colspan="5">الإجمالي قبل الضريبة</td><td class="num">${sar(i.transport_halalas + i.platform_fee_halalas)}</td></tr>
<tr class="tot"><td colspan="5">ضريبة القيمة المضافة 15%</td><td class="num">${sar(i.vat_halalas)}</td></tr>
<tr class="grand"><td colspan="5">الإجمالي شامل الضريبة (ريال)</td><td class="num">${sar(i.total_halalas)}</td></tr></tbody></table>
<p class="muted" style="margin-top:18px">المدفوع: ${sar(i.paid_halalas)} ر.س · الحالة: ${INV_STATUS(i)}. رمز QR بصيغة المرحلة الأولى (التوليد). الربط مع منصة فاتورة (المرحلة الثانية) يتطلب تسجيل وحدة الفوترة لدى هيئة الزكاة والضريبة والجمارك.</p>
</div></body></html>`;
}
