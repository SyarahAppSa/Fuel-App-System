// مسارات: الأمان (التحقق بخطوتين)، لوحة الطوارئ، القنوات وروابط الاعتماد، الذكاء الاصطناعي، مساعد الدعم، النمو، طوابير العمل
import { requireAuth, requireCap } from '../auth.js';
import { HttpError } from '../db.js';
import * as Sec from '../services/security.js';
import * as Board from '../services/opsboard.js';
import * as Msg from '../services/messaging.js';
import * as AI from '../services/ai.js';
import * as SAI from '../services/supportai.js';
import * as G from '../services/growth.js';
import * as Qs from '../services/queues.js';
import { h, C, CK, sendXlsx } from './_http.js';

const V = [requireAuth, requireCap('platform.view')];
const VS = [requireAuth, requireCap('platform.view', 'platform.support')];
const A = [requireAuth, requireCap('platform.admin')];

export default function register(api) {
  /* الأمان */
  api.get('/security/2fa/status', requireAuth, h((req) => Sec.status(req.ctx)));
  api.post('/security/2fa/setup', requireAuth, h((req) => Sec.setupStart(req.ctx)));
  api.post('/security/2fa/confirm', requireAuth, h((req) => Sec.setupConfirm(req.ctx, req.body?.code)));
  api.post('/security/2fa/recovery', requireAuth, h((req) => Sec.regenerateRecovery(req.ctx, req.body?.code)));
  api.post('/security/2fa/disable', requireAuth, h((req) => Sec.disable(req.ctx, req.body?.code, req.body?.user_id)));
  api.get('/admin/security', V, h(() => ({ staff: Sec.staffOverview(), require_platform: !!Sec.flag('security.require_2fa_platform', Sec.platformDefault()), require_company_admins: !!Sec.flag('security.require_2fa_company_admins', false) })));
  api.put('/admin/security/policy', A, h((req) => {
    if (req.body.require_platform != null) Sec.setFlag(req.ctx, 'security.require_2fa_platform', !!req.body.require_platform);
    if (req.body.require_company_admins != null) Sec.setFlag(req.ctx, 'security.require_2fa_company_admins', !!req.body.require_company_admins);
    return { ok: true };
  }));
  /* الصحة ولوحة الطوارئ */
  // /health البسيط (في core.js) لفحص المنصة المستضيفة؛ هذا الفحص العميق للمراقبة الخارجية والتنبيه
  api.get('/health/deep', h((_req, res) => { const r = Board.deepHealth(); res.status(r.ok ? 200 : 503); res.setHeader('Cache-Control', 'no-store'); return r; }));
  api.get('/admin/ops-board', V, h((req) => Board.board(req.ctx)));
  api.put('/admin/ops-board/flags/:key', A, h((req) => Board.updateFlag(req.ctx, req.params.key, req.body?.value)));
  /* القنوات */
  api.get('/admin/integrations/:key', V, h((req) => Msg.integration(req.ctx, req.params.key)));
  api.put('/admin/integrations/:key', A, h((req) => Msg.saveIntegration(req.ctx, req.params.key, req.body || {})));
  api.post('/admin/integrations/:key/test', A, h((req) => Msg.testIntegration(req.ctx, req.params.key)));
  api.get('/admin/messages', V, h((req) => ({ ...Msg.log(req.ctx, req.query), public_url: Msg.publicUrl() })));
  api.post('/admin/messages/:id/retry', A, h((req) => Msg.retry(req.ctx, req.params.id)));
  api.put('/admin/messaging/public-url', A, h((req) => { const u = String(req.body?.url || '').trim(); if (u && !/^https?:\/\/[^\s]+$/.test(u)) throw new HttpError(400, 'رابط غير صالح'); Sec.setFlag(req.ctx, 'public_url', u || null); return { ok: true, url: Msg.publicUrl() }; }));
  api.get('/me/notify-prefs', requireAuth, h((req) => Msg.prefs(req.ctx.userId)));
  api.put('/me/notify-prefs', requireAuth, h((req) => Msg.savePrefs(req.ctx, req.body || {})));
  api.get('/webhooks/whatsapp', h((req, res) => { res.type('text').send(Msg.webhookVerify(req.query)); }));
  api.post('/webhooks/whatsapp', h((req) => Msg.webhookReceive(req)));
  api.get('/public/action/:token', h((req) => Msg.actionView(req.params.token)));
  api.post('/public/action/:token', h((req) => Msg.actionDo(req.params.token, req.body || {})));
  /* الذكاء الاصطناعي */
  api.get('/admin/ai', V, h((req) => AI.costs(req.ctx, req.query)));
  api.put('/admin/ai/cap', A, h((req) => AI.setCap(req.ctx, req.body?.usd)));
  api.get('/admin/tickets/:id/ai', VS, h((req) => SAI.analyze(req.ctx, req.params.id, { refresh: req.query.refresh === '1' })));
  api.get('/admin/support/metrics', VS, h(() => SAI.metrics()));
  /* النمو */
  api.get('/admin/funnel', V, h((req) => G.funnel(req.ctx, req.query)));
  api.get('/admin/activation', V, h((req) => G.activation(req.ctx)));
  api.get('/admin/revenue', [requireAuth, requireCap('platform.finance')], h(async (req, res) => {
    const r = G.revenue(req.ctx, req.query);
    if (req.query.format !== 'xlsx') return r;
    await sendXlsx(res, `إيرادات هجوم ${r.range.from} - ${r.range.to}`, [
      { name: 'الفواتير', title: 'إيرادات هجوم', note: `الفترة ${r.range.from} ← ${r.range.to} | رسوم المنصة ${r.kpis.fee_halalas / 100} ر.س | النقل ${r.kpis.gmv_halalas / 100} ر.س`,
        columns: [['number', 'الفاتورة'], ['issued_at', 'الإصدار', 'dt'], ['client_name', 'العميل'], ['carrier_name', 'الناقل'], ['transport_halalas', 'أجرة النقل', 'sar'], ['platform_fee_halalas', 'رسوم المنصة', 'sar'], ['discount_halalas', 'الخصم', 'sar'], ['vat_halalas', 'الضريبة', 'sar'], ['total_halalas', 'الإجمالي', 'sar'], ['paid_halalas', 'المدفوع', 'sar'], ['status', 'الحالة'], ['pm', 'طريقة الدفع']], rows: r.rows },
      { name: 'حسب العميل', columns: [['label', 'العميل'], ['n', 'الفواتير'], ['gmv', 'النقل', 'sar'], ['fee', 'رسوم المنصة', 'sar']], rows: r.by_client },
      { name: 'يومي', columns: [['day', 'اليوم'], ['n', 'الفواتير'], ['gmv', 'النقل', 'sar'], ['fee', 'رسوم المنصة', 'sar']], rows: r.daily },
    ]);
  }));
  api.get('/admin/promos', V, h((req) => G.promos(req.ctx)));
  api.post('/admin/promos', A, h((req) => G.savePromo(req.ctx, req.body || {})));
  api.put('/admin/promos/:id', A, h((req) => G.savePromo(req.ctx, req.body || {}, req.params.id)));
  api.get('/admin/referrals', V, h((req) => G.referralsAdmin(req.ctx)));
  api.put('/admin/referrals/settings', A, h((req) => G.saveRefSettings(req.ctx, req.body || {})));
  api.post('/public/ref/:code/visit', h((req) => G.visit(req.params.code, req.body?.visitor)));
  api.get('/promos/check', ...C, h((req) => G.checkPromo(req.ctx.companyId, req.query.code)));
  api.get('/referrals', ...CK, h((req) => { if (!['client_admin', 'carrier_admin'].includes(req.ctx.role)) throw new HttpError(403, 'برنامج الدعوة لمدير حساب الشركة'); return G.myReferrals(req.ctx); }));
  /* طوابير العمل */
  api.get('/admin/queues', VS, h((req) => Qs.board(req.ctx, req.query)));
  api.post('/admin/queues/:kind/:id/:act(claim|release)', VS, h((req) => Qs.claim(req.ctx, req.params.kind, req.params.id, req.params.act === 'release')));
  api.put('/admin/queues/sla', A, h((req) => Qs.saveSla(req.ctx, req.body || {})));
}
