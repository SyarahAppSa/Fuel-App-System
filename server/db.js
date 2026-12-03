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
  // الأمان: هل اجتازت الجلسة التحقق بخطوتين (تُنقل عند تبديل العضوية فقط إن وُجدت)
  if (!cols('sessions').includes('mfa')) d.exec('ALTER TABLE sessions ADD COLUMN mfa INTEGER');
  for (const c of ['source_json TEXT', 'referral_code TEXT', 'referred_by TEXT']) if (!cols('companies').includes(c.split(' ')[0])) d.exec(`ALTER TABLE companies ADD COLUMN ${c}`);
  if (d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'referrals'").get() && !cols('referrals').includes('reward_pct')) d.exec('ALTER TABLE referrals ADD COLUMN reward_pct INTEGER');
  if (!cols('orders').includes('promo_code')) d.exec('ALTER TABLE orders ADD COLUMN promo_code TEXT');
  // النقل التدريجي إلى .NET: مفاتيح منع تكرار العمليات المالية، وإشعارات تنشئها خدمة .NET وتوزّعها قنوات هذا الخادم
  d.exec(`CREATE TABLE IF NOT EXISTS idempotency_keys (company_id TEXT NOT NULL, key TEXT NOT NULL, operation TEXT NOT NULL, request_hash TEXT NOT NULL,
    response_json TEXT NOT NULL, status_code INTEGER NOT NULL, user_id TEXT, created_at TEXT NOT NULL, PRIMARY KEY (company_id, key))`);
  // الأداء: مرجع آخر استلام للخزان لكل عملية تزويد في التقارير (كان يمسح كل حركات الخزان لكل صف)
  // الأداء: مجاميع لوحة التحكم من فهرس مغطٍّ بدل قراءة كل صفوف التزويد (373 ← 222 مللي ثانية على 40 ألف عملية)
  d.exec('CREATE INDEX IF NOT EXISTS ix_fuel_dash ON fuelings(company_id, created_at, status, quantity_ml, cost_halalas, asset_id, project_id)');
  d.exec(`CREATE INDEX IF NOT EXISTS ix_mov_tank_recv ON fuel_movements(tank_id, effective_at) WHERE status = 'approved' AND quantity_ml > 0 AND kind IN ('receipt','opening','transfer_in')`);
  if (!cols('notifications').includes('fanout_pending')) d.exec('ALTER TABLE notifications ADD COLUMN fanout_pending INTEGER NOT NULL DEFAULT 0');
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

/**
 * node:sqlite يرمي RangeError عند قراءة عدد صحيح يتجاوز Number.MAX_SAFE_INTEGER (مبلغ فاسد مخزّن قديمًا)،
 * فتسقط الصفحة كلها. عند ذلك تُعاد القراءة كـBigInt وتُقصّ القيم إلى أكبر عدد آمن بدل إسقاط الصفحة.
 */
const clampBig = (v) => (typeof v === 'bigint' ? Number(v > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : v < BigInt(-Number.MAX_SAFE_INTEGER) ? -Number.MAX_SAFE_INTEGER : v) : v);
const unbig = (row) => (row && typeof row === 'object' ? Object.fromEntries(Object.entries(row).map(([k, v]) => [k, clampBig(v)])) : row);
function safeRead(sql, p, mode) {
  const st = getDb().prepare(sql);
  try { return st[mode](...p); } catch (e) {
    if (!(e instanceof RangeError) && e?.code !== 'ERR_OUT_OF_RANGE') throw e;
    st.setReadBigInts(true);
    const r = st[mode](...p);
    return mode === 'all' ? r.map(unbig) : unbig(r);
  }
}
export const q = {
  get: (sql, ...p) => safeRead(sql, p, 'get'),
  all: (sql, ...p) => safeRead(sql, p, 'all'),
  run: (sql, ...p) => getDb().prepare(sql).run(...p),
};

/** الحد الأعلى لأي مبلغ في عملية واحدة (ر.س) */
export const MAX_SAR = 10_000_000;
/**
 * تحويل مبلغ مُدخل بالريال إلى هللات مع التحقق: رقم منتهٍ، موجب (أو صفر إن سُمح)، وحد أعلى للعملية.
 * الكسور بعد خانتين تُقرّب.
 */
export function halalas(x, { allowZero = false, max = MAX_SAR, msg = 'حدد مبلغًا أكبر من صفر' } = {}) {
  const n = typeof x === 'string' && x.trim() === '' ? NaN : Number(x);
  if (!Number.isFinite(n)) throw new HttpError(400, 'مبلغ غير صالح');
  const v = Math.round(n * 100);
  if (allowZero ? v < 0 : v <= 0) throw new HttpError(400, msg);
  if (v > max * 100) throw new HttpError(400, `المبلغ يتجاوز الحد الأعلى للعملية الواحدة (${max.toLocaleString('en')} ر.س)`);
  return v;
}

/** إزالة رمز الجلسة من الروابط قبل حفظها في أي سجل */
export const redactUrl = (u) => String(u ?? '').replace(/([?&](?:token|access_token)=)[^&#]*/gi, '$1…');
/** إزالة رموز الجلسات من بيانات التدقيق (مفتاح token أو روابط تحتويه) */
export function scrubTokens(v, key = '') {
  if (v == null) return v;
  if (/^(token|access_token|auth_token|session_token)$/i.test(key)) return '…';
  if (typeof v === 'string') return v.includes('token=') ? redactUrl(v) : v;
  if (Array.isArray(v)) return v.map((x) => scrubTokens(x));
  if (typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubTokens(x, k)]));
  return v;
}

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
    ctx?.companyId ?? null, ctx?.userId ?? null, ctx?.role ?? null, action, entity, entityId, data ? JSON.stringify(scrubTokens(data)) : null, ctx?.supportId ?? null, ctx?.loginId ?? null);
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
