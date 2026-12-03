// المستخدمون والصلاحيات: دعوة موظف بنطاق (شركة/فرع/مشروع)، تعديل الدور والنطاق، الإيقاف والاستئناف
import crypto from 'node:crypto';
import { q, tx, uid, now, audit, notify, HttpError } from '../db.js';
import { ROLE_LABELS, ROLE_CAPS, hashPassword, verifyPassword, createSession, assertNotLocked, loginAttempt, BLOCKED_COMPANY, COMPANY_BLOCKED_MSG } from '../auth.js';
import * as Sec from './security.js';

export const TEAM_ROLES = {
  client: ['client_admin', 'procurement', 'project_manager', 'fuel_supervisor', 'finance', 'site_receiver', 'hr_officer', 'employee', 'storekeeper', 'line_manager'],
  carrier: ['carrier_admin', 'dispatcher', 'hr_officer', 'employee', 'storekeeper', 'line_manager'],
};
const ADMIN_ROLE = { client: 'client_admin', carrier: 'carrier_admin' };
const INVITE_DAYS = 7;

function scopeOf(ctx, b) {
  const branch = b.scope_branch_id ? q.get('SELECT * FROM branches WHERE id = ? AND company_id = ?', b.scope_branch_id, ctx.companyId) : null;
  if (b.scope_branch_id && !branch) throw new HttpError(400, 'الفرع غير موجود');
  const project = b.scope_project_id ? q.get('SELECT * FROM projects WHERE id = ? AND company_id = ?', b.scope_project_id, ctx.companyId) : null;
  if (b.scope_project_id && !project) throw new HttpError(400, 'المشروع غير موجود');
  if (branch && project && project.branch_id !== branch.id) throw new HttpError(400, 'المشروع ليس ضمن الفرع المختار');
  // مدير الحساب نطاقه الشركة كلها دائمًا
  if (b.role === ADMIN_ROLE[ctx.companyType] && (branch || project)) throw new HttpError(400, 'مدير الحساب نطاقه الشركة كلها');
  // من نطاقه فرع لا يدعو أحدًا خارج فرعه
  if (ctx.scopeBranchId && (!branch || branch.id !== ctx.scopeBranchId) && (!project || project.branch_id !== ctx.scopeBranchId)) throw new HttpError(403, 'لا يمكنك منح نطاق خارج فرعك');
  return { branch_id: project ? null : branch?.id || null, project_id: project?.id || null };
}

function checkRole(ctx, role) {
  if (!(TEAM_ROLES[ctx.companyType] || []).includes(role)) throw new HttpError(400, 'الدور غير متاح لهذا النوع من الشركات');
}

const scopeLabel = (r) => (r.scope_project_id ? `مشروع ${r.project_code || ''}` : r.scope_branch_id ? `فرع ${r.branch_name || ''}` : 'كل الشركة');

export function listTeam(ctx) {
  const members = q.all(`SELECT m.id, m.role, m.active, m.scope_branch_id, m.scope_project_id, m.scope_site_id, m.suspended_at, m.suspend_reason, m.created_at,
      u.id user_id, u.name, u.email, u.phone, b.name branch_name, p.code project_code, ib.name invited_by_name
    FROM memberships m JOIN users u ON u.id = m.user_id LEFT JOIN branches b ON b.id = m.scope_branch_id LEFT JOIN projects p ON p.id = m.scope_project_id LEFT JOIN users ib ON ib.id = m.invited_by
    WHERE m.company_id = ? AND m.role <> 'driver' ORDER BY m.active DESC, u.name`, ctx.companyId)
    .map((r) => ({ ...r, role_ar: ROLE_LABELS[r.role], scope_ar: scopeLabel(r), status: r.active ? 'active' : 'suspended', is_me: r.user_id === ctx.userId }));
  q.run("UPDATE invitations SET status = 'expired' WHERE company_id = ? AND status = 'pending' AND expires_at < ?", ctx.companyId, now());
  const invites = q.all(`SELECT i.*, b.name branch_name, p.code project_code, u.name invited_by_name FROM invitations i LEFT JOIN branches b ON b.id = i.scope_branch_id LEFT JOIN projects p ON p.id = i.scope_project_id LEFT JOIN users u ON u.id = i.invited_by
    WHERE i.company_id = ? AND i.status = 'pending' ORDER BY i.created_at DESC`, ctx.companyId)
    .map((i) => ({ id: i.id, email: i.email, name: i.name, role: i.role, role_ar: ROLE_LABELS[i.role], scope_ar: scopeLabel(i), created_at: i.created_at, expires_at: i.expires_at, invited_by_name: i.invited_by_name, link: '/invite/' + i.token }));
  const roles = (TEAM_ROLES[ctx.companyType] || []).map((r) => ({ key: r, label: ROLE_LABELS[r], caps: ROLE_CAPS[r] }));
  return { members, invites, roles };
}

