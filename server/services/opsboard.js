// لوحة الطوارئ لإدارة هجوم: صحة الخادم لحظيًا، نبض المهام الدورية، الأخطاء، ما يحتاج تدخل، ومفاتيح الطوارئ
import { monitorEventLoopDelay } from 'node:perf_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { q, now, HttpError, redactUrl } from '../db.js';
import { flag, setFlag } from './security.js';

const loop = monitorEventLoopDelay({ resolution: 20 }); loop.enable();
const STARTED = Date.now();

/** تشغيل مهمة دورية مع تسجيل نبضها (آخر تشغيل، آخر نجاح، آخر خطأ، المدة) */
export function runJob(name, label, intervalMs, fn, { delay } = {}) {
  q.run('INSERT INTO job_runs(name,label,interval_s) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET label = excluded.label, interval_s = excluded.interval_s', name, label, Math.round(intervalMs / 1000));
  const run = async () => {
    const t0 = Date.now(); q.run('UPDATE job_runs SET last_start = ?, runs = runs + 1 WHERE name = ?', now(), name);
    try { await fn(); q.run('UPDATE job_runs SET last_end = ?, last_ok = ?, last_ms = ? WHERE name = ?', now(), now(), Date.now() - t0, name); }
    catch (e) { console.error(label + ':', e.message); q.run('UPDATE job_runs SET last_end = ?, last_error = ?, last_error_at = ?, failures = failures + 1, last_ms = ? WHERE name = ?', now(), String(e.message).slice(0, 500), now(), Date.now() - t0, name); }
  };
  if (delay != null) setTimeout(run, delay);
  return setInterval(run, intervalMs);
}
export function captureError(req, err, status) {
  try { q.run('INSERT INTO server_errors(method,path,status,message,stack,user_id,company_id) VALUES (?,?,?,?,?,?,?)', req.method, redactUrl(req.originalUrl).slice(0, 300), status, String(err.message || err).slice(0, 500), String(err.stack || '').split('\n').slice(0, 6).join('\n'), req.ctx?.userId || null, req.ctx?.companyId || null); } catch { /* */ }
}

export const FLAGS = {
  'messages.paused': { label: 'إيقاف إرسال واتساب والإيميل', hint: 'تُحفظ الرسائل بالطابور وتُرسل عند الاستئناف', type: 'bool' },
  'ai.paused': { label: 'إيقاف الذكاء الاصطناعي', hint: 'يعمل المحرك القاعدي المجاني بدلًا منه', type: 'bool' },
  'orders.paused': { label: 'إيقاف استقبال طلبات نقل جديدة', hint: 'يظهر للعميل سبب الإيقاف؛ الرحلات الجارية تستمر', type: 'bool' },
  'tracking.sim_paused': { label: 'إيقاف محاكاة التتبع (النسخة التجريبية)', type: 'bool' },
  'maintenance.read_only': { label: 'وضع الصيانة: عرض فقط', hint: 'يوقف أي تعديل للمستخدمين عدا إدارة هجوم', type: 'bool' },
  'maintenance.banner': { label: 'شريط تنبيه لكل المستخدمين', type: 'text' },
  'maintenance.message': { label: 'رسالة وضع الصيانة', type: 'text' },
};
export function flags() { return Object.entries(FLAGS).map(([key, f]) => ({ key, ...f, value: flag(key, f.type === 'bool' ? false : null), meta: q.get('SELECT updated_at, (SELECT name FROM users WHERE id = updated_by) by_name FROM platform_flags WHERE key = ?', key) || null })); }
export function updateFlag(ctx, key, value) {
  if (!ctx.can('platform.admin')) throw new HttpError(403, 'مفاتيح الطوارئ لمدير هجوم');
  const f = FLAGS[key]; if (!f) throw new HttpError(404, 'مفتاح غير معروف');
  setFlag(ctx, key, f.type === 'bool' ? !!value : (String(value || '').trim() || null));
  return { ok: true };
}

