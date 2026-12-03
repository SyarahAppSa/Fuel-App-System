// موظفو الدعم وصلاحيات الوصول للعملاء + جلسات «الدخول إلى حساب العميل».
// كل إجراء داخل حساب العميل له مفتاح مستقل يُفحص على الخادم في كل طلب، ويُسجّل باسم موظف الدعم الفعلي
// مع القيمة قبل وبعد.
import crypto from 'node:crypto';
import { q, uid, now, audit, HttpError, L } from '../db.js';
import { hashPassword, createSession, endSession } from '../auth.js';
import { CATALOG, TEMPLATES, LABEL, clean } from './supportperms.js';

export const REASONS = ['مراجعة مشكلة أبلغ عنها العميل', 'متابعة طلب أو رحلة متعثرة', 'مراجعة المعدات والأرصدة', 'مراجعة التقارير والفواتير', 'تدريب ومساعدة العميل'];
const DURATIONS = [15, 30, 60, 120, 240];

/* ================================================================== */
/* موظفو الدعم ومنح الوصول                                              */
/* ================================================================== */
const names = (table, col, ids) => (ids.length ? q.all(`SELECT ${col} v FROM ${table} WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).map((x) => x.v) : []);
export function accessRow(a) {
  const t = now();
  const branches = JSON.parse(a.branch_ids_json || '[]'), projects = JSON.parse(a.project_ids_json || '[]');
  const company = a.company_id ? q.get('SELECT id, name_ar FROM companies WHERE id = ?', a.company_id) : null;
  const state = a.status !== 'active' ? a.status : a.expires_at && a.expires_at < t ? 'expired' : 'active';
  const bn = names('branches', 'name', branches), pc = names('projects', 'code', projects);
  return { ...a, perms: clean(JSON.parse(a.perms_json || '[]')), branch_ids: branches, project_ids: projects, company_name: company?.name_ar || null, branch_names: bn, project_codes: pc,
    state, state_ar: { active: 'سارية', suspended: 'موقوفة', revoked: 'مسحوبة', expired: 'منتهية' }[state],
    scope_ar: !a.company_id ? 'كل العملاء' : `${company?.name_ar || ''} — ${bn.length || pc.length ? [...bn, ...pc].join('، ') : 'كل الفروع'}`,
    template_ar: TEMPLATES[a.template]?.label || 'مخصص' };
}

export function staffList() {
  return q.all(`SELECT u.id, u.name, u.email, u.phone, m.id membership_id, m.active FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.role = 'platform_support' ORDER BY u.name`).map((u) => ({
    ...u, access: q.all("SELECT * FROM support_access WHERE user_id = ? AND status <> 'revoked' ORDER BY created_at DESC", u.id).map(accessRow),
    sessions: q.get('SELECT COUNT(*) n, MAX(started_at) last FROM support_sessions WHERE admin_user_id = ?', u.id),
    open_session: q.get('SELECT s.id, c.name_ar company_name, s.started_at FROM support_sessions s JOIN companies c ON c.id = s.company_id WHERE admin_user_id = ? AND ended_at IS NULL AND expires_at > ?', u.id, now()) || null,
  }));
}

export function createStaff(ctx, { name, email, phone }) {
  const e = String(email || '').toLowerCase().trim();
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new HttpError(400, 'الاسم والبريد مطلوبان');
  let u = q.get('SELECT * FROM users WHERE email = ?', e); let password = null;
  if (!u) { password = crypto.randomBytes(6).toString('base64url'); const id = uid('usr_'); q.run('INSERT INTO users(id,name,email,phone,password_hash) VALUES (?,?,?,?,?)', id, name, e, phone || null, hashPassword(password)); u = { id }; }
  const fa = q.get("SELECT id FROM companies WHERE type = 'platform' LIMIT 1").id;
  if (q.get("SELECT 1 FROM memberships WHERE user_id = ? AND company_id = ? AND role = 'platform_support'", u.id, fa)) throw new HttpError(409, 'المستخدم موظف دعم مسبقًا');
  q.run("INSERT INTO memberships(id,user_id,company_id,role) VALUES (?,?,?, 'platform_support')", uid('mem_'), u.id, fa);
  audit(ctx, 'support.staff.create', 'user', u.id, { name, email: e });
  return { id: u.id, temp_password: password };
}

function validateScope(b) {
  const company_id = b.scope === 'all' ? null : b.company_id;
  if (b.scope !== 'all' && !q.get("SELECT 1 FROM companies WHERE id = ? AND type = 'client'", company_id || '')) throw new HttpError(400, 'اختر الشركة العميلة');
  const branch_ids = company_id ? [...new Set(b.branch_ids || [])] : [];
  const project_ids = company_id ? [...new Set(b.project_ids || [])] : [];
  for (const x of branch_ids) if (!q.get('SELECT 1 FROM branches WHERE id = ? AND company_id = ?', x, company_id)) throw new HttpError(400, 'فرع غير تابع للشركة');
  for (const x of project_ids) if (!q.get('SELECT 1 FROM projects WHERE id = ? AND company_id = ?', x, company_id)) throw new HttpError(400, 'مشروع غير تابع للشركة');
  const kind = b.kind === 'temporary' ? 'temporary' : 'permanent';
  let expires_at = null;
  if (kind === 'temporary') {
    expires_at = b.expires_at ? new Date(String(b.expires_at).length === 10 ? b.expires_at + 'T23:59:59+03:00' : b.expires_at).toISOString() : b.days ? new Date(Date.now() + Number(b.days) * 864e5).toISOString() : null;
    if (!expires_at || expires_at <= now()) throw new HttpError(400, 'الصلاحية المؤقتة تحتاج تاريخ انتهاء لاحقًا');
  }
  const perms = clean(Array.isArray(b.perms) && b.perms.length ? b.perms : TEMPLATES[b.template]?.perms || TEMPLATES.view_only.perms);
  return { company_id, branch_ids, project_ids, kind, expires_at, perms, template: TEMPLATES[b.template] ? b.template : null };
}
const getAccess = (id) => q.get('SELECT * FROM support_access WHERE id = ?', id);

export function grant(ctx, userId, b) {
  if (!q.get("SELECT 1 FROM memberships WHERE user_id = ? AND role = 'platform_support' AND active = 1", userId)) throw new HttpError(404, 'موظف الدعم غير موجود');
  const v = validateScope(b); const id = uid('sax_'); const t = now();
  q.run('INSERT INTO support_access(id,user_id,company_id,branch_ids_json,project_ids_json,perms_json,template,kind,expires_at,note,created_by,created_at,updated_by,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id, userId, v.company_id, JSON.stringify(v.branch_ids), JSON.stringify(v.project_ids), JSON.stringify(v.perms), v.template, v.kind, v.expires_at, b.note || null, ctx.userId, t, ctx.userId, t);
  const a = accessRow(getAccess(id));
  audit(ctx, 'support.access.grant', 'support_access', id, { user_id: userId, after: { scope: a.scope_ar, perms: a.perms.map((k) => LABEL[k]), kind: a.kind, expires_at: a.expires_at } });
  return a;
}

/** تعديل المنحة: يُسجل قبل/بعد، وينعكس فورًا على أي جلسة مفتوحة تعتمد عليها */
export function updateAccess(ctx, id, b) {
  const a = getAccess(id); if (!a || a.status === 'revoked') throw new HttpError(404, 'الصلاحية غير موجودة');
  const before = accessRow(a);
  const v = validateScope({ scope: a.company_id ? 'company' : 'all', company_id: a.company_id, branch_ids: before.branch_ids, project_ids: before.project_ids, kind: a.kind, expires_at: a.expires_at, perms: before.perms, template: a.template, ...b });
  q.run('UPDATE support_access SET company_id = ?, branch_ids_json = ?, project_ids_json = ?, perms_json = ?, template = ?, kind = ?, expires_at = ?, note = COALESCE(?, note), updated_by = ?, updated_at = ? WHERE id = ?',
    v.company_id, JSON.stringify(v.branch_ids), JSON.stringify(v.project_ids), JSON.stringify(v.perms), v.template, v.kind, v.expires_at, b.note ?? null, ctx.userId, now(), id);
  const after = accessRow(getAccess(id));
  audit(ctx, 'support.access.update', 'support_access', id, { user_id: a.user_id,
    before: { scope: before.scope_ar, kind: before.kind, expires_at: before.expires_at }, after: { scope: after.scope_ar, kind: after.kind, expires_at: after.expires_at },
    added: after.perms.filter((k) => !before.perms.includes(k)).map((k) => LABEL[k]), removed: before.perms.filter((k) => !after.perms.includes(k)).map((k) => LABEL[k]) });
  return after;
}

export function setAccessStatus(ctx, id, action) {
  const a = getAccess(id); if (!a || a.status === 'revoked') throw new HttpError(404, 'الصلاحية غير موجودة');
  const status = { suspend: 'suspended', resume: 'active', revoke: 'revoked' }[action];
  q.run('UPDATE support_access SET status = ?, updated_by = ?, updated_at = ? WHERE id = ?', status, ctx.userId, now(), id);
  audit(ctx, 'support.access.' + action, 'support_access', id, { user_id: a.user_id, before: a.status, after: status });
  return accessRow(getAccess(id));
}

export const companyOrg = (id) => ({ branches: q.all('SELECT id, name FROM branches WHERE company_id = ? ORDER BY name', id), projects: q.all('SELECT id, code, name, branch_id FROM projects WHERE company_id = ? ORDER BY code', id) });

/** المنح السارية للمستخدم (والمنحة التي تغطي شركة محددة: الخاصة بالشركة أولًا) */
function activeAccess(userId, companyId) {
  const rows = q.all("SELECT * FROM support_access WHERE user_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > ?) ORDER BY CASE WHEN company_id IS NULL THEN 1 ELSE 0 END, created_at DESC", userId, now());
  return companyId ? rows.find((a) => !a.company_id || a.company_id === companyId) : rows;
}

/** الشركات التي يقدر الموظف (أو الأدمن) دخولها */
export function myCompanies(ctx) {
  const clients = q.all("SELECT id, name_ar, city, status FROM companies WHERE type = 'client' ORDER BY name_ar");
  if (ctx.can('platform.admin')) return clients.map((c) => ({ ...c, access: null, admin: true }));
  const acc = activeAccess(ctx.userId);
  return clients.map((c) => { const a = acc.find((x) => x.company_id === c.id) || acc.find((x) => !x.company_id); return a ? { ...c, access: accessRow(a) } : null; }).filter(Boolean);
}

/* ================================================================== */
/* الجلسات                                                             */
/* ================================================================== */
export function start(ctx, companyId, { reason, note, minutes = 30, perms, template }, ip) {
  if (!ctx.can('platform.support')) throw new HttpError(403, 'ليست لديك صلاحية الدخول إلى حسابات العملاء');
  const c = q.get('SELECT id, name_ar, type FROM companies WHERE id = ?', companyId);
  if (!c || c.type !== 'client') throw new HttpError(404, 'الشركة العميلة غير موجودة');
  if (!String(reason || '').trim()) throw new HttpError(400, 'حدد سبب الدخول');
  const mins = Number(minutes); if (!DURATIONS.includes(mins)) throw new HttpError(400, 'مدة الجلسة غير صحيحة');
  let access = null, sessionPerms = null;
  if (ctx.can('platform.admin')) sessionPerms = clean(Array.isArray(perms) && perms.length ? perms : TEMPLATES[template]?.perms || TEMPLATES.view_only.perms);
  else { access = activeAccess(ctx.userId, c.id); if (!access) throw new HttpError(403, 'لا تملك صلاحية دخول حساب هذه الشركة'); }
  const why = [String(reason).trim(), String(note || '').trim()].filter(Boolean).join(' — ');
  const id = uid('sup_'); const t = now();
  let exp = new Date(Date.now() + mins * 60e3).toISOString();
  if (access?.expires_at && access.expires_at < exp) exp = access.expires_at;
  q.run('INSERT INTO support_sessions(id,admin_user_id,admin_membership_id,company_id,reason,grants_json,can_export,started_at,expires_at,ip,access_id,perms_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    id, ctx.userId, ctx.membershipId, c.id, why, '[]', 0, t, exp, ip || null, access?.id || null, JSON.stringify(sessionPerms || clean(JSON.parse(access.perms_json || '[]'))));
  const token = createSession(ctx.userId, ctx.membershipId, { kind: 'support', supportId: id, companyId: c.id, expiresAt: exp });
  audit(ctx, 'support.start', 'company', c.id, { support_id: id, reason: why, minutes: mins, access_id: access?.id || null });
  return { token, support_id: id, company_name: c.name_ar, expires_at: exp };
}

export function end(ctx, reason = 'خروج موظف الدعم') {
  if (!ctx.supportId) throw new HttpError(400, 'لست داخل جلسة دعم');
  q.run('UPDATE support_sessions SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL', now(), reason, ctx.supportId);
  endSession(ctx.token, 'logout');
  q.run('DELETE FROM sessions WHERE support_id = ?', ctx.supportId);
  return { ok: true, company_id: ctx.companyId };
}

export function forceEnd(ctx, id) {
  const s = q.get('SELECT * FROM support_sessions WHERE id = ?', id);
  if (!s) throw new HttpError(404, 'الجلسة غير موجودة');
  if (!s.ended_at) q.run('UPDATE support_sessions SET ended_at = ?, end_reason = ? WHERE id = ?', now(), `أنهاها ${ctx.userName}`, id);
  q.run("UPDATE login_sessions SET ended_at = ?, end_reason = 'ended_by_admin' WHERE support_id = ? AND ended_at IS NULL", now(), id);
  q.run('DELETE FROM sessions WHERE support_id = ?', id);
  audit(ctx, 'support.force_end', 'support_session', id, {});
  return { ok: true };
}

export function event(supportId, req, result, label, detail) {
  q.run('INSERT INTO support_events(support_id,method,path,result,label,detail) VALUES (?,?,?,?,?,?)', supportId, req.method, req.originalUrl.replace(/([?&])token=[^&]*/, '$1token=…').slice(0, 300), result, label || null, detail || null);
}

/* ================================================================== */
/* الحارس على الخادم                                                    */
/* ================================================================== */
const asset = (id) => q.get('SELECT * FROM assets WHERE id = ?', id);
// طلبات التعديل: [الطريقة، المسار، المفاتيح (أيٌّ منها، أو {all}) أو دالة، الوصف]
const WRITES = [
  ['PUT', /^\/assets\/([^/]+)\/balance$/, (req, m) => { const a = asset(m[1]); const after = Number(req.body?.liters) * 1000; return a?.balance_ml == null || after > a.balance_ml ? ['balances.add'] : ['balances.edit']; }, 'تعديل رصيد معدة'],
  ['PUT', /^\/balances\/pool$/, ['balances.transfer'], 'رصيد الفرع العام'],
  ['POST', /^\/balances\/import\/(check|errors\.xlsx)$/, ['balances.import'], 'رفع تعديلات الأرصدة'],
  ['POST', /^\/balances\/import\/commit$/, { all: ['balances.import', 'balances.approve'] }, 'اعتماد حركة أرصدة'],
  ['POST', /^\/wallet\/topups$/, ['balances.add'], 'شحن المحفظة'], ['POST', /^\/wallet\/withdraw$/, ['balances.edit'], 'سحب من المحفظة'], ['POST', /^\/wallet\/allocate$/, ['balances.transfer'], 'تحويل بين الفروع'],
  ['POST', /^\/credit\/caps$/, ['finance.settle'], 'سقوف الآجل'],
  ['POST', /^\/assets$/, ['assets.create'], 'إضافة معدة'],
  ['PUT', /^\/assets\/([^/]+)$/, (req, m) => { const a = asset(m[1]); return req.body?.status && req.body.status !== 'active' && a?.status === 'active' ? { all: ['assets.edit', 'assets.deactivate'] } : ['assets.edit']; }, 'تعديل معدة'],
  ['PUT', /^\/assets\/[^/]+\/(limits|ref-rate)$/, ['assets.edit'], 'تعديل حدود المعدة'], ['POST', /^\/assets\/[^/]+\/(move|maintenance)$/, ['assets.edit'], 'تعديل معدة'], ['POST', /^\/maintenance\/[^/]+\/done$/, ['assets.edit'], 'صيانة معدة'],
  ['POST', /^\/assets\/import(\/.*)?$/, ['assets.import'], 'استيراد معدات Excel'],
  ['POST', /^\/tanks$/, ['tanks.create'], 'إضافة خزان'], ['POST', /^\/tanks\/(transfer|[^/]+\/(opening|count))$/, ['tanks.move'], 'تسجيل حركة مخزون'],
  ['POST', /^\/(fuelings|fuelings\/authorize|fuelings\/[^/]+\/correct)$/, ['tanks.move'], 'تسجيل صرف وقود'], ['POST', /^\/distribution(\/.*)?$/, ['tanks.move'], 'رحلة توزيع'],
  ['POST', /^\/exceptions\/[^/]+\/decide$/, ['tanks.approve_adjust'], 'اعتماد تسوية/استثناء'],
  ['POST', /^\/cx\/(assets|moves|items|files|import|work-orders)/, ['assets.edit'], 'العُهد والمستودعات'], ['PUT', /^\/cx\/(assets|items)/, ['assets.edit'], 'العُهد والمستودعات'], ['POST', /^\/cx\/(warehouses|flows|delegations)/, ['users.edit_perms'], 'إعدادات العُهد'], ['PUT', /^\/cx\/(warehouses|flows|grants|settings)/, ['users.edit_perms'], 'إعدادات العُهد'],
  ['POST', /^\/ops\/(holds|requests|handovers|files)/, ['assets.edit'], 'العمليات التشغيلية'], ['PUT', /^\/ops\/holds/, ['assets.edit'], 'العمليات التشغيلية'], ['POST', /^\/ops\/(reasons|consents)/, ['users.edit_perms'], 'إعدادات العمليات التشغيلية'], ['PUT', /^\/ops\/(reasons|grants|settings)/, ['users.edit_perms'], 'إعدادات العمليات التشغيلية'],
  ['POST', /^\/tracking\/(requests|geofences|rules)/, ['assets.edit'], 'إعدادات التتبع'], ['PUT', /^\/tracking\/(geofences|rules)/, ['assets.edit'], 'إعدادات التتبع'], ['POST', /^\/tracking\/alerts\/[^/]+\/ack$/, ['assets.view'], 'اطلاع على تنبيه'],
  ['POST', /^\/orders$/, ['orders.create'], 'إنشاء طلب'], ['POST', /^\/(documents|aramco\/authorizations)$/, ['orders.create'], 'مستند أرامكو'],
  ['POST', /^\/(orders\/[^/]+\/aramco-booking|recurring(\/.*)?|purchase-orders(\/.*)?|trips\/[^/]+\/stops\/[^/]+\/slot)$/, ['orders.edit'], 'تعديل طلب'],
  ['PUT', /^\/(recurring\/[^/]+|projects\/[^/]+\/preferred-carriers)$/, ['orders.edit'], 'تعديل طلب'],
  ['POST', /^\/(orders\/[^/]+\/reoffer|counters\/.*|quote-requests|favorites\/.*)$/, ['orders.change_carrier'], 'تغيير الناقل'], ['DELETE', /^\/favorites\/.*$/, ['orders.change_carrier'], 'تغيير الناقل'],
  ['POST', /^\/trips\/[^/]+\/cancel$/, ['orders.cancel'], 'إلغاء رحلة'],
  ['POST', /^\/(trips\/[^/]+\/stops\/[^/]+\/confirm|trips\/[^/]+\/rating|documents\/[^/]+\/approve)$/, ['orders.review_pod'], 'مراجعة إثبات التسليم'],
  ['POST', /^\/qr\/issue$/, ['qrnfc.issue'], 'إصدار QR'], ['POST', /^\/qr\/[^/]+\/[^/]+\/disable$/, (req) => (req.body?.reissue === false ? ['qrnfc.suspend'] : ['qrnfc.replace']), 'إيقاف/استبدال QR'],
  ['POST', /^\/nfc-tags\/batch$/, ['qrnfc.issue'], 'إصدار شرائح NFC'], ['POST', /^\/nfc-tags\/bind$/, ['qrnfc.bind'], 'ربط شريحة بمعدة'],
  ['POST', /^\/nfc-tags\/[^/]+\/([^/]+)$/, (req, m) => (m[1] === 'replace' ? ['qrnfc.replace'] : m[1] === 'activate' ? ['qrnfc.bind'] : ['qrnfc.suspend']), 'إيقاف/استبدال شريحة'],
  ['POST', /^\/(contracts|packages|capacity)$/, ['finance.contract_edit'], 'عقد أو باقة'],
  ['POST', /^\/team\/invite$/, ['users.add'], 'إضافة مستخدم'], ['POST', /^\/team\/invites\/[^/]+\/revoke$/, ['users.add'], 'إلغاء دعوة'],
  ['PUT', /^\/team\/[^/]+$/, ['users.edit_perms'], 'تعديل صلاحيات مستخدم'], ['POST', /^\/team\/[^/]+\/(suspend|reactivate)$/, ['users.suspend'], 'إيقاف/تفعيل مستخدم'],
];
// طلبات GET لها أثر (تُصدر رموزًا وتعدّل عدادات الطباعة)
const GET_ACTIONS = [[/^\/qr\/labels/, ['qrnfc.issue'], 'طباعة ملصقات QR']];
const isExport = (req) => /\.(xlsx|csv|pdf)$/i.test(req.path) || ['xlsx', 'csv', 'pdf'].includes(String(req.query.format || '')) || /^\/export\//.test(req.path) || /template/.test(req.path) || /\/print$/.test(req.path);
const exportKeys = (req) => {
  if (/^\/assets\/import\/template/.test(req.path)) return ['assets.import'];
  if (/^\/export\/assets\.xlsx$/.test(req.path)) return ['assets.export', 'reports.excel'];
  if (/^\/balances\/export\.xlsx$/.test(req.path)) return ['balances.import', 'reports.excel'];
  if (/\.pdf$|\/print$/.test(req.path) || req.query.format === 'pdf') return ['reports.pdf'];
  return ['reports.excel'];
};
// عرض الأقسام
const VIEWS = [
  [/^\/reports\/asset\//, ['assets.view']], [/^\/(assets|equipment|maintenance)/, ['assets.view']], [/^\/(fuelings|fuel-sources)/, ['assets.view', 'tanks.view']],
  [/^\/(tanks|forecast|distribution)/, ['tanks.view']], [/^\/(balances|wallet|credit)/, ['balances.view']],
  [/^\/(orders|trips|purchase-orders|recurring|carriers|ratings|quote-requests|documents|counters|market)/, ['orders.view']],
  [/^\/qr\/resolve/, ['assets.view', 'tanks.view', 'qrnfc.view']], [/^\/(qr|nfc-tags)/, ['qrnfc.view']], [/^\/(reports|export)/, ['reports.view']],
  [/^\/tracking/, ['assets.view', 'tanks.view', 'orders.view']], [/^\/ops/, ['assets.view']], [/^\/cx/, ['assets.view']], [/^\/(finance|invoices|contracts|packages)/, ['finance.view']], [/^\/team/, ['users.view']], [/^\/exceptions/, ['tanks.view', 'assets.view']],
];
// لقطات قبل/بعد للتعديلات المهمة (خصوصًا الأرصدة والصلاحيات)
const lit = (v) => (v == null ? null : L(v));
const SNAPS = [
  [/^\/assets\/([^/]+)\/balance$/, (m) => { const a = asset(m[1]); return a && { 'رقم المعدة': a.code, 'الرصيد (لتر)': lit(a.balance_ml) }; }],
  [/^\/assets\/([^/]+)(\/limits)?$/, (m) => { const a = asset(m[1]); return a && { 'رقم المعدة': a.code, 'الاسم': a.name, 'النوع': a.category, 'اللوحة/التسلسلي': a.plate_or_serial, 'الوقود': a.fuel_type, 'الحالة': a.status, 'العداد': a.meter_type,
    'سعة الخزان (لتر)': lit(a.tank_capacity_ml), 'سقف العملية': lit(a.per_tx_limit_ml), 'السقف اليومي': lit(a.daily_limit_ml), 'السقف الشهري': lit(a.monthly_limit_ml) }; }],
  [/^\/team\/([^/]+)(\/(suspend|reactivate))?$/, (m) => { const x = q.get('SELECT m.role, m.scope_branch_id, m.scope_project_id, m.suspended_at, u.name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.id = ?', m[1]); return x && { 'المستخدم': x.name, 'الدور': x.role, 'نطاق الفرع': x.scope_branch_id, 'نطاق المشروع': x.scope_project_id, 'موقوف': x.suspended_at ? 'نعم' : 'لا' }; }],
  [/^\/qr\/(asset|tank)\/([^/]+)\/disable$/, (m) => { const c = q.get("SELECT token FROM qr_codes WHERE kind = ? AND ref_id = ? AND status = 'active'", m[1], m[2]); return { 'الرمز النشط': c?.token || null }; }],
];
const has = (ctx, keys) => (keys.all ? keys.all.every((k) => ctx.perms.has(k)) : keys.some((k) => ctx.perms.has(k)));
const need = (keys) => (keys.all || keys).map((k) => `«${LABEL[k]}»`).join(keys.all ? ' و' : ' أو ');

export function guard(req, res, next) {
  const ctx = req.ctx; if (!ctx?.support) return next();
  const path = req.path; const m = req.method;
  const deny = (label, keys) => { event(ctx.supportId, req, 'denied', label, keys ? 'يحتاج ' + need(keys) : null); next(new HttpError(403, `صلاحية الدعم لا تسمح بهذا الإجراء${keys ? ' — يحتاج ' + need(keys) : ''}`)); };
  if ((m === 'POST' && path === '/support/end') || (m === 'GET' && path === '/me')) return next();
  if (m === 'GET' || m === 'HEAD') {
    const act = GET_ACTIONS.find(([re]) => re.test(path));
    if (act) { if (!has(ctx, act[1])) return deny(act[2], act[1]); event(ctx.supportId, req, 'allowed', act[2]); return next(); }
    if (isExport(req)) { const keys = exportKeys(req); if (!has(ctx, keys)) return deny('تصدير', keys); event(ctx.supportId, req, 'export', 'تصدير'); return next(); }
    const v = VIEWS.find(([re]) => re.test(path));
    if (v && !has(ctx, v[1])) return next(new HttpError(403, `لا تملك صلاحية عرض هذا القسم — يحتاج ${need(v[1])}`));
    return next();
  }
  for (const [mm, re, keys, label] of WRITES) {
    const mt = mm === m && path.match(re); if (!mt) continue;
    const k = typeof keys === 'function' ? keys(req, mt) : keys;
    if (!has(ctx, k)) return deny(label, k);
    const snap = SNAPS.find(([sre]) => sre.test(path)); const smt = snap && path.match(snap[0]);
    const before = snap ? snap[1](smt) : null;
    res.on('finish', () => {
      if (res.statusCode >= 300) { event(ctx.supportId, req, 'denied', label, `رفضه النظام (${res.statusCode})`); return; }
      const after = snap ? snap[1](smt) : null;
      const changes = before && after ? Object.keys({ ...before, ...after }).filter((f) => String(before[f] ?? '') !== String(after[f] ?? '')).map((f) => ({ field: f, from: before[f] ?? null, to: after[f] ?? null })) : null;
      event(ctx.supportId, req, 'allowed', label, JSON.stringify(changes ? { changes } : { body: req.body || {} }).slice(0, 2000));
    });
    return next();
  }
  return deny('إجراء غير مدرج في صلاحيات الدعم');
}

/* ================================================================== */
/* تقرير سجل الدخول                                                    */
/* ================================================================== */
export function log(ctx, f = {}) {
  const where = ['1=1']; const p = [];
  if (f.company_id) { where.push('s.company_id = ?'); p.push(f.company_id); }
  if (f.admin_user_id) { where.push('s.admin_user_id = ?'); p.push(f.admin_user_id); }
  if (f.from) { where.push('s.started_at >= ?'); p.push(new Date(f.from + 'T00:00:00+03:00').toISOString()); }
  if (f.to) { where.push('s.started_at <= ?'); p.push(new Date(f.to + 'T23:59:59.999+03:00').toISOString()); }
  const t = now();
  return q.all(`SELECT s.*, u.name admin_name, u.email admin_email, c.name_ar company_name, (SELECT role FROM memberships WHERE id = s.admin_membership_id) admin_role FROM support_sessions s JOIN users u ON u.id = s.admin_user_id JOIN companies c ON c.id = s.company_id
      WHERE ${where.join(' AND ')} ORDER BY s.started_at DESC LIMIT 1000`, ...p).map((s) => {
    const events = q.all('SELECT at, method, path, result, label, detail FROM support_events WHERE support_id = ? ORDER BY at, id', s.id);
    const status = s.ended_at ? 'ended' : s.expires_at < t ? 'expired' : 'active';
    const acc = s.access_id ? getAccess(s.access_id) : null;
    const perms = clean(JSON.parse(s.perms_json || (acc ? acc.perms_json : '[]'))); // الصلاحيات وقت الدخول
    const actions = events.map((e) => { let d = null; try { d = JSON.parse(e.detail); } catch {} return { at: e.at, kind: e.result, label: e.label, path: e.path, changes: d?.changes || null, note: d ? null : e.detail }; });
    return { ...s, status, status_ar: { ended: 'منتهية', expired: 'انتهت المدة', active: 'نشطة' }[status], ended_at: s.ended_at || (status === 'expired' ? s.expires_at : null), end_reason: s.end_reason || (status === 'expired' ? 'انتهت المدة' : null),
      role_ar: s.admin_role === 'platform_support' ? 'موظف دعم' : 'إدارة المنصة', scope_ar: acc ? accessRow(acc).scope_ar : 'الشركة كاملة',
      mode_ar: perms.every((k) => k.endsWith('.view')) ? 'مشاهدة فقط' : `مشاهدة + ${perms.filter((k) => !k.endsWith('.view')).length} إجراء`,
      actions, allowed: actions.filter((a) => a.kind === 'allowed').length, denied: actions.filter((a) => a.kind === 'denied').length, exports: actions.filter((a) => a.kind === 'export').length,
      actions_text: actions.map((a) => `${a.kind === 'denied' ? '✖ مرفوض' : a.kind === 'export' ? '⇩ تصدير' : '✔'} ${a.label}${a.changes?.length ? ': ' + a.changes.map((c) => `${c.field} ${c.from ?? '—'} ← ${c.to ?? '—'}`).join('، ') : ''}${a.note ? ` (${a.note})` : ''}`).join(' | ') };
  });
}

export const catalog = () => ({ sections: CATALOG, templates: Object.entries(TEMPLATES).map(([key, t]) => ({ key, label: t.label, perms: t.perms })), reasons: REASONS, durations: DURATIONS });
