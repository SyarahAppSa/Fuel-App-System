import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');
export const UPLOAD_DIR = process.env.FUELAPP_UPLOADS || path.join(ROOT, 'uploads');

let db;

export function openDb(file = process.env.FUELAPP_DB || path.join(ROOT, 'data', 'fuelapp.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  migrate(db);
  return db;
}

/** ترحيل قواعد البيانات القائمة: أعمدة أُضيفت بعد الإصدار الأول */
function migrate(d) {
  const cols = (t) => d.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  // دور «موظف دعم هجوم»: توسيع قيد الأدوار في جدول العضويات (إعادة بناء الجدول بنفس البيانات)
  const msql = d.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'memberships'").get()?.sql || '';
  if (msql && !msql.includes('platform_support')) {
    d.exec('PRAGMA foreign_keys = OFF');
    try {
      d.exec('BEGIN');
      d.exec(msql.replace(/CREATE TABLE (IF NOT EXISTS )?"?memberships"?/, 'CREATE TABLE memberships_new').replace("'platform_reviewer',", "'platform_reviewer','platform_support',"));
      d.exec('INSERT INTO memberships_new SELECT * FROM memberships; DROP TABLE memberships; ALTER TABLE memberships_new RENAME TO memberships;');
      d.exec('COMMIT');
    } catch (e) { d.exec('ROLLBACK'); throw e; } finally { d.exec('PRAGMA foreign_keys = ON'); }
  }
  // أدوار أُضيفت لاحقًا: توسيع قيد الأدوار (إعادة بناء الجدول بنفس البيانات)
  const msql2 = d.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'memberships'").get()?.sql || '';
  const needRoles = ['hr_officer', 'employee', 'storekeeper', 'line_manager'].filter((r) => !msql2.includes(`'${r}'`));
  if (msql2 && needRoles.length) {
    d.exec('PRAGMA foreign_keys = OFF');
    try {
      d.exec('BEGIN');
      d.exec(msql2.replace(/CREATE TABLE (IF NOT EXISTS )?"?memberships"?/, 'CREATE TABLE memberships_new').replace("'supplier_admin'", "'supplier_admin'," + needRoles.map((r) => `'${r}'`).join(',')));
      d.exec('INSERT INTO memberships_new SELECT * FROM memberships; DROP TABLE memberships; ALTER TABLE memberships_new RENAME TO memberships;');
      d.exec('COMMIT');
    } catch (e) { d.exec('ROLLBACK'); throw e; } finally { d.exec('PRAGMA foreign_keys = ON'); }
  }
  if (d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'cx_assets'").get() && !cols('cx_assets').includes('import_batch')) d.exec('ALTER TABLE cx_assets ADD COLUMN import_batch TEXT');
  if (!cols('sessions').includes('restricted')) d.exec('ALTER TABLE sessions ADD COLUMN restricted TEXT');
  for (const c of ['source_json TEXT', 'referral_code TEXT', 'referred_by TEXT']) if (!cols('companies').includes(c.split(' ')[0])) d.exec(`ALTER TABLE companies ADD COLUMN ${c}`);
  if (d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'referrals'").get() && !cols('referrals').includes('reward_pct')) d.exec('ALTER TABLE referrals ADD COLUMN reward_pct INTEGER');
  if (!cols('orders').includes('promo_code')) d.exec('ALTER TABLE orders ADD COLUMN promo_code TEXT');
  if (!cols('invoices').includes('discount_halalas')) d.exec('ALTER TABLE invoices ADD COLUMN discount_halalas INTEGER NOT NULL DEFAULT 0');
  // تغيير الهوية إلى «هجوم»: اسم الشركة المشغّلة، أسماء مستخدميها، ومقالات المساعد (آمن للتكرار)
  if (d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'help_articles'").get()) {
    d.exec(`UPDATE companies SET name_ar = replace(name_ar, 'فيول آب', 'هجوم'), name_en = replace(COALESCE(name_en,''), 'Fuel App', 'Hojoom') WHERE type = 'platform' AND (name_ar LIKE '%فيول آب%' OR name_en LIKE '%Fuel App%')`);
    d.exec(`UPDATE users SET name = replace(name, 'فيول آب', 'هجوم') WHERE name LIKE '%فيول آب%'`);
    d.exec(`UPDATE help_articles SET title = replace(title, 'فيول آب', 'هجوم'), body = replace(body, 'فيول آب', 'هجوم') WHERE title LIKE '%فيول آب%' OR body LIKE '%فيول آب%'`);
    d.exec(`UPDATE platform_bank_accounts SET beneficiary = replace(beneficiary, 'فيول آب', 'هجوم') WHERE beneficiary LIKE '%فيول آب%'`);
  }
  const oc = cols('orders');
  for (const c of ['contract_id', 'contract_rate_id', 'package_id', 'reservation_id', 'quote_request_id']) if (!oc.includes(c)) d.exec(`ALTER TABLE orders ADD COLUMN ${c} TEXT`);
  const sc = cols('sites');
  for (const c of ['gate_lat REAL', 'gate_lng REAL', 'receiving_hours TEXT', 'receiving_days TEXT', 'access_updated_at TEXT', 'access_updated_by TEXT']) if (!sc.includes(c.split(' ')[0])) d.exec(`ALTER TABLE sites ADD COLUMN ${c}`);
  if (!cols('companies').includes('logo_file_id')) d.exec('ALTER TABLE companies ADD COLUMN logo_file_id TEXT');
  if (!cols('sites').includes('max_trucks_per_hour')) d.exec('ALTER TABLE sites ADD COLUMN max_trucks_per_hour INTEGER NOT NULL DEFAULT 2');
  const tsc = cols('trip_stops');
  for (const c of ['slot_start TEXT', 'slot_set_by TEXT']) if (!tsc.includes(c.split(' ')[0])) d.exec(`ALTER TABLE trip_stops ADD COLUMN ${c}`);
  const tc = cols('tanks');
  for (const c of ['mobile INTEGER NOT NULL DEFAULT 0', 'plate TEXT']) if (!tc.includes(c.split(' ')[0])) d.exec(`ALTER TABLE tanks ADD COLUMN ${c}`);
  const fc = cols('fuelings');
  for (const c of ['dist_trip_id TEXT', 'receiver_name TEXT', 'receiver_staff_no TEXT']) if (!fc.includes(c.split(' ')[0])) d.exec(`ALTER TABLE fuelings ADD COLUMN ${c}`);
  d.exec('CREATE INDEX IF NOT EXISTS ix_fuelings_dist ON fuelings(dist_trip_id)');
  if (!cols('assets').includes('ref_rate')) d.exec('ALTER TABLE assets ADD COLUMN ref_rate REAL');
  if (!cols('support_sessions').includes('access_id')) { d.exec('ALTER TABLE support_sessions ADD COLUMN access_id TEXT'); d.exec("ALTER TABLE support_sessions ADD COLUMN perms_json TEXT"); }
  { const wt = cols('wallet_topups'); for (const c of ['bank_account_id', 'transfer_date', 'receipt_path', 'receipt_name', 'receipt_type']) if (!wt.includes(c)) d.exec(`ALTER TABLE wallet_topups ADD COLUMN ${c} TEXT`); }
  if (!cols('notifications').includes('user_id')) d.exec('ALTER TABLE notifications ADD COLUMN user_id TEXT');
  if (!cols('sessions').includes('login_id')) d.exec('ALTER TABLE sessions ADD COLUMN login_id TEXT');
  if (!cols('audit_log').includes('login_id')) d.exec('ALTER TABLE audit_log ADD COLUMN login_id TEXT');
  if (!cols('sessions').includes('support_id')) d.exec('ALTER TABLE sessions ADD COLUMN support_id TEXT');
  if (!cols('audit_log').includes('support_id')) d.exec('ALTER TABLE audit_log ADD COLUMN support_id TEXT');
  if (!cols('fuelings').includes('qr_code_id')) d.exec('ALTER TABLE fuelings ADD COLUMN qr_code_id TEXT');
  if (!cols('assets').includes('balance_ml')) d.exec('ALTER TABLE assets ADD COLUMN balance_ml INTEGER');
  const rc = cols('trip_ratings');
  for (const c of ['safety INTEGER', 'would_rehire INTEGER', 'reply TEXT', 'reply_by TEXT', 'reply_at TEXT']) if (!rc.includes(c.split(' ')[0])) d.exec(`ALTER TABLE trip_ratings ADD COLUMN ${c}`);
  if (!cols('orders').includes('po_id')) d.exec('ALTER TABLE orders ADD COLUMN po_id TEXT');
  if (!cols('orders').includes('recurring_id')) d.exec('ALTER TABLE orders ADD COLUMN recurring_id TEXT');
  const mc = cols('memberships');
  for (const c of ['scope_branch_id TEXT', 'suspended_at TEXT', 'suspended_by TEXT', 'suspend_reason TEXT', 'invited_by TEXT', 'created_at TEXT']) if (!mc.includes(c.split(' ')[0])) d.exec(`ALTER TABLE memberships ADD COLUMN ${c}`);
  const oc2 = cols('orders');
  for (const c of ['payment_method TEXT', 'payment_branch_id TEXT', 'payment_hold_halalas INTEGER', 'aramco_booking_status TEXT', 'aramco_booking_mode TEXT', 'aramco_booking_ref TEXT', 'aramco_booked_by TEXT', 'aramco_booked_at TEXT', 'aramco_booking_note TEXT'])
    if (!oc2.includes(c.split(' ')[0])) d.exec(`ALTER TABLE orders ADD COLUMN ${c}`);
  const dc = cols('drivers');
  for (const c of ['national_id TEXT', 'internal_no TEXT', 'activation_code TEXT', 'created_at TEXT']) if (!dc.includes(c.split(' ')[0])) d.exec(`ALTER TABLE drivers ADD COLUMN ${c}`);
  const vc = cols('vehicles');
  for (const c of ['vehicle_type TEXT', 'make TEXT', 'model TEXT', 'internal_no TEXT', 'created_at TEXT']) if (!vc.includes(c.split(' ')[0])) d.exec(`ALTER TABLE vehicles ADD COLUMN ${c}`);
  d.exec('CREATE INDEX IF NOT EXISTS ix_drivers_code ON drivers(phone, activation_code)');
  const lc = cols('loading_points');
  for (const c of ['products TEXT', 'kind TEXT', 'hours TEXT']) if (!lc.includes(c.split(' ')[0])) d.exec(`ALTER TABLE loading_points ADD COLUMN ${c}`);
}

export function getDb() {
  if (!db) openDb();
  return db;
}

export const q = {
  get: (sql, ...p) => getDb().prepare(sql).get(...p),
  all: (sql, ...p) => getDb().prepare(sql).all(...p),
  run: (sql, ...p) => getDb().prepare(sql).run(...p),
};

let txDepth = 0;
/** معاملة صريحة (BEGIN IMMEDIATE يقفل الكتابة فورًا ويمنع السباق بين طلبين متزامنين) */
export function tx(fn) {
  const d = getDb();
  if (txDepth > 0) return fn();
  d.exec('BEGIN IMMEDIATE');
  txDepth++;
  try {
    const r = fn();
    d.exec('COMMIT');
    return r;
  } catch (e) {
    try { d.exec('ROLLBACK'); } catch {}
    throw e;
  } finally {
    txDepth--;
  }
}

export const uid = (prefix = '') => prefix + crypto.randomUUID().replace(/-/g, '').slice(0, 20);
export const now = () => new Date().toISOString();

/** ترقيم مقروء: FA-ORD-000123 */
export function nextNumber(name, prefix) {
  const row = q.get('INSERT INTO counters(name,value) VALUES(?,1) ON CONFLICT(name) DO UPDATE SET value=value+1 RETURNING value', name);
  return `${prefix}-${String(row.value).padStart(6, '0')}`;
}

export function audit(ctx, action, entity, entityId, data) {
  // داخل جلسة دعم: يُسجَّل الإجراء باسم الأدمن المنفذ (user_id) مع رقم الجلسة
  q.run('INSERT INTO audit_log(company_id,user_id,membership_role,action,entity,entity_id,data_json,support_id,login_id) VALUES (?,?,?,?,?,?,?,?,?)',
    ctx?.companyId ?? null, ctx?.userId ?? null, ctx?.role ?? null, action, entity, entityId, data ? JSON.stringify(data) : null, ctx?.supportId ?? null, ctx?.loginId ?? null);
}

/** الإشعار مرتبط بمفتاح المصدر: إعادة المحاولة لا تنتج إشعارًا مكررًا */
/** إشعار لمستخدم محدد (رد الدعم، تغيير حالة التذكرة) */
let notifyHook = null;
/** خطاف القنوات الخارجية (واتساب/إيميل) — يسجله مُرسل الرسائل */
export const setNotifyHook = (fn) => { notifyHook = fn; };
export function notifyUser(companyId, userId, title, body, link, sourceKey) {
  const r = q.run('INSERT INTO notifications(company_id,role,user_id,title,body,link,source_key) VALUES (?,?,?,?,?,?,?) ON CONFLICT(source_key) DO NOTHING', companyId, null, userId, title, body, link, sourceKey ?? null);
  if (r.changes && notifyHook) { try { notifyHook({ companyId, userId, title, body, link, sourceKey }); } catch (e) { console.error('قنوات الإشعار:', e.message); } }
}
export function notify(companyId, role, title, body, link, sourceKey) {
  const r = q.run('INSERT INTO notifications(company_id,role,title,body,link,source_key) VALUES (?,?,?,?,?,?) ON CONFLICT(source_key) DO NOTHING',
    companyId, role, title, body, link, sourceKey ?? null);
  if (r.changes && notifyHook) { try { notifyHook({ companyId, role, title, body, link, sourceKey }); } catch (e) { console.error('قنوات الإشعار:', e.message); } }
}

export class HttpError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}

export const L = (ml) => (ml == null ? null : Math.round(ml) / 1000);          // ml → لتر
export const ML = (liters) => Math.round(Number(liters) * 1000);               // لتر → ml
export const SAR = (h) => (h == null ? null : h / 100);