const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();
/** البنود التي تحتاج تدخل — كل بند برابط يفتح سجلاته */
function interventions() {
  const t = now(); const items = [];
  const add = (key, label, n, link, tone = 'warn', hint) => items.push({ key, label, count: n, link, tone: n ? tone : 'good', hint });
  add('stuck_assign', 'رحلات تجاوزت موعدها ولم تبدأ', q.get(`SELECT COUNT(*) n FROM trips WHERE status IN ('awaiting_acceptance','awaiting_assignment','assigned') AND planned_start < ?`, hoursAgo(2)).n, '/admin/search?kind=trips&status=late', 'bad', 'موعد البدء مضى بأكثر من ساعتين');
  add('stuck_moving', 'رحلات جارية بلا تحديث 6 ساعات', q.get(`SELECT COUNT(*) n FROM trips t WHERE t.status IN ('to_loading','at_loading','loaded','to_delivery','at_site') AND COALESCE((SELECT MAX(captured_at) FROM trip_events e WHERE e.trip_id = t.id), t.assigned_at, t.created_at) < ?`, hoursAgo(6)).n, '/admin/search?kind=trips', 'bad');
  add('topups', 'شحنات محفظة بانتظار المطابقة +24 ساعة', q.get("SELECT COUNT(*) n FROM wallet_topups WHERE status = 'pending' AND created_at < ?", hoursAgo(24)).n, '/admin/queues?kind=topup');
  add('auth', 'تفويضات أرامكو بانتظار المراجعة', q.get("SELECT COUNT(*) n FROM aramco_authorizations WHERE status = 'pending'").n, '/admin/queues?kind=aramco_auth');
  add('docs', 'وثائق شركات بانتظار المراجعة', q.get("SELECT COUNT(*) n FROM company_documents WHERE status = 'pending'").n, '/admin/queues?kind=company_doc');
  add('tickets', 'تذاكر دعم بلا رد +24 ساعة', q.get("SELECT COUNT(*) n FROM support_tickets WHERE status IN ('new','in_progress') AND first_response_at IS NULL AND created_at < ?", hoursAgo(24)).n, '/admin/support-inbox', 'bad');
  add('msg_failed', 'رسائل واتساب/إيميل فشلت (24 ساعة)', q.get("SELECT COUNT(*) n FROM messages WHERE status = 'failed' AND created_at > ?", hoursAgo(24)).n, '/admin/messaging?tab=log&status=failed', 'bad');
  add('msg_queue', 'رسائل عالقة بالطابور +15 دقيقة', q.get("SELECT COUNT(*) n FROM messages WHERE status = 'queued' AND COALESCE(not_before, created_at) < ?", new Date(Date.now() - 15 * 60e3).toISOString()).n, '/admin/messaging?tab=log&status=queued');
  add('trackers', 'أجهزة تتبع منقطعة التحديث', q.get("SELECT COUNT(*) n FROM tracking_devices d WHERE d.status = 'active' AND EXISTS (SELECT 1 FROM tracking_links l WHERE l.device_id = d.id AND l.linked_to IS NULL) AND (d.last_contact_at IS NULL OR d.last_contact_at < datetime('now', '-' || d.stale_after_min || ' minutes'))").n, '/admin/tracking');
  add('errors', 'أخطاء خادم (24 ساعة)', q.get('SELECT COUNT(*) n FROM server_errors WHERE at > ?', hoursAgo(24)).n, '#errors', 'bad');
  add('jobs', 'مهام دورية متعطلة', jobs().filter((j) => j.state !== 'ok').length, '#jobs', 'bad');
  return items;
}
export function jobs() {
  return q.all('SELECT * FROM job_runs ORDER BY name').map((j) => {
    const late = j.last_start ? Date.now() - new Date(j.last_start) > j.interval_s * 1000 * 3 + 120e3 : Date.now() - STARTED > j.interval_s * 1000 * 3 + 120e3;
    const failing = j.last_error_at && (!j.last_ok || j.last_error_at > j.last_ok);
    return { ...j, state: failing ? 'failing' : late ? 'late' : 'ok' };
  });
}
export function board(ctx) {
  if (!ctx.can('platform.view')) throw new HttpError(403, 'غير مصرح');
  const t0 = process.hrtime.bigint(); q.get('SELECT COUNT(*) FROM companies'); const dbMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const mem = process.memoryUsage();
  const health = { db_ms: Math.round(dbMs * 100) / 100, loop_p99_ms: Math.round(loop.percentile(99) / 1e6), loop_mean_ms: Math.round(loop.mean / 1e6 * 10) / 10, rss_mb: Math.round(mem.rss / 1048576), heap_mb: Math.round(mem.heapUsed / 1048576), uptime_min: Math.round((Date.now() - STARTED) / 60000), node: process.version, sessions_24h: q.get('SELECT COUNT(*) n FROM login_sessions WHERE started_at > ?', hoursAgo(24)).n };
  loop.reset();
  const alerts = [];
  if (health.loop_p99_ms > 150) alerts.push({ tone: 'bad', text: `ضغط على المعالج: تأخر p99 = ${health.loop_p99_ms} مللي ثانية` });
  if (health.rss_mb > 450) alerts.push({ tone: 'warn', text: `استهلاك الذاكرة مرتفع: ${health.rss_mb} MB` });
  for (const j of jobs()) if (j.state !== 'ok') alerts.push({ tone: 'bad', text: `المهمة «${j.label}» ${j.state === 'late' ? 'متأخرة عن موعدها' : 'تفشل'}${j.last_error ? ': ' + j.last_error : ''}` });
  return { at: now(), health, alerts, interventions: interventions(), jobs: jobs(), flags: flags(), errors: q.all('SELECT * FROM server_errors ORDER BY id DESC LIMIT 30'), can_edit: ctx.can('platform.admin') };
}
/** فحص صحة عام لمراقب خارجي (UptimeRobot / GitHub Actions) — بلا بيانات حساسة */
export function health() {
  const t0 = Date.now(); q.get('SELECT 1'); const stale = jobs().filter((j) => j.state !== 'ok').map((j) => j.name);
  return { ok: !stale.length, db_ms: Date.now() - t0, jobs_failing: stale, at: now() };
}
/**
 * فحص عميق للمراقبة الخارجية والتنبيه (يعيد 503 عند الخلل): القاعدة، المهام الدورية، عمر آخر نسخة احتياطية،
 * إمكانية الكتابة في مجلد المرفقات، أخطاء الخادم الأخيرة، ورسائل واتساب/الإيميل الفاشلة. بلا بيانات حساسة.
 */
