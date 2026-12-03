import { requireAuth, requireCap } from '../auth.js';
import { HttpError, q } from '../db.js';
import * as T from '../services/tracking.js';
import { setSim, backfill } from '../services/tracksim.js';
import { h, sendXlsx, reportSheet } from './_http.js';

const TT = ['asset', 'tank', 'vehicle'];
const tt = (x) => { if (!TT.includes(x)) throw new HttpError(400, 'نوع أصل غير معروف'); return x; };
/** من يدير التتبع في الشركة: مدير الحساب أو مدير الأصول (العميل) / مدير الناقل أو المسؤول (الناقل) */
const canManage = (ctx) => ['client_admin', 'carrier_admin'].includes(ctx.role) || ctx.can('asset.manage') || ctx.can('carrier.fleet') || ctx.can('carrier.dispatch');
const M = (req, _r, n) => (canManage(req.ctx) ? n() : n(new HttpError(403, 'ليست لديك صلاحية إدارة التتبع')));
const V = (req, _r, n) => (req.ctx.companyType === 'carrier' || req.ctx.can('asset.view') || req.ctx.can('order.view') || req.ctx.can('inventory.view') ? n() : n(new HttpError(403, 'ليست لديك صلاحية عرض التتبع')));
const ADM = [requireAuth, requireCap('platform.view')];
const ADMW = [requireAuth, requireCap('platform.manage', 'platform.admin')];

const REPORTS = {
  routes: { title: 'تقرير المسارات', cols: [['label', 'الأصل'], ['name', 'الاسم'], ['kind_ar', 'النوع'], ['project_code', 'المشروع'], ['points', 'نقاط الموقع'], ['first_at', 'أول نقطة', 'dt'], ['last_at', 'آخر نقطة', 'dt'], ['distance_km', 'المسافة (كم)'], ['moving_min', 'دقائق الحركة'], ['stopped_min', 'دقائق التوقف'], ['gaps', 'فترات انقطاع'], ['gap_min', 'دقائق الانقطاع'], ['status_ar', 'الحالة الآن']] },
  stops: { title: 'تقرير التوقفات (5 دقائق فأكثر)', cols: [['label', 'الأصل'], ['name', 'الاسم'], ['project_code', 'المشروع'], ['from', 'بداية التوقف', 'dt'], ['to', 'نهاية التوقف', 'dt'], ['minutes', 'المدة (دقيقة)'], ['place', 'المكان'], ['lat', 'خط العرض'], ['lng', 'خط الطول']] },
  visits: { title: 'تقرير الدخول والخروج من المواقع', cols: [['geofence_name', 'الموقع'], ['label', 'الأصل'], ['name', 'الاسم'], ['entered_at', 'الدخول', 'dt'], ['exited_at', 'الخروج', 'dt'], ['minutes', 'المدة داخل الموقع (دقيقة)'], ['trip_number', 'الرحلة']] },
  alerts: { title: 'تقرير تنبيهات الأجهزة', cols: [['at', 'الوقت', 'dt'], ['type_ar', 'النوع'], ['label', 'الأصل'], ['message', 'التنبيه'], ['lat', 'خط العرض'], ['lng', 'خط الطول'], ['ack_by_name', 'اطّلع عليه'], ['ack_at', 'وقت الاطلاع', 'dt']] },
  fuel_match: { title: 'تقرير تطابق مواقع التزويد', cols: [['number', 'العملية'], ['created_at', 'الوقت', 'dt'], ['code', 'المعدة'], ['name', 'الاسم'], ['project_code', 'المشروع'], ['quantity_ml', 'اللترات', 'l'], ['verification_ar', 'التحقق'], ['status_ar', 'نتيجة المطابقة'], ['point_at', 'وقت أقرب نقطة', 'dt'], ['diff_min', 'الفرق (دقيقة)'], ['distance_m', 'البعد عن الموقع (م)'], ['lat', 'خط العرض'], ['lng', 'خط الطول']] },
};

