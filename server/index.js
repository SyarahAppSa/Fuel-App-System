import fs from 'node:fs';
import path from 'node:path';
import { openDb, q, getDb, uid } from './db.js';
import { createApp } from './app.js';
import { seedDemo } from './seed.js';
import { hashPassword } from './auth.js';
import * as Jobs from './services/opsboard.js';
import * as Sec from './services/security.js';

const dbFile = process.env.FUELAPP_DB || path.join(process.cwd(), 'data', 'fuelapp.db');
openDb(dbFile);

// بيئة التشغيل (FUELAPP_ENV=production): لا تُزرع بيانات العرض أبدًا ولو لم يُضبط FUELAPP_SEED_DEMO
const PROD = process.env.FUELAPP_ENV === 'production';
if (!q.get('SELECT 1 FROM companies LIMIT 1')) {
  if (process.env.FUELAPP_SEED_DEMO === '0' || PROD) {
    // تشغيل فعلي: قاعدة فارغة + حساب إدارة واحد من متغيرات البيئة
    const email = (process.env.FUELAPP_ADMIN_EMAIL || '').toLowerCase().trim();
    const pw = process.env.FUELAPP_ADMIN_PASSWORD || '';
    if (!email || pw.length < 10) { console.error('للتشغيل الفعلي اضبط FUELAPP_ADMIN_EMAIL وFUELAPP_ADMIN_PASSWORD (10 أحرف على الأقل)'); process.exit(1); }
    const u = uid('usr_');
    q.run("INSERT INTO companies(id,type,name_ar,name_en,city,status,is_demo,settings_json) VALUES ('co_fuelapp','platform','هجوم','Hojoom','الرياض','approved',0,'{\"commission_pct\":3}')");
    q.run('INSERT INTO users(id,name,email,password_hash) VALUES (?,?,?,?)', u, 'إدارة هجوم', email, hashPassword(pw));
    q.run("INSERT INTO memberships(id,user_id,company_id,role) VALUES (?,?,'co_fuelapp','platform_admin')", uid('mem_'), u);
    for (const l of [['lp_ryd', 'RBP', 'محطة توزيع الرياض', 'الرياض'], ['lp_dmm', 'DBP', 'محطة توزيع الدمام', 'الدمام'], ['lp_jed', 'JBP', 'محطة توزيع جدة', 'جدة'], ['lp_qsm', 'QBP', 'محطة توزيع القصيم', 'بريدة']])
      q.run('INSERT INTO loading_points(id,code,name,city) VALUES (?,?,?,?)', ...l);
    console.log('قاعدة تشغيل فعلي جديدة — حساب الإدارة:', email);
  } else {
    console.log('قاعدة بيانات فارغة — إنشاء البيانات التجريبية...');
    await seedDemo();
    q.run('DELETE FROM sessions');
  }
}

// ترحيل بيانات قائمة: كود تفعيل لكل سائق بلا كود، وتاريخ إضافة للسجلات القديمة
{
  const { randomInt } = await import('node:crypto');
  for (const d of q.all('SELECT id, company_id FROM drivers WHERE activation_code IS NULL')) {
    let c; do c = String(randomInt(100000, 1000000)); while (q.get('SELECT 1 FROM drivers WHERE company_id = ? AND activation_code = ?', d.company_id, c));
    q.run('UPDATE drivers SET activation_code = ? WHERE id = ?', c, d.id);
  }
  q.run("UPDATE drivers SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE created_at IS NULL");
  q.run("UPDATE vehicles SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE created_at IS NULL");
  // نسخة العرض فقط: أمر شراء تجريبي إن لم يوجد (للقواعد التي أنشئت قبل الميزة)
  if (!PROD && q.get("SELECT 1 FROM companies WHERE id = 'co_cli1' AND is_demo = 1") && !q.get('SELECT 1 FROM purchase_orders LIMIT 1')) {
    const { seedPurchaseOrders } = await import('./seed.js'); seedPurchaseOrders();
  }
  // نسخة العرض فقط: صهريج ورحلات توزيع تجريبية إن لم توجد
  if (!PROD && q.get("SELECT 1 FROM companies WHERE id = 'co_cli1' AND is_demo = 1") && !q.get('SELECT 1 FROM dist_trips LIMIT 1')) {
    try { const { seedDistribution } = await import('./seed.js'); seedDistribution(); } catch (e) { console.error('بيانات رحلات التوزيع التجريبية:', e.message); }
  }
  // التتبع: نطاقات نقاط التحميل دائمًا، وأجهزة المحاكاة في النسخة التجريبية فقط
  { const T = await import('./services/tracking.js'); T.ensureLoadingFences();
    const sim = await import('./services/tracksim.js');
    const demo = !PROD && !!q.get("SELECT 1 FROM companies WHERE id = 'co_cli1' AND is_demo = 1");
    if (demo) sim.seedTracking();
    Jobs.runJob('tracking_stale', 'فحص انقطاع التتبع', 60_000, () => T.checkStale());
    if (demo || process.env.FUELAPP_TRACKING_SIM === '1') Jobs.runJob('tracking_sim', 'محاكاة التتبع', 15_000, () => { if (!Sec.flag('tracking.sim_paused', false)) sim.tick(); });
  }
  // العمليات التشغيلية: تفعيل الإيقافات المجدولة وتنبيهات قرب العودة كل دقيقة، وبيانات العرض
  { const O = await import('./services/opstatus.js');
    if (!PROD && q.get("SELECT 1 FROM companies WHERE id = 'co_car1' AND is_demo = 1")) { const { DEMO_PASSWORD } = await import('./seed.js'); O.seedDemoOps(DEMO_PASSWORD); }
    Jobs.runJob('ops_tick', 'العمليات التشغيلية: الإيقافات المجدولة وتنبيهات العودة', 60_000, () => O.tick());
  }
  // العُهد والطلبات والموافقات: تنبيهات التأخر وانتهاء العقود، وبيانات العرض
  { const X = await import('./services/cx.js');
    if (!PROD && q.get("SELECT 1 FROM companies WHERE id = 'co_cli1' AND is_demo = 1")) { const { DEMO_PASSWORD } = await import('./seed.js'); X.seedDemo(DEMO_PASSWORD, hashPassword); }
    Jobs.runJob('cx_tick', 'العُهد والطلبات: تأخر الموافقات وانتهاء العقود', 300_000, () => X.tick());
  }
  // نسخة العرض فقط: موظف دعم تجريبي
  if (!PROD && q.get("SELECT 1 FROM companies WHERE id = 'co_fuelapp' AND is_demo = 1") && !q.get("SELECT 1 FROM users WHERE email = 'support1@fuelapp.demo'")) {
    const { DEMO_PASSWORD } = await import('./seed.js');
    const id = uid('usr_'); q.run('INSERT INTO users(id,name,email,phone,password_hash) VALUES (?,?,?,?,?)', id, 'سارة القحطاني', 'support1@fuelapp.demo', '0590000002', hashPassword(DEMO_PASSWORD));
    q.run("INSERT INTO memberships(id,user_id,company_id,role) VALUES (?,?, 'co_fuelapp', 'platform_support')", uid('mem_'), id);
  }
  // نسخة العرض فقط: أرصدة المعدات التجريبية
  if (!PROD && q.get("SELECT 1 FROM companies WHERE id = 'co_cli1' AND is_demo = 1") && !q.get('SELECT 1 FROM asset_balance_moves LIMIT 1')) {
    try { const { seedBalances } = await import('./seed.js'); seedBalances(); } catch (e) { console.error('أرصدة المعدات التجريبية:', e.message); }
  }
  // نسخة العرض فقط: رقم ضريبي تجريبي للمنصة حتى تظهر الفاتورة الضريبية ورمزها كاملة
  if (!PROD) q.run("UPDATE companies SET vat_number = '310000000000003' WHERE id = 'co_fuelapp' AND is_demo = 1 AND vat_number IS NULL");
}