export function invite(ctx, b) {
  const email = String(b.email || '').toLowerCase().trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'بريد غير صالح');
  checkRole(ctx, b.role);
  const sc = scopeOf(ctx, b);
  const user = q.get('SELECT id FROM users WHERE email = ?', email);
  if (user && q.get('SELECT 1 FROM memberships WHERE user_id = ? AND company_id = ? AND role = ?', user.id, ctx.companyId, b.role)) throw new HttpError(409, 'هذا الموظف لديه هذا الدور مسبقًا');
  if (q.get("SELECT 1 FROM invitations WHERE company_id = ? AND email = ? AND role = ? AND status = 'pending' AND expires_at > ?", ctx.companyId, email, b.role, now())) throw new HttpError(409, 'توجد دعوة سارية لنفس البريد والدور');
  const id = uid('inv_'), token = crypto.randomBytes(24).toString('hex');
  const expires = new Date(Date.now() + INVITE_DAYS * 864e5).toISOString();
  q.run('INSERT INTO invitations(id,company_id,email,name,phone,role,scope_branch_id,scope_project_id,token,invited_by,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    id, ctx.companyId, email, b.name || null, b.phone || null, b.role, sc.branch_id, sc.project_id, token, ctx.userId, expires);
  audit(ctx, 'team.invite', 'invitation', id, { email, role: b.role, ...sc });
  return { id, link: '/invite/' + token, expires_at: expires, existing_user: !!user };
}

export function revokeInvite(ctx, id) {
  const i = q.get("SELECT * FROM invitations WHERE id = ? AND company_id = ? AND status = 'pending'", id, ctx.companyId);
  if (!i) throw new HttpError(404, 'الدعوة غير موجودة');
  q.run("UPDATE invitations SET status = 'revoked' WHERE id = ?", id);
  audit(ctx, 'team.invite.revoke', 'invitation', id, { email: i.email });
  return { ok: true };
}

function liveInvite(token) {
  const i = q.get(`SELECT i.*, c.name_ar company_name, c.type company_type, c.status company_status, b.name branch_name, p.code project_code FROM invitations i JOIN companies c ON c.id = i.company_id
    LEFT JOIN branches b ON b.id = i.scope_branch_id LEFT JOIN projects p ON p.id = i.scope_project_id WHERE i.token = ?`, String(token || ''));
  if (!i) throw new HttpError(404, 'رابط الدعوة غير صالح');
  if (i.status !== 'pending') throw new HttpError(410, i.status === 'accepted' ? 'استُخدمت هذه الدعوة مسبقًا' : 'أُلغيت هذه الدعوة');
  if (i.expires_at < now()) throw new HttpError(410, 'انتهت صلاحية الدعوة — اطلب دعوة جديدة');
  if (BLOCKED_COMPANY.includes(i.company_status)) throw new HttpError(403, COMPANY_BLOCKED_MSG);
  return i;
}

export function inviteInfo(token) {
  const i = liveInvite(token);
  return { company_name: i.company_name, email: i.email, name: i.name, role_ar: ROLE_LABELS[i.role], scope_ar: scopeLabel(i), expires_at: i.expires_at, existing_user: !!q.get('SELECT 1 FROM users WHERE email = ?', i.email) };
}

export function acceptInvite(token, b) {
  const existing = q.get('SELECT * FROM users WHERE email = ?', liveInvite(token).email);
  if (existing) {
    // كلمة مرور الحساب القائم: نفس حماية التخمين في شاشة الدخول (خارج المعاملة حتى تُحفظ المحاولة الفاشلة)
    assertNotLocked({ email: existing.email, userId: existing.id, method: 'invite' });
    if (!verifyPassword(String(b.password || ''), existing.password_hash)) {
      loginAttempt({ email: existing.email, userId: existing.id, method: 'invite', result: 'failed', reason: 'كلمة مرور غير صحيحة' });
      throw new HttpError(401, 'كلمة المرور غير صحيحة لحسابك الحالي');
    }
  }
  return tx(() => {
    const i = liveInvite(token);
    let user = q.get('SELECT * FROM users WHERE email = ?', i.email);
    if (user) {
      if (!existing || existing.id !== user.id) throw new HttpError(409, 'أعد المحاولة');
    } else {
      const name = String(b.name || i.name || '').trim();
      if (name.length < 3) throw new HttpError(400, 'اكتب اسمك الكامل');
      if (String(b.password || '').length < 8) throw new HttpError(400, 'كلمة المرور 8 أحرف على الأقل');
      const id = uid('usr_');
      q.run('INSERT INTO users(id,name,email,phone,password_hash) VALUES (?,?,?,?,?)', id, name, i.email, b.phone || i.phone || null, hashPassword(String(b.password)));
      user = q.get('SELECT * FROM users WHERE id = ?', id);
    }
    if (q.get('SELECT 1 FROM memberships WHERE user_id = ? AND company_id = ? AND role = ?', user.id, i.company_id, i.role)) throw new HttpError(409, 'لديك هذا الدور مسبقًا');
    const mid = uid('mem_');
    q.run('INSERT INTO memberships(id,user_id,company_id,role,scope_branch_id,scope_project_id,invited_by,created_at) VALUES (?,?,?,?,?,?,?,?)', mid, user.id, i.company_id, i.role, i.scope_branch_id, i.scope_project_id, i.invited_by, now());
    q.run("UPDATE invitations SET status = 'accepted', accepted_at = ?, membership_id = ? WHERE id = ?", now(), mid, i.id);
    audit({ userId: user.id, companyId: i.company_id, role: i.role }, 'team.invite.accept', 'membership', mid, { invitation: i.id });
    notify(i.company_id, i.company_type === 'client' ? 'client_admin' : 'carrier_admin', `انضم ${user.name} للفريق`, `${ROLE_LABELS[i.role]} — ${scopeLabel(i)}`, '/team', `inv-acc:${i.id}`);
    // مستخدم قائم فعّل التحقق بخطوتين: القبول لا ينشئ جلسة — يكمل بنفس تحدي شاشة الدخول
    if (existing && Sec.twoFaEnabled(user.id)) return { ok: true, need_2fa: true, challenge: Sec.challenge(user.id, mid) };
    return { token: createSession(user.id, mid, { kind: 'invite' }) };
  });
}

