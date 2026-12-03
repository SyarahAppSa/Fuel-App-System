import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { q, uid, HttpError } from './db.js';
import { required as twoFaRequired, twoFaEnabled } from './services/security.js';

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(pw, salt, 32).toString('hex');
  return `scrypt$${salt}$${h}`;
}
export function verifyPassword(pw, stored) {
  const [, salt, h] = stored.split('$');
  const test = crypto.scryptSync(pw, salt, 32);
  return crypto.timingSafeEqual(test, Buffer.from(h, 'hex'));
}

/** مصفوفة الأدوار والصلاحيات */
export const ROLE_CAPS = {
  client_admin:    ['team.manage','wallet.manage','org.manage','order.create','order.view','price.view','asset.view','asset.manage','nfc.manage','fueling.create','fueling.view','inventory.view','inventory.manage','exception.decide','report.view','finance.view','receipt.confirm','doc.view'],
  procurement:     ['order.create','order.view','price.view','report.view','doc.view','asset.view','inventory.view'],
  project_manager: ['order.view','price.view','asset.view','asset.manage','fueling.view','inventory.view','exception.decide','report.view','receipt.confirm','doc.view'],
  fuel_supervisor: ['order.view','asset.view','nfc.manage','fueling.create','fueling.view','inventory.view','inventory.manage','receipt.confirm'],
  finance:         ['wallet.manage','order.view','price.view','asset.view','fueling.view','inventory.view','exception.decide','report.view','finance.view','doc.view'],
  site_receiver:   ['order.view','receipt.confirm'],
  carrier_admin:   ['team.manage','carrier.dispatch','carrier.fleet','carrier.prices','price.view'],
  dispatcher:      ['carrier.dispatch','price.view'],
  driver:          ['driver.execute'],
  platform_admin:  ['platform.admin', 'platform.view', 'platform.finance', 'platform.export', 'platform.manage', 'platform.support', 'platform.staff'],
  platform_ops:    ['platform.view', 'platform.export', 'platform.manage'],
  platform_support: ['platform.support'],
  platform_reviewer: ['platform.view', 'platform.finance', 'platform.export'],
  supplier_admin:  [],
  hr_officer:      [],
  employee:        [],
  storekeeper:     ['asset.view'],
  line_manager:    ['asset.view'],
};

export const ROLE_LABELS = {
  client_admin: 'مدير حساب الشركة', procurement: 'المشتريات', project_manager: 'مدير المشروع',
  fuel_supervisor: 'مشرف الوقود', finance: 'المالية', site_receiver: 'مستلم الموقع',
  carrier_admin: 'مدير الناقل', dispatcher: 'مسؤول الإسناد', driver: 'سائق', platform_admin: 'إدارة هجوم', platform_ops: 'العمليات (هجوم)', platform_reviewer: 'المراجعة (هجوم)', fuelapp_support: 'دعم فني هجوم (داخل حساب العميل)', platform_support: 'موظف دعم هجوم', supplier_admin: 'مدير المورد', hr_officer: 'الموارد البشرية', employee: 'موظف', storekeeper: 'أمين مستودع', line_manager: 'مدير معتمد',
};

import { capsFor, clean } from './services/supportperms.js';

