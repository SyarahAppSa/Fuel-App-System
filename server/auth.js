import crypto from 'node:crypto';
import { q, uid, HttpError } from './db.js';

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
};

export const ROLE_LABELS = {
  client_admin: 'مدير حساب الشركة', procurement: 'المشتريات', project_manager: 'مدير المشروع',
  fuel_supervisor: 'مشرف الوقود', finance: 'المالية', site_receiver: 'مستلم الموقع',
  carrier_admin: 'مدير الناقل', dispatcher: 'مسؤول الإسناد', driver: 'سائق', platform_admin: 'إدارة فيول آب', platform_ops: 'العمليات (فيول آب)', platform_reviewer: 'المراجعة (فيول آب)', fuelapp_support: 'دعم فني فيول آب (داخل حساب العميل)', platform_support: 'موظف دعم فيول آب', supplier_admin: 'مدير المورد',
};

import { capsFor, clean } from './services/supportperms.js';

export function createSession(userId, membershipId) {
  const token = crypto.randomBytes(32).toString('hex');
  const exp = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString();
  q.run('INSERT INTO sessions(token,user_id,membership_id,expires_at) VALUES (?,?,?,?)', token, userId, membershipId, exp);
  return token;
}

export function loadContext(token) {
  if (!token) return null;
  const s = q.get(`SELECT s.token, s.user_id, s.expires_at, s.support_id, m.id membership_id, m.company_id, m.role, m.scope_project_id, m.scope_site_id, m.scope_branch_id,
      m.approval_limit_halalas, u.name user_name, u.email, c.type company_type, c.name_ar company_name, c.status company_status
    FROM sessions s JOIN memberships m ON m.id = s.membership_id AND m.active = 1
    JOIN users u ON u.id = s.user_id JOIN companies c ON c.id = m.company_id
    WHERE s.token = ?`, token);
  if (!s || s.expires_at < new Date().toISOString()) return null;
  if (s.support_id) return supportContext(s);
  const caps = new Set(ROLE_CAPS[s.role] || []);
  // النطاق: كل الشركة، أو فرع (كل مشاريعه)، أو مشروع واحد
  const scopeProjects = s.scope_project_id ? [s.scope_project_id] : s.scope_branch_id ? q.all('SELECT id FROM projects WHERE branch_id = ?', s.scope_branch_id).map((x) => x.id) : null;
  const driver = s.role === 'driver' ? q.get('SELECT id FROM drivers WHERE user_id = ? AND company_id = ?', s.user_id, s.company_id) : null;
  return {
    token, userId: s.user_id, userName: s.user_name, email: s.email,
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
  const close = (why) => { q.run('UPDATE support_sessions SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL', why === 'انتهت المدة' ? sp.expires_at : nowIso, why, sp.id); return null; };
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
    token: s.token, userId: s.user_id, userName: s.user_name, email: s.email,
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
  next();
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
