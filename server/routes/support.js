import { requireAuth, requireCap, SUPPORT_GRANTS } from '../auth.js';
import * as Sup from '../services/support.js';
import { h, sendXlsx } from './_http.js';

/** الدخول إلى حساب العميل (جلسات دعم الأدمن) وسجلها */
export default function register(api) {
  api.get('/admin/support/options', requireAuth, requireCap('platform.support'), h((req) => ({
    reasons: Sup.REASONS, durations: [15, 30, 60, 120],
    grants: req.ctx.can('platform.support.act') ? Object.entries(SUPPORT_GRANTS).map(([key, g]) => ({ key, label: g.label })) : [],
    can_export: req.ctx.can('platform.support.export'),
  })));
  api.post('/admin/companies/:id/support', requireAuth, requireCap('platform.support'), h((req) => Sup.start(req.ctx, req.params.id, req.body || {}, req.ip)));
  api.post('/support/end', requireAuth, h((req) => Sup.end(req.ctx)));
  api.post('/admin/support-sessions/:id/end', requireAuth, requireCap('platform.admin'), h((req) => Sup.forceEnd(req.ctx, req.params.id)));
  api.get('/admin/support-sessions', requireAuth, requireCap('platform.view'), h(async (req, res) => {
    const rows = Sup.log(req.ctx, req.query);
    if (req.query.format !== 'xlsx') return rows;
    if (!req.ctx.can('platform.export')) return res.status(403).json({ error: 'التصدير يحتاج صلاحية التصدير' });
    return sendXlsx(res, 'سجل-دخول-الأدمن-إلى-حسابات-العملاء', [
      { name: 'الجلسات', title: 'سجل دخول الأدمن إلى حسابات العملاء', note: `عدد الجلسات: ${rows.length}`, rows,
        columns: [['admin_name', 'الأدمن'], ['admin_email', 'البريد'], ['company_name', 'الشركة'], ['reason', 'سبب الدخول'], ['mode_ar', 'الصلاحية'], ['export_ar', 'التصدير'],
          ['started_at', 'البداية', 'dt'], ['ended_at', 'النهاية', 'dt'], ['end_reason', 'سبب الانتهاء'], ['status_ar', 'الحالة'], ['allowed', 'إجراءات منفذة'], ['denied', 'محاولات مرفوضة'], ['exports', 'تصدير'], ['actions_text', 'الإجراءات']] },
      { name: 'الإجراءات', columns: [['admin_name', 'الأدمن'], ['company_name', 'الشركة'], ['at', 'الوقت', 'dt'], ['kind_ar', 'النتيجة'], ['label', 'الإجراء'], ['path', 'المسار'], ['detail', 'التفاصيل']],
        rows: rows.flatMap((s) => s.actions.map((a) => ({ ...a, admin_name: s.admin_name, company_name: s.company_name, kind_ar: { allowed: 'منفذ', audit: 'منفذ (سجل التدقيق)', denied: 'مرفوض', export: 'تصدير' }[a.kind] }))) }]);
  }));
}