/* ---------------- الجلسات وسجل الدخول ---------------- */
// الطلب الحالي (لمعرفة IP والجهاز عند إنشاء الجلسة من أي مكان في الخادم)
export const reqStore = new AsyncLocalStorage();
// العنوان كما يحدده Express مع trust proxy = 1: آخر قفزة أضافها موازن Render (لا أول قيمة يرسلها العميل في X-Forwarded-For)
export const clientIp = (req) => String(req?.ip || req?.socket?.remoteAddress || '').replace(/^::ffff:/, '') || null;
/** الجهاز ونظام التشغيل والمتصفح من User-Agent */
export function parseUA(ua = '') {
  const v = (re) => (ua.match(re) || [])[1]?.replace(/_/g, '.');
  const os = /iPhone|iPad|iPod/.test(ua) ? `iOS ${v(/OS (\d+[_.]\d+)/) || ''}`.trim() : /Android/.test(ua) ? `Android ${v(/Android (\d+(\.\d+)?)/) || ''}`.trim()
    : /Windows NT 10/.test(ua) ? 'Windows 10/11' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? `macOS ${v(/Mac OS X (\d+[_.]\d+)/) || ''}`.trim() : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : ua ? 'غير معروف' : null;
  const browser = /Edg\//.test(ua) ? `Edge ${v(/Edg\/(\d+)/)}` : /SamsungBrowser/.test(ua) ? `Samsung Internet ${v(/SamsungBrowser\/(\d+)/)}` : /OPR\//.test(ua) ? `Opera ${v(/OPR\/(\d+)/)}`
    : /CriOS/.test(ua) ? `Chrome ${v(/CriOS\/(\d+)/)}` : /FxiOS|Firefox/.test(ua) ? `Firefox ${v(/(?:Firefox|FxiOS)\/(\d+)/)}` : /Chrome\//.test(ua) ? `Chrome ${v(/Chrome\/(\d+)/)}`
    : /Safari\//.test(ua) ? `Safari ${v(/Version\/(\d+(\.\d+)?)/) || ''}`.trim() : /node|undici|curl|axios|python/i.test(ua) ? 'برنامج (API)' : ua ? 'غير معروف' : null;
  const device = /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? 'جهاز لوحي' : /iPhone|iPod|Mobile|Android/.test(ua) ? 'جوال' : /node|undici|curl|axios|python/i.test(ua) ? 'خادم/برنامج' : ua ? 'كمبيوتر' : null;
  return { device, os, browser };
}
function nextLoginNo() {
  const row = q.get("INSERT INTO counters(name,value) VALUES('login_session',1) ON CONFLICT(name) DO UPDATE SET value=value+1 RETURNING value");
  return 'S-' + (1000 + row.value);
}

/**
 * ينشئ جلسة دخول: رمز الجلسة + سجل دخول برقم (S-xxxx) وIP والجهاز. كل جهاز/دخول له سجل مستقل.
 * opts: { kind: password|demo|switch|driver|invite|support, supportId, companyId, expiresAt }
 */