// نسخة احتياطية يومية متسقة (VACUUM INTO) بجانب قاعدة البيانات، مع الاحتفاظ بآخر 14 نسخة
const backupDir = process.env.FUELAPP_BACKUPS || path.join(path.dirname(dbFile), 'backups');
process.env.FUELAPP_BACKUP_DIR_RESOLVED = backupDir;
function backup() {
  try {
    fs.mkdirSync(backupDir, { recursive: true });
    const name = `fuelapp-${new Date().toISOString().slice(0, 10)}.db`;
    const target = path.join(backupDir, name);
    if (fs.existsSync(target)) return;
    getDb().exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    const old = fs.readdirSync(backupDir).filter((f) => f.startsWith('fuelapp-') && f.endsWith('.db')).sort().reverse().slice(14);
    for (const f of old) fs.rmSync(path.join(backupDir, f), { force: true });
    console.log('نسخة احتياطية:', name);
  } catch (e) { console.error('فشل النسخ الاحتياطي:', e.message); throw e; } // يُسجَّل فشل المهمة فيظهر في الفحص العميق والتنبيه
}
if (process.env.FUELAPP_BACKUPS !== 'off') Jobs.runJob('backup', 'النسخ الاحتياطي', 6 * 3600_000, () => backup(), { delay: 60_000 });

// تذكير الطلبات المتكررة المستحقة (كل ساعة، والتنبيه لا يتكرر لنفس الموعد)
import('./services/operations.js').then((Ops) => Jobs.runJob('recurring', 'تذكير الطلبات المتكررة', 3600_000, () => Ops.notifyDueRecurring(), { delay: 30_000 }));
// القنوات الخارجية والنمو
{ const Msg = await import('./services/messaging.js'); const G = await import('./services/growth.js');
  Jobs.runJob('messages', 'إرسال واتساب والإيميل', 15_000, () => Msg.tick());
  Jobs.runJob('notifications_fanout', 'توزيع إشعارات خدمة .NET على القنوات', 15_000, () => Msg.fanoutPending());
  Jobs.runJob('activation', 'تذكيرات تفعيل العملاء', 3600_000, () => G.remindTick(), { delay: 60_000 });
  Jobs.runJob('referral_rewards', 'صرف مكافآت الدعوة', 3600_000, () => G.rewardTick(), { delay: 90_000 });
  q.run("DELETE FROM login_challenges WHERE expires_at < ?", new Date().toISOString());
}

const port = Number(process.env.PORT || 3000);
createApp().listen(port, () => {
  console.log(`هجوم يعمل على http://localhost:${port} — البيانات: ${dbFile}`);
  // نسخة العرض فقط: تعبئة كل الشاشات ببيانات تجريبية (مرة لكل إصدار من التعبئة)
  if (!PROD && process.env.FUELAPP_DEMO_FILL !== 'off' && q.get("SELECT 1 FROM companies WHERE id = 'co_cli1' AND is_demo = 1")) setTimeout(async () => {
    try {
      const F = await import('./demo-fill.js');
      if (Number(Sec.flag('demo.fill_version', 0)) >= F.FILL_VERSION) return;
      const log = await F.fillDemo(`http://127.0.0.1:${port}`);
      Sec.setFlag(null, 'demo.fill_version', F.FILL_VERSION);
      console.log('تعبئة بيانات العرض:\n' + log.join('\n'));
    } catch (e) { console.error('تعبئة بيانات العرض:', e.message); }
  }, 3000);
});
