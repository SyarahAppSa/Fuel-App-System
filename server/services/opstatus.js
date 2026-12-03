// «العمليات التشغيلية»: إيقاف المركبات والمعدات والسائقين، وإعادة تفعيلهم بطلب معتمد
// كل سبب إيقاف سجل مستقل (hold). الأصل متاح فقط إذا لم يبق عليه سبب مفتوح يمنع التشغيل،
// واعتماد طلب إعادة التفعيل يغلق السبب المرتبط به وحده.
import crypto from 'node:crypto';
import { q, tx, uid, now, nextNumber, audit, notify, notifyUser, HttpError } from '../db.js';
import { reqStore, clientIp, parseUA, hashPassword } from '../auth.js';

export const PERMS = {
  view: 'عرض الحالة', suspend: 'إيقاف الأصل / السائق', request: 'رفع طلب تفعيل', approve: 'اعتماد التفعيل (التشغيل)',
  hr: 'الموارد البشرية: الإجازات والحالات ومرفقاتها', hr_approve: 'اعتماد عودة السائق (الموارد البشرية)',
};
const ALL = Object.keys(PERMS);
const ADMIN_ROLES = ['client_admin', 'carrier_admin'];
// الافتراضي لكل دور ما لم يحدد مدير الشركة صلاحيات المستخدم
const ROLE_DEFAULT = { hr_officer: ['view', 'hr', 'hr_approve', 'request'], dispatcher: ['view'], project_manager: ['view'], fuel_supervisor: ['view'] };

export const KIND_AR = { workshop: 'ورشة', warehouse: 'مستودع', accident: 'حادث', other: 'إيقاف تشغيلي', leave: 'إجازة', hr_other: 'حالة وظيفية (موارد بشرية)' };
export const TYPE_AR = { asset: 'معدة', vehicle: 'مركبة', driver: 'سائق' };
export const APPROVER_AR = { ops: 'التشغيل', hr: 'الموارد البشرية', admin: 'مدير الشركة' };
export const DOC_AR = { photo: 'صور', maintenance_report: 'تقرير الصيانة', handover: 'محضر الاستلام', readiness: 'مستندات الجاهزية', accident: 'مستندات الحادث', hr: 'مرفق موارد بشرية', other: 'مرفق' };
export const HOLD_STATUS_AR = { scheduled: 'مجدول', open: 'مفتوح', closed: 'مغلق', cancelled: 'ملغى' };
export const REQ_STATUS_AR = { pending: 'بانتظار الاعتماد', approved: 'معتمد', rejected: 'مرفوض', cancelled: 'ملغى' };
export const PROCESSING_AR = { assessment: 'قيد التقييم', insurance: 'لدى التأمين', repair: 'قيد الإصلاح', done: 'انتهت المعالجة' };
export const LEAVE_AR = { annual: 'سنوية', sick: 'مرضية', emergency: 'اضطرارية', other: 'أخرى' };

// الحقول المطلوبة لكل نوع سبب [المفتاح، الاسم، إلزامي، النوع]
export const FIELDS = {
  workshop: [['workshop_name', 'اسم الورشة', 1], ['work_order', 'رقم أمر الصيانة', 1], ['meter_value', 'قراءة العداد', 1, 'number'], ['expected_exit', 'موعد الخروج المتوقع', 1, 'date']],
  warehouse: [['warehouse_location', 'موقع المستودع', 1], ['receiver_name', 'اسم المستلم', 1], ['handed_at', 'وقت التسليم', 1, 'datetime'], ['condition', 'حالة المركبة / المعدة', 1]],
  accident: [['accident_date', 'تاريخ الحادث', 1, 'date'], ['accident_place', 'موقع الحادث', 1], ['report_no', 'رقم البلاغ', 0], ['processing', 'حالة المعالجة', 1, 'select']],
  other: [['reason_text', 'السبب', 1], ['responsible', 'المسؤول', 1], ['review_date', 'التاريخ المتوقع للمراجعة', 1, 'date']],
  leave: [['leave_type', 'نوع الإجازة', 1, 'select'], ['note', 'ملاحظات الموارد البشرية', 0]],
  hr_other: [['status_text', 'الحالة', 1], ['note', 'ملاحظات', 0]],
};
const PHOTO_REQUIRED = ['workshop', 'warehouse', 'accident'];
const END_FIELD = { workshop: 'expected_exit', other: 'review_date' };

export const DEFAULT_REASONS = [
  { target: 'equipment', kind: 'workshop', name: 'ورشة', blocks_fueling: 1, approver: 'ops', required: ['maintenance_report'] },
  { target: 'equipment', kind: 'warehouse', name: 'مستودع', blocks_fueling: 1, approver: 'ops', required: ['handover'] },
  { target: 'equipment', kind: 'accident', name: 'حادث', blocks_fueling: 1, approver: 'admin', required: ['readiness'] },
  { target: 'equipment', kind: 'other', name: 'إيقاف تشغيلي آخر', blocks_fueling: 0, approver: 'ops', required: [] },
  { target: 'driver', kind: 'leave', name: 'إجازة', blocks_fueling: 0, approver: 'hr', required: [] },
  { target: 'driver', kind: 'hr_other', name: 'إيقاف إداري (موارد بشرية)', blocks_fueling: 0, approver: 'hr', required: [] },
  { target: 'driver', kind: 'other', name: 'إيقاف تشغيلي للسائق', blocks_fueling: 0, approver: 'ops', required: [] },
];
const TRIP_STARTED = ['to_loading', 'at_loading', 'loaded', 'to_delivery', 'at_site', 'on_hold'];
const TRIP_ACTIVE = ['assigned', ...TRIP_STARTED];
const J = (s, d) => { try { return JSON.parse(s || ''); } catch { return d; } };
const inList = (a) => a.map(() => '?').join(',') || "''";
const fmtD = (iso) => (iso ? new Date(iso).toLocaleDateString('ar-SA-u-nu-latn-ca-gregory', { timeZone: 'Asia/Riyadh', day: 'numeric', month: 'short' }) : '—');

/* ---------------- الإعدادات والأسباب ---------------- */
export function settings(companyId) {
  return { reminder_hours: 48, phone_consent: false, consent_version: '1', consent_text: DEFAULT_CONSENT, ...J(q.get('SELECT settings_json FROM ops_settings WHERE company_id = ?', companyId)?.settings_json, {}) };
}
export function saveSettings(ctx, b) {
  needAdmin(ctx);
  const cur = settings(ctx.companyId); const next = { ...cur };
  if (b.reminder_hours != null) { const h = Number(b.reminder_hours); if (!(h >= 1 && h <= 720)) throw new HttpError(400, 'مدة التنبيه بين ساعة و720 ساعة'); next.reminder_hours = h; }
  if (b.phone_consent != null) next.phone_consent = !!b.phone_consent;
  if (b.consent_text != null && b.consent_text.trim() !== cur.consent_text) { if (b.consent_text.trim().length < 40) throw new HttpError(400, 'نص الإقرار قصير'); next.consent_text = b.consent_text.trim(); next.consent_version = String(Number(cur.consent_version || 1) + 1); }
  q.run('INSERT INTO ops_settings(company_id,settings_json,updated_by,updated_at) VALUES (?,?,?,?) ON CONFLICT(company_id) DO UPDATE SET settings_json = excluded.settings_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at', ctx.companyId, JSON.stringify(next), ctx.userId, now());
  audit(ctx, 'ops.settings', 'company', ctx.companyId, { before: { reminder_hours: cur.reminder_hours, phone_consent: cur.phone_consent, consent_version: cur.consent_version }, after: { reminder_hours: next.reminder_hours, phone_consent: next.phone_consent, consent_version: next.consent_version } });
  return next;
}
export function ensureReasons(companyId, type) {
  if (q.get('SELECT 1 FROM ops_reasons WHERE company_id = ? LIMIT 1', companyId)) return;
  DEFAULT_REASONS.filter((r) => type === 'carrier' || r.target === 'equipment').forEach((r, i) =>
    q.run('INSERT INTO ops_reasons(id,company_id,target,kind,name,blocks_fueling,approver,required_docs_json,sort) VALUES (?,?,?,?,?,?,?,?,?)', uid('orn_'), companyId, r.target, r.kind, r.name, r.blocks_fueling, r.approver, JSON.stringify(r.required), i));
}
const reasonRow = (r) => ({ ...r, required_docs: J(r.required_docs_json, []), kind_ar: KIND_AR[r.kind], approver_ar: APPROVER_AR[r.approver], required_ar: J(r.required_docs_json, []).map((k) => DOC_AR[k]).join('، ') || '—' });
export function reasons(ctx) {
  ensureReasons(ctx.companyId, ctx.companyType);
  return q.all('SELECT * FROM ops_reasons WHERE company_id = ? ORDER BY target, sort, created_at', ctx.companyId).map(reasonRow);
}
export function saveReason(ctx, b, id) {
  needAdmin(ctx);
  const target = ctx.companyType === 'client' ? 'equipment' : b.target;
  if (!['equipment', 'driver'].includes(target)) throw new HttpError(400, 'حدد هل السبب للأصول أم للسائقين');
  const kinds = target === 'equipment' ? ['workshop', 'warehouse', 'accident', 'other'] : ['leave', 'hr_other', 'other'];
  if (!kinds.includes(b.kind)) throw new HttpError(400, 'نوع السبب غير متاح لهذا النوع');
  const name = String(b.name || '').trim(); if (name.length < 2) throw new HttpError(400, 'اكتب اسم السبب');
  if (!APPROVER_AR[b.approver]) throw new HttpError(400, 'حدد جهة الاعتماد');
  const docs = (b.required_docs || []).filter((k) => DOC_AR[k]);
  const fuel = ctx.companyType === 'client' && b.blocks_fueling ? 1 : 0;
  if (id) {
    const r = q.get('SELECT * FROM ops_reasons WHERE id = ? AND company_id = ?', id, ctx.companyId); if (!r) throw new HttpError(404, 'السبب غير موجود');
    q.run('UPDATE ops_reasons SET target = ?, kind = ?, name = ?, blocks_fueling = ?, approver = ?, required_docs_json = ?, active = ? WHERE id = ?', target, b.kind, name, fuel, b.approver, JSON.stringify(docs), b.active === false ? 0 : 1, id);
    audit(ctx, 'ops.reason.update', 'ops_reason', id, { before: reasonRow(r), after: { name, kind: b.kind, blocks_fueling: fuel, approver: b.approver, required_docs: docs, active: b.active !== false } });
    return { ok: true, id };
  }
  const nid = uid('orn_');
  q.run('INSERT INTO ops_reasons(id,company_id,target,kind,name,blocks_fueling,approver,required_docs_json,sort) VALUES (?,?,?,?,?,?,?,?,?)', nid, ctx.companyId, target, b.kind, name, fuel, b.approver, JSON.stringify(docs), 99);
  audit(ctx, 'ops.reason.create', 'ops_reason', nid, { name, kind: b.kind, approver: b.approver, required_docs: docs, blocks_fueling: fuel });
  return { ok: true, id: nid };
}

