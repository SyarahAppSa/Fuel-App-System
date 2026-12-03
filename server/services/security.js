// الأمان: تشفير الأسرار المخزنة، والتحقق بخطوتين (TOTP من تطبيق المصادقة) مع رموز الاسترداد
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { q, uid, now, audit, HttpError } from '../db.js';

/* ---------------- تشفير الأسرار (AES-256-GCM) ---------------- */
// المفتاح من FUELAPP_SECRET_KEY، وإلا مفتاح يُنشأ مرة واحدة بجانب قاعدة البيانات (خارج ملف القاعدة)
let KEY = null;
function key() {
  if (KEY) return KEY;
  if (process.env.FUELAPP_SECRET_KEY) KEY = crypto.createHash('sha256').update(process.env.FUELAPP_SECRET_KEY).digest();
  else {
    const dir = path.dirname(process.env.FUELAPP_DB || path.join(process.cwd(), 'data', 'fuelapp.db'));
    const f = path.join(dir, '.fuelapp-secret.key');
    if (!fs.existsSync(f)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 }); }
    KEY = Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'hex');
  }
  return KEY;
}
export function encrypt(text) {
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return [iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join('.');
}
export function decrypt(blob) {
  if (!blob) return null;
  const [iv, tag, data] = blob.split('.').map((x) => Buffer.from(x, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}
export const mask = (s) => (s ? `••••${String(s).slice(-4)}` : null);

/* ---------------- TOTP ---------------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function b32encode(buf) { let bits = 0, val = 0, out = ''; for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } } if (bits > 0) out += B32[(val << (5 - bits)) & 31]; return out; }
export function b32decode(s) { const clean = String(s).toUpperCase().replace(/[^A-Z2-7]/g, ''); let bits = 0, val = 0; const out = []; for (const ch of clean) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); }
export function totp(secret, step = Math.floor(Date.now() / 30000)) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', b32decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
/** يعيد رقم الخطوة المطابقة (±1 نافذة) أو null */
function matchStep(secret, code) {
  const c = String(code || '').replace(/\D/g, ''); if (c.length !== 6) return null;
  const s = Math.floor(Date.now() / 30000);
  for (const d of [0, -1, 1]) if (crypto.timingSafeEqual(Buffer.from(totp(secret, s + d)), Buffer.from(c))) return s + d;
  return null;
}
const hashRc = (c) => crypto.createHash('sha256').update(String(c).toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');
const newRecovery = () => Array.from({ length: 10 }, () => { const r = crypto.randomBytes(5).toString('hex').toUpperCase(); return `${r.slice(0, 4)}-${r.slice(4, 8)}`; });

export const PLATFORM_ROLES = ['platform_admin', 'platform_ops', 'platform_reviewer', 'platform_support'];
export function flag(keyName, def) { const r = q.get('SELECT value_json FROM platform_flags WHERE key = ?', keyName); try { return r ? JSON.parse(r.value_json) : def; } catch { return def; } }
export function setFlag(ctx, keyName, value) {
  const before = flag(keyName, null);
  q.run('INSERT INTO platform_flags(key,value_json,updated_by,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at', keyName, JSON.stringify(value), ctx?.userId || null, now());
  audit(ctx, 'platform.flag', 'flag', keyName, { before, after: value });
}

export const twoFaOf = (userId) => q.get('SELECT * FROM user_2fa WHERE user_id = ?', userId);
export const twoFaEnabled = (userId) => !!twoFaOf(userId)?.enabled;
/** هل يُلزَم هذا الدور بالتحقق بخطوتين؟ */
// في الإنتاج: الإلزام لموظفي هجوم مفعّل افتراضيًا ما لم يُطفئه الأدمن صراحة
export const platformDefault = () => process.env.FUELAPP_ENV === 'production';
export function required(role) {
  if (PLATFORM_ROLES.includes(role)) return !!flag('security.require_2fa_platform', platformDefault());
  if (['client_admin', 'carrier_admin'].includes(role)) return !!flag('security.require_2fa_company_admins', false);
  return false;
}

/** بدء تفعيل التحقق: سر جديد غير مفعّل + رابط otpauth لعرضه كـQR */
export async function setupStart(ctx) {
  const ex = twoFaOf(ctx.userId); if (ex?.enabled) throw new HttpError(409, 'التحقق بخطوتين مفعّل مسبقًا');
  const secret = b32encode(crypto.randomBytes(20));
  q.run('INSERT INTO user_2fa(user_id,secret_enc,enabled) VALUES (?,?,0) ON CONFLICT(user_id) DO UPDATE SET secret_enc = excluded.secret_enc, enabled = 0', ctx.userId, encrypt(secret));
  const label = encodeURIComponent(`هجوم:${ctx.email}`);
  const uri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent('Hojoom')}&algorithm=SHA1&digits=6&period=30`;
  const QR = await import('qrcode');
  return { secret, uri, qr_svg: await QR.toString(uri, { type: 'svg', margin: 1 }) };
}
export function setupConfirm(ctx, code) {
  const r = twoFaOf(ctx.userId); if (!r) throw new HttpError(400, 'ابدأ التفعيل أولًا');
  if (r.enabled) throw new HttpError(409, 'مفعّل مسبقًا');
  const step = matchStep(decrypt(r.secret_enc), code); if (step == null) throw new HttpError(400, 'الرمز غير صحيح — تأكد من وقت الجوال وأعد المحاولة');
  const codes = newRecovery();
  q.run('UPDATE user_2fa SET enabled = 1, enabled_at = ?, last_step = ?, recovery_json = ? WHERE user_id = ?', now(), step, JSON.stringify(codes.map(hashRc)), ctx.userId);
  if (ctx.token) q.run('UPDATE sessions SET restricted = NULL, mfa = 1 WHERE token = ?', ctx.token);
  audit(ctx, 'security.2fa.enable', 'user', ctx.userId);
  return { ok: true, recovery_codes: codes };
}
export function regenerateRecovery(ctx, code) {
  const r = twoFaOf(ctx.userId); if (!r?.enabled) throw new HttpError(400, 'التحقق بخطوتين غير مفعّل');
  verifyCode(ctx.userId, code);
  const codes = newRecovery(); q.run('UPDATE user_2fa SET recovery_json = ? WHERE user_id = ?', JSON.stringify(codes.map(hashRc)), ctx.userId);
  audit(ctx, 'security.2fa.recovery_regenerated', 'user', ctx.userId); return { ok: true, recovery_codes: codes };
}
export function disable(ctx, code, targetUserId) {
  const self = !targetUserId || targetUserId === ctx.userId;
  if (!self && !ctx.can('platform.staff')) throw new HttpError(403, 'تعطيل التحقق لمستخدم آخر لمدير هجوم فقط');
  const uidT = self ? ctx.userId : targetUserId;
  if (self) { if (required(ctx.role)) throw new HttpError(409, 'التحقق بخطوتين إلزامي لدورك — لا يمكن تعطيله'); verifyCode(uidT, code); }
  // تعطيله لمستخدم آخر: يتطلب رمز التحقق الحالي للمدير نفسه (إن كان مفعّلًا لديه)
  else if (twoFaEnabled(ctx.userId)) { if (!String(code || '').trim()) throw new HttpError(401, 'أدخل رمز التحقق بخطوتين الخاص بك لتأكيد التعطيل', { code: '2fa_step_up' }); verifyCode(ctx.userId, code); }
  q.run('DELETE FROM user_2fa WHERE user_id = ?', uidT);
  audit(ctx, 'security.2fa.disable', 'user', uidT, { by_admin: !self });
  return { ok: true };
}
/** التحقق من رمز التطبيق أو رمز استرداد (يُستهلك مرة واحدة)؛ يمنع إعادة استخدام نفس الرمز */
export function verifyCode(userId, code) {
  const r = twoFaOf(userId); if (!r?.enabled) throw new HttpError(400, 'التحقق بخطوتين غير مفعّل');
  const c = String(code || '').trim();
  if (/^\d{6}$/.test(c.replace(/\s/g, ''))) {
    const step = matchStep(decrypt(r.secret_enc), c);
    if (step == null) throw new HttpError(401, 'رمز التحقق غير صحيح');
    if (r.last_step != null && step <= r.last_step) throw new HttpError(401, 'هذا الرمز استُخدم — انتظر الرمز التالي');
    q.run('UPDATE user_2fa SET last_step = ? WHERE user_id = ?', step, userId);
    return { method: 'totp' };
  }
  const list = JSON.parse(r.recovery_json || '[]'); const h = hashRc(c); const i = list.indexOf(h);
  if (i < 0) throw new HttpError(401, 'رمز التحقق غير صحيح');
  list.splice(i, 1); q.run('UPDATE user_2fa SET recovery_json = ? WHERE user_id = ?', JSON.stringify(list), userId);
  return { method: 'recovery', remaining: list.length };
}
export function status(ctx) {
  const r = twoFaOf(ctx.userId);
  return { enabled: !!r?.enabled, enabled_at: r?.enabled_at || null, recovery_remaining: r?.enabled ? JSON.parse(r.recovery_json || '[]').length : 0, required: required(ctx.role), restricted: ctx.restricted || null };
}
/** تحدٍّ مؤقت بعد كلمة المرور (5 دقائق، 5 محاولات) */
export function challenge(userId, membershipId) {
  const id = crypto.randomBytes(24).toString('hex');
  q.run('INSERT INTO login_challenges(id,user_id,membership_id,expires_at) VALUES (?,?,?,?)', id, userId, membershipId, new Date(Date.now() + 5 * 60e3).toISOString());
  return id;
}
export function consumeChallenge(id, code) {
  const c = q.get('SELECT * FROM login_challenges WHERE id = ?', id);
  if (!c || c.expires_at < now()) throw new HttpError(401, 'انتهت مهلة الدخول — أعد إدخال البريد وكلمة المرور');
  if (c.attempts >= 5) { q.run('DELETE FROM login_challenges WHERE id = ?', id); throw new HttpError(429, 'محاولات كثيرة — أعد تسجيل الدخول'); }
  try { const r = verifyCode(c.user_id, code); q.run('DELETE FROM login_challenges WHERE id = ?', id); return { ...c, ...r }; }
  catch (e) { q.run('UPDATE login_challenges SET attempts = attempts + 1 WHERE id = ?', id); throw e; }
}
/** حالة التحقق للموظفين (لصفحة أمان الإدارة) */
export function staffOverview() {
  return q.all(`SELECT u.id, u.name, u.email, m.role, f.enabled, f.enabled_at FROM memberships m JOIN users u ON u.id = m.user_id LEFT JOIN user_2fa f ON f.user_id = u.id
    WHERE m.active = 1 AND m.role IN (${PLATFORM_ROLES.map(() => '?').join(',')}) GROUP BY u.id ORDER BY u.name`, ...PLATFORM_ROLES).map((x) => ({ ...x, enabled: !!x.enabled }));
}
export const SETUP_ALLOWED = /^\/(me|security\/2fa\/(status|setup|confirm)|auth\/logout|demo\/config|lookups|notifications)/;
export { uid };