/** «التتبع»: الاستقبال الموحد، شاشات العميل والناقل، وأجهزة التتبع في الأدمن */
export default function register(api) {
  // الاستقبال الموحد (Webhook / API) — التحقق بالتوقيع أو رمز المزوّد
  api.post('/tracking/ingest/:provider', h((req) => T.ingest(req.params.provider, req.body, { rawBody: req.rawBody, headers: req.headers })));

  // العميل والناقل
  api.get('/tracking/fleet', requireAuth, V, h((req) => T.fleet(req.ctx, req.query)));
  api.get('/tracking/assets', requireAuth, V, h((req) => T.assetsWithState(req.ctx)));
  api.get('/tracking/targets/:type/:id', requireAuth, V, h((req) => T.assetCard(req.ctx, tt(req.params.type), req.params.id)));
  api.get('/tracking/history/:type/:id', requireAuth, V, h((req) => T.history(req.ctx, tt(req.params.type), req.params.id, req.query)));
  api.get('/tracking/trips/:id', requireAuth, h((req) => T.tripTrack(req.ctx, req.params.id)));
  api.get('/tracking/fuelings/:id', requireAuth, V, h((req) => {
    const f = q.get('SELECT * FROM fuelings WHERE id = ? AND company_id = ?', req.params.id, req.ctx.companyId); if (!f) throw new HttpError(404, 'العملية غير موجودة');
    if (req.ctx.scoped && !req.ctx.inScope(f.project_id)) throw new HttpError(404, 'العملية غير موجودة');
    return T.fuelingLocation(f);
  }));
  api.get('/tracking/requests', requireAuth, V, h((req) => T.myRequests(req.ctx)));
  api.post('/tracking/requests', requireAuth, M, h((req) => T.requestActivation(req.ctx, req.body || {})));
  api.get('/tracking/geofences', requireAuth, V, h((req) => T.geofences(req.ctx)));
  api.post('/tracking/geofences', requireAuth, M, h((req) => T.saveGeofence(req.ctx, req.body || {})));
  api.put('/tracking/geofences/:id', requireAuth, M, h((req) => T.saveGeofence(req.ctx, req.body || {}, req.params.id)));
  api.get('/tracking/visits', requireAuth, V, h((req) => T.visits(req.ctx, req.query)));
  api.get('/tracking/alerts', requireAuth, V, h((req) => T.alerts(req.ctx, req.query)));
  api.post('/tracking/alerts/:id/ack', requireAuth, V, h((req) => T.ackAlert(req.ctx, req.params.id)));
  api.get('/tracking/rules', requireAuth, V, h((req) => T.rules(req.ctx)));
  api.post('/tracking/rules', requireAuth, M, h((req) => T.saveRule(req.ctx, req.body || {})));
  api.put('/tracking/rules/:id', requireAuth, M, h((req) => T.saveRule(req.ctx, req.body || {}, req.params.id)));
  api.get('/tracking/reports/:kind', requireAuth, V, h(async (req, res) => {
    const spec = REPORTS[req.params.kind]; if (!spec) throw new HttpError(404, 'تقرير غير معروف');
    const rows = T.report(req.ctx, req.params.kind, req.query);
    if (req.query.format !== 'xlsx') return rows;
    const lbl = req.query.target ? T.targetInfo(...req.query.target.split(':'))?.label : null;
    const prj = req.query.project_id ? q.get('SELECT code FROM projects WHERE id = ?', req.query.project_id)?.code : null;
    return sendXlsx(res, spec.title, [reportSheet(req.ctx, { name: spec.title.slice(0, 30), title: spec.title, filters: { from: req.query.from, to: req.query.to, 'الأصل': lbl, 'المشروع': prj }, columns: spec.cols, rows })]);
  }));

  // الأدمن: أجهزة التتبع
  api.get('/admin/tracking', ...ADM, h(() => ({ devices: T.devices(), requests: T.allRequests(), providers: T.providers() })));
  api.get('/admin/tracking/targets', ...ADM, h((req) => {
    const c = q.get('SELECT id, type FROM companies WHERE id = ?', req.query.company_id); if (!c) return [];
    const list = c.type === 'carrier' ? q.all('SELECT id FROM vehicles WHERE company_id = ? ORDER BY plate', c.id).map((x) => ['vehicle', x.id])
      : [...q.all('SELECT id FROM assets WHERE company_id = ? ORDER BY code', c.id).map((x) => ['asset', x.id]), ...q.all('SELECT id FROM tanks WHERE company_id = ? ORDER BY code', c.id).map((x) => ['tank', x.id])];
    return list.map(([type, id]) => { const t = T.targetInfo(type, id); const st = T.targetState(type, id); return { key: `${type}:${id}`, type, id, label: t.label, name: t.name, kind_ar: t.kind_ar, status: st.status, status_ar: st.status_ar }; });
  }));
  api.post('/admin/tracking/devices', ...ADMW, h((req) => T.createDevice(req.ctx, req.body || {})));
  api.put('/admin/tracking/devices/:id', ...ADMW, h((req) => T.updateDevice(req.ctx, req.params.id, req.body || {})));
  api.post('/admin/tracking/devices/:id/link', ...ADMW, h((req) => T.linkDevice(req.ctx, req.params.id, req.body || {})));
  api.post('/admin/tracking/devices/:id/unlink', ...ADMW, h((req) => T.unlinkDevice(req.ctx, req.params.id, req.body || {})));
  api.post('/admin/tracking/devices/:id/replace', ...ADMW, h((req) => T.replaceDevice(req.ctx, req.params.id, req.body || {})));
  api.post('/admin/tracking/requests/:id/decide', ...ADMW, h((req) => T.decideRequest(req.ctx, req.params.id, req.body || {})));
  api.post('/admin/tracking/providers/:key/rotate', requireAuth, requireCap('platform.admin'), h((req) => T.rotateSecret(req.ctx, req.params.key)));
  // المحاكاة (النسخة التجريبية): إيقاف/استئناف إرسال جهاز محاكاة
  api.post('/admin/tracking/devices/:id/sim', ...ADMW, h((req) => {
    const s = setSim(req.params.id, { paused: !!req.body?.paused }); if (!s) throw new HttpError(400, 'هذا ليس جهاز محاكاة');
    if (req.body?.backfill_min && !req.body.paused) backfill(req.params.id, Date.now() - Number(req.body.backfill_min) * 60e3);
    return s;
  }));
}
