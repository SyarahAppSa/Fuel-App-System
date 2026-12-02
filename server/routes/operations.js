import { requireAuth, requireCap } from '../auth.js';
import * as Ops from '../services/operations.js';
import { h, C, K, sendXlsx } from './_http.js';

/** إعادة الهيكلة: الموقع والمعدات، العمليات اليومية، المالية، والملخص الصباحي */
export default function register(api) {
  api.get('/briefing', requireAuth, h((req) => Ops.briefing(req.ctx)));

  // الموقع والمخزون
  api.get('/forecast', ...C, requireCap('inventory.view'), h((req) => Ops.tankForecast(req.ctx)));
  api.get('/recurring', ...C, requireCap('order.view'), h((req) => Ops.listRecurring(req.ctx)));
  api.post('/recurring', ...C, requireCap('order.create'), h((req) => Ops.saveRecurring(req.ctx, req.body)));
  api.put('/recurring/:id', ...C, requireCap('order.create'), h((req) => Ops.saveRecurring(req.ctx, req.body, req.params.id)));
  api.post('/recurring/:id/:action(pause|resume|skip)', ...C, requireCap('order.create'), h((req) => (req.params.action === 'skip' ? Ops.skipRecurring(req.ctx, req.params.id) : Ops.toggleRecurring(req.ctx, req.params.id, req.params.action === 'resume'))));
  api.get('/recurring/:id/prefill', ...C, requireCap('order.create'), h((req) => Ops.recurringPrefill(req.ctx, req.params.id)));

  // المعدات
  api.get('/equipment', ...C, requireCap('asset.view'), h((req) => Ops.equipmentBoard(req.ctx, req.query)));
  api.put('/assets/:id/limits', ...C, requireCap('asset.manage'), h((req) => Ops.assetLimits(req.ctx, req.params.id, req.body)));
  api.get('/assets/:id/maintenance', ...C, requireCap('asset.view'), h((req) => Ops.maintenance(req.ctx, req.params.id)));
  api.post('/assets/:id/maintenance', ...C, requireCap('asset.manage'), h((req) => Ops.addMaintenancePlan(req.ctx, req.params.id, req.body)));
  api.post('/maintenance/:id/done', ...C, requireCap('asset.manage'), h((req) => Ops.completeMaintenance(req.ctx, req.params.id, req.body)));
  api.get('/budgets', ...C, requireCap('report.view'), h((req) => Ops.budgets(req.ctx)));

  // العمليات اليومية
  api.get('/carrier/calendar', ...K, h((req) => Ops.fleetCalendar(req.ctx, req.query)));
  api.get('/sites/:id/slots', requireAuth, h((req) => Ops.siteSlots(req.ctx, req.params.id, req.query.date)));
  api.post('/trips/:id/stops/:sid/slot', requireAuth, h((req) => Ops.bookSlot(req.ctx, req.params.id, req.params.sid, req.body.start)));
  api.get('/trips/:id/chain', requireAuth, h((req) => Ops.shipmentChain(req.ctx, req.params.id)));
  api.get('/carrier/statement', ...K, h(async (req, res) => {
    const r = Ops.carrierStatement(req.ctx, req.query);
    if (req.query.format !== 'xlsx') return r;
    return sendXlsx(res, 'fuelapp-statement', [{ name: 'كشف المستحقات', title: `كشف مستحقات ${req.ctx.companyName}`, note: `${r.from} ← ${r.to}`,
      columns: [['trip_number', 'الرحلة'], ['order_number', 'الطلب'], ['client_name', 'العميل'], ['delivered_at', 'التسليم', 'dt'], ['delivered_ml', 'المسلّم (لتر)', 'l'], ['receipt_ar', 'المستلم'],
        ['settlement_number', 'رقم المستحق'], ['amount_halalas', 'المستحق (ر.س)', 'sar'], ['status_ar', 'الحالة'], ['due_at', 'الاستحقاق', 'dt'], ['paid_at', 'الدفع', 'dt']], rows: r.rows }]);
  }));

  // المالية
  api.get('/finance', ...C, requireCap('finance.view'), h(async (req, res) => {
    const r = Ops.financeView(req.ctx, req.query);
    if (req.query.format !== 'xlsx') return r;
    return sendXlsx(res, 'fuelapp-invoices', [{ name: 'الفواتير والمطابقة', title: 'الفواتير ومطابقة الطلب والتسليم والفاتورة', note: `${r.totals.invoices} فاتورة`,
      columns: [['number', 'الفاتورة'], ['trip_number', 'الرحلة'], ['order_number', 'الطلب'], ['project_code', 'المشروع'], ['carrier_name', 'الناقل'], ['issued_at', 'الإصدار', 'dt'], ['due_at', 'الاستحقاق', 'dt'],
        ['requested_ml', 'المطلوب (لتر)', 'l'], ['delivered_ml', 'المسلّم (لتر)', 'l'], ['expected_transport_halalas', 'الأجرة المتفقة', 'sar'], ['transport_halalas', 'الأجرة المفوترة', 'sar'],
        ['platform_fee_halalas', 'رسوم الخدمة', 'sar'], ['vat_halalas', 'الضريبة', 'sar'], ['total_halalas', 'الإجمالي', 'sar'], ['paid_halalas', 'المدفوع', 'sar'], ['outstanding_halalas', 'المتبقي', 'sar'],
        ['match_ar', 'المطابقة'], ['issues_text', 'الملاحظات']], rows: r.rows.map((x) => ({ ...x, match_ar: x.match === 'matched' ? 'مطابقة' : 'تحتاج مراجعة', issues_text: x.issues.join(' · ') })) }]);
  }));
}