/* ---------------- الصلاحيات ---------------- */
const isAdmin = (ctx) => ADMIN_ROLES.includes(ctx.role);
function needAdmin(ctx) { if (!isAdmin(ctx)) throw new HttpError(403, 'هذا الإجراء لمدير حساب الشركة'); }
export function grantOf(ctx) {
  if (ctx.support) { const p = ctx.perms || new Set(); return { perms: new Set(p.has('assets.edit') ? ['view', 'suspend', 'request'] : p.has('assets.view') ? ['view'] : []), branches: [], targets: [], admin: false }; }
  if (isAdmin(ctx)) return { perms: new Set(ALL), branches: [], targets: [], admin: true };
  const g = q.get('SELECT * FROM ops_grants WHERE membership_id = ?', ctx.membershipId);
  if (!g) return { perms: new Set(ROLE_DEFAULT[ctx.role] || []), branches: [], targets: [], admin: false, defaulted: true };
  return { perms: new Set(J(g.perms_json, [])), branches: J(g.branch_ids_json, []), targets: J(g.targets_json, []), admin: false };
}
export const myPerms = (ctx) => (['client', 'carrier'].includes(ctx.companyType) && ctx.role !== 'driver' ? [...grantOf(ctx).perms] : []);
function covers(ctx, g, t) {
  if (g.admin) return true;
  if (t.project_id && ctx.scoped && !ctx.inScope(t.project_id)) return false;
  if (!g.branches.length && !g.targets.length) return true;
  return (t.branch_id && g.branches.includes(t.branch_id)) || g.targets.includes(`${t.type}:${t.id}`);
}
function need(ctx, perm, t) {
  const g = grantOf(ctx);
  if (!g.perms.has(perm)) throw new HttpError(403, `ليست لديك صلاحية «${PERMS[perm]}»`);
  if (t && !covers(ctx, g, t)) throw new HttpError(403, `${TYPE_AR[t.type]} ${t.label} خارج نطاق صلاحيتك`);
  return g;
}
const canDo = (ctx, perm, t) => { const g = grantOf(ctx); return g.perms.has(perm) && (!t || covers(ctx, g, t)); };

/** من يحق له اعتماد طلب بحسب جهة الاعتماد */
const approverPerm = (approver) => (approver === 'hr' ? 'hr_approve' : approver === 'ops' ? 'approve' : null);
function canApprove(ctx, req, t) { if (isAdmin(ctx)) return true; const p = approverPerm(req.approver); return !!p && canDo(ctx, p, t); }

/** المستخدمون الذين يملكون صلاحية على أصل (للتنبيهات) */
function usersWith(companyId, perm, t) {
  return q.all("SELECT m.id, m.user_id, m.role, m.scope_project_id, m.scope_branch_id FROM memberships m WHERE m.company_id = ? AND m.active = 1 AND m.role NOT IN ('driver')", companyId).filter((m) => {
    if (ADMIN_ROLES.includes(m.role)) return true;
    const g = q.get('SELECT * FROM ops_grants WHERE membership_id = ?', m.id);
    const perms = g ? J(g.perms_json, []) : ROLE_DEFAULT[m.role] || [];
    if (!perms.includes(perm)) return false;
    if (!g || !t) return true;
    const br = J(g.branch_ids_json, []), tg = J(g.targets_json, []);
    return (!br.length && !tg.length) || (t.branch_id && br.includes(t.branch_id)) || tg.includes(`${t.type}:${t.id}`);
  });
}
function notifyPerm(companyId, perms, t, title, body, link, key) {
  const seen = new Set();
  for (const p of [].concat(perms)) for (const m of usersWith(companyId, p, t)) { if (seen.has(m.user_id)) continue; seen.add(m.user_id); notifyUser(companyId, m.user_id, title, body, link, `${key}:${m.user_id}`); }
}

