import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { q, tx, uid, now, audit, notify, HttpError, ROOT, L, ML } from '../db.js';
import { authMiddleware, requireAuth, requireCap, verifyPassword, createSession, endSession, loginAttempt, loginIdOf, ROLE_LABELS, ROLE_CAPS, projectScope, assertNotLocked, BLOCKED_COMPANY, COMPANY_BLOCKED_MSG } from '../auth.js';
import * as trips from '../services/trips.js';
import * as inv from '../services/inventory.js';
import * as fuel from '../services/fueling.js';
import * as docs from '../services/documents.js';
import * as rep from '../services/reports.js';
import * as Con from '../services/contracts.js';
import * as Adm from '../services/admin.js';
import * as Fin from '../services/finance.js';
import * as Mk from '../services/market.js';
import * as Bk from '../services/booking.js';
import { hashPassword } from '../auth.js';
import { sampleAramcoPdf } from '../samples.js';
import { h, upload, client, C, CK, K, D, V, XP, A } from './_http.js';
import * as OpsMe from '../services/opstatus.js';
import * as CxMe from '../services/cx.js';
import * as Sec from '../services/security.js';
import * as GrowthReg from '../services/growth.js';

/** الحساب والجلسة والملفات والعرض التجريبي */
/**
 * فصل العرض عن الإنتاج: الدخول بلا كلمة مرور يعمل فقط عندما
 * (١) FUELAPP_OPEN_DEMO=1، و(٢) FUELAPP_ENV ليس production، و(٣) لا توجد في القاعدة أي شركة حقيقية (is_demo = 0).
 * وجود شركة حقيقية واحدة يطفئه تلقائيًا حتى لو بقي المتغير مفعّلًا بالخطأ.
 */
let demoCache = { at: 0, v: false };
export const resetDemoCache = () => { demoCache = { at: 0, v: false }; };
export function openDemo() {
  if (process.env.FUELAPP_OPEN_DEMO !== '1' || process.env.FUELAPP_ENV === 'production') return false;
  if (Date.now() - demoCache.at > 30_000) demoCache = { at: Date.now(), v: !q.get('SELECT 1 FROM companies WHERE is_demo = 0 LIMIT 1') };
  return demoCache.v;
}