function memberFor(ctx, id) {
  const m = q.get("SELECT m.*, p.branch_id project_branch FROM memberships m LEFT JOIN projects p ON p.id = m.scope_project_id WHERE m.id = ? AND m.company_id = ? AND m.role <> 'driver'", id, ctx.companyId);
  if (!m) throw new HttpError(404, 'العضوية غير موجودة');
  if (m.user_id === ctx.userId) throw new HttpError(409, 'لا يمكنك تعديل أو إيقاف حسابك بنفسك');
  if (ctx.scopeBranchId && m.scope_branch_id !== ctx.scopeBranchId && m.project_branch !== ctx.scopeBranchId) throw new HttpError(404, 'العضوية غير موجودة');
  return m;
}
function keepOneAdmin(ctx, m, losing) {
  const admin = ADMIN_ROLE[ctx.companyType];
  if (losing && m.role === admin && m.active && q.get('SELECT COUNT(*) n FROM memberships WHERE company_id = ? AND role = ? AND active = 1', ctx.companyId, admin).n <= 1)
    throw new HttpError(409, 'يجب أن يبقى مدير حساب نشط واحد على الأقل');
}

export function updateMember(ctx, id, b) {
  const m = memberFor(ctx, id);
  checkRole(ctx, b.role);
  const sc = scopeOf(ctx, b);
  keepOneAdmin(ctx, m, b.role !== m.role);
  if (b.role !== m.role && q.get('SELECT 1 FROM memberships WHERE user_id = ? AND company_id = ? AND role = ? AND id <> ?', m.user_id, ctx.companyId, b.role, m.id)) throw new HttpError(409, 'لدى الموظف هذا الدور في عضوية أخرى');
  q.run('UPDATE memberships SET role = ?, scope_branch_id = ?, scope_project_id = ?, scope_site_id = NULL WHERE id = ?', b.role, sc.branch_id, sc.project_id, m.id);
  q.run('DELETE FROM sessions WHERE membership_id = ?', m.id); // الصلاحيات الجديدة تسري فورًا
  audit(ctx, 'team.update', 'membership', m.id, { from: { role: m.role, branch: m.scope_branch_id, project: m.scope_project_id }, to: { role: b.role, ...sc } });
  return { ok: true };
}

export function setSuspended(ctx, id, suspend, reason) {
  const m = memberFor(ctx, id);
  if (suspend) {
    if (!m.active) throw new HttpError(409, 'الحساب موقوف مسبقًا');
    if (!String(reason || '').trim()) throw new HttpError(400, 'اكتب سبب الإيقاف');
    keepOneAdmin(ctx, m, true);
    q.run('UPDATE memberships SET active = 0, suspended_at = ?, suspended_by = ?, suspend_reason = ? WHERE id = ?', now(), ctx.userId, reason, m.id);
    q.run('DELETE FROM sessions WHERE membership_id = ?', m.id); // خروج فوري من كل الأجهزة
  } else {
    if (m.active) throw new HttpError(409, 'الحساب نشط');
    q.run('UPDATE memberships SET active = 1, suspended_at = NULL, suspended_by = NULL, suspend_reason = NULL WHERE id = ?', m.id);
  }
  audit(ctx, suspend ? 'team.suspend' : 'team.reactivate', 'membership', m.id, { reason });
  return { ok: true };
}