export function grants(ctx) {
  needAdmin(ctx);
  const members = q.all(`SELECT m.id, m.role, m.active, m.scope_branch_id, m.scope_project_id, u.name, u.email, g.perms_json, g.branch_ids_json, g.targets_json, g.updated_at
    FROM memberships m JOIN users u ON u.id = m.user_id LEFT JOIN ops_grants g ON g.membership_id = m.id
    WHERE m.company_id = ? AND m.role NOT IN ('driver') ORDER BY m.active DESC, u.name`, ctx.companyId).map((m) => ({
    id: m.id, name: m.name, email: m.email, role: m.role, active: !!m.active, admin: ADMIN_ROLES.includes(m.role), custom: !!m.perms_json,
    perms: ADMIN_ROLES.includes(m.role) ? ALL : m.perms_json ? J(m.perms_json, []) : ROLE_DEFAULT[m.role] || [],
    branch_ids: J(m.branch_ids_json, []), targets: J(m.targets_json, []), updated_at: m.updated_at,
  }));
  return { members, perms: Object.entries(PERMS).map(([key, label]) => ({ key, label })), branches: q.all('SELECT id, name FROM branches WHERE company_id = ? ORDER BY name', ctx.companyId), targets: targetList(ctx, {}, true).map((t) => ({ key: `${t.type}:${t.id}`, label: `${TYPE_AR[t.type]} ${t.label}`, branch_id: t.branch_id })) };
}
export function saveGrant(ctx, membershipId, b) {
  needAdmin(ctx);
  const m = q.get('SELECT * FROM memberships WHERE id = ? AND company_id = ?', membershipId, ctx.companyId);
  if (!m) throw new HttpError(404, 'المستخدم غير موجود');
  if (ADMIN_ROLES.includes(m.role)) throw new HttpError(400, 'مدير الحساب يملك كل صلاحيات العمليات التشغيلية');
  const perms = [...new Set((b.perms || []).filter((p) => PERMS[p]))];
  if (perms.length && !perms.includes('view')) perms.unshift('view');
  const branches = (b.branch_ids || []).filter((id) => q.get('SELECT 1 FROM branches WHERE id = ? AND company_id = ?', id, ctx.companyId));
  const valid = new Set(targetList(ctx, {}, true).map((t) => `${t.type}:${t.id}`));
  const targets = (b.targets || []).filter((k) => valid.has(k));
  const before = q.get('SELECT perms_json, branch_ids_json, targets_json FROM ops_grants WHERE membership_id = ?', membershipId);
  q.run(`INSERT INTO ops_grants(membership_id,company_id,perms_json,branch_ids_json,targets_json,updated_by,updated_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(membership_id) DO UPDATE SET perms_json = excluded.perms_json, branch_ids_json = excluded.branch_ids_json, targets_json = excluded.targets_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    membershipId, ctx.companyId, JSON.stringify(perms), JSON.stringify(branches), JSON.stringify(targets), ctx.userId, now());
  audit(ctx, 'ops.grant', 'membership', membershipId, { before: before ? { perms: J(before.perms_json, []), branches: J(before.branch_ids_json, []), targets: J(before.targets_json, []) } : { perms: ROLE_DEFAULT[m.role] || [] }, after: { perms, branches, targets } });
  return { ok: true };
}

/* ---------------- الأصول والسائقون ---------------- */
function targetRows(ctx) {
  if (ctx.companyType === 'client')
    return q.all(`SELECT 'asset' type, a.id, a.code label, a.name, a.category sub, a.project_id, p.branch_id, p.code project_code, b.name branch_name, a.status base_status
      FROM assets a LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN branches b ON b.id = p.branch_id WHERE a.company_id = ? ORDER BY a.code`, ctx.companyId);
  return [
    ...q.all(`SELECT 'vehicle' type, id, plate label, COALESCE(vehicle_type, 'صهريج') name, NULL sub, NULL project_id, NULL branch_id, NULL project_code, NULL branch_name, status base_status, docs_valid_until FROM vehicles WHERE company_id = ? ORDER BY plate`, ctx.companyId),
    ...q.all(`SELECT 'driver' type, id, name label, phone name, NULL sub, NULL project_id, NULL branch_id, NULL project_code, NULL branch_name, status base_status, license_expiry FROM drivers WHERE company_id = ? ORDER BY name`, ctx.companyId),
  ];
}
export function targetInfo(ctx, type, id) {
  const t = targetRows(ctx).find((x) => x.type === type && x.id === id);
  if (!t) throw new HttpError(404, 'الأصل أو السائق غير موجود');
  return t;
}
/** تفعيل الأسباب المجدولة التي حان موعدها (إجازة تبدأ اليوم مثلًا) */
function activateDue() {
  const due = q.all("SELECT * FROM ops_holds WHERE status = 'scheduled' AND starts_at <= ?", now());
  for (const h of due) {
    q.run("UPDATE ops_holds SET status = 'open' WHERE id = ? AND status = 'scheduled'", h.id);
    audit({ companyId: h.company_id, userId: null, role: 'system' }, 'ops.hold.start', h.target_type, h.target_id, { hold: h.no, kind: h.kind });
    const name = holdTargetName(h);
    notify(h.company_id, 'dispatcher', `${h.kind === 'leave' ? 'بدأت إجازة' : 'بدأ إيقاف'} ${TYPE_AR[h.target_type]} ${name}`, h.kind === 'leave' ? 'في إجازة — غير متاح للإسناد' : h.reason_name, `/ops/profile/${h.target_type}/${h.target_id}`, `hstart:${h.id}`);
  }
}
function holdTargetName(h) {
  return h.target_type === 'asset' ? q.get('SELECT code FROM assets WHERE id = ?', h.target_id)?.code : h.target_type === 'vehicle' ? q.get('SELECT plate FROM vehicles WHERE id = ?', h.target_id)?.plate : q.get('SELECT name FROM drivers WHERE id = ?', h.target_id)?.name;
}
/** النص الظاهر لمسؤول الإسناد (بدون تفاصيل الموارد البشرية) */
export function holdLabel(h) {
  if (h.kind === 'leave') return h.status === 'scheduled' ? `إجازة مجدولة ${fmtD(h.starts_at)} – ${fmtD(h.expected_end)} — غير متاح للإسناد خلالها` : `في إجازة — غير متاح للإسناد${h.expected_end ? ` (العودة المتوقعة ${fmtD(h.expected_end)}، وتلزم موافقة طلب التفعيل)` : ''}`;
  if (h.kind === 'hr_other') return 'غير متاح للإسناد (حالة لدى الموارد البشرية)';
  const d = J(h.details_json, {});
  const extra = h.kind === 'workshop' ? ` ${d.workshop_name || ''}${d.work_order ? ` — أمر ${d.work_order}` : ''}` : h.kind === 'accident' ? `${d.report_no ? ` — بلاغ ${d.report_no}` : ''} (${PROCESSING_AR[d.processing] || ''})` : h.kind === 'warehouse' ? ` ${d.warehouse_location || ''}` : d.reason_text ? `: ${d.reason_text}` : '';
  return `موقوف — ${h.reason_name}${extra}`.trim();
}
/** الأسباب المفتوحة على الأصل (والمجدولة المتداخلة مع فترة معينة) */
export function openHolds(type, id, start, end) {
  activateDue();
  return q.all(`SELECT * FROM ops_holds WHERE target_type = ? AND target_id = ? AND (status = 'open' OR (status = 'scheduled' AND ? IS NOT NULL AND starts_at < ? AND (expected_end IS NULL OR expected_end > ?))) ORDER BY starts_at`,
    type, id, end || null, end || '', start || '');
}
/** أسباب عدم التوفر للإسناد (تستخدمها شاشة الإسناد) */
export function assignBlockers(type, id, start, end) { return openHolds(type, id, start, end).filter((h) => h.blocks_assign).map(holdLabel); }
/** هل يمنع إيقاف مفتوح التزويد عبر QR/NFC؟ */
export function fuelBlock(assetId) {
  const h = openHolds('asset', assetId).find((x) => x.blocks_fueling);
  return h ? `${holdLabel(h)} — التزويد موقوف منذ ${fmtD(h.starts_at)}` : null;
}
function state(t, holds) {
  const open = holds.filter((h) => h.status === 'open'), sched = holds.filter((h) => h.status === 'scheduled');
  let status = 'ready';
  if (open.some((h) => h.kind === 'leave')) status = 'leave';
  else if (open.length) status = open[0].kind;
  const status_ar = status === 'ready' ? (t.type === 'driver' ? 'متاح للإسناد' : 'جاهز') : status === 'leave' ? 'في إجازة — غير متاح للإسناد' : open.length > 1 ? `موقوف (${open.length} أسباب)` : `موقوف — ${open[0].reason_name}`;
  const other = [];
  if (t.base_status && t.base_status !== 'active') other.push(t.type === 'driver' ? 'حساب السائق موقوف' : 'حالة الأصل في السجل غير نشطة');
  if (t.docs_valid_until && t.docs_valid_until < now().slice(0, 10)) other.push('وثائق المركبة منتهية');
  if (t.license_expiry && t.license_expiry < now().slice(0, 10)) other.push('رخصة السائق منتهية');
  return { status, status_ar, open: open.length, scheduled: sched.length, blocks_fueling: open.some((h) => h.blocks_fueling), reasons: open.map(holdLabel), next_leave: sched[0] ? { from: sched[0].starts_at, to: sched[0].expected_end } : null, expected_back: open.map((h) => h.expected_end).filter(Boolean).sort().pop() || null, other_blockers: other };
}

export function targetList(ctx, f = {}, raw = false) {
  const g = grantOf(ctx);
  const rows = targetRows(ctx).filter((t) => raw || covers(ctx, g, t));
  if (raw) return rows;
  if (!g.perms.has('view')) throw new HttpError(403, 'ليست لديك صلاحية عرض الحالة التشغيلية');
  activateDue();
  const holds = q.all("SELECT * FROM ops_holds WHERE company_id = ? AND status IN ('open','scheduled')", ctx.companyId);
  const pend = q.all("SELECT target_type, target_id, COUNT(*) n FROM ops_requests WHERE company_id = ? AND status = 'pending' GROUP BY 1,2", ctx.companyId);
  let list = rows.map((t) => {
    const hs = holds.filter((h) => h.target_type === t.type && h.target_id === t.id);
    return { type: t.type, type_ar: TYPE_AR[t.type], id: t.id, label: t.label, name: t.name, project_code: t.project_code, branch_name: t.branch_name, ...state(t, hs), kinds: [...new Set(hs.filter((h) => h.status === 'open').map((h) => h.kind))], pending_requests: pend.find((p) => p.target_type === t.type && p.target_id === t.id)?.n || 0 };
  });
  if (f.type) list = list.filter((x) => x.type === f.type);
  if (f.status === 'ready') list = list.filter((x) => x.status === 'ready');
  else if (f.status === 'held') list = list.filter((x) => x.status !== 'ready');
  else if (f.status === 'pending') list = list.filter((x) => x.pending_requests);
  else if (f.status === 'scheduled') list = list.filter((x) => x.scheduled);
  if (f.kind) list = list.filter((x) => x.kinds.includes(f.kind));
  if (f.q) { const s = String(f.q).trim(); list = list.filter((x) => `${x.label} ${x.name || ''}`.includes(s)); }
  return list;
}

/** لوحة جاهزية الأسطول: كل رقم له مفتاح فلتر يفتح السجلات التي كوّنته */
export function board(ctx) {
  const all = targetList(ctx);
  const eq = all.filter((x) => x.type !== 'driver'), dr = all.filter((x) => x.type === 'driver');
  const g = grantOf(ctx);
  const pending = q.all("SELECT target_type, target_id FROM ops_requests WHERE company_id = ? AND status = 'pending'", ctx.companyId).filter((r) => all.some((t) => t.type === r.target_type && t.id === r.target_id)).length;
  const cnt = (arr, k) => arr.filter((x) => x.kinds.includes(k)).length;
  const eqType = ctx.companyType === 'client' ? 'asset' : 'vehicle';
  const tiles = [
    { key: 'eq_ready', label: ctx.companyType === 'client' ? 'معدات جاهزة' : 'مركبات جاهزة', value: eq.filter((x) => x.status === 'ready').length, of: eq.length, filter: { type: eqType, status: 'ready' }, tone: 'good' },
    { key: 'workshop', label: 'في الورشة', value: cnt(eq, 'workshop'), filter: { type: eqType, kind: 'workshop' } },
    { key: 'warehouse', label: 'في المستودع', value: cnt(eq, 'warehouse'), filter: { type: eqType, kind: 'warehouse' } },
    { key: 'accident', label: 'موقوفة بسبب حادث', value: cnt(eq, 'accident'), filter: { type: eqType, kind: 'accident' }, tone: 'bad' },
    { key: 'other', label: 'إيقاف تشغيلي آخر', value: cnt(eq, 'other'), filter: { type: eqType, kind: 'other' } },
  ];
  if (ctx.companyType === 'carrier') tiles.push(
    { key: 'drv_ready', label: 'سائقون متاحون', value: dr.filter((x) => x.status === 'ready').length, of: dr.length, filter: { type: 'driver', status: 'ready' }, tone: 'good' },
    { key: 'leave', label: 'سائقون في إجازة', value: dr.filter((x) => x.status === 'leave').length, filter: { type: 'driver', kind: 'leave' }, tone: 'warn' },
    { key: 'leave_next', label: 'إجازات مجدولة', value: dr.filter((x) => x.scheduled).length, filter: { type: 'driver', status: 'scheduled' } },
  );
  tiles.push({ key: 'pending', label: 'طلبات تفعيل بانتظار الموافقة', value: pending, filter: { status: 'pending' }, link: '/ops/requests', tone: 'warn' });
  const upcoming = q.all("SELECT * FROM ops_holds WHERE company_id = ? AND status IN ('open','scheduled') AND expected_end IS NOT NULL ORDER BY expected_end LIMIT 40", ctx.companyId)
    .filter((h) => all.some((t) => t.type === h.target_type && t.id === h.target_id)).slice(0, 8)
    .map((h) => ({ hold_id: h.id, no: h.no, type: h.target_type, id: h.target_id, label: holdTargetName(h), status: h.status, kind_ar: KIND_AR[h.kind], reason_name: h.reason_name, starts_at: h.starts_at, expected_end: h.expected_end }));
  return { tiles, upcoming, perms: [...g.perms], company_type: ctx.companyType };
}

/* ---------------- الملفات ---------------- */
export function attachFiles(ctx, ownerType, ownerId, files = [], priv = false) {
  for (const f of files || []) {
    const row = q.get('SELECT * FROM files WHERE id = ? AND company_id = ? AND created_by = ?', f.file_id, ctx.companyId, ctx.userId);
    if (!row || !String(row.kind).startsWith('ops')) throw new HttpError(400, 'مرفق غير صالح — ارفعه من جديد');
    if (q.get('SELECT 1 FROM ops_files WHERE file_id = ? AND owner_id IS NOT NULL', f.file_id)) throw new HttpError(409, 'المرفق مستخدم في سجل آخر');
    const kind = DOC_AR[f.kind] ? f.kind : 'other';
    const p = priv || kind === 'hr' ? 1 : 0;
    q.run('INSERT INTO ops_files(company_id,owner_type,owner_id,file_id,kind,private,created_by) VALUES (?,?,?,?,?,?,?)', ctx.companyId, ownerType, ownerId, f.file_id, kind, p, ctx.userId);
    if (p) q.run("UPDATE files SET kind = 'ops_hr' WHERE id = ?", f.file_id);
  }
}
const filesOf = (ownerType, ids, showPrivate) => (ids.length ? q.all(`SELECT f.owner_type, f.owner_id, f.file_id, f.kind, f.private, x.original_name, x.mime FROM ops_files f JOIN files x ON x.id = f.file_id WHERE f.owner_type = ? AND f.owner_id IN (${inList(ids)})`, ownerType, ...ids)
  .filter((f) => showPrivate || !f.private).map((f) => ({ ...f, kind_ar: DOC_AR[f.kind] })) : []);
/** صلاحية فتح مرفق عمليات (تُستدعى من مسار الملفات) */
export function canSeeFile(ctx, fileId) {
  const f = q.get('SELECT * FROM ops_files WHERE file_id = ?', fileId);
  if (!f) return q.get('SELECT 1 FROM files WHERE id = ? AND created_by = ? AND company_id = ?', fileId, ctx.userId, ctx.companyId) != null;
  if (f.company_id !== ctx.companyId) return false;
  const tgt = f.owner_type === 'hold' ? q.get('SELECT target_type, target_id FROM ops_holds WHERE id = ?', f.owner_id) : f.owner_type === 'request' ? q.get('SELECT target_type, target_id FROM ops_requests WHERE id = ?', f.owner_id) : q.get('SELECT target_type, target_id FROM ops_handovers WHERE id = ?', f.owner_id);
  if (!tgt) return false;
  let t; try { t = { ...targetInfo(ctx, tgt.target_type, tgt.target_id), type: tgt.target_type }; } catch { return false; }
  return canDo(ctx, f.private ? 'hr' : 'view', t);
}

/* ---------------- الإيقاف ---------------- */
function validDate(v, kind) {
  if (!v) return null;
  const d = new Date(kind === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v + 'T12:00:00+03:00' : v);
  if (isNaN(d)) throw new HttpError(400, 'تاريخ غير صالح');
  return d.toISOString();
}
function cleanDetails(kind, d = {}) {
  const out = {}, missing = [];
  for (const [k, label, req, typ] of FIELDS[kind]) {
    let v = d[k]; if (typeof v === 'string') v = v.trim();
    if ((v == null || v === '') && req) { missing.push(label); continue; }
    if (v == null || v === '') continue;
    if (typ === 'number') { v = Number(v); if (!(v >= 0)) throw new HttpError(400, `${label} غير صالحة`); }
    if (typ === 'date' || typ === 'datetime') v = validDate(v, typ);
    if (k === 'processing' && !PROCESSING_AR[v]) throw new HttpError(400, 'حالة المعالجة غير معروفة');
    if (k === 'leave_type' && !LEAVE_AR[v]) throw new HttpError(400, 'نوع الإجازة غير معروف');
    out[k] = typeof v === 'string' ? v.slice(0, 400) : v;
  }
  if (missing.length) throw new HttpError(400, `أكمل الحقول: ${missing.join('، ')}`);
  return out;
}
/** الرحلات المتأثرة بالإيقاف: الجارية تُكمَل أو تُنقل، وغير المبدوءة تحتاج إسنادًا بديلًا */
function affectedTrips(type, id, from, to) {
  if (type === 'asset') return [];
  const col = type === 'vehicle' ? 'vehicle_id' : 'driver_id';
  return q.all(`SELECT id, number, status, planned_start, planned_end FROM trips WHERE ${col} = ? AND status IN (${inList(TRIP_ACTIVE)}) AND planned_end > ? ${to ? 'AND planned_start < ?' : ''} ORDER BY planned_start`, id, ...TRIP_ACTIVE, from, ...(to ? [to] : []))
    .map((t) => ({ ...t, started: TRIP_STARTED.includes(t.status), action: TRIP_STARTED.includes(t.status) ? 'رحلة جارية — تابع إكمالها أو انقل الحمولة لمركبة/سائق بديل' : 'لم تبدأ — أسند مركبة/سائقًا بديلًا' }));
}

export function suspend(ctx, b) {
  return tx(() => {
    const type = b.target_type;
    if (!(ctx.companyType === 'client' ? ['asset'] : ['vehicle', 'driver']).includes(type)) throw new HttpError(400, 'نوع غير متاح');
    const t = { ...targetInfo(ctx, type, b.target_id), type };
    ensureReasons(ctx.companyId, ctx.companyType);
    const r = q.get('SELECT * FROM ops_reasons WHERE id = ? AND company_id = ? AND active = 1', b.reason_id, ctx.companyId);
    if (!r) throw new HttpError(400, 'اختر سبب الإيقاف');
    if ((type === 'driver') !== (r.target === 'driver')) throw new HttpError(400, 'السبب غير مناسب لهذا النوع');
    const hrKind = ['leave', 'hr_other'].includes(r.kind);
    need(ctx, hrKind ? 'hr' : 'suspend', t);
    const details = cleanDetails(r.kind, b.details || {});
    const files = b.files || [];
    if (PHOTO_REQUIRED.includes(r.kind) && !files.some((f) => f.kind === 'photo')) throw new HttpError(400, r.kind === 'accident' ? 'أرفق صور الحادث' : 'أرفق صور التسليم');
    let startsAt = b.starts_at ? validDate(b.starts_at, /^\d{4}-\d{2}-\d{2}$/.test(b.starts_at) ? 'date' : 'datetime') : now();
    if (r.kind === 'leave' && /^\d{4}-\d{2}-\d{2}$/.test(b.starts_at || '')) startsAt = new Date(b.starts_at + 'T00:00:00+03:00').toISOString();
    let expected = END_FIELD[r.kind] ? details[END_FIELD[r.kind]] : null;
    if (hrKind && b.ends_at) expected = /^\d{4}-\d{2}-\d{2}$/.test(b.ends_at) ? new Date(b.ends_at + 'T23:59:00+03:00').toISOString() : validDate(b.ends_at);
    if (r.kind === 'leave' && (!b.starts_at || !expected)) throw new HttpError(400, 'حدد تاريخ بداية الإجازة ونهايتها');
    if (expected && expected <= startsAt) throw new HttpError(400, 'تاريخ النهاية يجب أن يكون بعد البداية');
    if (q.get("SELECT 1 FROM ops_holds WHERE target_type = ? AND target_id = ? AND reason_id = ? AND status IN ('open','scheduled') AND (expected_end IS NULL OR expected_end > ?) AND (? IS NULL OR starts_at < ?)", type, t.id, r.id, startsAt, expected, expected || ''))
      throw new HttpError(409, `يوجد سبب «${r.name}» مفتوح على ${TYPE_AR[type]} ${t.label} في نفس الفترة`);
    const status = startsAt > now() ? 'scheduled' : 'open';
    const id = uid('hld_'), no = nextNumber('ops_hold', 'HLD');
    const affected = affectedTrips(type, t.id, startsAt, status === 'scheduled' ? expected : null);
    q.run(`INSERT INTO ops_holds(id,no,company_id,target_type,target_id,reason_id,kind,reason_name,blocks_assign,blocks_fueling,starts_at,expected_end,status,details_json,private,affected_json,created_by)
      VALUES (?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?)`, id, no, ctx.companyId, type, t.id, r.id, r.kind, r.name, type === 'asset' ? r.blocks_fueling : 0, startsAt, expected, status, JSON.stringify(details), hrKind ? 1 : 0, JSON.stringify(affected), ctx.userId);
    attachFiles(ctx, 'hold', id, files, hrKind);
    // محضر تسليم تلقائي عند دخول الورشة أو المستودع
    let handover = null;
    if (['workshop', 'warehouse'].includes(r.kind)) handover = createHandoverRow(ctx, { target_type: type, target_id: t.id, direction: 'in', place: r.kind,
      from_party: b.from_party || ctx.userName, to_party: r.kind === 'workshop' ? details.workshop_name : details.receiver_name, condition: details.condition || b.condition || null,
      meter_value: details.meter_value ?? b.meter_value ?? null, at: details.handed_at || startsAt, note: `تسليم تلقائي مع ${no}`, hold_id: id, files: [] , photosFrom: files.filter((f) => f.kind === 'photo') });
    audit(ctx, status === 'scheduled' ? 'ops.hold.schedule' : 'ops.hold.create', type, t.id, { hold: no, reason: r.name, kind: r.kind, starts_at: startsAt, expected_end: expected, blocks_fueling: type === 'asset' ? !!r.blocks_fueling : false, affected_trips: affected.map((x) => x.number), details: hrKind ? undefined : details });
    // تنبيه التشغيل بالرحلات المتأثرة
    if (affected.length) {
      const msg = affected.map((x) => `${x.number}: ${x.action}`).join(' · ');
      const title = r.kind === 'leave' ? `تعارض إجازة السائق ${t.label} مع ${affected.length} رحلة` : `${TYPE_AR[type]} ${t.label} أُوقف وعليه ${affected.length} رحلة`;
      notify(ctx.companyId, 'dispatcher', title, msg, `/ops/profile/${type}/${t.id}`, `haff:${id}`);
    }
    if (status === 'open' && type !== 'asset') notify(ctx.companyId, 'dispatcher', `${TYPE_AR[type]} ${t.label} غير متاح للإسناد`, holdLabel({ ...q.get('SELECT * FROM ops_holds WHERE id = ?', id) }), `/ops/profile/${type}/${t.id}`, `hopen:${id}`);
    return { ok: true, id, no, status, affected_trips: affected, handover, state: state(t, openHolds(type, t.id)) };
  });
}

export function updateHold(ctx, id, b) {
  return tx(() => {
    const h = holdOf(ctx, id);
    const t = { ...targetInfo(ctx, h.target_type, h.target_id), type: h.target_type };
    need(ctx, h.private ? 'hr' : 'suspend', t);
    if (!['open', 'scheduled'].includes(h.status)) throw new HttpError(409, 'السبب مغلق');
    const before = { details: J(h.details_json, {}), expected_end: h.expected_end, starts_at: h.starts_at };
    const details = cleanDetails(h.kind, { ...before.details, ...(b.details || {}) });
    let expected = END_FIELD[h.kind] ? details[END_FIELD[h.kind]] : h.expected_end;
    if (b.ends_at && h.private) expected = /^\d{4}-\d{2}-\d{2}$/.test(b.ends_at) ? new Date(b.ends_at + 'T23:59:00+03:00').toISOString() : validDate(b.ends_at);
    let starts = h.starts_at;
    if (b.starts_at && h.status === 'scheduled') starts = /^\d{4}-\d{2}-\d{2}$/.test(b.starts_at) ? new Date(b.starts_at + 'T00:00:00+03:00').toISOString() : validDate(b.starts_at);
    if (expected && expected <= starts) throw new HttpError(400, 'تاريخ النهاية يجب أن يكون بعد البداية');
    q.run('UPDATE ops_holds SET details_json = ?, expected_end = ?, starts_at = ? WHERE id = ?', JSON.stringify(details), expected, starts, id);
    attachFiles(ctx, 'hold', id, b.files, !!h.private);
    audit(ctx, 'ops.hold.update', h.target_type, h.target_id, { hold: h.no, before: h.private ? { starts_at: before.starts_at, expected_end: before.expected_end } : before, after: h.private ? { starts_at: starts, expected_end: expected } : { details, expected_end: expected } });
    if (h.kind === 'leave') { const aff = affectedTrips(h.target_type, h.target_id, starts, h.status === 'scheduled' ? expected : null); if (aff.length) notify(ctx.companyId, 'dispatcher', `تعارض إجازة السائق ${t.label} بعد تعديل التواريخ`, aff.map((x) => `${x.number}: ${x.action}`).join(' · '), `/ops/profile/driver/${t.id}`, `haff:${id}:${starts}:${expected}`); }
    return { ok: true };
  });
}
export function cancelHold(ctx, id, reason) {
  return tx(() => {
    const h = holdOf(ctx, id);
    if (!['open', 'scheduled'].includes(h.status)) throw new HttpError(409, 'السبب مغلق');
    const t = { ...targetInfo(ctx, h.target_type, h.target_id), type: h.target_type };
    // إلغاء الإجازة المجدولة للموارد البشرية؛ إلغاء سبب مفتوح (سُجّل خطأً) لمدير الحساب فقط
    if (h.status === 'scheduled') need(ctx, h.private ? 'hr' : 'suspend', t); else needAdmin(ctx);
    if (!reason || String(reason).trim().length < 3) throw new HttpError(400, 'اكتب سبب الإلغاء');
    q.run("UPDATE ops_holds SET status = 'cancelled', closed_at = ?, closed_by = ?, cancel_reason = ? WHERE id = ?", now(), ctx.userId, String(reason).trim(), id);
    q.run("UPDATE ops_requests SET status = 'cancelled', decided_at = ?, decided_by = ?, decision_note = 'أُلغي سبب الإيقاف' WHERE hold_id = ? AND status = 'pending'", now(), ctx.userId, id);
    audit(ctx, 'ops.hold.cancel', h.target_type, h.target_id, { hold: h.no, reason });
    return { ok: true };
  });
}
function holdOf(ctx, id) { const h = q.get('SELECT * FROM ops_holds WHERE id = ? AND company_id = ?', id, ctx.companyId); if (!h) throw new HttpError(404, 'سبب الإيقاف غير موجود'); return h; }

/* ---------------- محاضر التسليم والاستلام ---------------- */
function createHandoverRow(ctx, b) {
  const id = uid('hnd_'), no = nextNumber('ops_handover', 'HND');
  q.run('INSERT INTO ops_handovers(id,no,company_id,target_type,target_id,direction,place,from_party,to_party,condition,meter_value,at,lat,lng,note,hold_id,request_id,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id, no, ctx.companyId, b.target_type, b.target_id, b.direction, b.place || null, b.from_party, b.to_party, b.condition || null, b.meter_value ?? null, b.at || now(), b.lat ?? null, b.lng ?? null, b.note || null, b.hold_id || null, b.request_id || null, ctx.userId);
  attachFiles(ctx, 'handover', id, b.files);
  // صور التسليم المرفقة مع الإيقاف تظهر في المحضر أيضًا (نفس الملف، بلا تكرار رفع)
  for (const f of b.photosFrom || []) q.run('INSERT INTO ops_files(company_id,owner_type,owner_id,file_id,kind,private,created_by) VALUES (?,?,?,?,?,0,?)', ctx.companyId, 'handover', id, f.file_id, 'photo', ctx.userId);
  return { id, no };
}
export function createHandover(ctx, b) {
  return tx(() => {
    const type = b.target_type; const t = { ...targetInfo(ctx, type, b.target_id), type };
    if (type === 'driver') throw new HttpError(400, 'المحضر للمركبات والمعدات');
    const g = grantOf(ctx); if (!(g.perms.has('suspend') || g.perms.has('request')) || !covers(ctx, g, t)) throw new HttpError(403, 'ليست لديك صلاحية تسجيل محضر لهذا الأصل');
    if (!['in', 'out'].includes(b.direction)) throw new HttpError(400, 'حدد تسليم أم استلام');
    const from = String(b.from_party || '').trim(), to = String(b.to_party || '').trim();
    if (!from || !to) throw new HttpError(400, 'اكتب الطرف المسلّم والطرف المستلم');
    if (!String(b.condition || '').trim()) throw new HttpError(400, 'صف حالة المركبة / المعدة');
    if (!(b.files || []).some((f) => f.kind === 'photo')) throw new HttpError(400, 'أرفق صور المحضر');
    if (b.meter_value != null && b.meter_value !== '' && !(Number(b.meter_value) >= 0)) throw new HttpError(400, 'قراءة العداد غير صالحة');
    // الربط التلقائي: آخر سبب ورشة/مستودع مفتوح، وطلب التفعيل المعلق عليه (عند الاستلام)
    const hold = q.get("SELECT * FROM ops_holds WHERE target_type = ? AND target_id = ? AND status = 'open' AND kind IN ('workshop','warehouse') " + (b.place ? 'AND kind = ? ' : '') + 'ORDER BY starts_at DESC LIMIT 1', type, t.id, ...(b.place ? [b.place] : []));
    const reqRow = hold && b.direction === 'out' ? q.get("SELECT id, no FROM ops_requests WHERE hold_id = ? AND status = 'pending'", hold.id) : null;
    const r = createHandoverRow(ctx, { ...b, target_type: type, target_id: t.id, from_party: from, to_party: to, condition: String(b.condition).trim(), meter_value: b.meter_value === '' ? null : b.meter_value != null ? Number(b.meter_value) : null,
      at: b.at ? validDate(b.at) : now(), place: hold?.kind || b.place || null, hold_id: hold?.id, request_id: reqRow?.id });
    audit(ctx, 'ops.handover', type, t.id, { handover: r.no, direction: b.direction, hold: hold?.no, request: reqRow?.no, from, to, meter: b.meter_value ?? null });
    return { ok: true, ...r, linked_hold: hold ? { id: hold.id, no: hold.no, reason: hold.reason_name } : null, linked_request: reqRow };
  });
}
export function handovers(ctx, f = {}) {
  const g = grantOf(ctx); if (!g.perms.has('view')) throw new HttpError(403, 'ليست لديك صلاحية عرض الحالة التشغيلية');
  const visible = new Set(targetList(ctx).map((t) => `${t.type}:${t.id}`));
  const rows = q.all(`SELECT h.*, u.name by_name, o.no hold_no, o.reason_name, r.no request_no FROM ops_handovers h LEFT JOIN users u ON u.id = h.created_by LEFT JOIN ops_holds o ON o.id = h.hold_id LEFT JOIN ops_requests r ON r.id = h.request_id
    WHERE h.company_id = ? ${f.target ? 'AND h.target_type || \':\' || h.target_id = ?' : ''} ORDER BY h.at DESC LIMIT 300`, ctx.companyId, ...(f.target ? [f.target] : []))
    .filter((h) => visible.has(`${h.target_type}:${h.target_id}`));
  const files = filesOf('handover', rows.map((r) => r.id), false);
  return rows.map((h) => ({ ...h, label: holdTargetName(h), direction_ar: h.direction === 'in' ? 'تسليم (دخول)' : 'استلام (خروج)', place_ar: KIND_AR[h.place] || h.place || '—', files: files.filter((x) => x.owner_id === h.id) }));
}

/* ---------------- طلبات إعادة التفعيل ---------------- */
export function createRequest(ctx, b) {
  return tx(() => {
    const h = holdOf(ctx, b.hold_id);
    const t = { ...targetInfo(ctx, h.target_type, h.target_id), type: h.target_type };
    need(ctx, 'request', t);
    if (h.status !== 'open') throw new HttpError(409, h.status === 'scheduled' ? 'الإيقاف لم يبدأ بعد' : 'السبب مغلق');
    if (q.get("SELECT 1 FROM ops_requests WHERE hold_id = ? AND status = 'pending'", h.id)) throw new HttpError(409, 'يوجد طلب تفعيل معلق لنفس السبب');
    const r = q.get('SELECT * FROM ops_reasons WHERE id = ?', h.reason_id);
    const required = J(r?.required_docs_json, []);
    const files = b.files || [];
    const outHandover = q.get("SELECT id, no FROM ops_handovers WHERE hold_id = ? AND direction = 'out' ORDER BY at DESC LIMIT 1", h.id);
    const missing = required.filter((k) => !(files.some((f) => f.kind === k) || (k === 'handover' && outHandover)));
    if (missing.length) throw new HttpError(400, `أرفق المستندات المطلوبة لهذا السبب: ${missing.map((k) => DOC_AR[k]).join('، ')}`);
    const id = uid('orq_'), no = nextNumber('ops_request', 'ACT');
    q.run('INSERT INTO ops_requests(id,no,company_id,target_type,target_id,hold_id,approver,note,requested_by) VALUES (?,?,?,?,?,?,?,?,?)', id, no, ctx.companyId, h.target_type, h.target_id, h.id, r?.approver || 'admin', String(b.note || '').slice(0, 1000) || null, ctx.userId);
    attachFiles(ctx, 'request', id, files, !!h.private);
    if (outHandover) q.run('UPDATE ops_handovers SET request_id = ? WHERE id = ? AND request_id IS NULL', id, outHandover.id);
    audit(ctx, 'ops.request.create', h.target_type, h.target_id, { request: no, hold: h.no, reason: h.reason_name, approver: r?.approver, files: files.map((f) => DOC_AR[f.kind] || f.kind), handover: outHandover?.no });
    const p = approverPerm(r?.approver);
    notifyPerm(ctx.companyId, p ? [p] : [], t, `طلب إعادة تفعيل ${no}`, `${TYPE_AR[h.target_type]} ${t.label} — ${h.reason_name} · بانتظار اعتماد ${APPROVER_AR[r?.approver || 'admin']}`, '/ops/requests', `rq:${id}`);
    return { ok: true, id, no, approver: r?.approver, approver_ar: APPROVER_AR[r?.approver || 'admin'] };
  });
}
export function decide(ctx, id, { decision, note }) {
  return tx(() => {
    const rq = q.get('SELECT * FROM ops_requests WHERE id = ? AND company_id = ?', id, ctx.companyId);
    if (!rq) throw new HttpError(404, 'الطلب غير موجود');
    if (rq.status !== 'pending') throw new HttpError(409, 'تم البت في الطلب');
    const t = { ...targetInfo(ctx, rq.target_type, rq.target_id), type: rq.target_type };
    if (!canApprove(ctx, rq, t)) throw new HttpError(403, `اعتماد هذا الطلب من صلاحية ${APPROVER_AR[rq.approver]}`);
    if (rq.requested_by === ctx.userId && !isAdmin(ctx)) throw new HttpError(403, 'لا يعتمد صاحب الطلب طلبه — يعتمده شخص آخر مخوّل');
    if (!['approve', 'reject'].includes(decision)) throw new HttpError(400, 'القرار غير معروف');
    if (decision === 'reject' && !String(note || '').trim()) throw new HttpError(400, 'اكتب سبب الرفض');
    const h = q.get('SELECT * FROM ops_holds WHERE id = ?', rq.hold_id);
    q.run('UPDATE ops_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?', decision === 'approve' ? 'approved' : 'rejected', ctx.userId, now(), note || null, id);
    if (decision === 'approve') q.run("UPDATE ops_holds SET status = 'closed', closed_at = ?, closed_by = ?, close_request_id = ? WHERE id = ? AND status = 'open'", now(), ctx.userId, id, h.id);
    const remaining = openHolds(rq.target_type, rq.target_id);
    const st = state(t, remaining);
    const available = decision === 'approve' && !remaining.length;
    audit(ctx, decision === 'approve' ? 'ops.request.approve' : 'ops.request.reject', rq.target_type, rq.target_id, { request: rq.no, hold: h.no, reason: h.reason_name, note: note || null, remaining: remaining.map((x) => `${x.no} ${x.reason_name}`), available: available && !st.other_blockers.length });
    const msg = decision === 'reject' ? `رُفض: ${note}` : available ? (st.other_blockers.length ? `أُغلق السبب، لكن لا يزال غير مؤهل: ${st.other_blockers.join('، ')}` : (rq.target_type === 'driver' ? 'عاد السائق للتشغيل ومتاح للإسناد' : rq.target_type === 'vehicle' ? 'عادت المركبة للتشغيل ومتاحة للإسناد' : 'عادت المعدة للتشغيل')) : `أُغلق سبب «${h.reason_name}» ويستمر الإيقاف بسبب: ${remaining.map((x) => x.reason_name).join('، ')}`;
    notifyUser(ctx.companyId, rq.requested_by, `${decision === 'approve' ? 'اعتُمد' : 'رُفض'} طلب التفعيل ${rq.no}`, `${TYPE_AR[rq.target_type]} ${t.label} — ${msg}`, `/ops/profile/${rq.target_type}/${rq.target_id}`, `rqd:${id}`);
    if (decision === 'approve' && rq.target_type !== 'asset') notify(ctx.companyId, 'dispatcher', available ? `${TYPE_AR[rq.target_type]} ${t.label} متاح للإسناد` : `${TYPE_AR[rq.target_type]} ${t.label} لا يزال غير متاح`, msg, `/ops/profile/${rq.target_type}/${rq.target_id}`, `rqa:${id}`);
    return { ok: true, status: decision === 'approve' ? 'approved' : 'rejected', available: available && !st.other_blockers.length, remaining: remaining.map((x) => ({ no: x.no, reason: x.reason_name, label: holdLabel(x) })), message: msg, state: st };
  });
}
export function cancelRequest(ctx, id) {
  const rq = q.get('SELECT * FROM ops_requests WHERE id = ? AND company_id = ?', id, ctx.companyId);
  if (!rq || rq.status !== 'pending') throw new HttpError(404, 'الطلب غير موجود أو تم البت فيه');
  if (rq.requested_by !== ctx.userId && !isAdmin(ctx)) throw new HttpError(403, 'يلغي الطلب صاحبه أو مدير الحساب');
  q.run("UPDATE ops_requests SET status = 'cancelled', decided_by = ?, decided_at = ? WHERE id = ?", ctx.userId, now(), id);
  audit(ctx, 'ops.request.cancel', rq.target_type, rq.target_id, { request: rq.no });
  return { ok: true };
}
const reqRow = (ctx, r, t) => ({ ...r, status_ar: REQ_STATUS_AR[r.status], approver_ar: APPROVER_AR[r.approver], type_ar: TYPE_AR[r.target_type], label: t?.label || holdTargetName(r), can_decide: r.status === 'pending' && !!t && canApprove(ctx, r, t) && (r.requested_by !== ctx.userId || isAdmin(ctx)), mine: r.requested_by === ctx.userId });
export function requests(ctx, f = {}) {
  const vis = new Map(targetList(ctx).map((t) => [`${t.type}:${t.id}`, t]));
  const rows = q.all(`SELECT r.*, h.no hold_no, h.reason_name, h.kind, h.private, h.starts_at hold_from, u.name requested_by_name, d.name decided_by_name FROM ops_requests r JOIN ops_holds h ON h.id = r.hold_id
    LEFT JOIN users u ON u.id = r.requested_by LEFT JOIN users d ON d.id = r.decided_by WHERE r.company_id = ? ${f.status ? 'AND r.status = ?' : ''} ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT 300`, ctx.companyId, ...(f.status ? [f.status] : []))
    .filter((r) => vis.has(`${r.target_type}:${r.target_id}`));
  const g = grantOf(ctx);
  const files = filesOf('request', rows.map((r) => r.id), g.perms.has('hr'));
  return rows.map((r) => ({ ...reqRow(ctx, r, vis.get(`${r.target_type}:${r.target_id}`)), kind_ar: KIND_AR[r.kind], files: files.filter((x) => x.owner_id === r.id), handovers: q.all('SELECT id, no, direction, at FROM ops_handovers WHERE request_id = ?', r.id) }));
}

/* ---------------- بروفايل الأصل / السائق ---------------- */
export function profile(ctx, type, id) {
  const t = { ...targetInfo(ctx, type, id), type };
  const g = need(ctx, 'view', t);
  const hr = g.perms.has('hr') && covers(ctx, g, t);
  const holds = q.all('SELECT h.*, u.name by_name, c.name closed_by_name, r.no close_request_no FROM ops_holds h LEFT JOIN users u ON u.id = h.created_by LEFT JOIN users c ON c.id = h.closed_by LEFT JOIN ops_requests r ON r.id = h.close_request_id WHERE h.target_type = ? AND h.target_id = ? ORDER BY h.starts_at DESC', type, id);
  activateDue();
  const hfiles = filesOf('hold', holds.map((h) => h.id), hr);
  const reqs = q.all('SELECT r.*, u.name requested_by_name, d.name decided_by_name FROM ops_requests r LEFT JOIN users u ON u.id = r.requested_by LEFT JOIN users d ON d.id = r.decided_by WHERE r.target_type = ? AND r.target_id = ? ORDER BY r.created_at DESC', type, id);
  const rfiles = filesOf('request', reqs.map((r) => r.id), hr);
  const live = holds.filter((h) => ['open', 'scheduled'].includes(h.status));
  const st = state(t, live);
  const restrictions = live.filter((h) => h.status === 'open').flatMap((h) => [
    { label: t.type === 'asset' ? 'استبعاد من التشغيل' : 'منع إسناد رحلات جديدة', since: h.starts_at, hold: h.no },
    ...(h.blocks_fueling ? [{ label: 'منع التزويد عبر QR وNFC', since: h.starts_at, hold: h.no }] : []),
  ]);
  const trail = q.all(`SELECT a.action, a.at, a.data_json, u.name user_name, a.membership_role FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.company_id = ? AND a.entity = ? AND a.entity_id = ? AND a.action LIKE 'ops.%' ORDER BY a.id DESC LIMIT 100`, ctx.companyId, type, id)
    .map((a) => ({ ...a, action_ar: ACTION_AR[a.action] || a.action, data: J(a.data_json, {}), data_json: undefined }));
  const upcoming = type === 'asset' ? [] : q.all(`SELECT id, number, status, planned_start, planned_end FROM trips WHERE ${type === 'vehicle' ? 'vehicle_id' : 'driver_id'} = ? AND status IN (${inList(TRIP_ACTIVE)}) ORDER BY planned_start LIMIT 10`, id, ...TRIP_ACTIVE);
  const pendingFor = new Set(reqs.filter((r) => r.status === 'pending').map((r) => r.hold_id));
  ensureReasons(ctx.companyId, ctx.companyType);
  return {
    target: { type, type_ar: TYPE_AR[type], id, label: t.label, name: t.name, project_code: t.project_code, branch_name: t.branch_name, base_status: t.base_status, license_expiry: t.license_expiry, docs_valid_until: t.docs_valid_until },
    state: st, restrictions, hr_visible: hr, upcoming_trips: upcoming,
    holds: holds.map((h) => {
      const hide = h.private && !hr;
      return { id: h.id, no: h.no, kind: h.kind, kind_ar: KIND_AR[h.kind], reason_name: hide ? (h.kind === 'leave' ? 'إجازة' : 'حالة وظيفية') : h.reason_name, label: holdLabel(h), status: h.status, status_ar: HOLD_STATUS_AR[h.status],
        starts_at: h.starts_at, expected_end: h.expected_end, closed_at: h.closed_at, blocks_fueling: !!h.blocks_fueling, by_name: h.by_name, closed_by_name: h.closed_by_name, close_request_no: h.close_request_no, cancel_reason: h.cancel_reason,
        details: hide ? null : J(h.details_json, {}), affected: J(h.affected_json, []), private: !!h.private, files: hfiles.filter((f) => f.owner_id === h.id), has_pending: pendingFor.has(h.id),
        can_request: h.status === 'open' && !pendingFor.has(h.id) && canDo(ctx, 'request', t), can_edit: ['open', 'scheduled'].includes(h.status) && canDo(ctx, h.private ? 'hr' : 'suspend', t),
        can_cancel: (h.status === 'scheduled' && canDo(ctx, h.private ? 'hr' : 'suspend', t)) || (h.status === 'open' && isAdmin(ctx)),
        required_docs: J(q.get('SELECT required_docs_json FROM ops_reasons WHERE id = ?', h.reason_id)?.required_docs_json, []) };
    }),
    requests: reqs.map((r) => ({ ...reqRow(ctx, r, t), hold_no: holds.find((h) => h.id === r.hold_id)?.no, files: rfiles.filter((f) => f.owner_id === r.id) })),
    handovers: type === 'driver' ? [] : handovers(ctx, { target: `${type}:${id}` }),
    trail,
    reasons: reasons(ctx).filter((r) => r.active && (type === 'driver') === (r.target === 'driver')).filter((r) => canDo(ctx, ['leave', 'hr_other'].includes(r.kind) ? 'hr' : 'suspend', t)),
    can: { suspend: canDo(ctx, 'suspend', t), hr: hr, request: canDo(ctx, 'request', t), handover: type !== 'driver' && (canDo(ctx, 'suspend', t) || canDo(ctx, 'request', t)) },
    fields: FIELDS, processing: PROCESSING_AR, leave_types: LEAVE_AR,
  };
}
export const ACTION_AR = {
  'ops.hold.create': 'إيقاف', 'ops.hold.schedule': 'جدولة إيقاف / إجازة', 'ops.hold.start': 'بدء الإيقاف المجدول', 'ops.hold.update': 'تعديل بيانات الإيقاف', 'ops.hold.cancel': 'إلغاء سبب إيقاف',
  'ops.request.create': 'رفع طلب إعادة تفعيل', 'ops.request.approve': 'اعتماد طلب التفعيل', 'ops.request.reject': 'رفض طلب التفعيل', 'ops.request.cancel': 'إلغاء طلب التفعيل', 'ops.handover': 'محضر تسليم / استلام',
  'ops.return.reminder': 'تنبيه قرب العودة',
};

/* ---------------- التنبيهات الدورية ---------------- */
export function tick() {
  activateDue();
  const t = now();
  for (const h of q.all("SELECT * FROM ops_holds WHERE status = 'open' AND expected_end IS NOT NULL")) {
    const s = settings(h.company_id);
    const due = new Date(new Date(h.expected_end) - s.reminder_hours * 3600e3).toISOString();
    if (t < due) continue;
    if (q.get("SELECT 1 FROM ops_requests WHERE hold_id = ? AND status IN ('pending','approved')", h.id)) continue;
    const name = holdTargetName(h); const late = t > h.expected_end;
    const ttl = h.kind === 'leave' ? `${late ? 'انتهت إجازة' : 'اقتربت عودة'} السائق ${name} — ارفع طلب إعادة التفعيل` : `${late ? 'تجاوز' : 'اقترب'} موعد ${KIND_AR[h.kind]} ${TYPE_AR[h.target_type]} ${name} — ارفع طلب إعادة التفعيل عند الجاهزية`;
    const tg = { type: h.target_type, id: h.target_id, branch_id: h.target_type === 'asset' ? q.get('SELECT p.branch_id FROM assets a LEFT JOIN projects p ON p.id = a.project_id WHERE a.id = ?', h.target_id)?.branch_id : null };
    const key = `ret:${h.id}:${late ? 'late' : 'soon'}`;
    if (q.get('SELECT 1 FROM notifications WHERE source_key LIKE ?', key + ':%')) continue;
    notifyPerm(h.company_id, h.kind === 'leave' ? ['request', 'hr'] : ['request'], tg, ttl, `${h.no} · العودة المتوقعة ${fmtD(h.expected_end)}`, `/ops/profile/${h.target_type}/${h.target_id}`, key);
    audit({ companyId: h.company_id, userId: null, role: 'system' }, 'ops.return.reminder', h.target_type, h.target_id, { hold: h.no, late });
  }
}

/* ---------------- تقرير Excel ---------------- */
export function report(ctx, f = {}) {
  const vis = new Map(targetList(ctx).map((t) => [`${t.type}:${t.id}`, t]));
  const g = grantOf(ctx); const hr = g.perms.has('hr');
  const rows = q.all(`SELECT h.*, u.name by_name, c.name closed_by_name, r.no request_no, r.created_at request_at, ru.name requested_by_name, d.name approved_by_name, r.decided_at approved_at
      FROM ops_holds h LEFT JOIN users u ON u.id = h.created_by LEFT JOIN users c ON c.id = h.closed_by LEFT JOIN ops_requests r ON r.id = h.close_request_id LEFT JOIN users ru ON ru.id = r.requested_by LEFT JOIN users d ON d.id = r.decided_by
      WHERE h.company_id = ? ${f.from ? 'AND h.starts_at >= ?' : ''} ${f.to ? 'AND h.starts_at <= ?' : ''} ${f.type ? 'AND h.target_type = ?' : ''} ${f.kind ? 'AND h.kind = ?' : ''} ${f.status ? 'AND h.status = ?' : ''} ORDER BY h.starts_at DESC`,
    ctx.companyId, ...[f.from && new Date(f.from + 'T00:00:00+03:00').toISOString(), f.to && new Date(f.to + 'T23:59:59+03:00').toISOString(), f.type, f.kind, f.status].filter(Boolean))
    .filter((h) => vis.has(`${h.target_type}:${h.target_id}`))
    .map((h) => {
      const t = vis.get(`${h.target_type}:${h.target_id}`);
      const end = h.closed_at || null; const ms = new Date(end || now()) - new Date(h.starts_at);
      const hide = h.private && !hr;
      return { no: h.no, type_ar: TYPE_AR[h.target_type], label: t.label, name: t.name, project_code: t.project_code || '', branch_name: t.branch_name || '', reason: hide ? KIND_AR[h.kind] : h.reason_name, kind_ar: KIND_AR[h.kind],
        status_ar: HOLD_STATUS_AR[h.status], starts_at: h.starts_at, expected_end: h.expected_end, ended_at: end, duration_h: h.status === 'scheduled' ? '' : Math.max(0, Math.round(ms / 36e5 * 10) / 10), duration_d: h.status === 'scheduled' ? '' : Math.round(ms / 864e5 * 10) / 10,
        blocks: [h.blocks_assign ? 'منع الإسناد' : '', h.blocks_fueling ? 'منع التزويد QR/NFC' : ''].filter(Boolean).join(' + '), by_name: h.by_name, request_no: h.request_no || '', requested_by_name: h.requested_by_name || '', approved_by_name: h.approved_by_name || (h.status === 'cancelled' ? h.closed_by_name : '') || '', approved_at: h.approved_at || '',
        affected: J(h.affected_json, []).map((x) => x.number).join('، '), cancel_reason: h.cancel_reason || '', target_type: h.target_type, target_id: h.target_id };
    });
  const reqs = requests(ctx, {}).filter((r) => (!f.type || r.target_type === f.type) && (!f.kind || r.kind === f.kind) && (!f.from || r.created_at >= new Date(f.from + 'T00:00:00+03:00').toISOString()) && (!f.to || r.created_at <= new Date(f.to + 'T23:59:59+03:00').toISOString()))
    .map((r) => ({ no: r.no, type_ar: r.type_ar, label: r.label, hold_no: r.hold_no, reason: r.private && !hr ? r.kind_ar : r.reason_name, approver_ar: r.approver_ar, status_ar: r.status_ar, requested_by_name: r.requested_by_name, created_at: r.created_at, decided_by_name: r.decided_by_name || '', decided_at: r.decided_at || '', decision_note: r.decision_note || '', files: r.files.map((x) => x.kind_ar).join('، '), handovers: r.handovers.map((x) => x.no).join('، ') }));
  return { rows, requests: reqs };
}
export const REPORT_COLS = [['no', 'رقم الإيقاف'], ['type_ar', 'النوع'], ['label', 'الأصل / السائق'], ['name', 'الوصف'], ['branch_name', 'الفرع'], ['project_code', 'المشروع'], ['reason', 'سبب الإيقاف'], ['kind_ar', 'تصنيف السبب'], ['status_ar', 'الحالة'],
  ['starts_at', 'بداية الإيقاف', 'dt'], ['expected_end', 'النهاية المتوقعة', 'dt'], ['ended_at', 'إعادة التفعيل', 'dt'], ['duration_h', 'المدة (ساعة)'], ['duration_d', 'المدة (يوم)'], ['blocks', 'القيود'], ['by_name', 'صاحب الإجراء'],
  ['request_no', 'رقم طلب التفعيل'], ['requested_by_name', 'رافع الطلب'], ['approved_by_name', 'المعتمد'], ['approved_at', 'وقت الاعتماد', 'dt'], ['affected', 'الرحلات المتأثرة'], ['cancel_reason', 'سبب الإلغاء']];
export const REQUEST_COLS = [['no', 'رقم الطلب'], ['type_ar', 'النوع'], ['label', 'الأصل / السائق'], ['hold_no', 'رقم الإيقاف'], ['reason', 'سبب الإيقاف'], ['approver_ar', 'جهة الاعتماد'], ['status_ar', 'الحالة'], ['requested_by_name', 'صاحب الطلب'], ['created_at', 'تاريخ الطلب', 'dt'],
  ['decided_by_name', 'المعتمد / الرافض'], ['decided_at', 'تاريخ القرار', 'dt'], ['decision_note', 'ملاحظة القرار'], ['files', 'المرفقات'], ['handovers', 'المحاضر']];

/* ---------------- إقرار الجوال الإلكتروني ---------------- */
export const DEFAULT_CONSENT = `أقر أنا الموظف الموضح اسمه أدناه بأن رقم الجوال المذكور في هذا الإقرار هو رقمي الشخصي المعتمد لدى الشركة لاستلام الرمز السري الخاص بشريحة الوقود المسلّمة لي، وأتعهد بالمحافظة على سرية الرمز وعدم إفشائه أو مشاركته مع أي شخص، وأتحمل مسؤولية أي عملية تزويد تتم باستخدام الشريحة والرمز المرسل إلى هذا الرقم، وأتعهد بإبلاغ الشركة فورًا عند تغيير رقم الجوال أو فقدان الشريحة أو الاشتباه في معرفة الغير للرمز.`;
const maskPhone = (p) => String(p).replace(/^(\d{3})\d+(\d{3})$/, '$1••••$2');
function needConsentAccess(ctx) { if (!(isAdmin(ctx) || grantOf(ctx).perms.has('hr'))) throw new HttpError(403, 'عرض الإقرارات للمخولين (مدير الحساب أو الموارد البشرية)'); }
export function consents(ctx) {
  needConsentAccess(ctx);
  q.run("UPDATE phone_consents SET status = 'expired' WHERE company_id = ? AND status = 'pending' AND created_at < ?", ctx.companyId, new Date(Date.now() - 14 * 864e5).toISOString());
  const s = settings(ctx.companyId);
  const employees = [
    ...q.all("SELECT m.id, u.name, u.phone FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = ? AND m.active = 1 AND m.role <> 'driver'", ctx.companyId).map((x) => ({ key: 'member:' + x.id, name: x.name, phone: x.phone })),
    ...q.all('SELECT id, name, phone FROM drivers WHERE company_id = ?', ctx.companyId).map((x) => ({ key: 'driver:' + x.id, name: x.name + ' (سائق)', phone: x.phone })),
  ];
  const rows = q.all('SELECT c.*, u.name requested_by_name, r.name revoked_by_name FROM phone_consents c LEFT JOIN users u ON u.id = c.requested_by LEFT JOIN users r ON r.id = c.revoked_by WHERE c.company_id = ? ORDER BY c.created_at DESC', ctx.companyId)
    .map((c) => ({ ...c, token: undefined, text_hash: undefined, link: c.status === 'pending' ? '/consent/' + c.token : null, status_ar: { pending: 'بانتظار موافقة الموظف', accepted: 'موقّع', revoked: 'ملغى', expired: 'انتهت مهلته' }[c.status] }));
  return { enabled: s.phone_consent, text: s.consent_text, version: s.consent_version, employees, rows };
}
export function createConsent(ctx, b) {
  needConsentAccess(ctx);
  const s = settings(ctx.companyId); if (!s.phone_consent) throw new HttpError(409, 'فعّل إقرار الجوال من إعدادات العمليات التشغيلية أولًا');
  const [kind, eid] = String(b.employee || '').split(':');
  const emp = kind === 'member' ? q.get('SELECT m.id, u.name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.id = ? AND m.company_id = ?', eid, ctx.companyId) : kind === 'driver' ? q.get('SELECT id, name FROM drivers WHERE id = ? AND company_id = ?', eid, ctx.companyId) : null;
  if (!emp) throw new HttpError(400, 'اختر الموظف');
  const phone = String(b.phone || '').replace(/\D/g, '').replace(/^966/, '0');
  if (!/^05\d{8}$/.test(phone)) throw new HttpError(400, 'رقم الجوال السعودي غير صالح (05xxxxxxxx)');
  if (q.get("SELECT 1 FROM phone_consents WHERE company_id = ? AND employee_type = ? AND employee_id = ? AND status = 'pending'", ctx.companyId, kind, eid)) throw new HttpError(409, 'يوجد إقرار بانتظار موافقة الموظف');
  const id = uid('cns_'), no = nextNumber('phone_consent', 'CNS'), token = crypto.randomBytes(20).toString('hex');
  q.run('INSERT INTO phone_consents(id,no,company_id,employee_type,employee_id,employee_name,phone,token,text_version,text_hash,requested_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    id, no, ctx.companyId, kind, eid, emp.name, phone, token, s.consent_version, crypto.createHash('sha256').update(s.consent_text).digest('hex'), ctx.userId);
  audit(ctx, 'ops.consent.create', 'phone_consent', id, { no, employee: emp.name, phone: maskPhone(phone) });
  return { ok: true, id, no, link: '/consent/' + token };
}
export function revokeConsent(ctx, id, reason) {
  needConsentAccess(ctx);
  const c = q.get('SELECT * FROM phone_consents WHERE id = ? AND company_id = ?', id, ctx.companyId); if (!c || !['pending', 'accepted'].includes(c.status)) throw new HttpError(404, 'الإقرار غير موجود');
  q.run("UPDATE phone_consents SET status = 'revoked', revoked_at = ?, revoked_by = ?, revoke_reason = ? WHERE id = ?", now(), ctx.userId, reason || null, id);
  audit(ctx, 'ops.consent.revoke', 'phone_consent', id, { no: c.no, reason });
  return { ok: true };
}
export function publicConsent(token) {
  const c = q.get('SELECT c.*, co.name_ar company_name FROM phone_consents c JOIN companies co ON co.id = c.company_id WHERE c.token = ?', token);
  if (!c) throw new HttpError(404, 'رابط الإقرار غير صالح');
  const s = settings(c.company_id);
  const text = crypto.createHash('sha256').update(s.consent_text).digest('hex') === c.text_hash ? s.consent_text : null;
  return { no: c.no, company_name: c.company_name, employee_name: c.employee_name, phone_masked: maskPhone(c.phone), status: c.status, accepted_at: c.accepted_at, text: text || 'تغيّر نص الإقرار بعد إصدار هذا الرابط — اطلب رابطًا جديدًا', version: c.text_version, valid: !!text && c.status === 'pending' };
}
export function acceptConsent(token, { phone_last4, agree }) {
  const c = q.get('SELECT * FROM phone_consents WHERE token = ?', token);
  if (!c) throw new HttpError(404, 'رابط الإقرار غير صالح');
  if (c.status !== 'pending') throw new HttpError(409, 'تم التعامل مع هذا الإقرار');
  if (!publicConsent(token).valid) throw new HttpError(409, 'تغيّر نص الإقرار — اطلب رابطًا جديدًا');
  if (!agree) throw new HttpError(400, 'يلزم تأكيد الموافقة');
  if (String(phone_last4 || '') !== c.phone.slice(-4)) throw new HttpError(400, 'آخر أربعة أرقام لا تطابق رقم الجوال المعتمد');
  const req = reqStore.getStore(); const d = parseUA(String(req?.headers?.['user-agent'] || ''));
  q.run("UPDATE phone_consents SET status = 'accepted', accepted_at = ?, ip = ?, device = ? WHERE id = ?", now(), clientIp(req), [d.device, d.os, d.browser].filter(Boolean).join(' · '), c.id);
  audit({ companyId: c.company_id, userId: null, role: 'employee' }, 'ops.consent.accept', 'phone_consent', c.id, { no: c.no, employee: c.employee_name });
  return { ok: true };
}

/* ---------------- بيانات العرض ---------------- */
export function seedDemoOps(password) {
  for (const [cid, type] of [['co_cli1', 'client'], ['co_cli2', 'client'], ['co_car1', 'carrier']]) if (q.get('SELECT 1 FROM companies WHERE id = ?', cid)) ensureReasons(cid, type);
  if (q.get("SELECT 1 FROM users WHERE email = 'hr1@fuelapp.demo'")) return;
  const id = uid('usr_'); q.run('INSERT INTO users(id,name,email,phone,password_hash) VALUES (?,?,?,?,?)', id, 'ريم الحربي', 'hr1@fuelapp.demo', '0551000009', hashPassword(password));
  q.run("INSERT INTO memberships(id,user_id,company_id,role) VALUES (?,?, 'co_car1', 'hr_officer')", uid('mem_'), id);
  // مسؤول الإسناد ومدير المشروع: يعرضان ويوقفان ويرفعان طلبات التفعيل؛ الاعتماد لمدير الحساب (التشغيل) والموارد البشرية (عودة السائق)
  for (const email of ['dispatch1@fuelapp.demo', 'pm1@fuelapp.demo']) {
    const m = q.get('SELECT m.id, m.company_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = ? ORDER BY m.rowid LIMIT 1', email);
    if (m) q.run('INSERT OR IGNORE INTO ops_grants(membership_id,company_id,perms_json) VALUES (?,?,?)', m.id, m.company_id, JSON.stringify(['view', 'suspend', 'request']));
  }
}
