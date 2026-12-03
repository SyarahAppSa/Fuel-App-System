// مسارات «العمليات التشغيلية»: الإيقاف، الحالة الوظيفية، طلبات إعادة التفعيل، المحاضر، اللوحة، التقرير، إقرار الجوال
import { requireAuth } from '../auth.js';
import { HttpError } from '../db.js';
import * as O from '../services/opstatus.js';
import { storeFile } from '../services/documents.js';
import { h, upload, CK, sendXlsx, reportSheet } from './_http.js';

export default function register(api) {
  api.get('/ops/me', ...CK, h((req) => ({ perms: O.myPerms(req.ctx), admin: ['client_admin', 'carrier_admin'].includes(req.ctx.role), consent: O.settings(req.ctx.companyId).phone_consent })));
  api.get('/ops/board', ...CK, h((req) => O.board(req.ctx)));
  api.get('/ops/targets', ...CK, h((req) => O.targetList(req.ctx, req.query)));
  api.get('/ops/profile/:type/:id', ...CK, h((req) => O.profile(req.ctx, req.params.type, req.params.id)));
  api.post('/ops/files', ...CK, upload.single('file'), h((req) => {
    if (!req.file) throw new HttpError(400, 'اختر ملفًا');
    const r = storeFile(req.ctx, req.file, 'ops');
    return { file_id: r.id, name: req.file.originalname, mime: req.file.mimetype };
  }));
  api.post('/ops/holds', ...CK, h((req) => O.suspend(req.ctx, req.body || {})));
  api.put('/ops/holds/:id', ...CK, h((req) => O.updateHold(req.ctx, req.params.id, req.body || {})));
  api.post('/ops/holds/:id/cancel', ...CK, h((req) => O.cancelHold(req.ctx, req.params.id, req.body?.reason)));
  api.get('/ops/requests', ...CK, h((req) => O.requests(req.ctx, req.query)));
  api.post('/ops/requests', ...CK, h((req) => O.createRequest(req.ctx, req.body || {})));
  api.post('/ops/requests/:id/decide', ...CK, h((req) => O.decide(req.ctx, req.params.id, req.body || {})));
  api.post('/ops/requests/:id/cancel', ...CK, h((req) => O.cancelRequest(req.ctx, req.params.id)));
  api.get('/ops/handovers', ...CK, h((req) => O.handovers(req.ctx, req.query)));
  api.post('/ops/handovers', ...CK, h((req) => O.createHandover(req.ctx, req.body || {})));
  api.get('/ops/reasons', ...CK, h((req) => O.reasons(req.ctx)));
  api.post('/ops/reasons', ...CK, h((req) => O.saveReason(req.ctx, req.body || {})));
  api.put('/ops/reasons/:id', ...CK, h((req) => O.saveReason(req.ctx, req.body || {}, req.params.id)));
  api.get('/ops/grants', ...CK, h((req) => O.grants(req.ctx)));
  api.put('/ops/grants/:id', ...CK, h((req) => O.saveGrant(req.ctx, req.params.id, req.body || {})));
  api.get('/ops/settings', ...CK, h((req) => O.settings(req.ctx.companyId)));
  api.put('/ops/settings', ...CK, h((req) => O.saveSettings(req.ctx, req.body || {})));
  api.get('/ops/report', ...CK, h(async (req, res) => {
    const r = O.report(req.ctx, req.query);
    if (req.query.format !== 'xlsx') return r;
    const filters = { from: req.query.from, to: req.query.to, 'النوع': O.TYPE_AR[req.query.type], 'التصنيف': O.KIND_AR[req.query.kind], 'الحالة': O.HOLD_STATUS_AR[req.query.status] };
    await sendXlsx(res, 'تقرير الإيقاف وإعادة التفعيل', [
      reportSheet(req.ctx, { name: 'الإيقاف وإعادة التفعيل', title: 'تقرير الإيقاف وإعادة التفعيل', filters, columns: O.REPORT_COLS, rows: r.rows }),
      reportSheet(req.ctx, { name: 'طلبات إعادة التفعيل', title: 'طلبات إعادة التفعيل', filters, columns: O.REQUEST_COLS, rows: r.requests }),
    ]);
  }));
  // إقرار الجوال الإلكتروني
  api.get('/ops/consents', ...CK, h((req) => O.consents(req.ctx)));
  api.post('/ops/consents', ...CK, h((req) => O.createConsent(req.ctx, req.body || {})));
  api.post('/ops/consents/:id/revoke', ...CK, h((req) => O.revokeConsent(req.ctx, req.params.id, req.body?.reason)));
  api.get('/ops/consents/export', ...CK, h(async (req, res) => {
    const r = O.consents(req.ctx);
    // الرمز السري لا يُخزن ولا يظهر في أي تقرير
    await sendXlsx(res, 'إقرارات الجوال', [reportSheet(req.ctx, { name: 'إقرارات الجوال', title: 'إقرارات رقم الجوال لاستلام رمز شريحة الوقود', columns: [['no', 'رقم الإقرار'], ['employee_name', 'الموظف'], ['phone', 'الجوال المعتمد'], ['status_ar', 'الحالة'], ['text_version', 'نسخة النص'], ['created_at', 'تاريخ الإصدار', 'dt'], ['requested_by_name', 'أصدره'], ['accepted_at', 'وقت الموافقة', 'dt'], ['ip', 'IP'], ['device', 'الجهاز'], ['revoked_at', 'تاريخ الإلغاء', 'dt']], rows: r.rows })]);
  }));
  api.get('/public/consent/:token', h((req) => O.publicConsent(req.params.token)));
  api.post('/public/consent/:token/accept', h((req) => O.acceptConsent(req.params.token, req.body || {})));
}
export { requireAuth };
