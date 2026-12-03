import { requireCap } from '../auth.js';
import * as Dist from '../services/distribution.js';
import { h, C, sendXlsx } from './_http.js';

/** رحلات توزيع الوقود الداخلية وحصص الاستهلاك الشهرية */
export default function register(api) {
  api.get('/distribution', ...C, requireCap('inventory.view', 'fueling.view'), h(async (req, res) => {
    const r = Dist.listTrips(req.ctx, req.query);
    if (req.query.format !== 'xlsx') return { ...r, bowsers: Dist.bowsers(req.ctx) };
    const note = `نسبة السماح بالفرق ${r.settings.tolerance_pct}٪ — الفرق يخص الرحلات المغلقة فقط`;
    return sendXlsx(res, 'fuelapp-distribution', [
      { name: 'لوحة المتابعة', title: 'لوحة متابعة رحلات توزيع الوقود', note, columns: [['k', 'المؤشر'], ['v', 'القيمة']], rows: [
        { k: 'عدد الرحلات', v: r.stats.trips }, { k: 'رحلات مفتوحة', v: r.stats.open }, { k: 'رحلات تحتاج مراجعة', v: r.stats.review }, { k: 'إجمالي المحمل لتر', v: r.stats.loaded_ml / 1000 },
        { k: 'إجمالي المزود لتر', v: r.stats.dispensed_ml / 1000 }, { k: 'إجمالي المرتجع لتر', v: r.stats.returned_ml / 1000 }, { k: 'الفرق لتر (المغلقة)', v: r.stats.variance_ml / 1000 }, { k: 'نسبة الفرق ٪', v: r.stats.variance_pct }] },
      { name: 'حسب المشروع', title: 'ملخص حسب المشروع', note, columns: [['code', 'المشروع'], ['name', 'الاسم'], ['trips', 'عدد الرحلات'], ['loaded_ml', 'المحمل لتر', 'l'], ['dispensed_ml', 'المزود لتر', 'l'], ['returned_ml', 'المرتجع لتر', 'l'], ['variance_ml', 'الفرق لتر', 'l'], ['variance_pct', 'نسبة الفرق ٪'], ['state', 'الحالة']], rows: r.by_project },
      { name: 'الرحلات', title: 'سجل رحلات توزيع الوقود', note, columns: [['number', 'رقم الرحلة'], ['bowser_code', 'الصهريج'], ['driver_name', 'السائق'], ['product_ar', 'نوع الوقود'], ['project_code', 'المشروع'], ['loaded_ml', 'المحملة لتر', 'l'], ['out_at', 'وقت الخروج', 'dt'], ['return_at', 'وقت العودة', 'dt'],
        ['returned_ml', 'المرتجعة لتر', 'l'], ['dispensed_ml', 'المزودة لتر', 'l'], ['fuelings', 'عدد المعدات'], ['variance_ml', 'الفرق لتر', 'l'], ['variance_pct', 'نسبة الفرق ٪'], ['status_ar', 'الحالة'], ['approve_reason', 'سبب الاعتماد']], rows: r.rows }]);
  }));
  api.get('/distribution/quotas', ...C, requireCap('asset.view', 'inventory.view'), h(async (req, res) => {
    const r = Dist.monthlyQuotas(req.ctx, req.query.month);
    if (req.query.format !== 'xlsx') return r;
    return sendXlsx(res, 'fuelapp-quotas-' + r.month, [{ name: 'حصص ' + r.month, title: `حصص الاستهلاك الشهرية والمسحوبات لكل معدة — ${r.month}`, note: `تجاوزت الحصة ${r.stats.over} · قريبة ${r.stats.near}`,
      columns: [['code', 'كود المعدة'], ['name', 'اسم المعدة'], ['project_code', 'المشروع الحالي'], ['drawn_ml', 'المسحوب لتر', 'l'], ['monthly_limit_ml', 'الحصة الشهرية', 'l'], ['remaining_ml', 'المتبقي لتر', 'l'], ['use_pct', 'نسبة الاستخدام ٪'], ['fills', 'عدد التزويدات'], ['max_fill_ml', 'أكبر تزويد لتر', 'l'], ['per_tx_limit_ml', 'الحد الأعلى للتزويد', 'l'], ['state', 'الحالة']], rows: r.rows }]);
  }));
  api.get('/distribution/bowsers', ...C, h((req) => Dist.bowsers(req.ctx)));
  api.post('/distribution/bowsers', ...C, requireCap('org.manage'), h((req) => Dist.createBowser(req.ctx, req.body)));
  api.put('/distribution/settings', ...C, requireCap('org.manage'), h((req) => Dist.updateSettings(req.ctx, req.body)));
  api.put('/assets/:id/ref-rate', ...C, requireCap('asset.manage'), h((req) => Dist.setRefRate(req.ctx, req.params.id, req.body.ref_rate)));
  api.post('/distribution', ...C, requireCap('inventory.manage'), h((req) => Dist.openTrip(req.ctx, req.body)));
  api.get('/distribution/:id', ...C, requireCap('inventory.view', 'fueling.view'), h((req) => Dist.tripDetail(req.ctx, req.params.id)));
  api.get('/distribution/:id/form', ...C, requireCap('inventory.view', 'fueling.view'), h((req, res) => { res.type('html').send(Dist.tripFormHtml(req.ctx, req.params.id)); }));
  api.post('/distribution/:id/return', ...C, requireCap('inventory.manage'), h((req) => Dist.returnTrip(req.ctx, req.params.id, req.body)));
  api.post('/distribution/:id/approve', ...C, requireCap('exception.decide'), h((req) => Dist.approveTrip(req.ctx, req.params.id, req.body.reason)));
  api.post('/distribution/:id/cancel', ...C, requireCap('inventory.manage'), h((req) => Dist.cancelTrip(req.ctx, req.params.id, req.body.reason)));
}