export function deepHealth() {
  const base = health(); const checks = {};
  checks.database = { ok: true, ms: base.db_ms };
  checks.jobs = { ok: !base.jobs_failing.length, failing: base.jobs_failing };
  const bdir = process.env.FUELAPP_BACKUP_DIR_RESOLVED;
  if (process.env.FUELAPP_BACKUPS === 'off' || !bdir) checks.backup = { ok: true, skipped: true };
  else {
    let last = null; try { last = fs.readdirSync(bdir).filter((f) => /^fuelapp-.*\.db$/.test(f)).map((f) => fs.statSync(path.join(bdir, f)).mtimeMs).sort().pop() || null; } catch { /* لا يوجد مجلد بعد */ }
    const age = last ? (Date.now() - last) / 3600e3 : null; const up = (Date.now() - STARTED) / 3600e3;
    checks.backup = { ok: age != null ? age < 30 : up < 2, last_age_h: age == null ? null : Math.round(age * 10) / 10 };
  }
  try { const dir = process.env.FUELAPP_UPLOADS || path.join(process.cwd(), 'uploads'); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, '.health-probe'); fs.writeFileSync(f, String(Date.now())); fs.rmSync(f); checks.uploads = { ok: true }; }
  catch (e) { checks.uploads = { ok: false, error: e.code || 'write_failed' }; }
  const errs = q.get('SELECT COUNT(*) n FROM server_errors WHERE at > ?', new Date(Date.now() - 15 * 60e3).toISOString()).n;
  checks.server_errors = { ok: errs < 10, last_15m: errs };
  const failed = q.get("SELECT COUNT(*) n FROM messages WHERE status = 'failed' AND created_at > ?", new Date(Date.now() - 3600e3).toISOString()).n;
  checks.integrations = { ok: failed < 10, messages_failed_1h: failed };
  const ok = Object.values(checks).every((c) => c.ok);
  return { ok, checks, at: now() };
}
