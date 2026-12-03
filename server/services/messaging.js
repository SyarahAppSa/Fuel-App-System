// القنوات الخارجية: واتساب (Meta Cloud API) والإيميل (Resend) — طابور إرسال بإعادة محاولة، وساعات هدوء،
// ووضع محاكاة عند غياب المفاتيح، وتفضيلات كل مستخدم، وروابط اعتماد بضغطة واحدة من الرسالة.
import crypto from 'node:crypto';
import { q, uid, now, audit, HttpError, setNotifyHook } from '../db.js';
import { encrypt, decrypt, mask, flag } from './security.js';
import { createSession, endSession, loadContext } from '../auth.js';

export const CATEGORIES = { approvals: 'الموافقات المطلوبة منك', trips: 'الرحلات والتسليم', finance: 'المالية والمحفظة', alerts: 'تنبيهات التشغيل (مخزون، تتبع، أعطال)', account: 'الحساب والأمان' };
const DEFAULT_CAT = { approvals: { email: 1, whatsapp: 1 }, trips: { email: 0, whatsapp: 1 }, finance: { email: 1, whatsapp: 0 }, alerts: { email: 0, whatsapp: 0 }, account: { email: 1, whatsapp: 0 } };
const URGENT = new Set(['trips', 'account']); // لا تنتظر ساعات الهدوء
export const STATUS_AR = { queued: 'بالطابور', sent: 'أُرسلت', delivered: 'وصلت', read: 'قُرئت', failed: 'فشلت', simulated: 'محاكاة' };

