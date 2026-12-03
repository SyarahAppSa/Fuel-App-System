import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { q, tx, uid, now, audit, notify, HttpError, ROOT, L, ML } from '../db.js';
import { authMiddleware, requireAuth, requireCap, verifyPassword, createSession, endSession, loginAttempt, loginIdOf, ROLE_LABELS, ROLE_CAPS, projectScope } from '../auth.js';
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

  // تسجيل شركة نقل جديدة (تبقى بانتظار اعتماد إدارة فيول آب)
  api.post('/public/register', h((req) => {
    const b = req.body || {};
    const email = String(b.email || '').toLowerCase().trim();
    if (!b.company_name || !b.admin_name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || String(b.password || '').length < 8) throw new HttpError(400, 'أكمل اسم الشركة واسم المسؤول وبريدًا صحيحًا وكلمة مرور من 8 أحرف على الأقل');
    if (q.get('SELECT 1 FROM users WHERE email = ?', email)) throw new HttpError(409, 'البريد مسجل مسبقًا');
    return tx(() => {
      const cid = uid('co_'); const usr = uid('usr_');
      q.run("INSERT INTO companies(id,type,name_ar,city,cr_number,status,is_demo) VALUES (?, 'carrier', ?, ?, ?, 'pending', ?)", cid, b.company_name.trim(), b.city || null, b.cr_number || null, openDemo() ? 1 : 0);
      q.run('INSERT INTO users(id,name,email,phone,password_hash) VALUES (?,?,?,?,?)', usr, b.admin_name.trim(), email, b.phone || null, hashPassword(String(b.password)));
      q.run("INSERT INTO memberships(id,user_id,company_id,role) VALUES (?,?,?,'carrier_admin')", uid('mem_'), usr, cid);
      if (b.cr_number) q.run("INSERT INTO company_documents(id,company_id,doc_type,number,status) VALUES (?, ?, 'cr', ?, 'pending')", uid('cd_'), cid, b.cr_number);
      audit({ userId: usr, companyId: cid, role: 'carrier_admin' }, 'company.register', 'company', cid);
      notify('co_fuelapp', null, `تسجيل ناقل جديد: ${b.company_name}`, 'بانتظار الاعتماد', '/admin/approvals', `reg:${cid}`);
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
    const u = q.get('SELECT * FROM users WHERE email = ?', em);
    if (!u || !verifyPassword(String(password || ''), u.password_hash)) {
      loginAttempt({ email: em, userId: u?.id, result: 'failed', reason: u ? 'كلمة مرور غير صحيحة' : 'بريد غير مسجل' });
      throw new HttpError(401, 'البريد أو كلمة المرور غير صحيحة');
    }
    const ms = q.all(`SELECT m.id, m.role, c.id company_id, c.name_ar company_name, c.type company_type FROM memberships m JOIN companies c ON c.id = m.company_id
        WHERE m.user_id = ? AND m.active = 1 ORDER BY m.rowid`, u.id);
    if (!ms.length) { loginAttempt({ email: em, userId: u.id, result: 'failed', reason: 'لا توجد عضوية نشطة' }); throw new HttpError(403, 'لا توجد عضوية نشطة'); }
    const m = ms.find((x) => x.id === membership_id) || ms[0];
    const token = createSession(u.id, m.id, { kind: 'password' });
    loginAttempt({ email: em, userId: u.id, companyId: m.company_id, result: 'success', loginId: loginIdOf(token) });
    audit({ userId: u.id, companyId: m.company_id, role: m.role }, 'auth.login', 'user', u.id);
    return { token, memberships: ms.map((x) => ({ ...x, role_ar: ROLE_LABELS[x.role] })) };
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
    const m = q.get('SELECT * FROM memberships WHERE id = ? AND user_id = ? AND active = 1', req.body.membership_id, req.ctx.userId);
    if (!m) throw new HttpError(403, 'عضوية غير صالحة');
    endSession(req.ctx.token, 'switched');
    return { token: createSession(req.ctx.userId, m.id, { kind: 'switch' }) };
  }));
  api.post('/auth/logout', requireAuth, h((req) => { endSession(req.ctx.token, 'logout'); return { ok: true }; }));
  api.get('/me', requireAuth, h((req) => {
    const c = req.ctx;
    const memberships = q.all(`SELECT m.id, m.role, c.name_ar company_name, c.type company_type FROM memberships m JOIN companies c ON c.id = m.company_id WHERE m.user_id = ? AND m.active = 1`, c.userId)
      .map((x) => ({ ...x, role_ar: ROLE_LABELS[x.role] }));
    const unread = q.get('SELECT COUNT(*) n FROM notifications WHERE company_id = ? AND read = 0 AND (user_id IS NULL OR user_id = ?) AND (user_id = ? OR role IS NULL OR role = ? OR ? = \'client_admin\' OR ? = \'carrier_admin\')', c.companyId, c.userId, c.userId, c.role, c.role, c.role).n;
    const company = q.get('SELECT settings_json FROM companies WHERE id = ?', c.companyId);
    return { user: { id: c.userId, name: c.userName, email: c.email }, company: { id: c.companyId, name: c.companyName, type: c.companyType, status: c.companyStatus, settings: JSON.parse(company.settings_json) },
      role: c.role, role_ar: ROLE_LABELS[c.role], caps: [...c.caps], support: c.support || null, scope_project_id: c.scopeProjectId, scope_branch_id: c.scopeBranchId, driver_id: c.driverId, ops: OpsMe.myPerms(c), cx: CxMe.myPerms(c), memberships, current_membership: c.membershipId, unread };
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