export default function register(api) {
  /* ---------------- عام ---------------- */
  api.get('/health', h(() => ({ ok: true, time: now() })));
  api.get('/demo-accounts', h(() => !openDemo() ? [] : q.all(`SELECT u.email, u.name, m.role, c.name_ar company, c.type FROM memberships m JOIN users u ON u.id = m.user_id JOIN companies c ON c.id = m.company_id
      WHERE c.is_demo = 1 ORDER BY c.type, c.name_ar, m.role`).map((r) => ({ ...r, role_ar: ROLE_LABELS[r.role] }))));

  // تسجيل شركة نقل جديدة (تبقى بانتظار اعتماد إدارة هجوم)
  api.post('/public/register', h((req) => {
    const b = req.body || {};
    const email = String(b.email || '').toLowerCase().trim();
    if (!b.company_name || !b.admin_name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || String(b.password || '').length < 8) throw new HttpError(400, 'أكمل اسم الشركة واسم المسؤول وبريدًا صحيحًا وكلمة مرور من 8 أحرف على الأقل');
    if (q.get('SELECT 1 FROM users WHERE email = ?', email)) throw new HttpError(409, 'البريد مسجل مسبقًا');
    return tx(() => {
      const cid = uid('co_'); const usr = uid('usr_');
      const type = b.type === 'client' ? 'client' : 'carrier'; const role = type === 'client' ? 'client_admin' : 'carrier_admin';
      // مصدر العميل (أول زيارة): utm والمُحيل — بلا بيانات شخصية
      const src = b.source && typeof b.source === 'object' ? Object.fromEntries(Object.entries(b.source).filter(([k]) => ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'referrer', 'landing', 'first_at'].includes(k)).map(([k, v]) => [k, String(v).slice(0, 200)])) : null;
      q.run("INSERT INTO companies(id,type,name_ar,city,cr_number,status,is_demo,source_json) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)", cid, type, b.company_name.trim(), b.city || null, b.cr_number || null, openDemo() ? 1 : 0, src ? JSON.stringify(src) : null);
      q.run('INSERT INTO users(id,name,email,phone,password_hash) VALUES (?,?,?,?,?)', usr, b.admin_name.trim(), email, b.phone || null, hashPassword(String(b.password)));
      q.run('INSERT INTO memberships(id,user_id,company_id,role) VALUES (?,?,?,?)', uid('mem_'), usr, cid, role);
      if (b.cr_number) q.run("INSERT INTO company_documents(id,company_id,doc_type,number,status) VALUES (?, ?, 'cr', ?, 'pending')", uid('cd_'), cid, b.cr_number);
      if (b.ref) GrowthReg.onRegistered(cid, b.ref);
      audit({ userId: usr, companyId: cid, role }, 'company.register', 'company', cid, { type, source: src?.utm_source || null, ref: b.ref || null });
      notify('co_fuelapp', null, `تسجيل ${type === 'client' ? 'شركة عميلة' : 'ناقل'} جديد: ${b.company_name}`, 'بانتظار الاعتماد', '/admin/approvals', `reg:${cid}`);
      return { ok: true, company_id: cid, status: 'pending' };
    });
  }));
  api.get('/public/logos/:id', h((req, res) => {
    const c = q.get('SELECT logo_file_id FROM companies WHERE id = ?', req.params.id);
    const f = c?.logo_file_id && q.get('SELECT * FROM files WHERE id = ?', c.logo_file_id);
    if (!f) throw new HttpError(404, 'لا يوجد شعار');
    res.setHeader('Content-Type', f.mime); res.setHeader('Cache-Control', 'public, max-age=3600');
    fs.createReadStream(path.join(process.env.FUELAPP_UPLOADS || path.join(ROOT, 'uploads'), f.storage_path)).pipe(res);
  }));
  api.post('/auth/login', h((req) => {
    const { email, password, membership_id } = req.body || {};
    const em = String(email || '').toLowerCase().trim();
    assertNotLocked({ email: em });
    const u = q.get('SELECT * FROM users WHERE email = ?', em);
    if (!u || !verifyPassword(String(password || ''), u.password_hash)) {
      loginAttempt({ email: em, userId: u?.id, result: 'failed', reason: u ? 'كلمة مرور غير صحيحة' : 'بريد غير مسجل' });
      throw new HttpError(401, 'البريد أو كلمة المرور غير صحيحة');
    }
    // محاولات رمز التحقق الفاشلة تُحسب على المستخدم عبر كل التحديات: لا يُصدر تحدٍّ جديد أثناء القفل
    assertNotLocked({ email: em, userId: u.id });
    const all = q.all(`SELECT m.id, m.role, c.id company_id, c.name_ar company_name, c.type company_type, c.status company_status, c.is_demo FROM memberships m JOIN companies c ON c.id = m.company_id
        WHERE m.user_id = ? AND m.active = 1 ORDER BY m.rowid`, u.id);
    if (!all.length) { loginAttempt({ email: em, userId: u.id, result: 'failed', reason: 'لا توجد عضوية نشطة' }); throw new HttpError(403, 'لا توجد عضوية نشطة'); }
    // بيئة التشغيل: حسابات العرض (كل عضوياتها في شركات تجريبية) لا تدخل بكلمة المرور المنشورة
    if (process.env.FUELAPP_ENV === 'production' && all.every((x) => x.is_demo)) { loginAttempt({ email: em, userId: u.id, result: 'failed', reason: 'حساب عرض تجريبي في بيئة التشغيل' }); throw new HttpError(403, 'حسابات العرض التجريبي غير متاحة في بيئة التشغيل'); }
    const ms = all.filter((x) => x.company_type === 'platform' || !BLOCKED_COMPANY.includes(x.company_status)).map(({ company_status, is_demo, ...x }) => x);
    if (!ms.length) { loginAttempt({ email: em, userId: u.id, companyId: all[0].company_id, result: 'failed', reason: 'حساب الشركة موقوف' }); throw new HttpError(403, COMPANY_BLOCKED_MSG); }
    const m = ms.find((x) => x.id === membership_id) || ms[0];
    const msOut = ms.map((x) => ({ ...x, role_ar: ROLE_LABELS[x.role] }));
    // التحقق بخطوتين: كلمة المرور وحدها لا تكفي لمن فعّله
    if (Sec.twoFaEnabled(u.id)) {
      loginAttempt({ email: em, userId: u.id, companyId: m.company_id, result: 'failed', reason: 'بانتظار رمز التحقق بخطوتين' });
      return { need_2fa: true, challenge: Sec.challenge(u.id, m.id), memberships: msOut };
    }
    const token = createSession(u.id, m.id, { kind: 'password' });
    if (Sec.required(m.role)) q.run("UPDATE sessions SET restricted = '2fa_setup' WHERE token = ?", token);
    loginAttempt({ email: em, userId: u.id, companyId: m.company_id, result: 'success', loginId: loginIdOf(token) });
    audit({ userId: u.id, companyId: m.company_id, role: m.role }, 'auth.login', 'user', u.id);
    return { token, memberships: msOut, setup_2fa: Sec.required(m.role) || undefined };
  }));
  api.post('/auth/2fa', h((req) => {
    const { challenge, code } = req.body || {};
    const ch = q.get('SELECT user_id FROM login_challenges WHERE id = ?', String(challenge || ''));
    const chEmail = ch ? q.get('SELECT email FROM users WHERE id = ?', ch.user_id)?.email : null;
    // سقف المحاولات الفاشلة لكل مستخدم عبر كل التحديات (طلب تحدٍّ جديد لا يصفّر العداد)
    if (ch) assertNotLocked({ email: chEmail, userId: ch.user_id, method: '2fa' });
    let c;
    try { c = Sec.consumeChallenge(String(challenge || ''), code); }
    catch (e) { loginAttempt({ email: chEmail, userId: ch?.user_id, method: '2fa', result: 'failed', reason: e.message }); throw e; }
    const m = q.get('SELECT m.*, c.name_ar company_name, c.type company_type, c.status company_status FROM memberships m JOIN companies c ON c.id = m.company_id WHERE m.id = ? AND m.active = 1', c.membership_id);
    if (!m) throw new HttpError(403, 'لا توجد عضوية نشطة');
    if (m.company_type !== 'platform' && BLOCKED_COMPANY.includes(m.company_status)) throw new HttpError(403, COMPANY_BLOCKED_MSG);
    const token = createSession(c.user_id, m.id, { kind: 'password', mfa: true });
    loginAttempt({ email: chEmail, userId: c.user_id, companyId: m.company_id, method: c.method === 'recovery' ? '2fa_recovery' : '2fa', result: 'success', loginId: loginIdOf(token) });
    audit({ userId: c.user_id, companyId: m.company_id, role: m.role }, 'auth.login', 'user', c.user_id, { second_factor: c.method });
    return { token, recovery_remaining: c.remaining };
  }));
  // وضع العرض المفتوح: دخول بلا بريد ولا كلمة مرور — للنسخة التجريبية فقط ويُفعَّل بمتغير بيئة
  api.get('/demo/config', h(() => ({ open: openDemo() })));
  api.post('/demo/enter', h((req) => {
    if (!openDemo()) throw new HttpError(404, 'المسار غير موجود');
    const email = String(req.body?.email || 'admin@fuelapp.demo').toLowerCase().trim();
    const m = q.get(`SELECT m.id, m.user_id, m.company_id, m.role FROM memberships m JOIN users u ON u.id = m.user_id JOIN companies c ON c.id = m.company_id
        WHERE u.email = ? AND m.active = 1 AND c.is_demo = 1 ORDER BY m.rowid LIMIT 1`, email);
    if (!m) throw new HttpError(404, 'الحساب غير موجود');
    audit({ userId: m.user_id, companyId: m.company_id, role: m.role }, 'auth.demo_enter', 'user', m.user_id, { ip: req.ip });
    const token = createSession(m.user_id, m.id, { kind: 'demo' });
    loginAttempt({ email, userId: m.user_id, companyId: m.company_id, method: 'demo', result: 'success', loginId: loginIdOf(token) });
    return { token };
  }));
  api.post('/auth/switch', requireAuth, h((req) => {
    const m = q.get('SELECT m.*, c.type company_type, c.status company_status FROM memberships m JOIN companies c ON c.id = m.company_id WHERE m.id = ? AND m.user_id = ? AND m.active = 1', req.body.membership_id, req.ctx.userId);
    if (!m) throw new HttpError(403, 'عضوية غير صالحة');
    if (m.company_type !== 'platform' && BLOCKED_COMPANY.includes(m.company_status)) throw new HttpError(403, COMPANY_BLOCKED_MSG);
    // جلسة لم تجتز التحقق بخطوتين (قبول دعوة، عرض...) لا تنتقل لعضويات مستخدم فعّله
    if (Sec.twoFaEnabled(req.ctx.userId) && !req.ctx.mfa) throw new HttpError(403, 'يلزم التحقق بخطوتين للانتقال بين الحسابات — سجّل الخروج ثم ادخل من جديد', { code: '2fa_required' });
    endSession(req.ctx.token, 'switched');
    const tk = createSession(req.ctx.userId, m.id, { kind: 'switch', mfa: req.ctx.mfa });
    if (Sec.required(m.role) && !Sec.twoFaEnabled(req.ctx.userId)) q.run("UPDATE sessions SET restricted = '2fa_setup' WHERE token = ?", tk);
    return { token: tk };
  }));
  api.post('/auth/logout', requireAuth, h((req) => { endSession(req.ctx.token, 'logout'); return { ok: true }; }));
  api.get('/me', requireAuth, h((req) => {
    const c = req.ctx;
    const memberships = q.all(`SELECT m.id, m.role, c.name_ar company_name, c.type company_type FROM memberships m JOIN companies c ON c.id = m.company_id WHERE m.user_id = ? AND m.active = 1`, c.userId)
      .map((x) => ({ ...x, role_ar: ROLE_LABELS[x.role] }));
    const unread = q.get('SELECT COUNT(*) n FROM notifications WHERE company_id = ? AND read = 0 AND (user_id IS NULL OR user_id = ?) AND (user_id = ? OR role IS NULL OR role = ? OR ? = \'client_admin\' OR ? = \'carrier_admin\')', c.companyId, c.userId, c.userId, c.role, c.role, c.role).n;
    const company = q.get('SELECT settings_json FROM companies WHERE id = ?', c.companyId);
    return { user: { id: c.userId, name: c.userName, email: c.email }, company: { id: c.companyId, name: c.companyName, type: c.companyType, status: c.companyStatus, settings: JSON.parse(company.settings_json) },
      role: c.role, role_ar: ROLE_LABELS[c.role], caps: [...c.caps], support: c.support || null, scope_project_id: c.scopeProjectId, scope_branch_id: c.scopeBranchId, driver_id: c.driverId, ops: OpsMe.myPerms(c), cx: CxMe.myPerms(c), security: { twofa: Sec.twoFaEnabled(c.userId), restricted: c.restricted, required: Sec.required(c.role) }, banner: Sec.flag('maintenance.banner', null), memberships, current_membership: c.membershipId, unread };
  }));
  api.get('/notifications', requireAuth, h((req) => q.all(`SELECT * FROM notifications WHERE company_id = ? AND (user_id IS NULL OR user_id = ?) AND (user_id = ? OR role IS NULL OR role = ? OR ? IN ('client_admin','carrier_admin')) ORDER BY id DESC LIMIT 40`, req.ctx.companyId, req.ctx.userId, req.ctx.userId, req.ctx.role, req.ctx.role)));
  api.post('/notifications/read', requireAuth, h((req) => { q.run('UPDATE notifications SET read = 1 WHERE company_id = ?', req.ctx.companyId); return { ok: true }; }));
  api.get('/lookups', requireAuth, h(() => ({ loading_points: q.all('SELECT * FROM loading_points ORDER BY name'), products: docs.PRODUCTS,
    cities: q.all("SELECT DISTINCT ref city FROM carrier_coverage WHERE kind='delivery' UNION SELECT DISTINCT city FROM sites ORDER BY 1").map((r) => r.city),
    roles: ROLE_LABELS, trip_status: trips.TRIP_STATUS_AR, tag_status: fuel.TAG_STATUS_AR })));

  /* ---------------- الملفات الخاصة (وصول محدود ومسجل) ---------------- */
  api.get('/files/:id', requireAuth, h((req, res) => {
    const f = docs.authorizeFile(req.ctx, req.params.id, req.query.download ? 'download' : 'view');
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="fuelapp"; filename*=UTF-8''${encodeURIComponent(f.original_name || f.id)}`);
    fs.createReadStream(f.abs).pipe(res);
  }));

}
