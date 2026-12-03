import { requireAuth, requireCap } from '../auth.js';
import * as Sup from '../services/support.js';
import { h, sendXlsx } from './_http.js';

/** موظفو الدعم وصلاحيات الوصول للعملاء، الدخول إلى حساب العميل، وسجل الدخول */
export default function register(api) {
  const STAFF = [requireAuth, requireCap('platform.staff')];
  api.get('/admin/support/catalog', requireAuth, requireCap('platform.support', 'platform.staff'), h(() => Sup.catalog()));
  api.get('/admin/support/companies', requireAuth, requireCap('platform.support'), h((req) => Sup.myCompanies(req.ctx)));
  // فروع ومشاريع شركة لاختيار نطاق الصلاحية
  api.get('/admin/support/org/:companyId', ...STAFF, h((req) => Sup.companyOrg(req.params.companyId)));
  api.get('/admin/support-staff', ...STAFF, h(() => Sup.staffList()));
  api.post('/admin/support-staff', ...STAFF, h((req) => Sup.createStaff(req.ctx, req.body || {})));
  api.post('/admin/support-staff/:userId/access', ...STAFF, h((req) => Sup.grant(req.ctx, req.params.userId, req.body || {})));
  api.put('/admin/support-access/:id', ...STAFF, h((req) => Sup.updateAccess(req.ctx, req.params.id, req.body || {})));
  api.post('/admin/support-access/:id/:action(suspend|resume|revoke)', ...STAFF, h((req) => Sup.setAccessStatus(req.ctx, req.params.id, req.params.action)));

  api.post('/admin/companies/:id/support', requireAuth, requireCap('platform.support'), h((req) => Sup.start(req.ctx, req.params.id, req.body || {}, req.ip)));
  api.post('/support/end', requireAuth, h((req) => Sup.end(req.ctx)));
  api.post('/admin/support-sessions/:id/end', requireAuth, requireCap('platform.admin'), h((req) => Sup.forceEnd(req.ctx, req.params.id)));
  api.get('/admin/support-sessions', requireAuth, requireCap('platform.view'), h(async (req, res) => {
    const rows = Sup.log(req.ctx, req.query);
    if (req.query.format !== 'xlsx') return rows;
    if (!req.ctx.can('platform.export')) return res.status(403).json({ error: 'التصدير يحتاج صلاحية التصدير' });
    return sendXlsx(res, 'سجل-دخول-الأدمن-إلى-حسابات-العملاء', [
      { name: 'الجلسات', title: 'سجل دخول الأدمن وموظفي الدعم إلى حسابات العملاء', note: `عدد الجلسات: ${rows.length}`, rows,
        columns: [['admin_name', 'الاسم'], ['role_ar', 'الصفة'], ['admin_email', 'البريد'], ['company_name', 'الشركة'], ['scope_ar', 'النطاق'], ['reason', 'سبب الدخول'], ['mode_ar', 'الصلاحية'],
          ['started_at', 'البداية', 'dt'], ['ended_at', 'النهاية', 'dt'], ['end_reason', 'سبب الانتهاء'], ['status_ar', 'الحالة'], ['allowed', 'إجراءات منفذة'], ['denied', 'محاولات مرفوضة'], ['exports', 'تصدير'], ['actions_text', 'الإجراءات']] },
      { name: 'الإجراءات', columns: [['admin_name', 'الاسم'], ['company_name', 'الشركة'], ['at', 'الوقت', 'dt'], ['kind_ar', 'النتيجة'], ['label', 'الإجراء'], ['changes_text', 'قبل ← بعد'], ['path', 'المسار']],
        rows: rows.flatMap((s) => s.actions.map((a) => ({ ...a, admin_name: s.admin_name, company_name: s.company_name, kind_ar: { allowed: 'منفذ', denied: 'مرفوض', export: 'تصدير' }[a.kind],
          changes_text: (a.changes || []).map((c) => `${c.field}: ${c.from ?? '—'} ← ${c.to ?? '—'}`).join('، ') || a.note || '' }))) }]);
  }));
}
