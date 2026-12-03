// «العُهد والطلبات والموافقات»: العُهد والأصول، المستودعات وقطع الغيار (QR)، الطلبات ومسارات الاعتماد، العقود، اللوحة والتقارير
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { q, tx, uid, now, nextNumber, audit, notifyUser, HttpError, UPLOAD_DIR } from '../db.js';
import { reqStore, clientIp, parseUA } from '../auth.js';

/* ======================= الثوابت ======================= */
export const ASSET_TYPES = { laptop: 'لابتوب', phone: 'جوال', tablet: 'جهاز لوحي', tracker: 'جهاز تتبع', tool: 'أداة', equipment: 'معدة', generator: 'مولد', vehicle: 'مركبة', vehicle_key: 'مفتاح مركبة', accessory: 'ملحق', furniture: 'أثاث', other: 'أخرى' };
export const IMPORT_MAX = 500;
export const ASSET_STATUS = { available: 'متاحة', assigned: 'مسلّمة (عهدة)', maintenance: 'في الصيانة', lost: 'مفقودة', damaged: 'تالفة', review: 'تحت المراجعة', retired: 'مستبعدة' };
export const MOVE_AR = { register: 'تسجيل', issue: 'تسليم عهدة', return: 'إرجاع عهدة', transfer: 'نقل عهدة', maintenance: 'إرسال للصيانة', maintenance_back: 'عودة من الصيانة', lost: 'تسجيل فقد', damaged: 'تسجيل تلف', review_close: 'إغلاق مراجعة' };
export const STOCK_MOVE_AR = { receive: 'استلام', issue: 'صرف', transfer: 'تحويل', return: 'مرتجع', count: 'تسوية جرد' };
export const TYPES = {
  custody_new: { label: 'طلب عهدة جديدة', group: 'custody', fulfil: 'store' },
  custody_replace: { label: 'طلب عهدة بديلة', group: 'custody', fulfil: 'store' },
  custody_return: { label: 'إرجاع عهدة', group: 'custody', fulfil: 'store' },
  custody_transfer: { label: 'نقل عهدة', group: 'custody', fulfil: 'store' },
  parts_issue: { label: 'صرف قطع غيار', group: 'stock', fulfil: 'store' },
  stock_transfer: { label: 'تحويل مخزون بين مستودعين', group: 'stock', fulfil: 'store' },
  purchase: { label: 'طلب شراء صنف غير متوفر', group: 'purchase', fulfil: 'purchase' },
  repair: { label: 'طلب إصلاح أصل', group: 'repair', fulfil: 'workshop' },
  contract_new: { label: 'طلب عقد جديد', group: 'contract', fulfil: 'contracts' },
  contract_renew: { label: 'طلب تجديد عقد', group: 'contract', fulfil: 'contracts' },
  contract_amend: { label: 'طلب تعديل نطاق عقد', group: 'contract', fulfil: 'contracts' },
};
export const REQ_STATUS = { pending: 'بانتظار الموافقة', returned: 'أُعيد للاستكمال', rejected: 'مرفوض', approved: 'معتمد — بانتظار التنفيذ', partially_fulfilled: 'نُفّذ جزئيًا', fulfilled: 'تم التسليم', completed: 'مكتمل', cancelled: 'ملغى' };
export const CONTRACT_STATUS = { approved: 'معتمد داخليًا', sent: 'أُرسل للطرف الآخر', signed: 'تم التوقيع', active: 'ساري', expired: 'منتهي', terminated: 'منهي', renewed: 'جُدّد' };
export const PERMS = { store: 'المستودع: استلام وصرف وتحويل وجرد وتسليم العهد', assets: 'إدارة العُهد والأصول وQR والاستيراد', purchase: 'تنفيذ طلبات الشراء', workshop: 'الورشة: أوامر العمل وطلبات الإصلاح', contracts: 'العقود: الإدارة والإرسال للطرف الآخر', reports: 'اللوحة والتقارير والتصدير', admin: 'إعداد المسارات والصلاحيات' };
const ALL = Object.keys(PERMS);
const ADMIN_ROLES = ['client_admin', 'carrier_admin'];
const ROLE_DEFAULT = { storekeeper: ['store', 'assets'], line_manager: ['workshop', 'reports'], procurement: ['purchase', 'contracts'], finance: ['reports'], project_manager: ['workshop', 'reports'], hr_officer: ['assets', 'reports'], carrier_admin: ALL, client_admin: ALL, dispatcher: ['workshop'] };
const J = (s, d) => { try { return JSON.parse(s ?? ''); } catch { return d; } };
const ins = (a) => a.map(() => '?').join(',') || "''";
const sar = (h) => (h / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const token = () => crypto.randomBytes(12).toString('hex');

/* ======================= الإعدادات والصلاحيات ======================= */
export function settings(companyId) {
  return { sla_hours: 24, rereview: 'increase', contract_alert_days: 60, return_overdue_days: 0, ...J(q.get('SELECT settings_json FROM cx_settings WHERE company_id = ?', companyId)?.settings_json, {}) };
}
export function saveSettings(ctx, b) {
  need(ctx, 'admin');
  const cur = settings(ctx.companyId), next = { ...cur };
  if (b.sla_hours != null) { const v = Number(b.sla_hours); if (!(v >= 1 && v <= 720)) throw new HttpError(400, 'مهلة الموافقة بين ساعة و720 ساعة'); next.sla_hours = v; }
  if (b.rereview != null) { if (!['any', 'increase', 'none'].includes(b.rereview)) throw new HttpError(400, 'سياسة غير معروفة'); next.rereview = b.rereview; }
  if (b.contract_alert_days != null) next.contract_alert_days = Math.max(1, Math.min(365, Number(b.contract_alert_days) || 60));
  q.run('INSERT INTO cx_settings(company_id,settings_json) VALUES (?,?) ON CONFLICT(company_id) DO UPDATE SET settings_json = excluded.settings_json', ctx.companyId, JSON.stringify(next));
  audit(ctx, 'cx.settings', 'company', ctx.companyId, { before: cur, after: next });
  return next;
}
const isAdmin = (ctx) => ADMIN_ROLES.includes(ctx.role);
export function permsOf(ctx) {
  if (ctx.support) { const p = ctx.perms || new Set(); return new Set(p.has('assets.edit') ? ['assets', 'reports'] : p.has('assets.view') ? ['reports'] : []); }
  if (isAdmin(ctx)) return new Set(ALL);
  const g = q.get('SELECT perms_json FROM cx_grants WHERE membership_id = ?', ctx.membershipId);
  return new Set(g ? J(g.perms_json, []) : ROLE_DEFAULT[ctx.role] || []);
}
const has = (ctx, p) => permsOf(ctx).has(p);
function need(ctx, p) { if (!has(ctx, p)) throw new HttpError(403, `ليست لديك صلاحية «${PERMS[p]}»`); }
export const myPerms = (ctx) => (['client', 'carrier'].includes(ctx.companyType) && ctx.role !== 'driver' ? [...permsOf(ctx)] : []);
function warehouseIdsFor(ctx) {
  const g = q.get('SELECT warehouse_ids_json FROM cx_grants WHERE membership_id = ?', ctx.membershipId);
  return isAdmin(ctx) ? [] : J(g?.warehouse_ids_json, []);
}
/** نطاق الفرع/المشروع للمستخدم */
function inScope(ctx, branchId, projectId) {
  if (!ctx.scoped) return true;
  if (projectId) return ctx.inScope(projectId);
  if (ctx.scopeBranchId) return branchId === ctx.scopeBranchId;
  if (ctx.scopeProjectId && branchId) return q.get('SELECT branch_id FROM projects WHERE id = ?', ctx.scopeProjectId)?.branch_id === branchId;
  return !branchId;
}
function canStoreAt(ctx, warehouseId) {
  if (!has(ctx, 'store')) return false;
  const w = q.get('SELECT * FROM cx_warehouses WHERE id = ? AND company_id = ?', warehouseId, ctx.companyId); if (!w) return false;
  const ids = warehouseIdsFor(ctx); if (ids.length && !ids.includes(w.id)) return false;
  return inScope(ctx, w.branch_id, w.project_id);
}
const memberName = (mid) => (mid ? q.get('SELECT u.name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.id = ?', mid)?.name : null);
const userOfMember = (mid) => q.get('SELECT user_id FROM memberships WHERE id = ?', mid)?.user_id;
const holderName = (type, id) => (type === 'employee' ? memberName(id) : type === 'project' ? (q.get('SELECT code, name FROM projects WHERE id = ?', id) || {}).name : null);

export function grants(ctx) {
  need(ctx, 'admin');
  const members = q.all(`SELECT m.id, m.role, m.active, u.name, u.email, g.perms_json, g.warehouse_ids_json, p.manager_membership_id, p.employee_no, p.department, p.job_title
    FROM memberships m JOIN users u ON u.id = m.user_id LEFT JOIN cx_grants g ON g.membership_id = m.id LEFT JOIN cx_people p ON p.membership_id = m.id
    WHERE m.company_id = ? AND m.role <> 'driver' ORDER BY m.active DESC, u.name`, ctx.companyId).map((m) => ({
    id: m.id, name: m.name, email: m.email, role: m.role, active: !!m.active, admin: ADMIN_ROLES.includes(m.role), custom: !!m.perms_json,
    perms: ADMIN_ROLES.includes(m.role) ? ALL : m.perms_json ? J(m.perms_json, []) : ROLE_DEFAULT[m.role] || [], warehouse_ids: J(m.warehouse_ids_json, []),
    manager_membership_id: m.manager_membership_id, manager_name: memberName(m.manager_membership_id), employee_no: m.employee_no, department: m.department, job_title: m.job_title,
  }));
  return { members, perms: Object.entries(PERMS).map(([key, label]) => ({ key, label })), warehouses: q.all('SELECT id, code, name FROM cx_warehouses WHERE company_id = ?', ctx.companyId) };
}
export function saveGrant(ctx, mid, b) {
  need(ctx, 'admin');
  const m = q.get('SELECT * FROM memberships WHERE id = ? AND company_id = ?', mid, ctx.companyId); if (!m) throw new HttpError(404, 'المستخدم غير موجود');
  const before = grants(ctx).members.find((x) => x.id === mid);
  if (b.perms && !ADMIN_ROLES.includes(m.role)) {
    const perms = [...new Set(b.perms.filter((p) => PERMS[p]))];
    const wh = (b.warehouse_ids || []).filter((w) => q.get('SELECT 1 FROM cx_warehouses WHERE id = ? AND company_id = ?', w, ctx.companyId));
    q.run(`INSERT INTO cx_grants(membership_id,company_id,perms_json,warehouse_ids_json,updated_by,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(membership_id) DO UPDATE SET perms_json = excluded.perms_json, warehouse_ids_json = excluded.warehouse_ids_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      mid, ctx.companyId, JSON.stringify(perms), JSON.stringify(wh), ctx.userId, now());
  }
  if ('manager_membership_id' in b || 'department' in b || 'employee_no' in b || 'job_title' in b) {
    if (b.manager_membership_id && (b.manager_membership_id === mid || !q.get('SELECT 1 FROM memberships WHERE id = ? AND company_id = ?', b.manager_membership_id, ctx.companyId))) throw new HttpError(400, 'المدير المباشر غير صالح');
    const cur = q.get('SELECT * FROM cx_people WHERE membership_id = ?', mid) || {};
    q.run(`INSERT INTO cx_people(membership_id,company_id,manager_membership_id,employee_no,department,job_title) VALUES (?,?,?,?,?,?) ON CONFLICT(membership_id) DO UPDATE SET manager_membership_id = excluded.manager_membership_id, employee_no = excluded.employee_no, department = excluded.department, job_title = excluded.job_title`,
      mid, ctx.companyId, 'manager_membership_id' in b ? b.manager_membership_id || null : cur.manager_membership_id || null, b.employee_no ?? cur.employee_no ?? null, b.department ?? cur.department ?? null, b.job_title ?? cur.job_title ?? null);
  }
  audit(ctx, 'cx.grant', 'membership', mid, { before: before && { perms: before.perms, manager: before.manager_name }, after: { perms: b.perms, manager: memberName(b.manager_membership_id) } });
  return { ok: true };
}

/* ======================= التفويض ======================= */
export function delegations(ctx) {
  return q.all('SELECT * FROM cx_delegations WHERE company_id = ? AND (from_membership_id = ? OR to_membership_id = ? OR ?) ORDER BY starts_on DESC', ctx.companyId, ctx.membershipId, ctx.membershipId, isAdmin(ctx) ? 1 : 0)
    .map((d) => ({ ...d, from_name: memberName(d.from_membership_id), to_name: memberName(d.to_membership_id), current: !!d.active && d.starts_on <= today() && d.ends_on >= today() }));
}
export function addDelegation(ctx, b) {
  const from = isAdmin(ctx) && b.from_membership_id ? b.from_membership_id : ctx.membershipId;
  if (!b.to_membership_id || b.to_membership_id === from || !q.get('SELECT 1 FROM memberships WHERE id = ? AND company_id = ? AND active = 1', b.to_membership_id, ctx.companyId)) throw new HttpError(400, 'اختر المفوَّض');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.starts_on || '') || !/^\d{4}-\d{2}-\d{2}$/.test(b.ends_on || '') || b.ends_on < b.starts_on) throw new HttpError(400, 'حدد فترة التفويض');
  const id = uid('dlg_');
  q.run('INSERT INTO cx_delegations(id,company_id,from_membership_id,to_membership_id,starts_on,ends_on,reason,created_by) VALUES (?,?,?,?,?,?,?,?)', id, ctx.companyId, from, b.to_membership_id, b.starts_on, b.ends_on, b.reason || null, ctx.userId);
  audit(ctx, 'cx.delegation', 'membership', from, { to: memberName(b.to_membership_id), from_date: b.starts_on, to_date: b.ends_on });
  const u = userOfMember(b.to_membership_id); if (u) notifyUser(ctx.companyId, u, `فُوّضت بالموافقات نيابة عن ${memberName(from)}`, `من ${b.starts_on} إلى ${b.ends_on}`, '/cx/approvals', `dlg:${id}`);
  return { ok: true, id };
}
export function endDelegation(ctx, id) {
  const d = q.get('SELECT * FROM cx_delegations WHERE id = ? AND company_id = ?', id, ctx.companyId);
  if (!d || (d.from_membership_id !== ctx.membershipId && !isAdmin(ctx))) throw new HttpError(404, 'التفويض غير موجود');
  q.run('UPDATE cx_delegations SET active = 0 WHERE id = ?', id); audit(ctx, 'cx.delegation.end', 'membership', d.from_membership_id, { to: memberName(d.to_membership_id) });
  return { ok: true };
}
/** من ينوب عن معتمد اليوم */
const delegatesOf = (mid) => q.all('SELECT to_membership_id FROM cx_delegations WHERE from_membership_id = ? AND active = 1 AND starts_on <= ? AND ends_on >= ?', mid, today(), today()).map((d) => d.to_membership_id);

/* ======================= مسارات الاعتماد ======================= */
// خطوة: { label, type: manager|role|user|admin, value, min_amount_halalas }
const DEFAULT_FLOWS = [
  { req_type: 'custody', name: 'العُهد: المدير المباشر ثم المستودع', steps: [{ label: 'المدير المباشر', type: 'manager' }] },
  { req_type: 'parts_issue', name: 'قطع الغيار: مشرف الورشة ثم الصرف', steps: [{ label: 'مشرف الورشة', type: 'role', value: 'line_manager' }] },
  { req_type: 'stock_transfer', name: 'تحويل المخزون', steps: [{ label: 'المدير المباشر', type: 'manager' }] },
  { req_type: 'purchase', name: 'الشراء: المدير ← المشتريات ← المالية حسب الحد', steps: [{ label: 'مدير المشروع / المدير المباشر', type: 'manager' }, { label: 'المشتريات', type: 'role', value: 'procurement' }, { label: 'المالية (فوق 10,000 ر.س)', type: 'role', value: 'finance', min_amount_halalas: 1000000 }] },
  { req_type: 'repair', name: 'الإصلاح', steps: [{ label: 'المدير المباشر', type: 'manager' }] },
  { req_type: 'contract', name: 'العقود: المدير المباشر ثم الاعتماد النهائي', steps: [{ label: 'مراجعة المدير المباشر', type: 'manager' }, { label: 'الاعتماد النهائي — مدير الشركة', type: 'admin' }] },
];
export function ensureDefaults(companyId) {
  if (q.get('SELECT 1 FROM cx_flows WHERE company_id = ? LIMIT 1', companyId)) return;
  DEFAULT_FLOWS.forEach((f, i) => q.run('INSERT INTO cx_flows(id,company_id,req_type,name,steps_json,priority) VALUES (?,?,?,?,?,?)', uid('cxf_'), companyId, f.req_type, f.name, JSON.stringify(f.steps), 0));
}
const flowKey = (type) => (TYPES[type]?.group === 'custody' ? 'custody' : TYPES[type]?.group === 'contract' ? 'contract' : type);
export function flows(ctx) {
  ensureDefaults(ctx.companyId);
  return q.all('SELECT * FROM cx_flows WHERE company_id = ? ORDER BY req_type, priority DESC', ctx.companyId).map((f) => ({ ...f, steps: J(f.steps_json, []), steps_json: undefined,
    branch_name: f.branch_id && q.get('SELECT name FROM branches WHERE id = ?', f.branch_id)?.name, project_code: f.project_id && q.get('SELECT code FROM projects WHERE id = ?', f.project_id)?.code }));
}
export function saveFlow(ctx, b, id) {
  need(ctx, 'admin');
  const keys = ['custody', 'parts_issue', 'stock_transfer', 'purchase', 'repair', 'contract'];
  if (!keys.includes(b.req_type)) throw new HttpError(400, 'نوع الطلب غير معروف');
  const steps = (b.steps || []).map((s) => ({ label: String(s.label || '').trim(), type: s.type, value: s.value || null, min_amount_halalas: s.min_amount_halalas ? Number(s.min_amount_halalas) : null }));
  if (!steps.length) throw new HttpError(400, 'أضف خطوة اعتماد واحدة على الأقل');
  for (const s of steps) { if (!s.label || !['manager', 'role', 'user', 'admin'].includes(s.type)) throw new HttpError(400, 'خطوة غير مكتملة'); if (s.type === 'user' && !q.get('SELECT 1 FROM memberships WHERE id = ? AND company_id = ?', s.value, ctx.companyId)) throw new HttpError(400, 'المعتمد غير موجود'); }
  const row = [b.req_type, String(b.name || '').trim() || 'مسار', b.branch_id || null, b.project_id || null, b.min_amount_halalas ? Number(b.min_amount_halalas) : null, b.max_amount_halalas ? Number(b.max_amount_halalas) : null, JSON.stringify(steps), Number(b.priority) || 0, b.active === false ? 0 : 1];
  if (id) { const f = q.get('SELECT * FROM cx_flows WHERE id = ? AND company_id = ?', id, ctx.companyId); if (!f) throw new HttpError(404, 'المسار غير موجود');
    q.run('UPDATE cx_flows SET req_type=?, name=?, branch_id=?, project_id=?, min_amount_halalas=?, max_amount_halalas=?, steps_json=?, priority=?, active=? WHERE id = ?', ...row, id);
    audit(ctx, 'cx.flow.update', 'cx_flow', id, { before: { name: f.name, steps: J(f.steps_json, []) }, after: { name: row[1], steps } }); return { ok: true, id }; }
  const nid = uid('cxf_'); q.run('INSERT INTO cx_flows(req_type,name,branch_id,project_id,min_amount_halalas,max_amount_halalas,steps_json,priority,active,id,company_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)', ...row, nid, ctx.companyId);
  audit(ctx, 'cx.flow.create', 'cx_flow', nid, { name: row[1], steps }); return { ok: true, id: nid };
}
function pickFlow(companyId, r) {
  ensureDefaults(companyId);
  const c = q.all('SELECT * FROM cx_flows WHERE company_id = ? AND req_type = ? AND active = 1', companyId, flowKey(r.type))
    .filter((f) => (!f.branch_id || f.branch_id === r.branch_id) && (!f.project_id || f.project_id === r.project_id) && (f.min_amount_halalas == null || r.amount_halalas >= f.min_amount_halalas) && (f.max_amount_halalas == null || r.amount_halalas <= f.max_amount_halalas))
    .sort((a, b) => (b.priority - a.priority) || ((b.project_id ? 2 : 0) + (b.branch_id ? 1 : 0)) - ((a.project_id ? 2 : 0) + (a.branch_id ? 1 : 0)));
  return c[0];
}
function admins(companyId) { return q.all(`SELECT id FROM memberships WHERE company_id = ? AND active = 1 AND role IN ('client_admin','carrier_admin')`, companyId).map((m) => m.id); }
/** تحويل خطوات المسار إلى معتمدين فعليين لهذا الطلب */
function resolveSteps(companyId, r, flow) {
  const out = [];
  for (const s of J(flow.steps_json, [])) {
    if (s.min_amount_halalas && r.amount_halalas < s.min_amount_halalas) continue;
    let members = [];
    if (s.type === 'manager') { const m = q.get('SELECT manager_membership_id FROM cx_people WHERE membership_id = ?', r.requester_membership_id)?.manager_membership_id; if (m) members = [m]; }
    else if (s.type === 'user') members = [s.value];
    else if (s.type === 'admin') members = admins(companyId);
    else if (s.type === 'role') members = q.all('SELECT id, scope_branch_id, scope_project_id FROM memberships WHERE company_id = ? AND role = ? AND active = 1', companyId, s.value)
      .filter((m) => (!m.scope_project_id || m.scope_project_id === r.project_id) && (!m.scope_branch_id || m.scope_branch_id === r.branch_id)).map((m) => m.id);
    members = members.filter((m) => m !== r.requester_membership_id && q.get('SELECT 1 FROM memberships WHERE id = ? AND active = 1', m));
    let fallback = false;
    if (!members.length) { members = admins(companyId).filter((m) => m !== r.requester_membership_id); fallback = true; }
    if (!members.length) members = admins(companyId);
    out.push({ label: s.label, type: s.type, value: s.value || null, members, fallback });
  }
  if (!out.length) out.push({ label: 'مدير الشركة', type: 'admin', members: admins(companyId), fallback: true });
  return out;
}
const stepMembers = (r) => J(r.steps_json, [])[r.step]?.members || [];
/** هل يملك المستخدم قرار الخطوة الحالية (مباشرة أو بالتفويض)؟ يعيد عضوية الأصيل */
function actingFor(ctx, r) {
  if (r.status !== 'pending') return null;
  const ms = stepMembers(r);
  if (ms.includes(ctx.membershipId)) return { as: ctx.membershipId, delegated: false };
  for (const m of ms) if (delegatesOf(m).includes(ctx.membershipId)) return { as: m, delegated: true };
  return null;
}
function notifyStep(r) {
  const s = J(r.steps_json, [])[r.step]; if (!s) return;
  for (const m of [...new Set([...s.members, ...s.members.flatMap(delegatesOf)])]) {
    const u = userOfMember(m); if (u) notifyUser(r.company_id, u, `بانتظار موافقتك: ${r.no}`, `${TYPES[r.type].label} — ${r.title} · ${s.label}`, `/cx/requests/${r.id}`, `cxs:${r.id}:${r.revision}:${r.step}:${u}`);
  }
}
function event(companyId, requestId, action, userId, data, contractId) {
  q.run('INSERT INTO cx_events(company_id,request_id,contract_id,action,user_id,data_json) VALUES (?,?,?,?,?,?)', companyId, requestId || null, contractId || null, action, userId || null, data ? JSON.stringify(data) : null);
}

/* ======================= الملفات ======================= */
export function attach(ctx, ownerType, ownerId, files = []) {
  for (const f of files || []) {
    const row = q.get('SELECT * FROM files WHERE id = ? AND company_id = ? AND created_by = ?', f.file_id, ctx.companyId, ctx.userId);
    if (!row || !String(row.kind).startsWith('cx')) throw new HttpError(400, 'مرفق غير صالح — ارفعه من جديد');
    q.run('INSERT INTO cx_files(company_id,owner_type,owner_id,file_id,kind,created_by) VALUES (?,?,?,?,?,?)', ctx.companyId, ownerType, ownerId, f.file_id, f.kind || 'attachment', ctx.userId);
  }
}
const filesOf = (type, id) => q.all('SELECT f.file_id, f.kind, x.original_name, x.mime, f.created_at FROM cx_files f JOIN files x ON x.id = f.file_id WHERE f.owner_type = ? AND f.owner_id = ? ORDER BY f.id', type, id);
export function canSeeFile(ctx, fileId) {
  const f = q.get('SELECT * FROM files WHERE id = ?', fileId); if (!f || f.company_id !== ctx.companyId) return false;
  if (f.created_by === ctx.userId || has(ctx, 'reports') || has(ctx, 'assets') || has(ctx, 'store') || has(ctx, 'contracts')) return true;
  for (const o of q.all('SELECT owner_type, owner_id FROM cx_files WHERE file_id = ?', fileId)) {
    if (o.owner_type === 'request') { try { requestRow(ctx, o.owner_id); return true; } catch { /* */ } }
    if (o.owner_type === 'asset_move' && q.get("SELECT 1 FROM cx_asset_moves WHERE id = ? AND ((to_holder_type = 'employee' AND to_holder_id = ?) OR (from_holder_type = 'employee' AND from_holder_id = ?))", o.owner_id, ctx.membershipId, ctx.membershipId)) return true;
  }
  const v = q.get('SELECT request_id FROM cx_contract_versions WHERE file_id = ?', fileId);
  if (v?.request_id) { try { requestRow(ctx, v.request_id); return true; } catch { /* */ } }
  return false;
}

/* ======================= المستودعات والأصناف ======================= */
export function warehouses(ctx) {
  return q.all('SELECT w.*, b.name branch_name, p.code project_code FROM cx_warehouses w LEFT JOIN branches b ON b.id = w.branch_id LEFT JOIN projects p ON p.id = w.project_id WHERE w.company_id = ? ORDER BY w.code', ctx.companyId)
    .filter((w) => inScope(ctx, w.branch_id, w.project_id)).map((w) => ({ ...w, keeper_name: memberName(w.keeper_membership_id), can_operate: canStoreAt(ctx, w.id) }));
}
export function saveWarehouse(ctx, b, id) {
  need(ctx, 'admin');
  const code = String(b.code || '').trim(), name = String(b.name || '').trim(); if (!code || !name) throw new HttpError(400, 'أدخل رمز المستودع واسمه');
  if (id) { q.run('UPDATE cx_warehouses SET code=?, name=?, branch_id=?, project_id=?, keeper_membership_id=?, active=? WHERE id = ? AND company_id = ?', code, name, b.branch_id || null, b.project_id || null, b.keeper_membership_id || null, b.active === false ? 0 : 1, id, ctx.companyId); return { ok: true, id }; }
  if (q.get('SELECT 1 FROM cx_warehouses WHERE company_id = ? AND code = ?', ctx.companyId, code)) throw new HttpError(409, 'رمز المستودع مستخدم');
  const nid = uid('wh_'); q.run('INSERT INTO cx_warehouses(id,company_id,code,name,branch_id,project_id,keeper_membership_id) VALUES (?,?,?,?,?,?,?)', nid, ctx.companyId, code, name, b.branch_id || null, b.project_id || null, b.keeper_membership_id || null);
  audit(ctx, 'cx.warehouse.create', 'cx_warehouse', nid, { code, name }); return { ok: true, id: nid };
}
const itemRow = (ctx, id) => { const i = q.get('SELECT * FROM cx_items WHERE (id = ? OR code = ?) AND company_id = ?', id, id, ctx.companyId); if (!i) throw new HttpError(404, 'الصنف غير موجود'); return i; };
export function items(ctx, f = {}) {
  const whs = warehouses(ctx); const wIds = whs.map((w) => w.id);
  let rows = q.all('SELECT * FROM cx_items WHERE company_id = ? ORDER BY code', ctx.companyId).map((i) => {
    const st = q.all(`SELECT s.warehouse_id, s.qty, s.bin FROM cx_stock s WHERE s.item_id = ? AND s.warehouse_id IN (${ins(wIds)})`, i.id, ...wIds);
    const total = st.reduce((a, x) => a + x.qty, 0);
    return { ...i, stock: st.map((x) => ({ ...x, warehouse: whs.find((w) => w.id === x.warehouse_id)?.name })), total, low: total <= i.min_qty, serials: i.tracking === 'serial' ? q.get("SELECT COUNT(*) n FROM cx_serials WHERE item_id = ? AND status = 'in_stock'", i.id).n : null };
  });
  if (f.low) rows = rows.filter((x) => x.low);
  if (f.warehouse_id) rows = rows.filter((x) => x.stock.some((s) => s.warehouse_id === f.warehouse_id));
  if (f.q) rows = rows.filter((x) => `${x.code} ${x.name}`.includes(f.q));
  return rows;
}
export function saveItem(ctx, b, id) {
  if (!has(ctx, 'store') && !has(ctx, 'assets')) throw new HttpError(403, 'ليست لديك صلاحية إدارة الأصناف');
  const code = String(b.code || '').trim(), name = String(b.name || '').trim(); if (!code || !name) throw new HttpError(400, 'أدخل رمز الصنف واسمه');
  const cost = Math.round(Number(b.unit_cost || 0) * 100); if (!(cost >= 0)) throw new HttpError(400, 'تكلفة غير صالحة');
  if (id) { const it = itemRow(ctx, id); q.run('UPDATE cx_items SET code=?, name=?, unit=?, category=?, min_qty=?, unit_cost_halalas=? WHERE id = ?', code, name, b.unit || it.unit, b.category || it.category, Number(b.min_qty) || 0, cost, it.id); audit(ctx, 'cx.item.update', 'cx_item', it.id, { before: { name: it.name, min_qty: it.min_qty, cost: it.unit_cost_halalas }, after: { name, min_qty: Number(b.min_qty) || 0, cost } }); return { ok: true, id: it.id }; }
  if (q.get('SELECT 1 FROM cx_items WHERE company_id = ? AND code = ?', ctx.companyId, code)) throw new HttpError(409, 'رمز الصنف مستخدم');
  const nid = uid('itm_');
  q.run('INSERT INTO cx_items(id,company_id,code,name,unit,category,tracking,min_qty,unit_cost_halalas,qr_token) VALUES (?,?,?,?,?,?,?,?,?,?)', nid, ctx.companyId, code, name, b.unit || 'حبة', b.category || 'part', b.tracking === 'serial' ? 'serial' : 'qty', Number(b.min_qty) || 0, cost, token());
  audit(ctx, 'cx.item.create', 'cx_item', nid, { code, name }); return { ok: true, id: nid };
}
export function itemDetail(ctx, id) {
  const it = itemRow(ctx, id);
  const row = items(ctx).find((x) => x.id === it.id);
  const moves = stockMoves(ctx, { item_id: it.id });
  const serials = it.tracking === 'serial' ? q.all('SELECT s.*, w.name warehouse_name FROM cx_serials s LEFT JOIN cx_warehouses w ON w.id = s.warehouse_id WHERE s.item_id = ? ORDER BY s.serial', it.id).map((s) => ({ ...s, target_label: targetLabel(ctx, s.target_type, s.target_id) })) : [];
  return { item: row, moves, serials, warehouses: warehouses(ctx) };
}
function stockQty(wh, item) { return q.get('SELECT qty FROM cx_stock WHERE warehouse_id = ? AND item_id = ?', wh, item)?.qty || 0; }
function setStock(wh, item, qty) { q.run('INSERT INTO cx_stock(warehouse_id,item_id,qty) VALUES (?,?,?) ON CONFLICT(warehouse_id,item_id) DO UPDATE SET qty = excluded.qty', wh, item, qty); }

/** حركة مخزون واحدة (استلام/صرف/تحويل/مرتجع/جرد) — مفتاح العملية يمنع تكرار الصرف عند إعادة الإرسال */
export function stockMove(ctx, b) {
  return tx(() => {
    if (b.op_key) { const dup = q.get('SELECT * FROM cx_moves WHERE op_key = ?', b.op_key); if (dup) return { ok: true, duplicate: true, id: dup.id, no: dup.no }; }
    const kind = b.kind; if (!STOCK_MOVE_AR[kind]) throw new HttpError(400, 'نوع الحركة غير معروف');
    const it = itemRow(ctx, b.item_id);
    const wh = b.warehouse_id; if (!canStoreAt(ctx, wh)) throw new HttpError(403, 'ليست لديك صلاحية على هذا المستودع');
    let qty = Number(b.qty);
    let serial = null;
    if (it.tracking === 'serial' && kind !== 'count') {
      serial = b.serial_id ? q.get('SELECT * FROM cx_serials WHERE (id = ? OR qr_token = ? OR serial = ?) AND item_id = ? AND company_id = ?', b.serial_id, b.serial_id, b.serial_id, it.id, ctx.companyId) : null;
      if (kind === 'receive' && !serial) { const sn = String(b.serial || '').trim(); if (!sn) throw new HttpError(400, 'أدخل الرقم التسلسلي للوحدة'); if (q.get('SELECT 1 FROM cx_serials WHERE company_id = ? AND item_id = ? AND serial = ?', ctx.companyId, it.id, sn)) throw new HttpError(409, 'الرقم التسلسلي مسجل');
        const sid = uid('srl_'); q.run('INSERT INTO cx_serials(id,company_id,item_id,serial,warehouse_id,status,qr_token) VALUES (?,?,?,?,?,?,?)', sid, ctx.companyId, it.id, sn, wh, 'in_stock', token()); serial = q.get('SELECT * FROM cx_serials WHERE id = ?', sid); }
      if (!serial) throw new HttpError(400, 'امسح QR الوحدة أو اختر رقمها التسلسلي');
      qty = 1;
      if (['issue', 'transfer'].includes(kind) && (serial.status !== 'in_stock' || serial.warehouse_id !== wh)) throw new HttpError(409, `الوحدة ${serial.serial} ليست متاحة في هذا المستودع`);
      if (kind === 'return' && !['issued', 'installed'].includes(serial.status)) throw new HttpError(409, 'الوحدة غير مصروفة');
    }
    if (kind === 'count') { if (!(qty >= 0)) throw new HttpError(400, 'الكمية المعدودة غير صالحة'); }
    else if (!(qty > 0)) throw new HttpError(400, 'الكمية يجب أن تكون أكبر من صفر');
    const before = stockQty(wh, it.id);
    let after = before, toWh = null, delta = qty;
    if (kind === 'receive' || kind === 'return') after = before + qty;
    else if (kind === 'issue' || kind === 'transfer') { if (qty > before + 1e-9) throw new HttpError(409, `الرصيد المتاح ${before} ${it.unit} فقط`); after = before - qty; }
    else { after = qty; delta = qty - before; }
    if (kind === 'transfer') { toWh = b.to_warehouse_id; if (!toWh || toWh === wh || !q.get('SELECT 1 FROM cx_warehouses WHERE id = ? AND company_id = ?', toWh, ctx.companyId)) throw new HttpError(400, 'اختر مستودع الوجهة'); setStock(toWh, it.id, stockQty(toWh, it.id) + qty); }
    if (kind === 'issue' && !b.target_id && !b.work_order_id && !b.request_id) throw new HttpError(400, 'حدد الأصل أو أمر الورشة الذي صُرفت له القطعة');
    let wo = null;
    if (b.work_order_id) { wo = q.get('SELECT * FROM work_orders WHERE id = ? AND company_id = ?', b.work_order_id, ctx.companyId); if (!wo) throw new HttpError(404, 'أمر الورشة غير موجود'); if (wo.status !== 'open') throw new HttpError(409, 'أمر الورشة مغلق'); }
    const tType = wo?.target_type || b.target_type || null, tId = wo?.target_id || b.target_id || null;
    if (tId) targetLabel(ctx, tType, tId, true);
    setStock(wh, it.id, after);
    const cost = b.unit_cost != null && kind === 'receive' ? Math.round(Number(b.unit_cost) * 100) : it.unit_cost_halalas;
    if (kind === 'receive' && b.unit_cost != null) { // تكلفة متوسطة مرجحة
      const totalBefore = q.get('SELECT COALESCE(SUM(qty),0) s FROM cx_stock WHERE item_id = ?', it.id).s - qty;
      const avg = Math.round(((Math.max(0, totalBefore) * it.unit_cost_halalas) + qty * cost) / Math.max(1, totalBefore + qty));
      q.run('UPDATE cx_items SET unit_cost_halalas = ? WHERE id = ?', avg, it.id);
    }
    if (serial) {
      if (kind === 'issue') q.run("UPDATE cx_serials SET status = ?, warehouse_id = NULL, target_type = ?, target_id = ?, work_order_id = ? WHERE id = ?", tId ? 'installed' : 'issued', tType, tId, wo?.id || null, serial.id);
      if (kind === 'transfer') q.run('UPDATE cx_serials SET warehouse_id = ? WHERE id = ?', toWh, serial.id);
      if (kind === 'return') q.run("UPDATE cx_serials SET status = 'in_stock', warehouse_id = ?, target_type = NULL, target_id = NULL, work_order_id = NULL WHERE id = ?", wh, serial.id);
    }
    const id = uid('mv_'), no = nextNumber('cx_move', 'MV');
    q.run(`INSERT INTO cx_moves(id,no,company_id,kind,item_id,serial_id,from_warehouse_id,to_warehouse_id,qty,before_qty,after_qty,unit_cost_halalas,total_cost_halalas,target_type,target_id,work_order_id,request_id,request_line_id,note,op_key,by_user,received_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, no, ctx.companyId, kind, it.id, serial?.id || null, ['receive', 'return'].includes(kind) ? null : wh, kind === 'transfer' ? toWh : ['receive', 'return'].includes(kind) ? wh : null,
      kind === 'count' ? delta : qty, before, after, cost, Math.round(Math.abs(kind === 'count' ? delta : qty) * cost), tType, tId, wo?.id || null, b.request_id || null, b.request_line_id || null, b.note || null, b.op_key || null, ctx.userId, b.received_by || null);
    audit(ctx, 'cx.stock.' + kind, 'cx_item', it.id, { move: no, warehouse: wh, qty, before, after, serial: serial?.serial, target: tId, work_order: wo?.no, request: b.request_id || null });
    if (after <= it.min_qty && before > it.min_qty) for (const m of q.all("SELECT m.user_id FROM memberships m WHERE m.company_id = ? AND m.active = 1 AND m.role IN ('client_admin','carrier_admin','storekeeper')", ctx.companyId))
      notifyUser(ctx.companyId, m.user_id, `انخفض مخزون ${it.name}`, `الرصيد ${after} ${it.unit} — الحد الأدنى ${it.min_qty}`, `/cx/stock/items/${it.id}`, `low:${it.id}:${no}:${m.user_id}`);
    return { ok: true, id, no, before, after, serial: serial?.serial || null };
  });
}
export function stockMoves(ctx, f = {}) {
  const wIds = warehouses(ctx).map((w) => w.id);
  const w = ['m.company_id = ?'], p = [ctx.companyId];
  if (f.item_id) { w.push('m.item_id = ?'); p.push(f.item_id); }
  if (f.warehouse_id) { w.push('(m.from_warehouse_id = ? OR m.to_warehouse_id = ?)'); p.push(f.warehouse_id, f.warehouse_id); }
  if (f.kind) { w.push('m.kind = ?'); p.push(f.kind); }
  if (f.work_order_id) { w.push('m.work_order_id = ?'); p.push(f.work_order_id); }
  if (f.target) { w.push("m.target_type || ':' || m.target_id = ?"); p.push(f.target); }
  if (f.request_id) { w.push('m.request_id = ?'); p.push(f.request_id); }
  if (f.from) { w.push('m.at >= ?'); p.push(new Date(f.from + 'T00:00:00+03:00').toISOString()); }
  if (f.to) { w.push('m.at <= ?'); p.push(new Date(f.to + 'T23:59:59+03:00').toISOString()); }
  return q.all(`SELECT m.*, i.code item_code, i.name item_name, i.unit, s.serial, fw.name from_warehouse, tw.name to_warehouse, u.name by_name, wo.no work_order_no, r.no request_no
    FROM cx_moves m JOIN cx_items i ON i.id = m.item_id LEFT JOIN cx_serials s ON s.id = m.serial_id LEFT JOIN cx_warehouses fw ON fw.id = m.from_warehouse_id LEFT JOIN cx_warehouses tw ON tw.id = m.to_warehouse_id
    LEFT JOIN users u ON u.id = m.by_user LEFT JOIN work_orders wo ON wo.id = m.work_order_id LEFT JOIN cx_requests r ON r.id = m.request_id WHERE ${w.join(' AND ')} ORDER BY m.at DESC LIMIT 1000`, ...p)
    .filter((m) => [m.from_warehouse_id, m.to_warehouse_id].some((x) => x && wIds.includes(x)))
    .map((m) => ({ ...m, kind_ar: STOCK_MOVE_AR[m.kind], target_label: targetLabel(ctx, m.target_type, m.target_id) }));
}

/* ======================= أوامر الورشة والأصول التشغيلية ======================= */
function fleetTargets(ctx) {
  return ctx.companyType === 'client' ? q.all("SELECT 'asset' type, id, code label, name FROM assets WHERE company_id = ? ORDER BY code", ctx.companyId)
    : q.all("SELECT 'vehicle' type, id, plate label, COALESCE(vehicle_type,'صهريج') name FROM vehicles WHERE company_id = ? ORDER BY plate", ctx.companyId);
}
export function targetLabel(ctx, type, id, strict) {
  if (!type || !id) return null;
  const r = type === 'asset' ? q.get('SELECT code label, name FROM assets WHERE id = ? AND company_id = ?', id, ctx.companyId) : type === 'vehicle' ? q.get('SELECT plate label, vehicle_type name FROM vehicles WHERE id = ? AND company_id = ?', id, ctx.companyId) : type === 'cx_asset' ? q.get('SELECT code label, name FROM cx_assets WHERE id = ? AND company_id = ?', id, ctx.companyId) : null;
  if (!r && strict) throw new HttpError(404, 'الأصل غير موجود');
  return r ? `${r.label}${r.name ? ' — ' + r.name : ''}` : null;
}
export function workOrders(ctx, f = {}) {
  return q.all(`SELECT w.*, u.name opened_by_name FROM work_orders w LEFT JOIN users u ON u.id = w.opened_by WHERE w.company_id = ? ${f.status ? 'AND w.status = ?' : ''} ORDER BY w.opened_at DESC`, ctx.companyId, ...(f.status ? [f.status] : []))
    .map((w) => ({ ...w, target_label: targetLabel(ctx, w.target_type, w.target_id), parts_cost_halalas: q.get("SELECT COALESCE(SUM(CASE WHEN kind = 'issue' THEN total_cost_halalas WHEN kind = 'return' THEN -total_cost_halalas ELSE 0 END),0) s FROM cx_moves WHERE work_order_id = ?", w.id).s }));
}
export function createWorkOrder(ctx, b) {
  if (!has(ctx, 'workshop') && !has(ctx, 'store')) throw new HttpError(403, 'ليست لديك صلاحية «الورشة»');
  const label = targetLabel(ctx, b.target_type, b.target_id, true);
  const title = String(b.title || '').trim(); if (!title) throw new HttpError(400, 'اكتب وصف أمر العمل');
  const id = uid('wo_'), no = nextNumber('work_order', 'WO');
  q.run('INSERT INTO work_orders(id,no,company_id,target_type,target_id,title,opened_by,note) VALUES (?,?,?,?,?,?,?,?)', id, no, ctx.companyId, b.target_type, b.target_id, title, ctx.userId, b.note || null);
  audit(ctx, 'cx.wo.create', b.target_type, b.target_id, { work_order: no, title, target: label });
  return { ok: true, id, no };
}
export function workOrder(ctx, id) {
  const w = workOrders(ctx).find((x) => x.id === id); if (!w) throw new HttpError(404, 'أمر الورشة غير موجود');
  return { ...w, parts: stockMoves(ctx, { work_order_id: id }), requests: q.all('SELECT id, no, status, title FROM cx_requests WHERE work_order_id = ?', id).map((r) => ({ ...r, status_ar: REQ_STATUS[r.status] })) };
}
export function closeWorkOrder(ctx, id) {
  if (!has(ctx, 'workshop')) throw new HttpError(403, 'ليست لديك صلاحية «الورشة»');
  const w = q.get('SELECT * FROM work_orders WHERE id = ? AND company_id = ?', id, ctx.companyId); if (!w || w.status !== 'open') throw new HttpError(404, 'أمر الورشة غير مفتوح');
  q.run("UPDATE work_orders SET status = 'closed', closed_at = ?, closed_by = ? WHERE id = ?", now(), ctx.userId, id); audit(ctx, 'cx.wo.close', w.target_type, w.target_id, { work_order: w.no }); return { ok: true };
}
/** قطع الغيار المركبة على أصل تشغيلي (للبروفايل والتقرير) */
export const partsForTarget = (ctx, type, id) => stockMoves(ctx, { target: `${type}:${id}` }).filter((m) => ['issue', 'return'].includes(m.kind));

/* ======================= العُهد والأصول ======================= */
const assetRow = (ctx, idOrToken) => {
  const a = q.get('SELECT * FROM cx_assets WHERE (id = ? OR qr_token = ? OR code = ?) AND company_id = ?', idOrToken, idOrToken, idOrToken, ctx.companyId);
  if (!a) throw new HttpError(404, 'الأصل غير موجود'); return a;
};
const assetOut = (ctx, a) => ({ ...a, type_ar: ASSET_TYPES[a.type] || a.type, status_ar: ASSET_STATUS[a.status], holder_name: holderName(a.holder_type, a.holder_id), mine: a.holder_type === 'employee' && a.holder_id === ctx.membershipId,
  branch_name: a.branch_id && q.get('SELECT name FROM branches WHERE id = ?', a.branch_id)?.name, project_code: a.project_id && q.get('SELECT code FROM projects WHERE id = ?', a.project_id)?.code, warehouse_name: a.warehouse_id && q.get('SELECT name FROM cx_warehouses WHERE id = ?', a.warehouse_id)?.name,
  overdue: a.status === 'assigned' && a.due_back_on && a.due_back_on < today(), pending_confirm: !!q.get("SELECT 1 FROM cx_asset_moves WHERE asset_id = ? AND confirm_status = 'pending'", a.id), value_sar: a.value_halalas != null ? a.value_halalas / 100 : null });
export function assets(ctx, f = {}) {
  const all = has(ctx, 'assets') || has(ctx, 'store') || has(ctx, 'reports');
  let rows = q.all('SELECT * FROM cx_assets WHERE company_id = ? ORDER BY code', ctx.companyId).filter((a) => (all ? inScope(ctx, a.branch_id, a.project_id) : a.holder_type === 'employee' && a.holder_id === ctx.membershipId)).map((a) => assetOut(ctx, a));
  if (f.status) rows = rows.filter((a) => a.status === f.status);
  if (f.type) rows = rows.filter((a) => a.type === f.type);
  if (f.holder) rows = rows.filter((a) => `${a.holder_type}:${a.holder_id}` === f.holder);
  if (f.branch_id) rows = rows.filter((a) => a.branch_id === f.branch_id);
  if (f.overdue) rows = rows.filter((a) => a.overdue);
  if (f.with_employees) rows = rows.filter((a) => a.holder_type === 'employee');
  if (f.pending_confirm) rows = rows.filter((a) => a.pending_confirm);
  if (f.q) rows = rows.filter((a) => `${a.code} ${a.name} ${a.serial || ''} ${a.holder_name || ''}`.includes(f.q));
  return rows;
}
export function myCustody(ctx) {
  const rows = q.all("SELECT * FROM cx_assets WHERE company_id = ? AND holder_type = 'employee' AND holder_id = ?", ctx.companyId, ctx.membershipId).map((a) => ({ ...assetOut(ctx, a), last_move: q.get("SELECT id, no, kind, confirm_status, at FROM cx_asset_moves WHERE asset_id = ? AND to_holder_id = ? ORDER BY at DESC LIMIT 1", a.id, ctx.membershipId) }));
  return { assets: rows, requests: q.all("SELECT id, no, type, status, title, created_at FROM cx_requests WHERE requester_membership_id = ? AND type LIKE 'custody%' ORDER BY created_at DESC LIMIT 20", ctx.membershipId).map((r) => ({ ...r, type_ar: TYPES[r.type].label, status_ar: REQ_STATUS[r.status] })) };
}
export function saveAsset(ctx, b, id, opts = {}) {
  need(ctx, 'assets');
  const code = String(b.code || '').trim(), name = String(b.name || '').trim(); if (!code || !name) throw new HttpError(400, 'أدخل رقم الأصل واسمه');
  if (!ASSET_TYPES[b.type]) throw new HttpError(400, 'اختر نوع الأصل');
  const proj = b.project_id ? q.get('SELECT * FROM projects WHERE id = ? AND company_id = ?', b.project_id, ctx.companyId) : null;
  const branch = proj?.branch_id || b.branch_id || null;
  if (!inScope(ctx, branch, proj?.id)) throw new HttpError(403, 'الفرع خارج نطاقك');
  const value = b.value != null && b.value !== '' ? Math.round(Number(b.value) * 100) : null;
  if (id) { const a = assetRow(ctx, id); q.run('UPDATE cx_assets SET code=?, name=?, type=?, serial=?, branch_id=?, project_id=?, location=?, warehouse_id=?, condition=?, accessories=?, value_halalas=? WHERE id = ?', code, name, b.type, b.serial || null, branch, proj?.id || null, b.location || null, b.warehouse_id || a.warehouse_id, b.condition || a.condition, b.accessories ?? a.accessories, value, a.id);
    attach(ctx, 'asset', a.id, b.files); audit(ctx, 'cx.asset.update', 'cx_asset', a.id, { before: { name: a.name, serial: a.serial, location: a.location }, after: { name, serial: b.serial, location: b.location } }); return { ok: true, id: a.id }; }
  if (q.get('SELECT 1 FROM cx_assets WHERE company_id = ? AND UPPER(code) = ?', ctx.companyId, code.toUpperCase())) throw new HttpError(409, `رقم الأصل ${code} مسجل مسبقًا في الشركة`);
  if (b.serial && q.get('SELECT 1 FROM cx_assets WHERE company_id = ? AND serial = ?', ctx.companyId, b.serial)) throw new HttpError(409, 'الرقم التسلسلي مسجل لأصل آخر');
  const nid = uid('cxa_');
  q.run('INSERT INTO cx_assets(id,company_id,code,name,type,serial,branch_id,project_id,location,warehouse_id,condition,accessories,value_halalas,qr_token,created_by,import_batch) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    nid, ctx.companyId, code, name, b.type, b.serial || null, branch, proj?.id || null, b.location || null, b.warehouse_id || null, b.condition || 'جيدة', b.accessories || null, value, token(), ctx.userId, opts.batch || null);
  attach(ctx, 'asset', nid, b.files);
  assetMoveRow(ctx, q.get('SELECT * FROM cx_assets WHERE id = ?', nid), 'register', { status_after: 'available', condition_after: b.condition || 'جيدة' });
  if (!opts.quiet) audit(ctx, 'cx.asset.create', 'cx_asset', nid, { code, name, type: b.type });
  return { ok: true, id: nid, code, qr_token: q.get('SELECT qr_token FROM cx_assets WHERE id = ?', nid).qr_token };
}
function assetMoveRow(ctx, a, kind, o = {}) {
  const id = uid('cam_'), no = nextNumber('cx_asset_move', 'AM');
  q.run(`INSERT INTO cx_asset_moves(id,no,company_id,asset_id,kind,from_holder_type,from_holder_id,to_holder_type,to_holder_id,handed_by,received_by,status_before,status_after,condition_before,condition_after,accessories,note,request_id,confirm_status,review_result,by_user)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, no, ctx.companyId, a.id, kind, o.from_type ?? a.holder_type ?? null, o.from_id ?? a.holder_id ?? null, o.to_type || null, o.to_id || null,
    o.handed_by || ctx.userName, o.received_by || null, a.status, o.status_after || a.status, a.condition, o.condition_after || a.condition, o.accessories ?? a.accessories, o.note || null, o.request_id || null, o.confirm || null, o.review_result || null, ctx.userId);
  attach(ctx, 'asset_move', id, o.files);
  return { id, no };
}
/** حركة عهدة: تسليم/إرجاع/نقل/صيانة/عودة من الصيانة/فقد/تلف/إغلاق مراجعة */
export function assetAction(ctx, idOrToken, b) {
  return tx(() => {
    const a = assetRow(ctx, idOrToken); const act = b.action;
    if (!MOVE_AR[act] || act === 'register') throw new HttpError(400, 'إجراء غير معروف');
    const holderIsMe = a.holder_type === 'employee' && a.holder_id === ctx.membershipId;
    if (!(has(ctx, 'assets') || has(ctx, 'store'))) throw new HttpError(403, 'تنفيذ حركات العهدة للمستودع أو مسؤول العُهد');
    if (!inScope(ctx, a.branch_id, a.project_id)) throw new HttpError(403, 'الأصل خارج نطاقك');
    const cond = String(b.condition || '').trim(); let rq = null;
    if (b.request_id) { rq = q.get('SELECT * FROM cx_requests WHERE id = ? AND company_id = ?', b.request_id, ctx.companyId); if (!rq) throw new HttpError(404, 'الطلب غير موجود'); if (!['approved', 'partially_fulfilled'].includes(rq.status)) throw new HttpError(409, 'الطلب غير معتمد للتنفيذ'); }
    let o;
    if (act === 'issue' || act === 'transfer') {
      const toType = b.to_type || 'employee', toId = b.to_id || (rq && (rq.type === 'custody_transfer' ? rq.to_membership_id : rq.requester_membership_id));
      if (toType === 'employee' && !q.get('SELECT 1 FROM memberships WHERE id = ? AND company_id = ? AND active = 1', toId, ctx.companyId)) throw new HttpError(400, 'اختر الموظف المستلم');
      if (toType === 'project' && !q.get('SELECT 1 FROM projects WHERE id = ? AND company_id = ?', toId, ctx.companyId)) throw new HttpError(400, 'اختر المشروع');
      if (act === 'issue' && a.status !== 'available') throw new HttpError(409, `الأصل ${a.code} حالته «${ASSET_STATUS[a.status]}» — لا يمكن تسليمه`);
      if (act === 'transfer' && a.status !== 'assigned') throw new HttpError(409, 'النقل لعهدة مسلّمة فقط');
      if (a.holder_type === toType && a.holder_id === toId) throw new HttpError(409, 'الأصل لدى نفس المستلم');
      if (!cond) throw new HttpError(400, 'صف حالة الأصل عند التسليم');
      const due = b.due_back_on && /^\d{4}-\d{2}-\d{2}$/.test(b.due_back_on) ? b.due_back_on : null;
      q.run("UPDATE cx_assets SET status = 'assigned', holder_type = ?, holder_id = ?, condition = ?, accessories = ?, due_back_on = ?, warehouse_id = NULL, project_id = COALESCE(?, project_id), branch_id = COALESCE(?, branch_id) WHERE id = ?",
        toType, toId, cond, b.accessories ?? a.accessories, due, rq?.project_id || (toType === 'project' ? toId : null), rq?.branch_id || null, a.id);
      o = assetMoveRow(ctx, a, act, { to_type: toType, to_id: toId, received_by: holderName(toType, toId), status_after: 'assigned', condition_after: cond, accessories: b.accessories, note: b.note, request_id: rq?.id, confirm: toType === 'employee' ? 'pending' : null, files: b.files });
      if (toType === 'employee') { const u = userOfMember(toId); if (u) notifyUser(ctx.companyId, u, `سُلّمت لك عهدة: ${a.name} (${a.code})`, 'افتح «عُهدي» وأكد الاستلام أو أبلغ عن اختلاف', '/cx/my', `cam:${o.id}`); }
    } else if (act === 'return') {
      if (a.status !== 'assigned' && a.status !== 'review') throw new HttpError(409, 'الأصل ليس عهدة لدى أحد');
      if (!cond) throw new HttpError(400, 'سجّل حالة الأصل عند الإرجاع');
      if (!(b.files || []).length) throw new HttpError(400, 'أرفق صور الأصل عند الإرجاع');
      const result = b.result || 'available'; if (!['available', 'maintenance', 'review'].includes(result)) throw new HttpError(400, 'حدد نتيجة الفحص');
      q.run('UPDATE cx_assets SET status = ?, holder_type = NULL, holder_id = NULL, condition = ?, accessories = ?, due_back_on = NULL, warehouse_id = COALESCE(?, warehouse_id) WHERE id = ?', result, cond, b.accessories ?? a.accessories, b.warehouse_id || null, a.id);
      o = assetMoveRow(ctx, a, 'return', { received_by: ctx.userName, handed_by: holderName(a.holder_type, a.holder_id), status_after: result, condition_after: cond, accessories: b.accessories, note: b.note, request_id: rq?.id, review_result: result, files: b.files });
      if (result === 'review') notifyAssets(ctx, `اختلاف في إرجاع ${a.code}`, cond, `/cx/assets/${a.id}`, `rv:${o.id}`);
    } else if (act === 'maintenance' || act === 'lost' || act === 'damaged') {
      if (!String(b.note || '').trim()) throw new HttpError(400, 'اكتب السبب / الملاحظة');
      const st = act === 'maintenance' ? 'maintenance' : act;
      q.run(`UPDATE cx_assets SET status = ?${act === 'lost' ? '' : ', condition = COALESCE(?, condition)'} WHERE id = ?`, st, ...(act === 'lost' ? [] : [cond || null]), a.id);
      o = assetMoveRow(ctx, a, act, { status_after: st, condition_after: cond || a.condition, note: b.note, request_id: rq?.id, files: b.files, to_type: a.holder_type, to_id: a.holder_id });
    } else if (act === 'maintenance_back' || act === 'review_close') {
      if (act === 'maintenance_back' && a.status !== 'maintenance') throw new HttpError(409, 'الأصل ليس في الصيانة');
      if (act === 'review_close' && a.status !== 'review') throw new HttpError(409, 'الأصل ليس تحت المراجعة');
      const st = a.holder_id ? 'assigned' : b.result === 'damaged' ? 'damaged' : 'available';
      q.run('UPDATE cx_assets SET status = ?, condition = COALESCE(?, condition) WHERE id = ?', st, cond || null, a.id);
      o = assetMoveRow(ctx, a, act, { status_after: st, condition_after: cond || a.condition, note: b.note, files: b.files, to_type: a.holder_type, to_id: a.holder_id });
      if (act === 'review_close') q.run("UPDATE cx_asset_moves SET confirm_status = 'confirmed', dispute_note = COALESCE(dispute_note,'') || ' — أُغلقت المراجعة: ' || ? WHERE asset_id = ? AND confirm_status = 'disputed'", b.note || '', a.id);
    }
    audit(ctx, 'cx.asset.' + act, 'cx_asset', a.id, { move: o.no, request: rq?.no, to: b.to_id ? holderName(b.to_type || 'employee', b.to_id) : null, condition: cond || null });
    if (rq) fulfilAfterAsset(ctx, rq, act);
    return { ok: true, ...o, asset: assetOut(ctx, q.get('SELECT * FROM cx_assets WHERE id = ?', a.id)) };
  });
}
function notifyAssets(ctx, title, body, link, key) {
  for (const m of q.all("SELECT id, user_id, role FROM memberships WHERE company_id = ? AND active = 1", ctx.companyId))
    if (ADMIN_ROLES.includes(m.role) || J(q.get('SELECT perms_json FROM cx_grants WHERE membership_id = ?', m.id)?.perms_json, ROLE_DEFAULT[m.role] || []).includes('assets')) notifyUser(ctx.companyId, m.user_id, title, body, link, `${key}:${m.user_id}`);
}
/** تأكيد استلام العهدة أو الإبلاغ عن اختلاف — من الموظف نفسه */
export function confirmCustody(ctx, moveId, b) {
  return tx(() => {
    const mv = q.get('SELECT * FROM cx_asset_moves WHERE id = ? AND company_id = ?', moveId, ctx.companyId);
    if (!mv || mv.to_holder_type !== 'employee' || mv.to_holder_id !== ctx.membershipId) throw new HttpError(404, 'الحركة غير موجودة');
    if (mv.confirm_status !== 'pending') throw new HttpError(409, 'تم التعامل مع هذا التسليم');
    const a = q.get('SELECT * FROM cx_assets WHERE id = ?', mv.asset_id);
    if (b.decision === 'confirm') {
      q.run("UPDATE cx_asset_moves SET confirm_status = 'confirmed', confirmed_at = ? WHERE id = ?", now(), mv.id);
      if (mv.request_id) { const r = q.get('SELECT * FROM cx_requests WHERE id = ?', mv.request_id); if (r && r.status === 'fulfilled') { q.run("UPDATE cx_requests SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?", now(), now(), r.id); event(r.company_id, r.id, 'completed', ctx.userId, { note: 'أكد الموظف الاستلام' }); } }
    } else if (b.decision === 'dispute') {
      const note = String(b.note || '').trim(); if (!note) throw new HttpError(400, 'اكتب الاختلاف في الحالة أو الملحقات');
      q.run("UPDATE cx_asset_moves SET confirm_status = 'disputed', confirmed_at = ?, dispute_note = ? WHERE id = ?", now(), note, mv.id);
      q.run("UPDATE cx_assets SET status = 'review' WHERE id = ?", a.id);
      attach(ctx, 'asset_move', mv.id, b.files);
      notifyAssets(ctx, `أبلغ ${ctx.userName} عن اختلاف في العهدة ${a.code}`, note, `/cx/assets/${a.id}`, `dsp:${mv.id}`);
    } else throw new HttpError(400, 'القرار غير معروف');
    audit(ctx, 'cx.custody.' + b.decision, 'cx_asset', a.id, { move: mv.no, note: b.note || null });
    return { ok: true };
  });
}
export function assetDetail(ctx, idOrToken) {
  const a = assetRow(ctx, idOrToken);
  const mine = a.holder_type === 'employee' && a.holder_id === ctx.membershipId;
  if (!(mine || has(ctx, 'assets') || has(ctx, 'store') || has(ctx, 'reports'))) throw new HttpError(404, 'الأصل غير موجود');
  if (!mine && !inScope(ctx, a.branch_id, a.project_id)) throw new HttpError(404, 'الأصل غير موجود');
  const moves = q.all('SELECT m.*, u.name by_name, r.no request_no FROM cx_asset_moves m LEFT JOIN users u ON u.id = m.by_user LEFT JOIN cx_requests r ON r.id = m.request_id WHERE m.asset_id = ? ORDER BY m.at DESC', a.id)
    .map((m) => ({ ...m, kind_ar: MOVE_AR[m.kind], from_name: holderName(m.from_holder_type, m.from_holder_id), to_name: holderName(m.to_holder_type, m.to_holder_id), status_before_ar: ASSET_STATUS[m.status_before], status_after_ar: ASSET_STATUS[m.status_after], files: filesOf('asset_move', m.id) }));
  const manage = has(ctx, 'assets') || has(ctx, 'store');
  const actions = !manage ? [] : a.status === 'available' ? ['issue', 'maintenance', 'damaged', 'lost'] : a.status === 'assigned' ? ['return', 'transfer', 'maintenance', 'damaged', 'lost'] : a.status === 'maintenance' ? ['maintenance_back', 'lost'] : a.status === 'review' ? ['review_close', 'return'] : a.status === 'damaged' ? ['maintenance', 'review_close'] : [];
  const pending = q.all("SELECT id, no, type, title FROM cx_requests WHERE asset_id = ? AND status IN ('approved','partially_fulfilled')", a.id).concat(a.status === 'available' ? q.all("SELECT id, no, type, title FROM cx_requests WHERE company_id = ? AND type IN ('custody_new','custody_replace') AND status = 'approved' ORDER BY approved_at", ctx.companyId) : []);
  return { asset: assetOut(ctx, a), files: filesOf('asset', a.id), moves, actions: actions.map((k) => ({ key: k, label: MOVE_AR[k] })), open_requests: pending.map((r) => ({ ...r, type_ar: TYPES[r.type].label })), my_pending: mine ? moves.find((m) => m.confirm_status === 'pending' && m.to_holder_id === ctx.membershipId) || null : null, can_manage: manage };
}
/** كشف إخلاء الطرف: العُهد المعادة والتي لا تزال باسم الموظف */
export function clearance(ctx, mid) {
  if (mid !== ctx.membershipId && !(has(ctx, 'assets') || has(ctx, 'reports'))) throw new HttpError(403, 'كشف إخلاء الطرف للمخولين');
  const m = q.get('SELECT m.*, u.name, u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.id = ? AND m.company_id = ?', mid, ctx.companyId); if (!m) throw new HttpError(404, 'الموظف غير موجود');
  const ids = q.all("SELECT DISTINCT asset_id FROM cx_asset_moves WHERE company_id = ? AND ((to_holder_type = 'employee' AND to_holder_id = ?) OR (from_holder_type = 'employee' AND from_holder_id = ?))", ctx.companyId, mid, mid).map((x) => x.asset_id);
  const rows = ids.map((id) => {
    const a = q.get('SELECT * FROM cx_assets WHERE id = ?', id);
    const issued = q.get("SELECT id, no, at FROM cx_asset_moves WHERE asset_id = ? AND to_holder_type = 'employee' AND to_holder_id = ? ORDER BY at DESC LIMIT 1", id, mid);
    const ret = q.get("SELECT id, no, at, kind, condition_after, status_after FROM cx_asset_moves WHERE asset_id = ? AND from_holder_type = 'employee' AND from_holder_id = ? AND at >= ? ORDER BY at DESC LIMIT 1", id, mid, issued?.at || '');
    const still = a.holder_type === 'employee' && a.holder_id === mid;
    return { asset_id: id, code: a.code, name: a.name, type_ar: ASSET_TYPES[a.type], serial: a.serial, still_held: still, status_ar: ASSET_STATUS[a.status], issued_move: issued, return_move: still ? null : ret, return_kind_ar: ret ? MOVE_AR[ret.kind] : null };
  });
  return { employee: { id: m.id, name: m.name, email: m.email, role: m.role, active: !!m.active }, held: rows.filter((r) => r.still_held), returned: rows.filter((r) => !r.still_held), cleared: !rows.some((r) => r.still_held), at: now() };
}

/* ======================= QR ======================= */
export function scan(ctx, tok) {
  const a = q.get('SELECT id, company_id FROM cx_assets WHERE qr_token = ?', tok);
  const i = !a && q.get('SELECT id, company_id FROM cx_items WHERE qr_token = ?', tok);
  const s = !a && !i && q.get('SELECT id, company_id, item_id FROM cx_serials WHERE qr_token = ?', tok);
  const hit = a || i || s;
  if (!hit || hit.company_id !== ctx.companyId) throw new HttpError(404, 'رمز غير معروف لدى شركتك');
  if (a) { assetDetail(ctx, a.id); return { kind: 'asset', id: a.id, to: `/cx/assets/${a.id}` }; }
  if (!(has(ctx, 'store') || has(ctx, 'reports') || has(ctx, 'assets'))) throw new HttpError(403, 'عرض الأصناف للمستودع والمخولين');
  return i ? { kind: 'item', id: i.id, to: `/cx/stock/items/${i.id}` } : { kind: 'serial', id: s.id, item_id: s.item_id, to: `/cx/stock/items/${s.item_id}?serial=${s.id}` };
}
export async function labels(ctx, kind, ids, origin) {
  if (!(has(ctx, 'assets') || has(ctx, 'store'))) throw new HttpError(403, 'طباعة الملصقات للمستودع ومسؤول العُهد');
  const QR = await import('qrcode');
  const company = q.get('SELECT name_ar FROM companies WHERE id = ?', ctx.companyId)?.name_ar;
  const rows = ids.map((id) => kind === 'asset' ? q.get('SELECT code, name, serial sub, qr_token tok FROM cx_assets WHERE id = ? AND company_id = ?', id, ctx.companyId)
    : kind === 'item' ? q.get('SELECT code, name, unit sub, qr_token tok FROM cx_items WHERE id = ? AND company_id = ?', id, ctx.companyId)
      : q.get('SELECT i.code, i.name, s.serial sub, s.qr_token tok FROM cx_serials s JOIN cx_items i ON i.id = s.item_id WHERE s.id = ? AND s.company_id = ?', id, ctx.companyId)).filter(Boolean);
  if (!rows.length) throw new HttpError(404, 'لا توجد سجلات للطباعة');
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cells = await Promise.all(rows.map(async (r) => `<div class="l"><div class="q">${await QR.toString(`${origin}/x/${r.tok}`, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' })}</div><div class="t"><b>${esc(company)}</b><span class="n">${esc(r.name)}</span><span class="c">${esc(r.code)}</span>${r.sub ? `<span class="s">${esc(kind === 'item' ? 'الوحدة: ' + r.sub : 'S/N ' + r.sub)}</span>` : ''}</div></div>`));
  audit(ctx, 'cx.labels', 'company', ctx.companyId, { kind, count: rows.length });
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>ملصقات QR</title><style>body{font-family:system-ui,Tahoma,sans-serif;margin:12px}.bar{margin-bottom:10px}.g{display:grid;grid-template-columns:repeat(auto-fill,62mm);gap:4mm}.l{border:1px dashed #999;border-radius:6px;padding:3mm;display:flex;gap:3mm;align-items:center;height:30mm;box-sizing:border-box;break-inside:avoid}.q{width:24mm;height:24mm;flex:none}.q svg{width:100%;height:100%}.t{display:flex;flex-direction:column;gap:1mm;font-size:9pt;overflow:hidden}.t b{font-size:8pt;color:#0b1240}.n{font-weight:700}.c{font-family:monospace;font-size:10pt}.s{font-size:7.5pt;color:#555}@media print{.bar{display:none}body{margin:0}}</style></head><body><div class="bar"><button onclick="print()">طباعة</button> ${rows.length} ملصق</div><div class="g">${cells.join('')}</div></body></html>`;
}

/* ======================= الطلبات ======================= */
function requestRow(ctx, id) {
  const r = q.get('SELECT * FROM cx_requests WHERE id = ? AND company_id = ?', id, ctx.companyId); if (!r) throw new HttpError(404, 'الطلب غير موجود');
  if (!canSeeRequest(ctx, r)) throw new HttpError(404, 'الطلب غير موجود');
  return r;
}
function canSeeRequest(ctx, r) {
  if (r.requester_membership_id === ctx.membershipId || isAdmin(ctx)) return true;
  const steps = J(r.steps_json, []);
  if (steps.some((s) => s.members.includes(ctx.membershipId) || s.members.some((m) => delegatesOf(m).includes(ctx.membershipId)))) return true;
  if (q.get('SELECT 1 FROM cx_decisions WHERE request_id = ? AND user_id = ?', r.id, ctx.userId)) return true;
  if (!inScope(ctx, r.branch_id, r.project_id)) return false;
  if (has(ctx, 'reports')) return true;
  const g = TYPES[r.type].fulfil;
  if (g === 'store' && r.warehouse_id) return r.status !== 'cancelled' && canStoreAt(ctx, r.warehouse_id);
  return ['approved', 'partially_fulfilled', 'fulfilled', 'completed'].includes(r.status) && has(ctx, g);
}
function lineTotal(lines) { return lines.reduce((a, l) => a + Math.round(l.qty * l.unit_cost_halalas), 0); }
function buildRequest(ctx, b, prev) {
  const type = prev?.type || b.type; const T = TYPES[type]; if (!T) throw new HttpError(400, 'اختر نوع الطلب');
  const proj = b.project_id ? q.get('SELECT * FROM projects WHERE id = ? AND company_id = ?', b.project_id, ctx.companyId) : null;
  if (b.project_id && !proj) throw new HttpError(400, 'المشروع غير موجود');
  const branch = proj?.branch_id || b.branch_id || null;
  if (branch && !q.get('SELECT 1 FROM branches WHERE id = ? AND company_id = ?', branch, ctx.companyId)) throw new HttpError(400, 'الفرع غير موجود');
  if (!inScope(ctx, branch, proj?.id)) throw new HttpError(403, 'الفرع / المشروع خارج نطاقك');
  const reason = String(b.reason || '').trim(); if (reason.length < 3) throw new HttpError(400, 'اكتب سبب الطلب');
  const r = { type, branch_id: branch, project_id: proj?.id || null, reason, asset_id: null, target_type: null, target_id: null, work_order_id: null, warehouse_id: null, to_warehouse_id: null, to_membership_id: null, contract_id: null, supplier: b.supplier ? String(b.supplier).trim() : null, data: {}, lines: [], amount_halalas: 0, title: '' };
  const lines = (b.lines || []).map((l) => ({ item_id: l.item_id || null, description: String(l.description || '').trim(), qty: Number(l.qty), unit_cost_halalas: l.unit_cost != null && l.unit_cost !== '' ? Math.round(Number(l.unit_cost) * 100) : 0 }));
  if (T.group === 'custody') {
    if (type === 'custody_new') { if (!ASSET_TYPES[b.asset_type]) throw new HttpError(400, 'اختر نوع العهدة المطلوبة'); r.data = { asset_type: b.asset_type, spec: b.spec || null }; r.title = `${ASSET_TYPES[b.asset_type]}${b.spec ? ' — ' + b.spec : ''}`; }
    else {
      const a = assetRow(ctx, b.asset_id); r.asset_id = a.id;
      const mine = a.holder_type === 'employee' && a.holder_id === ctx.membershipId;
      if (!mine && !has(ctx, 'assets')) throw new HttpError(403, 'العهدة ليست باسمك');
      if (type === 'custody_transfer') { if (b.to_membership_id) { if (!q.get('SELECT 1 FROM memberships WHERE id = ? AND company_id = ? AND active = 1', b.to_membership_id, ctx.companyId)) throw new HttpError(400, 'الموظف المستلم غير موجود'); r.to_membership_id = b.to_membership_id; } else if (!proj) throw new HttpError(400, 'حدد الموظف أو المشروع المنقول إليه'); r.data = { to_project: !b.to_membership_id }; }
      if (type === 'custody_replace') r.data = { asset_type: a.type };
      r.title = `${a.name} (${a.code})`;
    }
    r.amount_halalas = b.estimated_value ? Math.round(Number(b.estimated_value) * 100) : 0;
  } else if (type === 'parts_issue' || type === 'stock_transfer') {
    const wh = q.get('SELECT * FROM cx_warehouses WHERE id = ? AND company_id = ?', b.warehouse_id, ctx.companyId); if (!wh) throw new HttpError(400, 'اختر المستودع');
    r.warehouse_id = wh.id;
    if (!lines.length) throw new HttpError(400, 'أضف صنفًا واحدًا على الأقل');
    for (const l of lines) { const it = itemRow(ctx, l.item_id); l.item_id = it.id; l.description = it.name; l.unit_cost_halalas = it.unit_cost_halalas; if (!(l.qty > 0)) throw new HttpError(400, `الكمية غير صالحة: ${it.name}`); if (it.tracking === 'serial' && !Number.isInteger(l.qty)) throw new HttpError(400, 'الأصناف المرقّمة بالعدد الصحيح'); }
    if (type === 'stock_transfer') { const to = q.get('SELECT * FROM cx_warehouses WHERE id = ? AND company_id = ?', b.to_warehouse_id, ctx.companyId); if (!to || to.id === wh.id) throw new HttpError(400, 'اختر مستودع الوجهة'); r.to_warehouse_id = to.id; r.title = `تحويل من ${wh.name} إلى ${to.name}`; }
    else {
      if (b.work_order_id) { const wo = q.get('SELECT * FROM work_orders WHERE id = ? AND company_id = ?', b.work_order_id, ctx.companyId); if (!wo || wo.status !== 'open') throw new HttpError(400, 'أمر الورشة غير مفتوح'); r.work_order_id = wo.id; r.target_type = wo.target_type; r.target_id = wo.target_id; }
      else if (b.target_id) { targetLabel(ctx, b.target_type, b.target_id, true); r.target_type = b.target_type; r.target_id = b.target_id; }
      else throw new HttpError(400, 'اربط الطلب بأمر الورشة أو بالمركبة / المعدة');
      r.title = `${lines.map((l) => `${l.qty} × ${l.description}`).join('، ')} — ${targetLabel(ctx, r.target_type, r.target_id)}`;
    }
    r.lines = lines; r.amount_halalas = lineTotal(lines);
  } else if (type === 'purchase') {
    if (!lines.length || lines.some((l) => !l.description || !(l.qty > 0))) throw new HttpError(400, 'أضف الأصناف المطلوبة بكمياتها');
    for (const l of lines) if (l.item_id) itemRow(ctx, l.item_id);
    r.lines = lines; r.amount_halalas = lineTotal(lines); r.title = lines.map((l) => `${l.qty} × ${l.description}`).join('، ');
    if (b.warehouse_id) r.warehouse_id = b.warehouse_id;
  } else if (type === 'repair') {
    if (b.asset_id) { const a = assetRow(ctx, b.asset_id); r.asset_id = a.id; r.title = `إصلاح ${a.name} (${a.code})`; }
    else if (b.target_id) { r.target_type = b.target_type; r.target_id = b.target_id; r.title = `إصلاح ${targetLabel(ctx, b.target_type, b.target_id, true)}`; }
    else throw new HttpError(400, 'اختر الأصل المطلوب إصلاحه');
    r.amount_halalas = b.estimated_value ? Math.round(Number(b.estimated_value) * 100) : 0;
  } else if (T.group === 'contract') {
    const d = { kind: type.split('_')[1], supplier: String(b.supplier || '').trim(), supplier_email: String(b.supplier_email || '').trim() || null, scope: String(b.scope || '').trim(), value: Number(b.value), start_date: b.start_date, end_date: b.end_date, duration_months: Number(b.duration_months) || null };
    if (type !== 'contract_new') { const c = q.get('SELECT * FROM cx_contracts WHERE id = ? AND company_id = ?', b.contract_id, ctx.companyId); if (!c) throw new HttpError(400, 'اختر العقد السابق'); r.contract_id = c.id; d.supplier ||= c.supplier; d.supplier_email ||= c.supplier_email; d.scope ||= c.scope; d.parent_no = c.no; d.parent_title = c.title; if (!b.project_id) { r.project_id = c.project_id; r.branch_id = c.branch_id; } }
    d.title = String(b.contract_title || '').trim() || (r.contract_id ? q.get('SELECT title FROM cx_contracts WHERE id = ?', r.contract_id).title : '');
    if (!d.title) throw new HttpError(400, 'اكتب عنوان العقد');
    if (!d.supplier) throw new HttpError(400, 'اكتب اسم المورد / الطرف الآخر');
    if (!d.scope) throw new HttpError(400, 'اكتب نطاق العمل');
    if (!(d.value >= 0)) throw new HttpError(400, 'قيمة العقد غير صالحة');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.start_date || '') || !/^\d{4}-\d{2}-\d{2}$/.test(d.end_date || '') || d.end_date <= d.start_date) throw new HttpError(400, 'حدد تاريخ البداية والنهاية');
    r.supplier = d.supplier; r.amount_halalas = Math.round(d.value * 100); r.data = d; r.title = `${TYPES[type].label.replace('طلب ', '')}: ${d.title} — ${d.supplier}`;
  }
  if (!r.branch_id && !r.project_id && ctx.companyType === 'client') throw new HttpError(400, 'حدد الفرع أو المشروع');
  return r;
}
export function createRequest(ctx, b) {
  return tx(() => {
    const r = buildRequest(ctx, b);
    const id = uid('cxr_'), no = nextNumber('cx_request', 'REQ');
    const row = { ...r, id, company_id: ctx.companyId, requester_membership_id: ctx.membershipId };
    const flow = pickFlow(ctx.companyId, row); const steps = resolveSteps(ctx.companyId, row, flow);
    const isContract = TYPES[r.type].group === 'contract';
    q.run(`INSERT INTO cx_requests(id,no,company_id,type,status,requester_membership_id,requester_user_id,branch_id,project_id,asset_id,target_type,target_id,work_order_id,warehouse_id,to_warehouse_id,to_membership_id,contract_id,title,reason,amount_halalas,supplier,data_json,flow_id,steps_json,step,step_since,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)`, id, no, ctx.companyId, r.type, 'pending', ctx.membershipId, ctx.userId, r.branch_id, r.project_id, r.asset_id, r.target_type, r.target_id, r.work_order_id, r.warehouse_id, r.to_warehouse_id, r.to_membership_id, r.contract_id,
      r.title, r.reason, r.amount_halalas, r.supplier, JSON.stringify(r.data), flow?.id || null, JSON.stringify(steps), now(), now());
    for (const l of r.lines) q.run('INSERT INTO cx_request_lines(id,request_id,item_id,description,qty,unit_cost_halalas) VALUES (?,?,?,?,?,?)', uid('crl_'), id, l.item_id, l.description, l.qty, l.unit_cost_halalas);
    attach(ctx, 'request', id, (b.files || []).filter((f) => f.kind !== 'contract_version'));
    if (isContract) { const vs = (b.files || []).filter((f) => f.kind === 'contract_version'); if (!vs.length) throw new HttpError(400, 'أرفق العرض أو مسودة العقد'); for (const f of vs) addVersionRow(ctx, id, f.file_id, f.note || 'النسخة المرفقة مع الطلب'); }
    event(ctx.companyId, id, 'submitted', ctx.userId, { flow: flow?.name, steps: steps.map((s) => s.label) });
    audit(ctx, 'cx.request.create', 'cx_request', id, { no, type: r.type, amount: r.amount_halalas, title: r.title });
    notifyStep(q.get('SELECT * FROM cx_requests WHERE id = ?', id));
    return { ok: true, id, no, next: nextActor(q.get('SELECT * FROM cx_requests WHERE id = ?', id)) };
  });
}
function addVersionRow(ctx, requestId, fileId, note, contractId) {
  const f = q.get('SELECT * FROM files WHERE id = ? AND company_id = ? AND created_by = ?', fileId, ctx.companyId, ctx.userId);
  if (!f || !String(f.kind).startsWith('cx')) throw new HttpError(400, 'ملف النسخة غير صالح');
  const v = (q.get('SELECT MAX(version) v FROM cx_contract_versions WHERE request_id = ?', requestId)?.v || 0) + 1;
  const id = uid('cxv_');
  q.run('INSERT INTO cx_contract_versions(id,company_id,request_id,contract_id,version,file_id,sha256,note,created_by) VALUES (?,?,?,?,?,?,?,?,?)', id, ctx.companyId, requestId, contractId || null, v, fileId, f.sha256, note || null, ctx.userId);
  return { id, version: v };
}
/** نسخة جديدة من العقد أثناء المراجعة: يعاد الاعتماد من البداية ليعرف كل معتمد أي نسخة راجع */
export function addVersion(ctx, requestId, b) {
  return tx(() => {
    const r = requestRow(ctx, requestId);
    if (TYPES[r.type].group !== 'contract') throw new HttpError(400, 'النسخ لطلبات العقود');
    if (!['pending', 'returned'].includes(r.status)) throw new HttpError(409, 'لا يمكن إضافة نسخة بعد الاعتماد');
    if (r.requester_membership_id !== ctx.membershipId && !has(ctx, 'contracts')) throw new HttpError(403, 'يضيف النسخة صاحب الطلب أو مسؤول العقود');
    const v = addVersionRow(ctx, r.id, b.file_id, b.note);
    const hadApprovals = q.get("SELECT 1 FROM cx_decisions WHERE request_id = ? AND revision = ? AND decision = 'approve'", r.id, r.revision);
    if (hadApprovals || r.status === 'returned') { q.run("UPDATE cx_requests SET status = 'pending', step = 0, revision = revision + 1, step_since = ?, updated_at = ? WHERE id = ?", now(), now(), r.id); event(r.company_id, r.id, 'restarted', ctx.userId, { reason: `نسخة جديدة رقم ${v.version}` }); notifyStep(q.get('SELECT * FROM cx_requests WHERE id = ?', r.id)); }
    event(r.company_id, r.id, 'version', ctx.userId, { version: v.version, note: b.note });
    audit(ctx, 'cx.contract.version', 'cx_request', r.id, { request: r.no, version: v.version });
    return { ok: true, ...v };
  });
}
export function decide(ctx, id, b) {
  return tx(() => {
    const r = requestRow(ctx, id);
    const acting = actingFor(ctx, r); if (!acting) throw new HttpError(403, 'الطلب ليس بانتظار موافقتك');
    const decision = b.decision; if (!['approve', 'reject', 'return', 'comment'].includes(decision)) throw new HttpError(400, 'القرار غير معروف');
    const comment = String(b.comment || '').trim();
    if (['reject', 'return', 'comment'].includes(decision) && !comment) throw new HttpError(400, decision === 'reject' ? 'اكتب سبب الرفض' : decision === 'return' ? 'اكتب المطلوب استكماله' : 'اكتب التعليق');
    const steps = J(r.steps_json, []); const s = steps[r.step];
    const version = TYPES[r.type].group === 'contract' ? q.get('SELECT id, version FROM cx_contract_versions WHERE request_id = ? ORDER BY version DESC LIMIT 1', r.id) : null;
    if (version && b.version_id && b.version_id !== version.id) throw new HttpError(409, 'أُضيفت نسخة أحدث من العقد — راجعها قبل القرار');
    q.run('INSERT INTO cx_decisions(request_id,step,revision,step_label,decision,user_id,membership_id,on_behalf_membership_id,comment,version_id) VALUES (?,?,?,?,?,?,?,?,?,?)', r.id, r.step, r.revision, s.label, decision, ctx.userId, ctx.membershipId, acting.delegated ? acting.as : null, comment || null, version?.id || null);
    const requesterUser = r.requester_user_id; let status = r.status;
    if (decision === 'approve') {
      if (r.step + 1 < steps.length) { q.run('UPDATE cx_requests SET step = step + 1, step_since = ?, updated_at = ? WHERE id = ?', now(), now(), r.id); notifyStep(q.get('SELECT * FROM cx_requests WHERE id = ?', r.id)); }
      else { status = 'approved'; q.run("UPDATE cx_requests SET status = 'approved', approved_at = ?, updated_at = ?, step = ? WHERE id = ?", now(), now(), steps.length, r.id); onApproved(ctx, q.get('SELECT * FROM cx_requests WHERE id = ?', r.id), version); }
    } else if (decision === 'reject') { status = 'rejected'; q.run("UPDATE cx_requests SET status = 'rejected', updated_at = ? WHERE id = ?", now(), r.id); }
    else if (decision === 'return') { status = 'returned'; q.run("UPDATE cx_requests SET status = 'returned', updated_at = ? WHERE id = ?", now(), r.id); }
    event(r.company_id, r.id, 'decision', ctx.userId, { decision, step: s.label, comment, on_behalf: acting.delegated ? memberName(acting.as) : null, version: version?.version });
    audit(ctx, 'cx.request.' + decision, 'cx_request', r.id, { request: r.no, step: s.label, comment, on_behalf: acting.delegated ? memberName(acting.as) : null, version: version?.version });
    const ttl = { approve: status === 'approved' ? `اعتُمد طلبك ${r.no}` : `وافق ${ctx.userName} على ${r.no} — انتقل للخطوة التالية`, reject: `رُفض طلبك ${r.no}`, return: `أُعيد طلبك ${r.no} للاستكمال`, comment: `تعليق على طلبك ${r.no}` }[decision];
    if (requesterUser !== ctx.userId) notifyUser(r.company_id, requesterUser, ttl, comment || r.title, `/cx/requests/${r.id}`, `cxd:${r.id}:${r.revision}:${r.step}:${decision}:${Date.now()}`);
    return { ok: true, status, next: nextActor(q.get('SELECT * FROM cx_requests WHERE id = ?', r.id)) };
  });
}
function fulfillers(r) {
  const g = TYPES[r.type].fulfil;
  return q.all('SELECT id, user_id, role FROM memberships WHERE company_id = ? AND active = 1', r.company_id).filter((m) => {
    if (ADMIN_ROLES.includes(m.role)) return g === 'contracts';
    const g2 = q.get('SELECT perms_json, warehouse_ids_json FROM cx_grants WHERE membership_id = ?', m.id);
    const perms = g2 ? J(g2.perms_json, []) : ROLE_DEFAULT[m.role] || [];
    if (!perms.includes(g)) return false;
    const wh = J(g2?.warehouse_ids_json, []); if (g === 'store' && wh.length && r.warehouse_id && !wh.includes(r.warehouse_id)) return false;
    return true;
  });
}
function onApproved(ctx, r, version) {
  const T = TYPES[r.type];
  if (T.group === 'contract') {
    const d = J(r.data_json, {});
    const cid = uid('cxc_'), no = nextNumber('cx_contract', 'CT');
    q.run(`INSERT INTO cx_contracts(id,no,company_id,title,supplier,supplier_email,project_id,branch_id,scope,value_halalas,start_date,end_date,status,parent_contract_id,request_id,approved_version_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'approved',?,?,?)`,
      cid, no, r.company_id, d.title, d.supplier, d.supplier_email, r.project_id, r.branch_id, d.scope, r.amount_halalas, d.start_date, d.end_date, r.contract_id, r.id, version?.id || null);
    q.run('UPDATE cx_contract_versions SET contract_id = ? WHERE request_id = ?', cid, r.id);
    q.run("UPDATE cx_requests SET status = 'fulfilled', fulfilled_at = ?, data_json = json_set(data_json, '$.new_contract_id', ?) WHERE id = ?", now(), cid, r.id);
    event(r.company_id, r.id, 'contract_created', ctx.userId, { contract: no, version: version?.version }, cid);
  }
  for (const m of fulfillers(r)) notifyUser(r.company_id, m.user_id, `للتنفيذ: ${r.no}`, `${T.label} — ${r.title}`, `/cx/requests/${r.id}`, `cxf:${r.id}:${m.user_id}`);
}
/** تعديل الطلب: من صاحبه عند الإرجاع، أو بعد الاعتماد (الكمية/المبلغ/المورد) — يعاد للمراجعة حسب سياسة الشركة */
export function editRequest(ctx, id, b) {
  return tx(() => {
    const r = requestRow(ctx, id);
    const owner = r.requester_membership_id === ctx.membershipId;
    const fulfil = has(ctx, TYPES[r.type].fulfil);
    if (r.status === 'returned' || r.status === 'pending') { if (!owner) throw new HttpError(403, 'يعدّل الطلب صاحبه'); }
    else if (r.status === 'approved') { if (!owner && !fulfil) throw new HttpError(403, 'ليست لديك صلاحية التعديل'); }
    else throw new HttpError(409, 'لا يمكن تعديل الطلب في حالته الحالية');
    const before = { amount: r.amount_halalas, supplier: r.supplier, lines: q.all('SELECT item_id, description, qty, unit_cost_halalas FROM cx_request_lines WHERE request_id = ? ORDER BY rowid', r.id) };
    const merged = { ...J(r.data_json, {}), ...r, ...b, lines: b.lines || before.lines.map((l) => ({ ...l, unit_cost: l.unit_cost_halalas / 100 })), type: r.type, contract_id: r.contract_id, asset_type: b.asset_type || J(r.data_json, {}).asset_type, value: b.value ?? J(r.data_json, {}).value, contract_title: b.contract_title ?? J(r.data_json, {}).title };
    const n = buildRequest(ctx, merged, r);
    const policy = settings(r.company_id).rereview;
    const qtyUp = n.lines.some((l, i) => !before.lines[i] || l.qty > before.lines[i].qty) || n.lines.length > before.lines.length;
    const changed = n.amount_halalas !== before.amount || (n.supplier || null) !== (before.supplier || null) || JSON.stringify(n.lines.map((l) => [l.item_id, l.qty])) !== JSON.stringify(before.lines.map((l) => [l.item_id, l.qty]));
    const material = r.status === 'approved' && (policy === 'any' ? changed : policy === 'increase' ? n.amount_halalas > before.amount || qtyUp || (n.supplier || null) !== (before.supplier || null) : false);
    q.run('UPDATE cx_requests SET title=?, reason=?, amount_halalas=?, supplier=?, data_json=?, branch_id=?, project_id=?, updated_at=? WHERE id = ?', n.title, n.reason, n.amount_halalas, n.supplier, JSON.stringify({ ...J(r.data_json, {}), ...n.data }), n.branch_id, n.project_id, now(), r.id);
    if (b.lines) { q.run('DELETE FROM cx_request_lines WHERE request_id = ? AND qty_done = 0', r.id); for (const l of n.lines) if (!q.get('SELECT 1 FROM cx_request_lines WHERE request_id = ? AND item_id IS ? AND description = ?', r.id, l.item_id, l.description)) q.run('INSERT INTO cx_request_lines(id,request_id,item_id,description,qty,unit_cost_halalas) VALUES (?,?,?,?,?,?)', uid('crl_'), r.id, l.item_id, l.description, l.qty, l.unit_cost_halalas); }
    attach(ctx, 'request', r.id, b.files);
    let restarted = false;
    if (r.status === 'returned' || material) {
      const fresh = resolveSteps(r.company_id, { ...r, ...n }, pickFlow(r.company_id, { ...r, ...n }) || {});
      q.run("UPDATE cx_requests SET status = 'pending', step = 0, revision = revision + 1, steps_json = ?, step_since = ?, approved_at = NULL WHERE id = ?", JSON.stringify(fresh), now(), r.id);
      restarted = true; notifyStep(q.get('SELECT * FROM cx_requests WHERE id = ?', r.id));
    }
    event(r.company_id, r.id, restarted ? (r.status === 'returned' ? 'resubmitted' : 'rereview') : 'edited', ctx.userId, { before: { amount: before.amount / 100, supplier: before.supplier }, after: { amount: n.amount_halalas / 100, supplier: n.supplier } });
    audit(ctx, 'cx.request.edit', 'cx_request', r.id, { request: r.no, before: { amount: before.amount, supplier: before.supplier, lines: before.lines.map((l) => `${l.qty} ${l.description}`) }, after: { amount: n.amount_halalas, supplier: n.supplier, lines: n.lines.map((l) => `${l.qty} ${l.description}`) }, rereview: material });
    return { ok: true, rereview: restarted, status: restarted ? 'pending' : r.status };
  });
}
export function cancelRequest(ctx, id, reason) {
  const r = requestRow(ctx, id);
  if (r.requester_membership_id !== ctx.membershipId && !isAdmin(ctx)) throw new HttpError(403, 'يلغي الطلب صاحبه أو مدير الشركة');
  if (!['pending', 'returned', 'approved'].includes(r.status) || q.get('SELECT 1 FROM cx_request_lines WHERE request_id = ? AND qty_done > 0', r.id)) throw new HttpError(409, 'لا يمكن إلغاء طلب بدأ تنفيذه');
  q.run("UPDATE cx_requests SET status = 'cancelled', updated_at = ? WHERE id = ?", now(), r.id); event(r.company_id, r.id, 'cancelled', ctx.userId, { reason }); audit(ctx, 'cx.request.cancel', 'cx_request', r.id, { request: r.no, reason });
  return { ok: true };
}
/** صرف قطع الغيار/التحويل من الطلب: تنفيذ جزئي أو كامل، ولا تُصرف الكمية نفسها مرتين */
export function fulfilLines(ctx, id, b) {
  return tx(() => {
    const r = requestRow(ctx, id);
    if (!['parts_issue', 'stock_transfer'].includes(r.type)) throw new HttpError(400, 'هذا الطلب لا يُنفّذ بصرف أصناف');
    if (!['approved', 'partially_fulfilled'].includes(r.status)) throw new HttpError(409, r.status === 'pending' ? 'الطلب لم يُعتمد بعد' : 'الطلب منفّذ أو مغلق');
    if (!canStoreAt(ctx, r.warehouse_id)) throw new HttpError(403, 'ليست لديك صلاحية على مستودع الطلب');
    const out = [];
    for (const x of b.lines || []) {
      const l = q.get('SELECT * FROM cx_request_lines WHERE id = ? AND request_id = ?', x.line_id, r.id); if (!l) throw new HttpError(404, 'بند غير موجود');
      if (b.op_key) { const dup = q.get('SELECT id, no FROM cx_moves WHERE op_key = ? OR op_key LIKE ?', `${b.op_key}:${l.id}`, `${b.op_key}:${l.id}:%`); if (dup) { out.push({ ok: true, duplicate: true, id: dup.id, no: dup.no }); continue; } }
      const serials = x.serial_ids || [];
      const qty = serials.length || Number(x.qty); if (!(qty > 0)) continue;
      if (l.qty_done + qty > l.qty + 1e-9) throw new HttpError(409, `${l.description}: المتبقي ${l.qty - l.qty_done} فقط`);
      const base = { kind: r.type === 'parts_issue' ? 'issue' : 'transfer', item_id: l.item_id, warehouse_id: r.warehouse_id, to_warehouse_id: r.to_warehouse_id, work_order_id: r.work_order_id, target_type: r.target_type, target_id: r.target_id, request_id: r.id, request_line_id: l.id, received_by: b.received_by || null, note: b.note || null };
      if (serials.length) for (const sid of serials) out.push(stockMove(ctx, { ...base, serial_id: sid, qty: 1, op_key: b.op_key ? `${b.op_key}:${l.id}:${sid}` : null }));
      else out.push(stockMove(ctx, { ...base, qty, op_key: b.op_key ? `${b.op_key}:${l.id}` : null }));
      if (!out[out.length - 1].duplicate) q.run('UPDATE cx_request_lines SET qty_done = qty_done + ? WHERE id = ?', qty, l.id);
    }
    if (!out.length) throw new HttpError(400, 'حدد الكميات المصروفة');
    const rem = q.get('SELECT SUM(qty - qty_done) s FROM cx_request_lines WHERE request_id = ?', r.id).s;
    const status = rem > 1e-9 ? 'partially_fulfilled' : 'completed';
    q.run(`UPDATE cx_requests SET status = ?, updated_at = ?${status === 'completed' ? ', fulfilled_at = ?, completed_at = ?' : ''} WHERE id = ?`, status, now(), ...(status === 'completed' ? [now(), now()] : []), r.id);
    event(r.company_id, r.id, 'fulfilled', ctx.userId, { moves: out.map((m) => m.no), status, remaining: rem });
    notifyUser(r.company_id, r.requester_user_id, status === 'completed' ? `تم صرف طلبك ${r.no} بالكامل` : `صُرف جزء من طلبك ${r.no}`, out.map((m) => m.no).join('، '), `/cx/requests/${r.id}`, `cxp:${r.id}:${out[0].no}`);
    return { ok: true, status, moves: out, remaining: rem };
  });
}
function fulfilAfterAsset(ctx, r, act) {
  let status = 'fulfilled';
  if (r.type === 'custody_return' || (r.type === 'custody_transfer' && !r.to_membership_id)) status = 'completed';
  if (r.type === 'repair') status = 'completed';
  q.run(`UPDATE cx_requests SET status = ?, fulfilled_at = ?, updated_at = ?${status === 'completed' ? ', completed_at = ?' : ''} WHERE id = ?`, status, now(), now(), ...(status === 'completed' ? [now()] : []), r.id);
  event(r.company_id, r.id, status === 'completed' ? 'completed' : 'delivered', ctx.userId, { action: MOVE_AR[act] });
  notifyUser(r.company_id, r.requester_user_id, status === 'completed' ? `اكتمل طلبك ${r.no}` : `تم تسليم طلبك ${r.no} — أكد الاستلام`, r.title, status === 'completed' ? `/cx/requests/${r.id}` : '/cx/my', `cxa:${r.id}:${status}`);
}
/** تنفيذ طلب الشراء أو الإصلاح */
export function fulfilOther(ctx, id, b) {
  return tx(() => {
    const r = requestRow(ctx, id);
    if (!['approved', 'partially_fulfilled'].includes(r.status)) throw new HttpError(409, 'الطلب غير معتمد للتنفيذ');
    if (r.type === 'purchase') {
      need(ctx, 'purchase');
      const po = String(b.po_number || '').trim(); if (!po) throw new HttpError(400, 'أدخل رقم أمر الشراء');
      const amount = b.amount != null && b.amount !== '' ? Math.round(Number(b.amount) * 100) : r.amount_halalas;
      const supplier = String(b.supplier || r.supplier || '').trim() || null;
      const pol = settings(r.company_id).rereview;
      const material = pol === 'any' ? amount !== r.amount_halalas || supplier !== r.supplier : pol === 'increase' ? amount > r.amount_halalas || (supplier !== r.supplier && r.supplier) : false;
      if (material) { event(r.company_id, r.id, 'rereview', ctx.userId, { before: { amount: r.amount_halalas / 100, supplier: r.supplier }, after: { amount: amount / 100, supplier } }); return editRequest(ctx, id, { supplier, lines: q.all('SELECT * FROM cx_request_lines WHERE request_id = ?', r.id).map((l, i, arr) => ({ item_id: l.item_id, description: l.description, qty: l.qty, unit_cost: i === 0 ? (amount - lineTotal(arr.slice(1))) / 100 / l.qty : l.unit_cost_halalas / 100 })) }); }
      q.run("UPDATE cx_requests SET status = 'completed', fulfilled_at = ?, completed_at = ?, updated_at = ?, data_json = json_set(data_json, '$.po_number', ?, '$.purchased_amount', ?), supplier = ? WHERE id = ?", now(), now(), now(), po, amount, supplier, r.id);
      event(r.company_id, r.id, 'completed', ctx.userId, { po_number: po, amount: amount / 100, supplier });
      notifyUser(r.company_id, r.requester_user_id, `تم الشراء لطلبك ${r.no}`, `أمر الشراء ${po}`, `/cx/requests/${r.id}`, `cxpo:${r.id}`);
      audit(ctx, 'cx.request.purchased', 'cx_request', r.id, { request: r.no, po, amount, supplier });
      return { ok: true, status: 'completed' };
    }
    if (r.type === 'repair') {
      need(ctx, 'workshop');
      if (r.asset_id) return assetAction(ctx, r.asset_id, { action: 'maintenance', note: b.note || `طلب الإصلاح ${r.no}`, request_id: r.id });
      const wo = createWorkOrder(ctx, { target_type: r.target_type, target_id: r.target_id, title: r.title, note: `من الطلب ${r.no}` });
      q.run("UPDATE cx_requests SET work_order_id = ? WHERE id = ?", wo.id, r.id); fulfilAfterAsset(ctx, r, 'maintenance');
      return { ok: true, status: 'completed', work_order: wo };
    }
    throw new HttpError(400, 'استخدم إجراء التنفيذ المناسب لنوع الطلب');
  });
}
function nextActor(r) {
  if (r.status === 'pending') { const s = J(r.steps_json, [])[r.step]; if (!s) return null; const dl = s.members.flatMap((m) => delegatesOf(m).map((d) => `${memberName(d)} (نيابة عن ${memberName(m)})`)); return { who: [...s.members.map(memberName), ...dl].filter(Boolean).join('، '), what: `الموافقة — ${s.label}`, since: r.step_since }; }
  if (r.status === 'returned') return { who: memberName(r.requester_membership_id), what: 'استكمال الطلب وإعادة إرساله' };
  if (['approved', 'partially_fulfilled'].includes(r.status)) { const f = TYPES[r.type].fulfil; return { who: ({ store: 'المستودع', purchase: 'المشتريات', workshop: 'الورشة', contracts: 'مسؤول العقود' })[f] + (r.warehouse_id ? ` — ${q.get('SELECT name FROM cx_warehouses WHERE id = ?', r.warehouse_id)?.name}` : ''), what: r.status === 'partially_fulfilled' ? 'صرف الكمية المتبقية' : 'التنفيذ / التسليم' }; }
  if (r.status === 'fulfilled') { if (TYPES[r.type].group === 'contract') { const c = q.get('SELECT * FROM cx_contracts WHERE request_id = ?', r.id); return { who: 'مسؤول العقود', what: c?.status === 'approved' ? 'إرسال النسخة المعتمدة للطرف الآخر' : CONTRACT_STATUS[c?.status] || '' }; } return { who: memberName(r.to_membership_id || r.requester_membership_id), what: 'تأكيد الاستلام' }; }
  return null;
}
const reqOut = (ctx, r) => ({ ...r, type_ar: TYPES[r.type].label, group: TYPES[r.type].group, status_ar: REQ_STATUS[r.status], requester_name: memberName(r.requester_membership_id), amount_sar: r.amount_halalas / 100, next: nextActor(r), data: J(r.data_json, {}), data_json: undefined, steps_json: undefined,
  branch_name: r.branch_id && q.get('SELECT name FROM branches WHERE id = ?', r.branch_id)?.name, project_code: r.project_id && q.get('SELECT code FROM projects WHERE id = ?', r.project_id)?.code, can_decide: !!actingFor(ctx, r),
  overdue: r.status === 'pending' && r.step_since && Date.now() - new Date(r.step_since) > settings(r.company_id).sla_hours * 3600e3 });
export function requests(ctx, f = {}) {
  let rows = q.all('SELECT * FROM cx_requests WHERE company_id = ? ORDER BY created_at DESC LIMIT 1000', ctx.companyId);
  if (f.box === 'mine') rows = rows.filter((r) => r.requester_membership_id === ctx.membershipId);
  else if (f.box === 'inbox') rows = rows.filter((r) => actingFor(ctx, r));
  else if (f.box === 'decided') rows = rows.filter((r) => q.get('SELECT 1 FROM cx_decisions WHERE request_id = ? AND user_id = ?', r.id, ctx.userId));
  else if (f.box === 'fulfil') rows = rows.filter((r) => ['approved', 'partially_fulfilled'].includes(r.status) && (TYPES[r.type].fulfil === 'store' ? (r.warehouse_id ? canStoreAt(ctx, r.warehouse_id) : has(ctx, 'store') || has(ctx, 'assets')) : has(ctx, TYPES[r.type].fulfil)));
  else rows = rows.filter((r) => canSeeRequest(ctx, r));
  if (f.status) rows = rows.filter((r) => (f.status === 'open' ? ['pending', 'returned', 'approved', 'partially_fulfilled', 'fulfilled'].includes(r.status) : r.status === f.status));
  if (f.type) rows = rows.filter((r) => r.type === f.type || TYPES[r.type].group === f.type);
  if (f.branch_id) rows = rows.filter((r) => r.branch_id === f.branch_id);
  if (f.overdue) rows = rows.filter((r) => r.status === 'pending' && Date.now() - new Date(r.step_since) > settings(r.company_id).sla_hours * 3600e3);
  if (f.waiting_on) rows = rows.filter((r) => r.status === 'pending' && stepMembers(r).includes(f.waiting_on));
  return rows.map((r) => reqOut(ctx, r));
}
export function requestDetail(ctx, id) {
  const r = requestRow(ctx, id);
  const steps = J(r.steps_json, []);
  const decisions = q.all('SELECT d.*, u.name user_name FROM cx_decisions d JOIN users u ON u.id = d.user_id WHERE d.request_id = ? ORDER BY d.id', r.id)
    .map((d) => ({ ...d, on_behalf_name: memberName(d.on_behalf_membership_id), version: d.version_id && q.get('SELECT version FROM cx_contract_versions WHERE id = ?', d.version_id)?.version, decision_ar: { approve: 'موافقة', reject: 'رفض', return: 'إرجاع للاستكمال', comment: 'تعليق' }[d.decision] }));
  const lines = q.all('SELECT l.*, i.code item_code, i.unit, i.tracking FROM cx_request_lines l LEFT JOIN cx_items i ON i.id = l.item_id WHERE l.request_id = ? ORDER BY l.rowid', r.id)
    .map((l) => ({ ...l, available: r.warehouse_id && l.item_id ? stockQty(r.warehouse_id, l.item_id) : null, serials: l.tracking === 'serial' && r.warehouse_id ? q.all("SELECT id, serial FROM cx_serials WHERE item_id = ? AND warehouse_id = ? AND status = 'in_stock'", l.item_id, r.warehouse_id) : [] }));
  const events = q.all('SELECT e.*, u.name user_name FROM cx_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.request_id = ? ORDER BY e.id', r.id).map((e) => ({ ...e, data: J(e.data_json, {}), data_json: undefined }));
  const curDec = decisions.filter((d) => d.revision === r.revision);
  const stepView = steps.map((s, i) => ({ label: s.label, fallback: s.fallback, members: s.members.map(memberName), delegates: s.members.flatMap(delegatesOf).map(memberName),
    state: r.status === 'rejected' && curDec.some((d) => d.step === i && d.decision === 'reject') ? 'rejected' : i < r.step || (i === r.step && ['approved', 'partially_fulfilled', 'fulfilled', 'completed'].includes(r.status)) ? 'done' : i === r.step && r.status === 'pending' ? 'current' : 'waiting',
    decision: curDec.filter((d) => d.step === i && d.decision !== 'comment').pop() || null }));
  const versions = TYPES[r.type].group === 'contract' ? q.all('SELECT v.*, u.name by_name FROM cx_contract_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.request_id = ? ORDER BY v.version DESC', r.id) : [];
  const contract = q.get('SELECT * FROM cx_contracts WHERE request_id = ?', r.id);
  const assetMoves = q.all('SELECT m.id, m.no, m.kind, m.at, m.confirm_status, a.code, a.name FROM cx_asset_moves m JOIN cx_assets a ON a.id = m.asset_id WHERE m.request_id = ? ORDER BY m.at', r.id).map((m) => ({ ...m, kind_ar: MOVE_AR[m.kind] }));
  const out = reqOut(ctx, r);
  const fulfil = ['approved', 'partially_fulfilled'].includes(r.status) && (TYPES[r.type].fulfil === 'store' ? (r.warehouse_id ? canStoreAt(ctx, r.warehouse_id) : has(ctx, 'store') || has(ctx, 'assets')) : has(ctx, TYPES[r.type].fulfil));
  return { request: out, steps: stepView, decisions, lines, events, files: filesOf('request', r.id), versions, contract: contract && { ...contract, status_ar: CONTRACT_STATUS[contract.status] },
    asset: r.asset_id ? assetOut(ctx, q.get('SELECT * FROM cx_assets WHERE id = ?', r.asset_id)) : null, target_label: targetLabel(ctx, r.target_type, r.target_id), work_order: r.work_order_id && q.get('SELECT id, no, title, status FROM work_orders WHERE id = ?', r.work_order_id),
    warehouse: r.warehouse_id && q.get('SELECT id, code, name FROM cx_warehouses WHERE id = ?', r.warehouse_id), to_warehouse: r.to_warehouse_id && q.get('SELECT id, name FROM cx_warehouses WHERE id = ?', r.to_warehouse_id), to_name: memberName(r.to_membership_id),
    asset_moves: assetMoves, stock_moves: stockMoves(ctx, { request_id: r.id }),
    can: { decide: out.can_decide, edit: (['pending', 'returned'].includes(r.status) && r.requester_membership_id === ctx.membershipId) || (r.status === 'approved' && (r.requester_membership_id === ctx.membershipId || has(ctx, TYPES[r.type].fulfil))), cancel: ['pending', 'returned', 'approved'].includes(r.status) && (r.requester_membership_id === ctx.membershipId || isAdmin(ctx)), fulfil, add_version: TYPES[r.type].group === 'contract' && ['pending', 'returned'].includes(r.status) && (r.requester_membership_id === ctx.membershipId || has(ctx, 'contracts')) },
    latest_version: versions[0] || null };
}

/* ======================= العقود ======================= */
function refreshContracts(companyId) {
  const t = today();
  q.run("UPDATE cx_contracts SET status = 'active' WHERE company_id = ? AND status = 'signed' AND start_date <= ? AND end_date >= ?", companyId, t, t);
  for (const c of q.all("SELECT * FROM cx_contracts WHERE company_id = ? AND status IN ('active','signed') AND end_date < ?", companyId, t)) { q.run("UPDATE cx_contracts SET status = 'expired' WHERE id = ?", c.id); event(companyId, null, 'expired', null, { contract: c.no }, c.id); }
  // العقد الجديد الساري يُعلِّم العقد السابق «جُدّد»
  for (const c of q.all("SELECT parent_contract_id FROM cx_contracts WHERE company_id = ? AND status = 'active' AND parent_contract_id IS NOT NULL", companyId)) q.run("UPDATE cx_contracts SET status = 'renewed' WHERE id = ? AND status IN ('active','expired')", c.parent_contract_id);
}
const contractOut = (ctx, c) => {
  const days = Math.round((new Date(c.end_date + 'T00:00:00Z') - new Date(today() + 'T00:00:00Z')) / 864e5);
  const alert = settings(c.company_id).contract_alert_days;
  return { ...c, status_ar: CONTRACT_STATUS[c.status], value_sar: c.value_halalas / 100, days_left: days, expiring: ['active', 'signed', 'sent', 'approved'].includes(c.status) && days >= 0 && days <= alert, sign_proof: J(c.sign_proof_json, null), sign_proof_json: undefined,
    project_code: c.project_id && q.get('SELECT code FROM projects WHERE id = ?', c.project_id)?.code, parent_no: c.parent_contract_id && q.get('SELECT no FROM cx_contracts WHERE id = ?', c.parent_contract_id)?.no,
    renewal_request: q.get("SELECT id, no, status FROM cx_requests WHERE contract_id = ? AND type = 'contract_renew' AND status NOT IN ('rejected','cancelled') ORDER BY created_at DESC LIMIT 1", c.id) };
};
export function contracts(ctx, f = {}) {
  refreshContracts(ctx.companyId);
  const see = has(ctx, 'contracts') || has(ctx, 'reports');
  let rows = q.all('SELECT * FROM cx_contracts WHERE company_id = ? ORDER BY end_date', ctx.companyId).filter((c) => (see ? inScope(ctx, c.branch_id, c.project_id) : q.get('SELECT 1 FROM cx_requests WHERE id = ? AND requester_membership_id = ?', c.request_id, ctx.membershipId) || q.get("SELECT 1 FROM cx_requests WHERE contract_id = ? AND requester_membership_id = ?", c.id, ctx.membershipId)))
    .map((c) => ({ ...contractOut(ctx, c), renewal_request: undefined, renewal: contractOut(ctx, c).renewal_request }));
  if (f.status) rows = rows.filter((c) => c.status === f.status);
  if (f.expiring) rows = rows.filter((c) => c.expiring);
  // لمن يطلب التجديد: العقود السارية تظهر لكل الموظفين باسم مختصر
  return rows;
}
export function contractOptions(ctx) { refreshContracts(ctx.companyId); return q.all("SELECT id, no, title, supplier, end_date, status FROM cx_contracts WHERE company_id = ? AND status IN ('active','signed','sent','approved','expired')", ctx.companyId).filter((c) => true); }
export function contractDetail(ctx, id) {
  refreshContracts(ctx.companyId);
  const c = q.get('SELECT * FROM cx_contracts WHERE id = ? AND company_id = ?', id, ctx.companyId); if (!c) throw new HttpError(404, 'العقد غير موجود');
  const visible = has(ctx, 'contracts') || has(ctx, 'reports') || (c.request_id && q.get('SELECT 1 FROM cx_requests WHERE id = ? AND requester_membership_id = ?', c.request_id, ctx.membershipId)) || q.get('SELECT 1 FROM cx_requests WHERE contract_id = ? AND requester_membership_id = ?', c.id, ctx.membershipId);
  if (!visible) throw new HttpError(404, 'العقد غير موجود');
  const versions = q.all('SELECT v.*, u.name by_name FROM cx_contract_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.contract_id = ? OR (v.request_id = ? AND v.request_id IS NOT NULL) ORDER BY v.version DESC', c.id, c.request_id || '-');
  const approvals = c.request_id ? q.all("SELECT d.step_label, d.decision, d.comment, d.at, u.name user_name, d.on_behalf_membership_id, v.version FROM cx_decisions d JOIN users u ON u.id = d.user_id LEFT JOIN cx_contract_versions v ON v.id = d.version_id WHERE d.request_id = ? ORDER BY d.id", c.request_id).map((d) => ({ ...d, on_behalf_name: memberName(d.on_behalf_membership_id), decision_ar: { approve: 'موافقة', reject: 'رفض', return: 'إرجاع للاستكمال', comment: 'تعليق' }[d.decision] })) : [];
  const sends = q.all('SELECT s.*, u.name sent_by_name, v.version FROM cx_contract_sends s LEFT JOIN users u ON u.id = s.sent_by LEFT JOIN cx_contract_versions v ON v.id = s.version_id WHERE s.contract_id = ? ORDER BY s.sent_at DESC', c.id).map((s) => ({ ...s, token: has(ctx, 'contracts') ? s.token : undefined, status_ar: { sent: 'أُرسل', opened: 'فُتح', signed: 'وُقّع', revoked: 'أُلغي' }[s.status] }));
  const events = q.all('SELECT e.*, u.name user_name FROM cx_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.contract_id = ? ORDER BY e.id', c.id).map((e) => ({ ...e, data: J(e.data_json, {}) }));
  const renewals = q.all('SELECT id, no, status, start_date, end_date FROM cx_contracts WHERE parent_contract_id = ?', c.id).map((x) => ({ ...x, status_ar: CONTRACT_STATUS[x.status] }));
  return { contract: contractOut(ctx, c), approved_version: versions.find((v) => v.id === c.approved_version_id) || null, versions, approvals, sends, events, renewals, request: c.request_id && q.get('SELECT id, no FROM cx_requests WHERE id = ?', c.request_id),
    can: { send: has(ctx, 'contracts') && ['approved', 'sent'].includes(c.status), renew: ['active', 'signed', 'expired'].includes(c.status) && !contractOut(ctx, c).renewal_request } };
}
/** إرسال النسخة المعتمدة للطرف الآخر عبر رابط آمن — يُسجل الإرسال وحالته (فُتح/وُقّع) */
export function sendContract(ctx, id, b) {
  need(ctx, 'contracts');
  const c = q.get('SELECT * FROM cx_contracts WHERE id = ? AND company_id = ?', id, ctx.companyId); if (!c) throw new HttpError(404, 'العقد غير موجود');
  if (!['approved', 'sent'].includes(c.status)) throw new HttpError(409, 'يُرسل العقد بعد اعتماده داخليًا وقبل توقيعه');
  if (!c.approved_version_id) throw new HttpError(409, 'لا توجد نسخة معتمدة');
  const channel = ['email', 'whatsapp', 'link'].includes(b.channel) ? b.channel : 'email';
  const rcp = String(b.recipient || c.supplier_email || '').trim(); if (!rcp) throw new HttpError(400, 'أدخل بريد أو جوال الطرف الآخر');
  if (channel === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rcp)) throw new HttpError(400, 'البريد غير صالح');
  const sid = uid('cxs_'), tok = crypto.randomBytes(24).toString('hex');
  q.run('INSERT INTO cx_contract_sends(id,company_id,contract_id,version_id,channel,recipient,token,sent_by) VALUES (?,?,?,?,?,?,?,?)', sid, ctx.companyId, c.id, c.approved_version_id, channel, rcp, tok, ctx.userId);
  q.run("UPDATE cx_contracts SET status = 'sent' WHERE id = ?", c.id);
  const v = q.get('SELECT version FROM cx_contract_versions WHERE id = ?', c.approved_version_id).version;
  event(ctx.companyId, c.request_id, 'sent', ctx.userId, { contract: c.no, channel, recipient: rcp, version: v }, c.id);
  audit(ctx, 'cx.contract.send', 'cx_contract', c.id, { contract: c.no, channel, recipient: rcp, version: v });
  return { ok: true, id: sid, link: '/cs/' + tok, version: v };
}
export function publicContract(tok) {
  const s = q.get('SELECT * FROM cx_contract_sends WHERE token = ?', tok); if (!s || s.status === 'revoked') throw new HttpError(404, 'الرابط غير صالح');
  const c = q.get('SELECT * FROM cx_contracts WHERE id = ?', s.contract_id); const v = q.get('SELECT * FROM cx_contract_versions WHERE id = ?', s.version_id);
  if (s.status === 'sent') { q.run("UPDATE cx_contract_sends SET status = 'opened', opened_at = ? WHERE id = ?", now(), s.id); event(c.company_id, c.request_id, 'opened', null, { contract: c.no, recipient: s.recipient }, c.id); }
  return { company: q.get('SELECT name_ar FROM companies WHERE id = ?', c.company_id).name_ar, no: c.no, title: c.title, supplier: c.supplier, scope: c.scope, value_sar: c.value_halalas / 100, start_date: c.start_date, end_date: c.end_date, version: v.version, sha256: v.sha256, status: s.status === 'signed' ? 'signed' : 'open', signed_at: s.signed_at, signer_name: s.signer_name, superseded: s.version_id !== c.approved_version_id };
}
export function publicContractFile(tok) { const s = q.get("SELECT * FROM cx_contract_sends WHERE token = ? AND status <> 'revoked'", tok); if (!s) throw new HttpError(404, 'الرابط غير صالح'); const v = q.get('SELECT file_id FROM cx_contract_versions WHERE id = ?', s.version_id); return q.get('SELECT * FROM files WHERE id = ?', v.file_id); }
export function signContract(tok, b) {
  return tx(() => {
    const s = q.get('SELECT * FROM cx_contract_sends WHERE token = ?', tok); if (!s || s.status === 'revoked') throw new HttpError(404, 'الرابط غير صالح');
    if (s.status === 'signed') throw new HttpError(409, 'تم التوقيع مسبقًا');
    const c = q.get('SELECT * FROM cx_contracts WHERE id = ?', s.contract_id);
    if (s.version_id !== c.approved_version_id) throw new HttpError(409, 'هذه النسخة لم تعد المعتمدة');
    const name = String(b.signer_name || '').trim(); if (name.length < 3) throw new HttpError(400, 'اكتب اسم الموقّع'); if (!b.agree) throw new HttpError(400, 'يلزم تأكيد الموافقة');
    const req = reqStore.getStore(); const d = parseUA(String(req?.headers?.['user-agent'] || ''));
    const v = q.get('SELECT * FROM cx_contract_versions WHERE id = ?', s.version_id);
    const proof = { method: 'قبول إلكتروني عبر رابط هجوم', signer_name: name, signer_title: b.signer_title || null, recipient: s.recipient, version: v.version, document_sha256: v.sha256, ip: clientIp(req), device: [d.device, d.os, d.browser].filter(Boolean).join(' · '), at: now() };
    q.run("UPDATE cx_contract_sends SET status = 'signed', signed_at = ?, signer_name = ?, signer_title = ?, ip = ?, device = ? WHERE id = ?", proof.at, name, b.signer_title || null, proof.ip, proof.device, s.id);
    q.run("UPDATE cx_contracts SET status = 'signed', signed_at = ?, signer_name = ?, sign_proof_json = ? WHERE id = ?", proof.at, name, JSON.stringify(proof), c.id);
    event(c.company_id, c.request_id, 'signed', null, proof, c.id);
    refreshContracts(c.company_id);
    for (const m of q.all("SELECT user_id FROM memberships WHERE company_id = ? AND active = 1 AND role IN ('client_admin','carrier_admin')", c.company_id)) notifyUser(c.company_id, m.user_id, `وقّع الطرف الآخر العقد ${c.no}`, `${name} — ${c.supplier}`, `/cx/contracts/${c.id}`, `cxsg:${c.id}:${m.user_id}`);
    return { ok: true };
  });
}

/* ======================= اللوحة والتقارير ======================= */
export function dashboard(ctx) {
  need(ctx, 'reports');
  refreshContracts(ctx.companyId);
  const a = assets(ctx); const it = items(ctx); const rq = requests(ctx, {}); const cs = contracts(ctx);
  const pending = rq.filter((r) => r.status === 'pending');
  const byApprover = {};
  for (const r of pending) for (const m of J(q.get('SELECT steps_json FROM cx_requests WHERE id = ?', r.id).steps_json, [])[r.step]?.members || []) { byApprover[m] ||= { membership_id: m, name: memberName(m), count: 0, overdue: 0 }; byApprover[m].count++; if (r.overdue) byApprover[m].overdue++; }
  const tiles = [
    { key: 'with_employees', label: 'عُهد لدى الموظفين', value: a.filter((x) => x.holder_type === 'employee').length, to: '/cx/assets?with_employees=1' },
    { key: 'overdue_returns', label: 'متأخرة عن الإرجاع', value: a.filter((x) => x.overdue).length, to: '/cx/assets?overdue=1', tone: 'bad' },
    { key: 'review', label: 'عُهد عليها اختلاف', value: a.filter((x) => x.status === 'review').length, to: '/cx/assets?status=review', tone: 'warn' },
    { key: 'low_stock', label: 'أصناف منخفضة المخزون', value: it.filter((x) => x.low).length, to: '/cx/stock?low=1', tone: 'warn' },
    { key: 'pending', label: 'طلبات بانتظار الموافقة', value: pending.length, to: '/cx/requests?box=all&status=pending' },
    { key: 'overdue_approvals', label: 'طلبات متأخرة عند المعتمد', value: pending.filter((r) => r.overdue).length, to: '/cx/requests?box=all&overdue=1', tone: 'bad' },
    { key: 'to_fulfil', label: 'معتمدة بانتظار التنفيذ', value: rq.filter((r) => ['approved', 'partially_fulfilled'].includes(r.status)).length, to: '/cx/requests?box=all&status=approved' },
    { key: 'contracts_pending', label: 'عقود بانتظار اعتماد', value: rq.filter((r) => r.group === 'contract' && r.status === 'pending').length, to: '/cx/requests?box=all&status=pending&type=contract' },
    { key: 'contracts_expiring', label: 'عقود قريبة من الانتهاء', value: cs.filter((c) => c.expiring).length, to: '/cx/contracts?expiring=1', tone: 'warn' },
  ];
  return { tiles, waiting_on: Object.values(byApprover).sort((x, y) => y.count - x.count), low_items: it.filter((x) => x.low).slice(0, 8), expiring: cs.filter((c) => c.expiring).slice(0, 8) };
}
export function reportSheets(ctx, kind, f = {}) {
  need(ctx, 'reports');
  if (kind === 'custody') return { title: 'العُهد حسب الموظف والفرع', columns: [['holder_name', 'المسؤول الحالي'], ['code', 'الرقم الداخلي'], ['name', 'الأصل'], ['type_ar', 'النوع'], ['serial', 'الرقم التسلسلي'], ['branch_name', 'الفرع'], ['project_code', 'المشروع'], ['status_ar', 'الحالة'], ['condition', 'الحالة الفنية'], ['accessories', 'الملحقات'], ['due_back_on', 'موعد الإرجاع'], ['overdue_ar', 'متأخرة'], ['value_sar', 'القيمة (ر.س)']],
    rows: assets(ctx, f).map((a) => ({ ...a, overdue_ar: a.overdue ? 'نعم' : '' })).sort((x, y) => String(x.holder_name || '').localeCompare(String(y.holder_name || ''), 'ar')) };
  if (kind === 'stock') return { title: 'حركات المستودع وقطع الغيار', columns: [['no', 'رقم الحركة'], ['at', 'الوقت', 'dt'], ['kind_ar', 'النوع'], ['item_code', 'رمز الصنف'], ['item_name', 'الصنف'], ['serial', 'الرقم التسلسلي'], ['qty', 'الكمية'], ['unit', 'الوحدة'], ['from_warehouse', 'من مستودع'], ['to_warehouse', 'إلى مستودع'], ['before_qty', 'الرصيد قبل'], ['after_qty', 'الرصيد بعد'], ['cost_sar', 'التكلفة (ر.س)'], ['target_label', 'الأصل / المركبة'], ['work_order_no', 'أمر الورشة'], ['request_no', 'رقم الطلب'], ['by_name', 'المنفذ'], ['received_by', 'المستلم']],
    rows: stockMoves(ctx, f).map((m) => ({ ...m, cost_sar: m.total_cost_halalas / 100 })) };
  if (kind === 'requests') {
    const rows = requests(ctx, { ...f, box: 'all' }).flatMap((r) => { const ds = q.all('SELECT d.*, u.name user_name FROM cx_decisions d JOIN users u ON u.id = d.user_id WHERE d.request_id = ? ORDER BY d.id', r.id);
      return (ds.length ? ds : [null]).map((d) => ({ no: r.no, type_ar: r.type_ar, title: r.title, requester_name: r.requester_name, branch_name: r.branch_name || '', project_code: r.project_code || '', amount_sar: r.amount_sar, status_ar: r.status_ar, created_at: r.created_at, step_label: d?.step_label || '', decision_ar: d ? { approve: 'موافقة', reject: 'رفض', return: 'إرجاع', comment: 'تعليق' }[d.decision] : '', decided_by: d ? d.user_name + (d.on_behalf_membership_id ? ` (نيابة عن ${memberName(d.on_behalf_membership_id)})` : '') : '', decided_at: d?.at || '', comment: d?.comment || '', next: r.next ? `${r.next.what}: ${r.next.who}` : '' })); });
    return { title: 'الطلبات والموافقات', columns: [['no', 'رقم الطلب'], ['type_ar', 'النوع'], ['title', 'الطلب'], ['requester_name', 'صاحب الطلب'], ['branch_name', 'الفرع'], ['project_code', 'المشروع'], ['amount_sar', 'القيمة (ر.س)'], ['status_ar', 'الحالة'], ['created_at', 'تاريخ الطلب', 'dt'], ['step_label', 'خطوة الاعتماد'], ['decision_ar', 'القرار'], ['decided_by', 'المعتمد الفعلي'], ['decided_at', 'وقت القرار', 'dt'], ['comment', 'التعليق'], ['next', 'الإجراء التالي']], rows };
  }
  if (kind === 'contracts') return { title: 'العقود وتجديداتها', columns: [['no', 'رقم العقد'], ['title', 'العقد'], ['supplier', 'الطرف الآخر'], ['project_code', 'المشروع'], ['value_sar', 'القيمة (ر.س)'], ['start_date', 'البداية'], ['end_date', 'النهاية'], ['days_left', 'الأيام المتبقية'], ['status_ar', 'الحالة'], ['parent_no', 'يجدد العقد'], ['renewal_no', 'طلب التجديد'], ['signer_name', 'الموقّع'], ['signed_at', 'تاريخ التوقيع', 'dt']],
    rows: contracts(ctx, f).map((c) => ({ ...c, renewal_no: c.renewal?.no || '' })) };
  if (kind === 'parts') return { title: 'قطع الغيار المركبة على الأصول', columns: [['target_label', 'الأصل / المركبة'], ['work_order_no', 'أمر الورشة'], ['at', 'تاريخ الصرف', 'dt'], ['item_code', 'رمز القطعة'], ['item_name', 'القطعة'], ['serial', 'الرقم التسلسلي'], ['qty', 'الكمية'], ['cost_sar', 'التكلفة (ر.س)'], ['request_no', 'رقم الطلب'], ['no', 'رقم الحركة'], ['by_name', 'صرفها']],
    rows: stockMoves(ctx, { ...f, kind: 'issue' }).filter((m) => m.target_id).map((m) => ({ ...m, cost_sar: m.total_cost_halalas / 100 })) };
  throw new HttpError(404, 'تقرير غير معروف');
}

/* ======================= الاستيراد من Excel ======================= */
export const IMPORT_COLS = {
  assets: [['code', 'رقم الأصل'], ['name', 'اسم الأصل'], ['type', 'النوع'], ['branch', 'الفرع'], ['site', 'المشروع أو الموقع'], ['serial', 'الرقم التسلسلي']],
  items: [['code', 'رمز الصنف'], ['name', 'اسم الصنف'], ['unit', 'الوحدة'], ['tracking', 'التتبع (كمية/تسلسلي)'], ['min_qty', 'الحد الأدنى'], ['unit_cost', 'تكلفة الوحدة'], ['warehouse', 'المستودع'], ['qty', 'الرصيد الافتتاحي']],
};
// أسماء أعمدة بديلة مقبولة (ملفات سابقة)
const ALIASES = { code: ['الرقم الداخلي'], site: ['المشروع', 'الموقع'] };
const cellOf = (r, k, l) => { for (const h of [l, ...(ALIASES[k] || []), k]) { const v = r[h]; if (v != null && String(v).trim() !== '') return typeof v === 'string' ? v.trim() : String(v).trim(); } return ''; };
/** صلاحية الاستيراد (قبل قراءة الملف) */
export function assertImport(ctx, kind) {
  if (!IMPORT_COLS[kind]) throw new HttpError(404, 'غير معروف');
  need(ctx, kind === 'assets' ? 'assets' : 'store');
}
export function importCheck(ctx, kind, rows) {
  need(ctx, kind === 'assets' ? 'assets' : 'store');
  if (rows.length > IMPORT_MAX) throw new HttpError(413, `الملف يحتوي على ${rows.length} ${kind === 'assets' ? 'أصلًا' : 'صنفًا'}، والحد الأقصى ${IMPORT_MAX} لكل ملف. قسّم البيانات إلى أكثر من ملف (${Math.ceil(rows.length / IMPORT_MAX)} ملفات على الأقل) وارفع كل ملف على حدة.`, { rows: rows.length, max: IMPORT_MAX });
  const typeKey = (v) => Object.entries(ASSET_TYPES).find(([k, l]) => k === v || l === v || l.replace(/\s/g, '') === String(v).replace(/\s/g, ''))?.[0];
  const codes = new Map(), serials = new Map();
  rows.forEach((r) => { const c = cellOf(r, 'code', IMPORT_COLS[kind][0][1]).toUpperCase(); if (c) codes.set(c, (codes.get(c) || 0) + 1); if (kind === 'assets') { const sn = cellOf(r, 'serial', 'الرقم التسلسلي').toUpperCase(); if (sn) serials.set(sn, (serials.get(sn) || 0) + 1); } });
  const seen = new Set();
  return rows.map((r, i) => {
    const errors = [], d = {};
    for (const [k, l] of IMPORT_COLS[kind]) d[k] = cellOf(r, k, l);
    let status = 'new', existing = null;
    if (kind === 'assets') {
      if (!d.code) errors.push('رقم الأصل مطلوب'); else if (d.code.length > 40) errors.push('رقم الأصل أطول من 40 حرفًا');
      if (!d.name) errors.push('اسم الأصل مطلوب');
      const t = typeKey(d.type); if (!d.type) errors.push('النوع مطلوب'); else if (!t) errors.push(`النوع «${d.type}» غير معروف — اختر من قائمة الأنواع`); d.type_label = d.type; d.type = t;
      if (d.branch) { const b = q.get('SELECT id FROM branches WHERE company_id = ? AND name = ?', ctx.companyId, d.branch); if (!b) errors.push(`الفرع «${d.branch}» غير موجود`); else d.branch_id = b.id; }
      if (d.site) {
        const p = q.get('SELECT id, branch_id, code FROM projects WHERE company_id = ? AND (code = ? OR name = ?)', ctx.companyId, d.site, d.site);
        const st = !p && q.get('SELECT s.name, s.project_id, p.branch_id FROM sites s JOIN projects p ON p.id = s.project_id WHERE p.company_id = ? AND s.name = ?', ctx.companyId, d.site);
        if (p) { if (d.branch_id && p.branch_id && p.branch_id !== d.branch_id) errors.push('المشروع لا يتبع الفرع المذكور'); d.project_id = p.id; d.branch_id ||= p.branch_id; }
        else if (st) { d.project_id = st.project_id; d.branch_id ||= st.branch_id; d.location = st.name; }
        else d.location = d.site;
      }
      if (!d.branch_id && !d.project_id && ctx.scoped) errors.push('حدد الفرع أو المشروع');
      if (d.branch_id && !inScope(ctx, d.branch_id, d.project_id)) errors.push('الفرع / المشروع خارج نطاق صلاحيتك');
      const up = d.code.toUpperCase();
      const ex = d.code && q.get('SELECT code, name FROM cx_assets WHERE company_id = ? AND UPPER(code) = ?', ctx.companyId, up);
      if (ex) { status = 'duplicate'; existing = `رقم الأصل مسجل مسبقًا في الشركة (${ex.name})`; }
      else if (codes.get(up) > 1) { if (seen.has(up)) { status = 'duplicate'; existing = 'رقم الأصل مكرر داخل الملف'; } }
      if (d.serial) { const sx = q.get('SELECT code FROM cx_assets WHERE company_id = ? AND UPPER(serial) = ?', ctx.companyId, d.serial.toUpperCase()); if (sx && !ex) errors.push(`الرقم التسلسلي مسجل للأصل ${sx.code}`); if (serials.get(d.serial.toUpperCase()) > 1) errors.push('الرقم التسلسلي مكرر داخل الملف'); }
      seen.add(up);
    } else {
      if (!d.code) errors.push('رمز الصنف مطلوب'); if (!d.name) errors.push('اسم الصنف مطلوب');
      d.tracking = /تسلسل|serial/i.test(String(d.tracking)) ? 'serial' : 'qty';
      for (const k of ['min_qty', 'unit_cost', 'qty']) if (d[k] !== '' && !(Number(d[k]) >= 0)) errors.push(`قيمة غير صالحة: ${k}`);
      if (d.warehouse) { const w = q.get('SELECT id FROM cx_warehouses WHERE company_id = ? AND (code = ? OR name = ?)', ctx.companyId, d.warehouse, d.warehouse); if (!w) errors.push('المستودع غير موجود'); else d.warehouse_id = w.id; }
      if (d.qty && !d.warehouse_id && !errors.length) errors.push('حدد المستودع للرصيد الافتتاحي');
      if (d.tracking === 'serial' && Number(d.qty) > 0) errors.push('الأصناف التسلسلية تُستلم وحدة وحدة');
      const ex = d.code && q.get('SELECT code FROM cx_items WHERE company_id = ? AND code = ?', ctx.companyId, d.code); if (ex) { status = 'duplicate'; existing = 'الصنف مسجل مسبقًا'; }
      if (d.code && seen.has(d.code)) { status = 'duplicate'; existing = 'مكرر داخل الملف'; } seen.add(d.code);
    }
    if (errors.length) status = 'error';
    return { row: i + 2, data: d, status, errors, existing };
  });
}
export function importCommit(ctx, kind, rows) {
  return tx(() => {
    const checked = importCheck(ctx, kind, rows); const ok = checked.filter((r) => r.status === 'new'); const created = [];
    const batch = uid('imp_');
    for (const r of ok) {
      const d = r.data;
      if (kind === 'assets') { const res = saveAsset(ctx, { code: d.code, name: d.name, type: d.type, serial: d.serial || null, branch_id: d.branch_id, project_id: d.project_id, location: d.location, condition: 'جيدة' }, null, { batch, quiet: true }); created.push({ code: d.code, id: res.id }); }
      else { const res = saveItem(ctx, d); if (Number(d.qty) > 0) stockMove(ctx, { kind: 'receive', item_id: res.id, warehouse_id: d.warehouse_id, qty: Number(d.qty), note: 'رصيد افتتاحي (استيراد Excel)' }); created.push({ code: d.code, ...res }); }
    }
    audit(ctx, 'cx.import.' + kind, 'company', ctx.companyId, { batch, created: created.length, duplicate: checked.filter((r) => r.status === 'duplicate').length, error: checked.filter((r) => r.status === 'error').length });
    return { ok: true, batch, created: created.length, duplicate: checked.filter((r) => r.status === 'duplicate').length, error: checked.filter((r) => r.status === 'error').length, items: created };
  });
}
/** صفوف ملف الأخطاء: المكررة والخاطئة بأعمدة النموذج نفسه + السبب */
export function importErrorRows(ctx, kind, rows) {
  return importCheck(ctx, kind, rows).filter((r) => r.status !== 'new').map((r) => {
    const o = { _row: r.row, _status: r.status === 'error' ? 'خطأ' : 'مكرر', _reason: [...r.errors, r.existing].filter(Boolean).join('؛ ') };
    for (const [k, l] of IMPORT_COLS[kind]) o[k] = k === 'type' ? r.data.type_label ?? r.data.type : r.data[k];
    return o;
  });
}
/** بيانات الملصقات: الأصول (بالمعرفات أو بدفعة الاستيراد)، الأصناف، الوحدات المرقّمة */
export function labelData(ctx, { kind = 'asset', ids = [], batch }, origin) {
  if (!(has(ctx, 'assets') || has(ctx, 'store'))) throw new HttpError(403, 'طباعة الملصقات للمستودع ومسؤول الأصول');
  let rows;
  if (kind === 'asset') rows = batch ? q.all('SELECT id, code, name, serial sub, qr_token tok FROM cx_assets WHERE company_id = ? AND import_batch = ? ORDER BY rowid', ctx.companyId, batch)
    : ids.map((id) => q.get('SELECT id, code, name, serial sub, qr_token tok, branch_id, project_id FROM cx_assets WHERE id = ? AND company_id = ?', id, ctx.companyId)).filter((a) => a && inScope(ctx, a.branch_id, a.project_id));
  else if (kind === 'item') rows = ids.map((id) => q.get('SELECT code, name, unit sub, qr_token tok FROM cx_items WHERE id = ? AND company_id = ?', id, ctx.companyId)).filter(Boolean);
  else rows = ids.map((id) => q.get('SELECT i.code, i.name, s.serial sub, s.qr_token tok FROM cx_serials s JOIN cx_items i ON i.id = s.item_id WHERE s.id = ? AND s.company_id = ?', id, ctx.companyId)).filter(Boolean);
  if (!rows.length) throw new HttpError(404, 'لا توجد سجلات للطباعة');
  if (rows.length > 1000) throw new HttpError(413, 'الحد الأقصى 1000 ملصق في الملف الواحد');
  audit(ctx, 'cx.labels', 'company', ctx.companyId, { kind, count: rows.length, batch: batch || null });
  return { company: q.get('SELECT name_ar FROM companies WHERE id = ?', ctx.companyId)?.name_ar, labels: rows.map((r) => ({ url: `${origin}/x/${r.tok}`, name: r.name, code: r.code, sub: r.sub ? (kind === 'item' ? `الوحدة: ${r.sub}` : `S/N ${r.sub}`) : '' })) };
}

/* ======================= المحضر PDF ======================= */
export function handoverHtml(ctx, moveId) {
  const m = q.get('SELECT m.*, u.name by_name FROM cx_asset_moves m LEFT JOIN users u ON u.id = m.by_user WHERE m.id = ? AND m.company_id = ?', moveId, ctx.companyId); if (!m) throw new HttpError(404, 'الحركة غير موجودة');
  const party = [m.to_holder_type === 'employee' && m.to_holder_id, m.from_holder_type === 'employee' && m.from_holder_id].includes(ctx.membershipId);
  if (!party) assetDetail(ctx, m.asset_id);
  const a = q.get('SELECT * FROM cx_assets WHERE id = ?', m.asset_id);
  const company = q.get('SELECT name_ar FROM companies WHERE id = ?', ctx.companyId).name_ar;
  const esc = (s) => String(s ?? '—').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const dt = (s) => (s ? new Date(s).toLocaleString('ar-SA-u-nu-latn-ca-gregory', { timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const title = m.kind === 'return' ? 'محضر إرجاع عهدة' : m.kind === 'issue' ? 'محضر تسليم عهدة' : m.kind === 'transfer' ? 'محضر نقل عهدة' : `محضر ${MOVE_AR[m.kind]}`;
  const giver = m.kind === 'return' ? holderName(m.from_holder_type, m.from_holder_id) || m.handed_by : m.kind === 'transfer' ? holderName(m.from_holder_type, m.from_holder_id) : m.handed_by;
  const taker = m.kind === 'return' ? m.received_by : holderName(m.to_holder_type, m.to_holder_id) || m.received_by;
  const photos = filesOf('asset_move', m.id).filter((f) => /^image\//.test(f.mime));
  const rows = [['رقم المحضر', m.no], ['التاريخ والوقت', dt(m.at)], ['الأصل', `${a.name} — ${a.code}`], ['النوع', ASSET_TYPES[a.type]], ['الرقم التسلسلي', a.serial], ['الطرف المسلّم', giver], ['الطرف المستلم', taker], ['الحالة الفنية قبل', m.condition_before], ['الحالة الفنية بعد', m.condition_after], ['الملحقات', m.accessories], ['حالة الأصل', `${ASSET_STATUS[m.status_before] || '—'} ← ${ASSET_STATUS[m.status_after] || '—'}`], ['ملاحظات', m.note], ['سجّله', m.by_name],
    ['تأكيد المستلم', m.confirm_status === 'confirmed' ? `أكد الاستلام إلكترونيًا ${dt(m.confirmed_at)}` : m.confirm_status === 'disputed' ? `أبلغ عن اختلاف ${dt(m.confirmed_at)}: ${m.dispute_note}` : m.confirm_status === 'pending' ? 'بانتظار تأكيد الموظف' : '—']];
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)} ${esc(m.no)}</title><style>body{font-family:system-ui,Tahoma,sans-serif;max-width:780px;margin:24px auto;color:#101828}h1{font-size:20px;margin:0}header{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #0b1240;padding-bottom:10px;margin-bottom:16px}table{width:100%;border-collapse:collapse}td{border:1px solid #d0d5dd;padding:8px 10px;font-size:14px}td:first-child{background:#f2f4f7;width:32%;font-weight:600}.sig{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:36px}.sig div{border-top:1px solid #667085;padding-top:6px;font-size:13px;color:#475467}.ph{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.ph img{width:150px;height:110px;object-fit:cover;border-radius:6px;border:1px solid #ddd}button{margin-bottom:12px}@media print{button{display:none}}</style></head>
<body><button onclick="print()">طباعة / حفظ PDF</button><header><div><h1>${esc(title)}</h1><div>${esc(company)}</div></div><b>${esc(m.no)}</b></header><table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join('')}</table>
${photos.length ? `<div class="ph">${photos.map((p) => `<img src="/api/files/${p.file_id}?token=${esc(ctx.token)}">`).join('')}</div>` : ''}<div class="sig"><div>توقيع الطرف المسلّم: ${esc(giver)}</div><div>توقيع الطرف المستلم: ${esc(taker)}</div></div></body></html>`;
}

/* ======================= التنبيهات الدورية ======================= */
export function tick() {
  for (const r of q.all("SELECT * FROM cx_requests WHERE status = 'pending' AND step_since IS NOT NULL")) {
    const s = settings(r.company_id); if (Date.now() - new Date(r.step_since) < s.sla_hours * 3600e3) continue;
    const st = J(r.steps_json, [])[r.step]; if (!st) continue;
    for (const m of [...st.members, ...st.members.flatMap(delegatesOf)]) { const u = userOfMember(m); if (u) notifyUser(r.company_id, u, `تأخر طلب بانتظار موافقتك: ${r.no}`, `${TYPES[r.type].label} — منذ أكثر من ${s.sla_hours} ساعة`, `/cx/requests/${r.id}`, `cxlate:${r.id}:${r.revision}:${r.step}:${u}`); }
    for (const m of admins(r.company_id)) { const u = userOfMember(m); if (u) notifyUser(r.company_id, u, `طلب متأخر عند ${st.label}: ${r.no}`, st.members.map(memberName).join('، '), `/cx/requests/${r.id}`, `cxesc:${r.id}:${r.revision}:${r.step}:${u}`); }
  }
  for (const c of q.all("SELECT * FROM cx_contracts WHERE status IN ('active','signed','sent','approved')")) {
    refreshContracts(c.company_id);
    const days = Math.round((new Date(c.end_date + 'T00:00:00Z') - new Date(today() + 'T00:00:00Z')) / 864e5);
    if (days < 0 || days > settings(c.company_id).contract_alert_days) continue;
    const bucket = days <= 7 ? 7 : days <= 30 ? 30 : settings(c.company_id).contract_alert_days;
    const req = c.request_id && q.get('SELECT requester_user_id FROM cx_requests WHERE id = ?', c.request_id);
    const users = new Set([...q.all("SELECT user_id FROM memberships WHERE company_id = ? AND active = 1 AND role IN ('client_admin','carrier_admin','procurement')", c.company_id).map((m) => m.user_id), req?.requester_user_id].filter(Boolean));
    for (const u of users) notifyUser(c.company_id, u, `يقترب انتهاء العقد ${c.no} خلال ${days} يومًا`, `${c.title} — ${c.supplier}. اطلب التجديد من صفحة العقد`, `/cx/contracts/${c.id}`, `cxexp:${c.id}:${bucket}:${u}`);
  }
}

/* ======================= بيانات العرض ======================= */
export function seedDemo(password, hashPassword) {
  if (!q.get("SELECT 1 FROM companies WHERE id = 'co_cli1'") || q.get("SELECT 1 FROM users WHERE email = 'emp1@fuelapp.demo'")) return;
  const C = 'co_cli1';
  const user = (email, name, phone, role, scope) => { const id = uid('usr_'); q.run('INSERT INTO users(id,name,email,phone,password_hash) VALUES (?,?,?,?,?)', id, name, email, phone, hashPassword(password)); const m = uid('mem_'); q.run('INSERT INTO memberships(id,user_id,company_id,role,scope_branch_id) VALUES (?,?,?,?,?)', m, id, C, role, scope || null); return { u: id, m }; };
  const mgr = user('mgr1@fuelapp.demo', 'م. خالد الزهراني', '0553000001', 'line_manager');
  const emp = user('emp1@fuelapp.demo', 'فهد السبيعي', '0553000002', 'employee');
  const store = user('store1@fuelapp.demo', 'سعد العنزي', '0553000003', 'storekeeper');
  const admin = q.get("SELECT m.id, m.user_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = 'client1@fuelapp.demo' AND m.company_id = 'co_cli1'");
  const proc = q.get("SELECT m.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = 'procure1@fuelapp.demo'");
  for (const [m, mg, no, dep, job] of [[emp.m, mgr.m, 'E-1042', 'الورشة والصيانة', 'فني صيانة'], [store.m, mgr.m, 'E-1007', 'المستودعات', 'أمين مستودع'], [mgr.m, admin.id, 'E-1002', 'الورشة والصيانة', 'مشرف الورشة'], [proc?.id, mgr.m, 'E-1011', 'المشتريات', 'مسؤول مشتريات']])
    if (m) q.run('INSERT OR REPLACE INTO cx_people(membership_id,company_id,manager_membership_id,employee_no,department,job_title) VALUES (?,?,?,?,?,?)', m, C, mg, no, dep, job);
  ensureDefaults(C);
  const wh1 = 'wh_demo_1', wh2 = 'wh_demo_2';
  q.run("INSERT INTO cx_warehouses(id,company_id,code,name,branch_id,keeper_membership_id) VALUES (?,?,'WH-01','المستودع الرئيسي — الرياض','br_1',?)", wh1, C, store.m);
  q.run("INSERT INTO cx_warehouses(id,company_id,code,name,branch_id,project_id) VALUES (?,?,'WH-02','مستودع مشروع الملقا','br_2','prj_2')", wh2, C);
  const item = (id, code, name, unit, min, cost, stocks, tracking = 'qty') => { q.run('INSERT INTO cx_items(id,company_id,code,name,unit,category,tracking,min_qty,unit_cost_halalas,qr_token) VALUES (?,?,?,?,?,?,?,?,?,?)', id, C, code, name, unit, 'part', tracking, min, cost, token()); for (const [w, n] of stocks) setStock(w, id, n); };
  item('itm_demo_flt', 'FLT-OIL-01', 'فلتر زيت محرك', 'حبة', 5, 8500, [[wh1, 20], [wh2, 6]]);
  item('itm_demo_air', 'FLT-AIR-02', 'فلتر هواء', 'حبة', 4, 12000, [[wh1, 12]]);
  item('itm_demo_brk', 'BRK-PAD-03', 'فحمات فرامل (طقم)', 'طقم', 4, 42000, [[wh1, 3]]);
  item('itm_demo_oil', 'OIL-15W40', 'زيت محرك 15W-40', 'لتر', 40, 1800, [[wh1, 180], [wh2, 60]]);
  item('itm_demo_gps', 'GPS-TRK', 'وحدة تتبع GPS', 'وحدة', 1, 65000, [[wh1, 3]], 'serial');
  for (const sn of ['GPS-2408-001', 'GPS-2408-002', 'GPS-2408-003']) q.run('INSERT INTO cx_serials(id,company_id,item_id,serial,warehouse_id,status,qr_token) VALUES (?,?,?,?,?,?,?)', uid('srl_'), C, 'itm_demo_gps', sn, wh1, 'in_stock', token());
  const ctxA = { companyId: C, userId: admin.user_id, userName: 'م. عبدالرحمن الراشد', role: 'client_admin', membershipId: admin.id };
  const asset = (code, name, type, serial, cond, acc, value, holder) => {
    const id = uid('cxa_');
    q.run('INSERT INTO cx_assets(id,company_id,code,name,type,serial,branch_id,warehouse_id,status,holder_type,holder_id,condition,accessories,value_halalas,qr_token,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', id, C, code, name, type, serial, 'br_1', holder ? null : wh1, holder ? 'assigned' : 'available', holder ? 'employee' : null, holder || null, cond, acc, value, token(), admin.user_id);
    const a = q.get('SELECT * FROM cx_assets WHERE id = ?', id);
    assetMoveRow(ctxA, { ...a, status: 'available', holder_type: null, holder_id: null }, 'register', { status_after: 'available', condition_after: cond });
    if (holder) assetMoveRow(ctxA, { ...a, status: 'available', holder_type: null, holder_id: null }, 'issue', { to_type: 'employee', to_id: holder, received_by: memberName(holder), status_after: 'assigned', condition_after: cond, confirm: 'confirmed', handed_by: 'سعد العنزي' });
    return id;
  };
  asset('LT-001', 'لابتوب Dell Latitude 5440', 'laptop', 'DL5440-88A21', 'جديد', 'شاحن، حقيبة', 520000);
  asset('LT-002', 'لابتوب Lenovo ThinkPad E14', 'laptop', 'TPE14-77310', 'جيدة', 'شاحن', 410000);
  asset('PH-001', 'جوال Samsung A55', 'phone', 'SMA55-1190', 'جيدة', 'شاحن، غطاء', 160000, mgr.m);
  asset('TL-014', 'جهاز قياس ضغط الإطارات', 'tool', null, 'جيدة', null, 35000, emp.m);
  asset('KEY-HLX-05', 'مفتاح هايلكس VH-HLX-05', 'vehicle_key', null, 'سليم', 'ريموت', null);
  q.run("UPDATE cx_assets SET due_back_on = ? WHERE code = 'TL-014'", new Date(Date.now() - 3 * 864e5 + 3 * 3600e3).toISOString().slice(0, 10));
  const hlx = q.get("SELECT id FROM assets WHERE company_id = ? AND code = 'VH-HLX-05'", C);
  if (hlx) q.run("INSERT INTO work_orders(id,no,company_id,target_type,target_id,title,opened_by) VALUES ('wo_demo_1',?,?,'asset',?,'صيانة دورية 10,000 كم — تغيير الزيت والفلاتر',?)", nextNumber('work_order', 'WO'), C, hlx.id, admin.user_id);
  // عقد صيانة ساري يقترب انتهاؤه (لتجربة التجديد)
  const pdf = Buffer.from('%PDF-1.4\n% عقد صيانة المعدات — نسخة تجريبية\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
  const fid = uid('fil_'), sha = crypto.createHash('sha256').update(pdf).digest('hex');
  fs.mkdirSync(path.join(UPLOAD_DIR, C), { recursive: true }); fs.writeFileSync(path.join(UPLOAD_DIR, C, fid + '.pdf'), pdf);
  q.run("INSERT INTO files(id,company_id,kind,original_name,mime,size,storage_path,sha256,created_by) VALUES (?,?,?,?,?,?,?,?,?)", fid, C, 'cx', 'عقد-صيانة-المعدات-v1.pdf', 'application/pdf', pdf.length, `${C}/${fid}.pdf`, sha, admin.user_id);
  const vid = uid('cxv_'), cid = 'cxc_demo_1';
  const start = new Date(Date.now() - 320 * 864e5 + 3 * 3600e3).toISOString().slice(0, 10), end = new Date(Date.now() + 45 * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
  q.run("INSERT INTO cx_contracts(id,no,company_id,title,supplier,supplier_email,project_id,branch_id,scope,value_halalas,start_date,end_date,status,approved_version_id,signed_at,signer_name) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?,?)",
    cid, nextNumber('cx_contract', 'CT'), C, 'عقد صيانة المعدات الثقيلة', 'مؤسسة الصيانة المتقدمة', 'contracts@maintenance.example', 'prj_1', 'br_1', 'صيانة دورية وطارئة للمعدات الثقيلة في مشروع طريق الخرج', 48000000, start, end, vid, new Date(Date.now() - 325 * 864e5).toISOString(), 'م. ياسر القرني');
  q.run('INSERT INTO cx_contract_versions(id,company_id,contract_id,version,file_id,sha256,note,created_by) VALUES (?,?,?,1,?,?,?,?)', vid, C, cid, fid, sha, 'النسخة الموقعة', admin.user_id);
  return true;
}
