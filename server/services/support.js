// «الدخول إلى حساب العميل»: جلسة دعم مؤقتة باسم الأدمن نفسه، مقيدة بشركة عميلة واحدة،
// للمشاهدة فقط افتراضيًا، وكل ما يحدث فيها يُسجّل باسم الأدمن.
import crypto from 'node:crypto';
import { q, uid, now, audit, HttpError } from '../db.js';
import { SUPPORT_GRANTS } from '../auth.js';

export const REASONS = ['مراجعة مشكلة أبلغ عنها العميل', 'متابعة طلب أو رحلة متعثرة', 'مراجعة المعدات والأرصدة', 'مراجعة التقارير والفواتير', 'تدريب ومساعدة العميل'];
const DURATIONS = [15, 30, 60, 120];

export function start(ctx, companyId, { reason, note, minutes = 30, grants = [], can_export = false }, ip) {
  if (!ctx.can('platform.support')) throw new HttpError(403, 'ليست لديك صلاحية الدخول إلى حسابات العملاء');
  const c = q.get('SELECT id, name_ar, type FROM companies WHERE id = ?', companyId);
  if (!c || c.type !== 'client') throw new HttpError(404, 'الشركة العميلة غير موجودة');
  const why = [String(reason || '').trim(), String(note || '').trim()].filter(Boolean).join(' — ');
  if (!String(reason || '').trim()) throw new HttpError(400, 'حدد سبب الدخول');
  const mins = Number(minutes); if (!DURATIONS.includes(mins)) throw new HttpError(400, 'مدة الجلسة غير صحيحة');
  const g = [...new Set(grants || [])];
  for (const x of g) if (!SUPPORT_GRANTS[x]) throw new HttpError(400, `إجراء غير معروف: ${x}`);
  if (g.length && !ctx.can('platform.support.act')) throw new HttpError(403, 'منح إجراءات داخل حساب العميل يحتاج صلاحية مستقلة');
  if (can_export && !ctx.can('platform.support.export')) throw new HttpError(403, 'التصدير من حساب العميل يحتاج صلاحية مستقلة');
  const id = uid('sup_'); const t = now(); const exp = new Date(Date.now() + mins * 60e3).toISOString();
  q.run('INSERT INTO support_sessions(id,admin_user_id,admin_membership_id,company_id,reason,grants_json,can_export,started_at,expires_at,ip) VALUES (?,?,?,?,?,?,?,?,?,?)',
    id, ctx.userId, ctx.membershipId, c.id, why, JSON.stringify(g), can_export ? 1 : 0, t, exp, ip || null);
  const token = crypto.randomBytes(32).toString('hex');
  q.run('INSERT INTO sessions(token,user_id,membership_id,expires_at,support_id) VALUES (?,?,?,?,?)', token, ctx.userId, ctx.membershipId, exp, id);
  audit(ctx, 'support.start', 'company', c.id, { support_id: id, reason: why, minutes: mins, grants: g, can_export: !!can_export });
  return { token, support_id: id, company_name: c.name_ar, expires_at: exp };
}

export function end(ctx, reason = 'خروج الأدمن') {
  if (!ctx.supportId) throw new HttpError(400, 'لست داخل جلسة دعم');
  q.run('UPDATE support_sessions SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL', now(), reason, ctx.supportId);
  q.run('DELETE FROM sessions WHERE support_id = ?', ctx.supportId);
  return { ok: true, company_id: ctx.companyId };
}

/** إنهاء جلسة دعم من الأدمن الرئيسي (مثلًا جلسة نُسي إغلاقها) */
export function forceEnd(ctx, id) {
  const s = q.get('SELECT * FROM support_sessions WHERE id = ?', id);
  if (!s) throw new HttpError(404, 'الجلسة غير موجودة');
  if (!s.ended_at) q.run('UPDATE support_sessions SET ended_at = ?, end_reason = ? WHERE id = ?', now(), `أنهاها ${ctx.userName}`, id);
  q.run('DELETE FROM sessions WHERE support_id = ?', id);
  audit(ctx, 'support.force_end', 'support_session', id, {});
  return { ok: true };
}

export function event(supportId, req, result, label, detail) {
  q.run('INSERT INTO support_events(support_id,method,path,result,label,detail) VALUES (?,?,?,?,?,?)', supportId, req.method, req.originalUrl.replace(/([?&])token=[^&]*/, '$1token=…').slice(0, 300), result, label || null, detail || null);
}

/* ---------------- الحارس على الخادم ---------------- */
// إجراءات لا تُنفّذ أبدًا من جلسة الدعم: تمر عبر إجراءات الاعتماد المخصصة لها
const NEVER = [
  [/^\/(assets\/[^/]+\/balance|balances|tanks\/[^/]+\/(opening|count)|tanks\/transfer)/, 'تعديل الأرصدة'],
  [/^\/(wallet|payments|credit|topups|invoices\/[^/]+\/pay|settlements)/, 'التحويلات والعمليات المالية'],
  [/^\/(team|invitations|memberships|users)/, 'تغيير صلاحيات مستخدمي العميل'],
];
// الإجراءات المسموحة لكل صلاحية ممنوحة
const GRANT_ROUTES = { asset_data: [['PUT', /^\/assets\/[^/]+$/, 'تصحيح بيانات معدة']] };
const ALWAYS = [['POST', /^\/support\/end$/], ['GET', /^\/me$/]];
// طلبات GET لها أثر (تُصدر رموزًا أو تعدّل عدادات) فتُعامل كإجراء
const GET_ACTIONS = [[/^\/qr\/labels/, 'طباعة ملصقات QR']];
const isExport = (req) => /\.(xlsx|csv|pdf)$/i.test(req.path) || ['xlsx', 'csv', 'pdf'].includes(String(req.query.format || '')) || /^\/export\//.test(req.path) || /template/.test(req.path) || /\/print$/.test(req.path);