/* ---------------- الإعدادات ---------------- */
const FIELDS = {
  whatsapp: [['phone_number_id', 'Phone number ID'], ['token', 'Access token دائم', true], ['app_secret', 'App secret', true], ['verify_token', 'Verify token للـWebhook'], ['template_name', 'اسم قالب الرسالة المعتمد'], ['template_lang', 'لغة القالب (ar)'], ['price_usd', 'تكلفة الرسالة التقديرية ($)']],
  email: [['api_key', 'مفتاح Resend API', true], ['from_email', 'المرسل (مثل notify@fuelapp.sa)'], ['from_name', 'اسم المرسل'], ['reply_to', 'الرد إلى']],
};
function raw(key) { const r = q.get('SELECT * FROM integrations WHERE key = ?', key); return { row: r, cfg: r?.config_enc ? JSON.parse(decrypt(r.config_enc)) : {} }; }
export function integration(ctx, key) {
  if (!ctx.can('platform.view')) throw new HttpError(403, 'غير مصرح');
  const { row, cfg } = raw(key); if (!FIELDS[key]) throw new HttpError(404, 'غير معروف');
  return { key, enabled: !!row?.enabled, fields: FIELDS[key].map(([k, label, secret]) => ({ key: k, label, secret: !!secret, value: secret ? mask(cfg[k]) : cfg[k] || '', set: !!cfg[k] })),
    last_test: row?.last_test_at ? { at: row.last_test_at, ok: !!row.last_test_ok, msg: row.last_test_msg } : null, updated_at: row?.updated_at, mode: row?.enabled && ready(key, cfg) ? 'live' : 'simulation',
    webhook_url: key === 'whatsapp' ? `${publicUrl()}/api/webhooks/whatsapp` : null, steps: STEPS[key] };
}
const STEPS = {
  whatsapp: ['أنشئ تطبيقًا في Meta for Developers وأضف منتج WhatsApp', 'من WhatsApp ← API Setup انسخ Phone number ID', 'أنشئ مستخدم نظام في Business Settings وولّد Access token دائم بصلاحية whatsapp_business_messaging', 'انسخ App secret من App settings ← Basic', 'اربط الـWebhook بالرابط الظاهر هنا ونفس Verify token، واشترك في messages', 'أنشئ قالب رسالة معتمدًا (فئة Utility) بثلاثة متغيرات: {{1}} العنوان، {{2}} التفاصيل، {{3}} الرابط'],
  email: ['أنشئ حسابًا في resend.com وأضف الدومين (مثل fuelapp.sa)', 'أضف سجلات DNS (SPF وDKIM) التي يعطيك إياها Resend في مزوّد الدومين', 'أضف سجل DMARC لرفع الوصول للوارد', 'ولّد API Key بصلاحية الإرسال والصقه هنا', 'أرسل إيميلًا تجريبيًا وتأكد من وصوله'],
};
const ready = (key, c) => (key === 'whatsapp' ? !!(c.phone_number_id && c.token) : !!(c.api_key && c.from_email));
export function saveIntegration(ctx, key, b) {
  if (!ctx.can('platform.admin')) throw new HttpError(403, 'ربط القنوات لمدير هجوم');
  if (!FIELDS[key]) throw new HttpError(404, 'غير معروف');
  const { cfg } = raw(key); const next = { ...cfg };
  for (const [k, , secret] of FIELDS[key]) { if (b[k] == null) continue; const v = String(b[k]).trim(); if (secret && (v === '' || v.startsWith('••••'))) continue; next[k] = v; }
  if (key === 'email' && next.from_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(next.from_email)) throw new HttpError(400, 'بريد المرسل غير صالح');
  const enabled = b.enabled != null ? (b.enabled ? 1 : 0) : (q.get('SELECT enabled FROM integrations WHERE key = ?', key)?.enabled || 0);
  if (enabled && !ready(key, next)) throw new HttpError(400, 'أكمل المفاتيح المطلوبة قبل التفعيل');
  q.run('INSERT INTO integrations(key,config_enc,enabled,updated_by,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET config_enc = excluded.config_enc, enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at', key, encrypt(JSON.stringify(next)), enabled, ctx.userId, now());
  audit(ctx, 'integration.save', 'integration', key, { enabled: !!enabled, fields: Object.keys(next) }); // بدون قيم المفاتيح
  return integration(ctx, key);
}
export async function testIntegration(ctx, key) {
  if (!ctx.can('platform.admin')) throw new HttpError(403, 'لمدير هجوم');
  const { cfg } = raw(key); let ok = false, msg;
  try {
    if (!ready(key, cfg)) throw new Error('المفاتيح غير مكتملة');
    if (key === 'whatsapp') {
      const r = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(cfg.phone_number_id)}?fields=display_phone_number,verified_name,quality_rating`, { headers: { Authorization: `Bearer ${cfg.token}` }, signal: AbortSignal.timeout(15000) });
      const d = await r.json(); if (!r.ok) throw new Error(d?.error?.message || `HTTP ${r.status}`);
      ok = true; msg = `متصل: ${d.verified_name || ''} ${d.display_phone_number || ''} (الجودة ${d.quality_rating || '—'})`;
    } else {
      const r = await sendEmail(cfg, ctx.email, 'إيميل تجريبي من هجوم', 'وصل هذا الإيميل من إعدادات «ربط الإيميل» — الربط يعمل.', null);
      ok = true; msg = `أُرسل إيميل تجريبي إلى ${ctx.email} (${r.id})`;
    }
  } catch (e) { msg = String(e.message).slice(0, 300); }
  q.run('INSERT INTO integrations(key,last_test_at,last_test_ok,last_test_msg) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET last_test_at = excluded.last_test_at, last_test_ok = excluded.last_test_ok, last_test_msg = excluded.last_test_msg', key, now(), ok ? 1 : 0, msg);
  audit(ctx, 'integration.test', 'integration', key, { ok });
  return { ok, msg };
}
export function publicUrl() { return (flag('public_url', null) || process.env.FUELAPP_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:3000').replace(/\/$/, ''); }

/* ---------------- تفضيلات المستخدم ---------------- */
export function prefs(userId) {
  const r = q.get('SELECT * FROM notify_prefs WHERE user_id = ?', userId); const u = q.get('SELECT phone, email FROM users WHERE id = ?', userId);
  const cats = { ...DEFAULT_CAT, ...JSON.parse(r?.categories_json || '{}') };
  return { email: r ? !!r.email : true, whatsapp: r ? !!r.whatsapp : false, whatsapp_phone: r?.whatsapp_phone || u?.phone || '', quiet: r ? !!r.quiet : true, categories: cats, labels: CATEGORIES, address: u?.email };
}
export function savePrefs(ctx, b) {
  const phone = b.whatsapp_phone ? normPhone(b.whatsapp_phone) : null;
  if (b.whatsapp && !phone) throw new HttpError(400, 'أدخل رقم جوال سعودي صحيح للواتساب (05xxxxxxxx)');
  const cats = {}; for (const k of Object.keys(CATEGORIES)) cats[k] = { email: b.categories?.[k]?.email ? 1 : 0, whatsapp: b.categories?.[k]?.whatsapp ? 1 : 0 };
  q.run('INSERT INTO notify_prefs(user_id,email,whatsapp,whatsapp_phone,categories_json,quiet,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email, whatsapp=excluded.whatsapp, whatsapp_phone=excluded.whatsapp_phone, categories_json=excluded.categories_json, quiet=excluded.quiet, updated_at=excluded.updated_at',
    ctx.userId, b.email ? 1 : 0, b.whatsapp ? 1 : 0, phone, JSON.stringify(cats), b.quiet === false ? 0 : 1, now());
  audit(ctx, 'notify.prefs', 'user', ctx.userId, { email: !!b.email, whatsapp: !!b.whatsapp });
  return prefs(ctx.userId);
}
export function normPhone(p) { const d = String(p || '').replace(/\D/g, ''); const m = d.match(/^(?:00966|966|0)?(5\d{8})$/); return m ? '966' + m[1] : null; }

/* ---------------- من الإشعار إلى الرسالة ---------------- */
export function categoryOf(link = '', key = '') {
  if (/^(cxs|rq|cxlate|cxesc|dlg):/.test(key) || /\/(cx\/approvals|ops\/requests)/.test(link) || (/\/cx\/requests\//.test(link) && /^cx(s|late)/.test(key))) return 'approvals';
  if (/\/trips|\/driver/.test(link)) return 'trips';
  if (/\/(wallet|invoices|finance|statement|admin\/payments)/.test(link)) return 'finance';
  if (/2fa|security|login/.test(key)) return 'account';
  return 'alerts';
}
function quietUntil(category, quiet) {
  if (!quiet || URGENT.has(category)) return null;
  const r = new Date(Date.now() + 3 * 3600e3); const h = r.getUTCHours();
  if (h >= 8 && h < 23) return null;
  const t = new Date(r); if (h >= 23) t.setUTCDate(t.getUTCDate() + 1); t.setUTCHours(8, 0, 0, 0);
  return new Date(t.getTime() - 3 * 3600e3).toISOString();
}
/** رابط اعتماد بضغطة: صالح 72 ساعة، لمرة واحدة، وما دام الطلب في نفس الخطوة */
export function createActionLink({ userId, membershipId, companyId, kind, refId, revision, step }) {
  const token = crypto.randomBytes(24).toString('hex'); const id = uid('alk_');
  q.run('INSERT INTO action_links(id,token_hash,user_id,membership_id,company_id,kind,ref_id,revision,step,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)', id, sha(token), userId, membershipId, companyId, kind, refId, revision ?? null, step ?? null, new Date(Date.now() + 72 * 3600e3).toISOString());
  return { id, url: `${publicUrl()}/a/${token}` };
}
const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
function actionFor(n, userId) {
  const k = n.sourceKey || '';
  let m = k.match(/^cxs:([^:]+):(\d+):(\d+):/);
  if (m) { const r = q.get('SELECT company_id FROM cx_requests WHERE id = ?', m[1]); const mem = r && q.get('SELECT id FROM memberships WHERE user_id = ? AND company_id = ? AND active = 1 ORDER BY rowid LIMIT 1', userId, r.company_id); return mem && createActionLink({ userId, membershipId: mem.id, companyId: r.company_id, kind: 'cx_request', refId: m[1], revision: +m[2], step: +m[3] }); }
  m = k.match(/^rq:([^:]+):/);
  if (m) { const r = q.get('SELECT company_id FROM ops_requests WHERE id = ?', m[1]); const mem = r && q.get('SELECT id FROM memberships WHERE user_id = ? AND company_id = ? AND active = 1 ORDER BY rowid LIMIT 1', userId, r.company_id); return mem && createActionLink({ userId, membershipId: mem.id, companyId: r.company_id, kind: 'ops_request', refId: m[1] }); }
  return null;
}
/** خطاف الإشعارات: لكل مستلم حسب تفضيلاته يُنشأ رسالة واتساب و/أو إيميل في الطابور */
export function onNotify(n) {
  let users = [];
  if (n.userId) users = [n.userId];
  else if (n.role) users = q.all('SELECT DISTINCT user_id FROM memberships WHERE company_id = ? AND role = ? AND active = 1', n.companyId, n.role).map((x) => x.user_id);
  if (!users.length) return;
  const category = categoryOf(n.link, n.sourceKey);
  for (const u of users) {
    const p = prefs(u); const cat = p.categories[category] || {};
    const channels = [p.email && cat.email && p.address && ['email', p.address], p.whatsapp && cat.whatsapp && p.whatsapp_phone && ['whatsapp', normPhone(p.whatsapp_phone)]].filter(Boolean);
    if (!channels.length) continue;
    const action = category === 'approvals' ? actionFor(n, u) : null;
    const link = action?.url || (n.link ? publicUrl() + n.link : publicUrl());
    for (const [ch, to] of channels) {
      if (!to) continue;
      q.run('INSERT INTO messages(id,company_id,user_id,channel,to_addr,subject,body,link,category,action_link_id,not_before,source_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(source_key) DO NOTHING',
        uid('msg_'), n.companyId, u, ch, to, n.title, n.body || '', link, category, action?.id || null, quietUntil(category, p.quiet), `${n.sourceKey || uid('n')}:${ch}:${u}`);
    }
  }
}
setNotifyHook(onNotify);
/** إشعارات أنشأتها خدمة .NET (fanout_pending = 1): توزَّع على واتساب/الإيميل هنا حتى يُنقل مرسل الرسائل */
export function fanoutPending() {
  const rows = q.all('SELECT * FROM notifications WHERE fanout_pending = 1 ORDER BY id LIMIT 200');
  for (const n of rows) {
    q.run('UPDATE notifications SET fanout_pending = 0 WHERE id = ?', n.id);
    try { onNotify({ companyId: n.company_id, role: n.role, userId: n.user_id, title: n.title, body: n.body, link: n.link, sourceKey: n.source_key }); } catch (e) { console.error('توزيع الإشعار:', e.message); }
  }
  return rows.length;
}

/* ---------------- الإرسال ---------------- */
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function emailHtml(subject, body, link, isAction) {
  return `<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;background:#f2f4f7;font-family:Tahoma,Arial,sans-serif"><div style="max-width:560px;margin:24px auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e4e7ec">
<div style="background:#0b1240;color:#fff;padding:16px 22px;font-size:18px;font-weight:bold">هجوم | HOJOOM</div><div style="padding:22px;color:#101828;line-height:1.8"><h2 style="margin:0 0 8px;font-size:18px">${esc(subject)}</h2><p style="margin:0 0 18px;white-space:pre-line">${esc(body)}</p>
${link ? `<a href="${esc(link)}" style="display:inline-block;background:#0b1240;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:bold">${isAction ? 'راجع واعتمد الطلب' : 'افتح في هجوم'}</a>` : ''}
${isAction ? '<p style="font-size:12px;color:#667085;margin-top:14px">الرابط شخصي وصالح 72 ساعة ولمرة واحدة. يفتح صفحة تعرض الطلب ولا يُعتمد شيء إلا بضغطك زر الاعتماد.</p>' : ''}</div>
<div style="padding:12px 22px;font-size:12px;color:#667085;border-top:1px solid #eaecf0">تصلك هذه الرسالة حسب تفضيلات الإشعارات في حسابك، ويمكنك تعديلها من «تفضيلات الإشعارات».</div></div></body></html>`;
}
async function sendEmail(cfg, to, subject, body, link, isAction) {
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${cfg.api_key}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ from: cfg.from_name ? `${cfg.from_name} <${cfg.from_email}>` : cfg.from_email, to: [to], subject, html: emailHtml(subject, body, link, isAction), reply_to: cfg.reply_to || undefined }) });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d?.message || `HTTP ${r.status}`);
  return { id: d.id };
}
async function sendWhatsApp(cfg, to, subject, body, link) {
  const payload = cfg.template_name
    ? { messaging_product: 'whatsapp', to, type: 'template', template: { name: cfg.template_name, language: { code: cfg.template_lang || 'ar' }, components: [{ type: 'body', parameters: [subject, body || '—', link || ''].map((t) => ({ type: 'text', text: String(t).slice(0, 900) })) }] } }
    : { messaging_product: 'whatsapp', to, type: 'text', text: { preview_url: true, body: `*${subject}*\n${body || ''}${link ? '\n' + link : ''}`.slice(0, 4000) } };
  const r = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(cfg.phone_number_id)}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d?.error?.message || `HTTP ${r.status}`);
  return { id: d.messages?.[0]?.id };
}
let busy = false;
/** معالج الطابور (كل 15 ثانية): إرسال فعلي أو محاكاة، مع 3 محاولات بفواصل متزايدة */
export async function tick() {
  if (busy || flag('messages.paused', false)) return { skipped: true };
  busy = true;
  try {
    const due = q.all("SELECT * FROM messages WHERE status = 'queued' AND (not_before IS NULL OR not_before <= ?) ORDER BY created_at LIMIT 40", now());
    const W = raw('whatsapp'), E = raw('email');
    for (const m of due) {
      const integ = m.channel === 'whatsapp' ? W : E;
      const live = integ.row?.enabled && ready(m.channel, integ.cfg);
      const fake = m.channel === 'email' && /\.(demo|example|test|invalid)$/i.test(m.to_addr); // حسابات العرض لا تُرسل لها رسائل حقيقية
      if (!live || fake) { q.run("UPDATE messages SET status = 'simulated', sent_at = ?, updated_at = ? WHERE id = ?", now(), now(), m.id); continue; }
      try {
        const r = m.channel === 'whatsapp' ? await sendWhatsApp(integ.cfg, m.to_addr, m.subject, m.body, m.link) : await sendEmail(integ.cfg, m.to_addr, m.subject, m.body, m.link, !!m.action_link_id);
        q.run("UPDATE messages SET status = 'sent', provider_id = ?, sent_at = ?, updated_at = ?, attempts = attempts + 1, cost_usd = ? WHERE id = ?", r.id || null, now(), now(), m.channel === 'whatsapp' ? Number(integ.cfg.price_usd || 0) : 0, m.id);
      } catch (e) {
        const a = m.attempts + 1;
        if (a >= 3) q.run("UPDATE messages SET status = 'failed', error = ?, attempts = ?, updated_at = ? WHERE id = ?", String(e.message).slice(0, 300), a, now(), m.id);
        else q.run('UPDATE messages SET error = ?, attempts = ?, not_before = ?, updated_at = ? WHERE id = ?', String(e.message).slice(0, 300), a, new Date(Date.now() + 2 ** a * 60e3).toISOString(), now(), m.id);
      }
    }
    return { processed: due.length };
  } finally { busy = false; }
}
export function retry(ctx, id) { if (!ctx.can('platform.admin')) throw new HttpError(403, 'لمدير هجوم'); q.run("UPDATE messages SET status = 'queued', attempts = 0, not_before = NULL, error = NULL WHERE id = ? AND status = 'failed'", id); return { ok: true }; }

/* ---------------- Webhook واتساب (حالات التسليم) ---------------- */
export function webhookVerify(query) {
  const { cfg } = raw('whatsapp');
  if (query['hub.mode'] === 'subscribe' && cfg.verify_token && query['hub.verify_token'] === cfg.verify_token) return String(query['hub.challenge'] || '');
  throw new HttpError(403, 'رمز التحقق غير مطابق');
}
export function webhookReceive(req) {
  const { cfg } = raw('whatsapp');
  if (cfg.app_secret) {
    const sig = String(req.headers['x-hub-signature-256'] || '');
    const exp = 'sha256=' + crypto.createHmac('sha256', cfg.app_secret).update(req.rawBody || Buffer.from('')).digest('hex');
    if (sig.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(exp))) throw new HttpError(401, 'توقيع غير صالح');
  }
  let n = 0;
  for (const e of req.body?.entry || []) for (const c of e.changes || []) for (const s of c.value?.statuses || []) {
    const st = { sent: 'sent', delivered: 'delivered', read: 'read', failed: 'failed' }[s.status]; if (!st) continue;
    n += q.run('UPDATE messages SET status = ?, error = COALESCE(?, error), updated_at = ? WHERE provider_id = ?', st, s.errors?.[0]?.title || null, now(), s.id).changes;
  }
  return { ok: true, updated: n };
}

/* ---------------- السجل والإحصاءات ---------------- */
export function log(ctx, f = {}) {
  if (!ctx.can('platform.view')) throw new HttpError(403, 'غير مصرح');
  const w = ['1=1'], p = [];
  if (f.status) { w.push('m.status = ?'); p.push(f.status); } if (f.channel) { w.push('m.channel = ?'); p.push(f.channel); } if (f.category) { w.push('m.category = ?'); p.push(f.category); }
  if (f.q) { w.push('(m.subject LIKE ? OR m.to_addr LIKE ? OR u.name LIKE ?)'); p.push(`%${f.q}%`, `%${f.q}%`, `%${f.q}%`); }
  const rows = q.all(`SELECT m.*, u.name user_name, c.name_ar company_name FROM messages m LEFT JOIN users u ON u.id = m.user_id LEFT JOIN companies c ON c.id = m.company_id WHERE ${w.join(' AND ')} ORDER BY m.created_at DESC LIMIT 300`, ...p)
    .map((m) => ({ ...m, status_ar: STATUS_AR[m.status], category_ar: CATEGORIES[m.category] || m.category, to_addr: m.channel === 'whatsapp' ? m.to_addr.replace(/^(\d{5})\d+(\d{3})$/, '$1••••$2') : m.to_addr }));
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const stats = {}; for (const ch of ['whatsapp', 'email']) { const s = q.all('SELECT status, COUNT(*) n, COALESCE(SUM(cost_usd),0) cost FROM messages WHERE channel = ? AND created_at > ? GROUP BY status', ch, since); stats[ch] = { total: s.reduce((a, x) => a + x.n, 0), cost_usd: s.reduce((a, x) => a + x.cost, 0), by: Object.fromEntries(s.map((x) => [x.status, x.n])) }; }
  return { rows, stats, paused: !!flag('messages.paused', false), modes: { whatsapp: integration(ctx, 'whatsapp').mode, email: integration(ctx, 'email').mode } };
}

/* ---------------- تنفيذ رابط الاعتماد ---------------- */
function linkRow(token) {
  const a = q.get('SELECT * FROM action_links WHERE token_hash = ?', sha(token));
  if (!a) throw new HttpError(404, 'الرابط غير صالح');
  return a;
}
function linkState(a) {
  if (a.used_at) return { usable: false, reason: `استُخدم الرابط (${a.used_result || ''})` };
  if (a.expires_at < now()) return { usable: false, reason: 'انتهت صلاحية الرابط (72 ساعة) — افتح الطلب من المنصة' };
  if (!q.get('SELECT 1 FROM memberships WHERE id = ? AND user_id = ? AND active = 1', a.membership_id, a.user_id)) return { usable: false, reason: 'العضوية غير نشطة' };
  if (a.kind === 'cx_request') { const r = q.get('SELECT status, revision, step FROM cx_requests WHERE id = ?', a.ref_id); if (!r || r.status !== 'pending' || r.revision !== a.revision || r.step !== a.step) return { usable: false, reason: 'تغيّرت حالة الطلب منذ إرسال الرسالة — افتحه من المنصة' }; }
  if (a.kind === 'ops_request') { const r = q.get('SELECT status FROM ops_requests WHERE id = ?', a.ref_id); if (!r || r.status !== 'pending') return { usable: false, reason: 'تم البت في الطلب' }; }
  return { usable: true };
}
export function actionView(token) {
  const a = linkRow(token); const st = linkState(a);
  const user = q.get('SELECT name FROM users WHERE id = ?', a.user_id)?.name;
  let item;
  if (a.kind === 'cx_request') { const r = q.get('SELECT r.*, u.name requester FROM cx_requests r LEFT JOIN users u ON u.id = r.requester_user_id WHERE r.id = ?', a.ref_id); const steps = JSON.parse(r.steps_json || '[]');
    item = { no: r.no, type: 'طلب', title: r.title, reason: r.reason, requester: r.requester, amount_sar: r.amount_halalas / 100, step: steps[r.step]?.label, lines: q.all('SELECT description, qty FROM cx_request_lines WHERE request_id = ?', r.id), open_link: `/cx/requests/${r.id}`, can_return: true }; }
  else { const r = q.get('SELECT r.*, h.reason_name, h.no hold_no, u.name requester FROM ops_requests r JOIN ops_holds h ON h.id = r.hold_id LEFT JOIN users u ON u.id = r.requested_by WHERE r.id = ?', a.ref_id);
    const label = r.target_type === 'asset' ? q.get('SELECT code FROM assets WHERE id = ?', r.target_id)?.code : r.target_type === 'vehicle' ? q.get('SELECT plate FROM vehicles WHERE id = ?', r.target_id)?.plate : q.get('SELECT name FROM drivers WHERE id = ?', r.target_id)?.name;
    item = { no: r.no, type: 'طلب إعادة تفعيل', title: `${label} — ${r.reason_name} (${r.hold_no})`, reason: r.note, requester: r.requester, open_link: `/ops/profile/${r.target_type}/${r.target_id}`, can_return: false }; }
  return { for_user: user, kind: a.kind, ...st, item, expires_at: a.expires_at, used_at: a.used_at, used_result: a.used_result };
}
export async function actionDo(token, { decision, comment }) {
  const a = linkRow(token); const st = linkState(a); if (!st.usable) throw new HttpError(409, st.reason);
  if (!['approve', 'reject', 'return'].includes(decision)) throw new HttpError(400, 'القرار غير معروف');
  // جلسة قصيرة باسم المعتمد نفسه — تمر بنفس فحوص الصلاحية في الخادم ويُسجَّل الدخول في سجل الجلسات
  const tok = createSession(a.user_id, a.membership_id, { kind: 'action_link', expiresAt: new Date(Date.now() + 60e3).toISOString() });
  try {
    const ctx = loadContext(tok); if (!ctx) throw new HttpError(403, 'تعذّر التحقق من المستخدم');
    let res;
    if (a.kind === 'cx_request') { const X = await import('./cx.js'); res = X.decide(ctx, a.ref_id, { decision, comment }); }
    else { if (decision === 'return') throw new HttpError(400, 'غير متاح لهذا النوع'); const O = await import('./opstatus.js'); res = O.decide(ctx, a.ref_id, { decision, note: comment }); }
    const label = { approve: 'اعتُمد', reject: 'رُفض', return: 'أُعيد للاستكمال' }[decision];
    q.run('UPDATE action_links SET used_at = ?, used_result = ? WHERE id = ?', now(), label, a.id);
    audit(ctx, 'action_link.used', a.kind, a.ref_id, { decision, via: 'رابط الرسالة' });
    return { ok: true, result: label, next: res?.next || null, message: res?.message || null };
  } finally { endSession(tok, 'action_link'); }
}