export function createSession(userId, membershipId, opts = {}) {
  const token = crypto.randomBytes(32).toString('hex');
  const exp = opts.expiresAt || new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString();
  const req = reqStore.getStore();
  const m = q.get('SELECT m.company_id, m.role, m.scope_branch_id, (SELECT branch_id FROM projects WHERE id = m.scope_project_id) pb FROM memberships m WHERE m.id = ?', membershipId) || {};
  const ua = String(req?.headers?.['user-agent'] || '').slice(0, 400); const d = parseUA(ua); const t = new Date().toISOString();
  // جلسات داخلية بلا طلب (تهيئة البيانات التجريبية) لا تُعد دخول مستخدم
  if (!req && !opts.supportId) { q.run('INSERT INTO sessions(token,user_id,membership_id,expires_at) VALUES (?,?,?,?)', token, userId, membershipId, exp); return token; }
  const loginId = uid('lgn_');
  q.run(`INSERT INTO login_sessions(id,no,user_id,membership_id,company_id,role,branch_id,kind,support_id,ip,user_agent,device,os,browser,started_at,last_seen_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    loginId, nextLoginNo(), userId, membershipId, opts.companyId || m.company_id || null, opts.supportId ? 'fuelapp_support' : m.role || null, opts.supportId ? null : m.scope_branch_id || m.pb || null,
    opts.kind || 'password', opts.supportId || null, clientIp(req), ua || null, d.device, d.os, d.browser, t, t, exp);
  q.run('INSERT INTO sessions(token,user_id,membership_id,expires_at,support_id,login_id,mfa) VALUES (?,?,?,?,?,?,?)', token, userId, membershipId, exp, opts.supportId || null, loginId, opts.mfa ? 1 : null);
  return token;
}
/** إنهاء جلسة (خروج/تبديل/انتهاء دعم) مع حفظ سجلها */
export function endSession(token, reason = 'logout') {
  const s = q.get('SELECT login_id FROM sessions WHERE token = ?', token);
  if (s?.login_id) q.run('UPDATE login_sessions SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL', new Date().toISOString(), reason, s.login_id);
  q.run('DELETE FROM sessions WHERE token = ?', token);
}
/** تسجيل محاولة دخول ناجحة أو فاشلة */
export function loginAttempt({ email, userId, companyId, method = 'password', result, reason, loginId }) {
  const req = reqStore.getStore(); const d = parseUA(String(req?.headers?.['user-agent'] || ''));
  q.run('INSERT INTO login_attempts(email,user_id,company_id,method,result,reason,ip,device,os,browser,login_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    email || null, userId || null, companyId || null, method, result, reason || null, clientIp(req), d.device, d.os, d.browser, loginId || null);
}
export const loginIdOf = (token) => q.get('SELECT login_id FROM sessions WHERE token = ?', token)?.login_id || null;

/* ---------------- الحماية من التخمين (قفل مؤقت) ---------------- */
export const LOCK_WINDOW_MS = 15 * 60e3;
export const LOCK_PER_ACCOUNT = 5;
export const LOCK_PER_IP = 30;
export const LOCKED_MSG = 'محاولات دخول فاشلة كثيرة — انتظر 15 دقيقة ثم أعد المحاولة';
// رفض لا يعني تخمينًا خاطئًا (كلمة المرور صحيحة لكن الدخول ممنوع لسبب آخر) لا يُحسب ضمن المحاولات الفاشلة
export const NOT_GUESS = ['بانتظار رمز التحقق بخطوتين', 'لا توجد عضوية نشطة', 'السائق موقوف', 'حساب الشركة موقوف', 'حساب عرض تجريبي في بيئة التشغيل', 'مقفل مؤقتًا'];
const failedSql = `result = 'failed' AND at >= ? AND (reason IS NULL OR reason NOT IN (${NOT_GUESS.map(() => '?').join(',')}))`;
/** عدد المحاولات الفاشلة خلال آخر 15 دقيقة لحساب (بريد/جوال أو مستخدم) أو لعنوان IP */
export function failedAttempts({ email, userId, ip }) {
  const since = new Date(Date.now() - LOCK_WINDOW_MS).toISOString();
  const acc = email || userId ? q.get(`SELECT COUNT(*) n FROM login_attempts WHERE ${failedSql} AND (email = ? OR user_id = ?)`, since, ...NOT_GUESS, email || '-', userId || '-').n : 0;
  const byIp = ip ? q.get(`SELECT COUNT(*) n FROM login_attempts WHERE ${failedSql} AND ip = ?`, since, ...NOT_GUESS, ip).n : 0;
  return { account: acc, ip: byIp };
}
/** يرفض بـ429 إن تجاوز الحساب 5 محاولات فاشلة أو العنوان 30 خلال 15 دقيقة (والمحاولة المرفوضة تُسجَّل ولا تُحسب) */
export function assertNotLocked({ email, userId, method = 'password' } = {}) {
  const ip = clientIp(reqStore.getStore());
  const n = failedAttempts({ email, userId, ip });
  if (n.account >= LOCK_PER_ACCOUNT || n.ip >= LOCK_PER_IP) {
    loginAttempt({ email, userId, method, result: 'failed', reason: 'مقفل مؤقتًا' });
    throw new HttpError(429, LOCKED_MSG, { code: 'locked', retry_after_s: LOCK_WINDOW_MS / 1000 });
  }
}
/** شركة موقوفة أو مرفوضة: لا دخول ولا جلسة */
export const BLOCKED_COMPANY = ['suspended', 'rejected'];
export const COMPANY_BLOCKED_MSG = 'حساب الشركة موقوف — تواصل مع إدارة هجوم';

export function loadContext(token) {
  if (!token) return null;
  const s = q.get(`SELECT s.token, s.user_id, s.expires_at, s.support_id, s.login_id, s.restricted, s.mfa, m.id membership_id, m.company_id, m.role, m.scope_project_id, m.scope_site_id, m.scope_branch_id,
      m.approval_limit_halalas, u.name user_name, u.email, c.type company_type, c.name_ar company_name, c.status company_status
    FROM sessions s JOIN memberships m ON m.id = s.membership_id AND m.active = 1
    JOIN users u ON u.id = s.user_id JOIN companies c ON c.id = m.company_id
    WHERE s.token = ?`, token);
  if (!s || s.expires_at < new Date().toISOString()) return null;
  if (s.support_id) return supportContext(s);
  // الشركة الموقوفة/المرفوضة: الجلسة غير صالحة فورًا (المعلّقة pending تبقى لإكمال التسجيل)
  if (s.company_type !== 'platform' && BLOCKED_COMPANY.includes(s.company_status)) return null;
  // سياسة الإلزام بالتحقق بخطوتين تسري على الجلسات المفتوحة أيضًا: تُقيَّد بصفحة التفعيل دون إخراج المستخدم
  const restricted = s.restricted || (twoFaRequired(s.role) && !twoFaEnabled(s.user_id) ? '2fa_setup' : null);
  const caps = new Set(ROLE_CAPS[s.role] || []);
  // النطاق: كل الشركة، أو فرع (كل مشاريعه)، أو مشروع واحد
  const scopeProjects = s.scope_project_id ? [s.scope_project_id] : s.scope_branch_id ? q.all('SELECT id FROM projects WHERE branch_id = ?', s.scope_branch_id).map((x) => x.id) : null;
  const driver = s.role === 'driver' ? q.get('SELECT id FROM drivers WHERE user_id = ? AND company_id = ?', s.user_id, s.company_id) : null;
  return {
    token, loginId: s.login_id, restricted, mfa: !!s.mfa, userId: s.user_id, userName: s.user_name, email: s.email,
    membershipId: s.membership_id, companyId: s.company_id, companyType: s.company_type, companyName: s.company_name,
    companyStatus: s.company_status, role: s.role, scopeProjectId: s.scope_project_id, scopeSiteId: s.scope_site_id, scopeBranchId: s.scope_branch_id,
    scopeProjects, scoped: !!scopeProjects, inScope: (pid) => !scopeProjects || scopeProjects.includes(pid),
    approvalLimit: s.approval_limit_halalas, driverId: driver?.id ?? null,
    caps, can: (c) => caps.has(c),
  };
}

/**
 * جلسة الدعم داخل حساب عميل: الشركة المختارة فقط، وصلاحيات تُقرأ في كل طلب من منحة الوصول
 * (فسحب صلاحية ينعكس فورًا على الجلسة المفتوحة). الحارس في services/support.js يفحص كل إجراء بمفتاحه.
 */
function supportContext(s) {
  const sp = q.get('SELECT ss.*, c.name_ar company_name, c.type company_type, c.status company_status FROM support_sessions ss JOIN companies c ON c.id = ss.company_id WHERE ss.id = ?', s.support_id);
  const nowIso = new Date().toISOString();
  if (!sp || sp.ended_at) return null;
  const close = (why) => { const at = why === 'انتهت المدة' ? sp.expires_at : nowIso;
    q.run('UPDATE support_sessions SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL', at, why, sp.id);
    q.run('UPDATE login_sessions SET ended_at = ?, end_reason = ? WHERE support_id = ? AND ended_at IS NULL', at, why === 'انتهت المدة' ? 'expired' : 'access_revoked', sp.id); return null; };
  if (sp.expires_at < nowIso) return close('انتهت المدة');
  let perms, branchIds = [], projectIds = [], access = null;
  if (sp.access_id) {
    access = q.get('SELECT * FROM support_access WHERE id = ?', sp.access_id);
    if (!access || access.status !== 'active') return close(access?.status === 'suspended' ? 'أوقف الأدمن الصلاحية' : 'سُحبت الصلاحية');
    if (access.expires_at && access.expires_at < nowIso) return close('انتهت مدة الصلاحية');
    if (access.company_id && access.company_id !== sp.company_id) return close('تغير نطاق الصلاحية');
    perms = clean(JSON.parse(access.perms_json || '[]'));
    if (access.company_id) { branchIds = JSON.parse(access.branch_ids_json || '[]'); projectIds = JSON.parse(access.project_ids_json || '[]'); }
  } else perms = clean(JSON.parse(sp.perms_json || '[]'));
  const scopeProjects = branchIds.length || projectIds.length
    ? [...new Set([...q.all(`SELECT id FROM projects WHERE company_id = ? AND branch_id IN (${branchIds.map(() => '?').join(',') || "''"})`, sp.company_id, ...branchIds).map((x) => x.id), ...projectIds])] : null;
  const caps = capsFor(perms);
  const branches = branchIds.length ? q.all(`SELECT name FROM branches WHERE id IN (${branchIds.map(() => '?').join(',')})`, ...branchIds).map((b) => b.name) : [];
  return {
    token: s.token, loginId: s.login_id, mfa: !!s.mfa, userId: s.user_id, userName: s.user_name, email: s.email,
    membershipId: s.membership_id, companyId: sp.company_id, companyType: sp.company_type, companyName: sp.company_name, companyStatus: sp.company_status,
    role: 'fuelapp_support', scopeProjectId: !branchIds.length && projectIds.length === 1 ? projectIds[0] : null, scopeSiteId: null, scopeBranchId: branchIds.length === 1 && !projectIds.length ? branchIds[0] : null,
    scopeProjects, scoped: !!scopeProjects, inScope: (pid) => !scopeProjects || scopeProjects.includes(pid),
    approvalLimit: null, driverId: null, caps, can: (c) => caps.has(c), perms: new Set(perms),
    supportId: sp.id, support: { id: sp.id, company_id: sp.company_id, company_name: sp.company_name, reason: sp.reason, perms, branches, scoped: !!scopeProjects,
      started_at: sp.started_at, expires_at: sp.expires_at, staff_name: s.user_name, access_id: sp.access_id, by_access: !!access },
  };
}

export function authMiddleware(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : (req.query.token || null);
  req.ctx = loadContext(token);
  // آخر نشاط للجلسة (كل 30 ثانية على الأكثر)
  if (req.ctx?.loginId) q.run("UPDATE login_sessions SET last_seen_at = ? WHERE id = ? AND last_seen_at < ?", new Date().toISOString(), req.ctx.loginId, new Date(Date.now() - 30e3).toISOString());
  else if (token && !req.ctx) { const s = q.get('SELECT login_id, expires_at FROM sessions WHERE token = ?', token); if (s?.login_id && s.expires_at < new Date().toISOString()) q.run("UPDATE login_sessions SET ended_at = expires_at, end_reason = 'expired' WHERE id = ? AND ended_at IS NULL", s.login_id); }
  reqStore.run(req, next);
}

export function requireAuth(req, _res, next) {
  if (!req.ctx) return next(new HttpError(401, 'يلزم تسجيل الدخول'));
  next();
}

export const requireCap = (...caps) => (req, _res, next) => {
  if (!req.ctx) return next(new HttpError(401, 'يلزم تسجيل الدخول'));
  if (!caps.some((c) => req.ctx.can(c))) return next(new HttpError(403, 'ليست لديك صلاحية لهذا الإجراء'));
  next();
};

/** شرط نطاق المشروع لعضوية محدودة بمشروع */
export function projectScope(ctx, col = 'project_id') {
  if (!ctx.scopeProjects) return { sql: '', params: [] };
  if (!ctx.scopeProjects.length) return { sql: ' AND 1 = 0', params: [] };
  return { sql: ` AND ${col} IN (${ctx.scopeProjects.map(() => '?').join(',')})`, params: [...ctx.scopeProjects] };
}

export { uid };