export function guard(req, _res, next) {
  const ctx = req.ctx; if (!ctx?.support) return next();
  const path = req.path; const m = req.method;
  if (ALWAYS.some(([mm, re]) => mm === m && re.test(path))) return next();
  if (m === 'GET' || m === 'HEAD') {
    const act = GET_ACTIONS.find(([re]) => re.test(path));
    if (act) { event(ctx.supportId, req, 'denied', act[1], 'وضع المشاهدة'); return next(new HttpError(403, `جلسة الدعم للمشاهدة فقط — «${act[1]}» غير مسموح`)); }
    if (isExport(req)) {
      if (!ctx.support.can_export) { event(ctx.supportId, req, 'denied', 'تصدير', 'بدون صلاحية التصدير'); return next(new HttpError(403, 'التصدير من حساب العميل يحتاج صلاحية تصدير منفصلة لجلسة الدعم')); }
      event(ctx.supportId, req, 'export', 'تصدير');
    }
    return next();
  }
  // طلبات التعديل: الصلاحيات = المشاهدة + الإجراءات الممنوحة فقط
  ctx.caps = ctx.writeCaps; ctx.can = (c) => ctx.writeCaps.has(c);
  const never = NEVER.find(([re]) => re.test(path));
  if (never) { event(ctx.supportId, req, 'denied', never[1], 'يمر عبر إجراءات الاعتماد'); return next(new HttpError(403, `${never[1]} لا يتم من جلسة الدعم — يمر عبر إجراءات الاعتماد المخصصة له`)); }
  for (const g of ctx.support.grants) for (const [mm, re, label] of GRANT_ROUTES[g] || []) {
    if (mm === m && re.test(path)) { event(ctx.supportId, req, 'allowed', label, JSON.stringify(req.body || {}).slice(0, 500)); return next(); }
  }
  event(ctx.supportId, req, 'denied', 'إجراء', 'وضع المشاهدة');
  next(new HttpError(403, 'جلسة الدعم للمشاهدة فقط — لا يمكن تنفيذ هذا الإجراء داخل حساب العميل'));
}

/* ---------------- تقرير سجل الدخول ---------------- */
export function log(ctx, f = {}) {
  const where = ['1=1']; const p = [];
  if (f.company_id) { where.push('s.company_id = ?'); p.push(f.company_id); }
  if (f.admin_user_id) { where.push('s.admin_user_id = ?'); p.push(f.admin_user_id); }
  if (f.from) { where.push('s.started_at >= ?'); p.push(new Date(f.from + 'T00:00:00+03:00').toISOString()); }
  if (f.to) { where.push('s.started_at <= ?'); p.push(new Date(f.to + 'T23:59:59.999+03:00').toISOString()); }
  const t = now();
  return q.all(`SELECT s.*, u.name admin_name, u.email admin_email, c.name_ar company_name FROM support_sessions s JOIN users u ON u.id = s.admin_user_id JOIN companies c ON c.id = s.company_id
      WHERE ${where.join(' AND ')} ORDER BY s.started_at DESC LIMIT 1000`, ...p).map((s) => {
    const events = q.all('SELECT at, method, path, result, label, detail FROM support_events WHERE support_id = ? ORDER BY at', s.id);
    const audits = q.all("SELECT at, action, entity, entity_id, data_json FROM audit_log WHERE support_id = ? ORDER BY id", s.id);
    const status = s.ended_at ? 'ended' : s.expires_at < t ? 'expired' : 'active';
    const grants = JSON.parse(s.grants_json || '[]');
    const actions = [
      ...events.map((e) => ({ at: e.at, kind: e.result, label: e.label, path: e.path, detail: e.detail })),
      ...audits.map((a) => ({ at: a.at, kind: 'audit', label: a.action, path: `${a.entity || ''} ${a.entity_id || ''}`.trim(), detail: a.data_json })),
    ].sort((a, b) => a.at.localeCompare(b.at));
    return { ...s, status, status_ar: { ended: 'منتهية', expired: 'انتهت المدة', active: 'نشطة' }[status], ended_at: s.ended_at || (status === 'expired' ? s.expires_at : null), end_reason: s.end_reason || (status === 'expired' ? 'انتهت المدة' : null),
      mode_ar: grants.length ? `مشاهدة + ${grants.map((g) => SUPPORT_GRANTS[g]?.label || g).join('، ')}` : 'مشاهدة فقط', export_ar: s.can_export ? 'مسموح' : 'غير مسموح',
      actions, allowed: actions.filter((a) => a.kind === 'allowed' || a.kind === 'audit').length, denied: actions.filter((a) => a.kind === 'denied').length, exports: actions.filter((a) => a.kind === 'export').length,
      actions_text: actions.map((a) => `${a.kind === 'denied' ? '✖ مرفوض' : a.kind === 'export' ? '⇩ تصدير' : '✔'} ${a.label}${a.path ? ` (${a.path})` : ''}`).join(' | ') };
  });
}
