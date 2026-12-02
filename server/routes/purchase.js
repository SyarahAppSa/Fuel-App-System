import { requireCap } from '../auth.js';
import * as PO from '../services/purchase.js';
import { h, C, sendXlsx } from './_http.js';

/** أوامر الشراء المفتوحة */
export default function register(api) {
  api.get('/purchase-orders', ...C, requireCap('order.view'), h(async (req, res) => {
    const r = PO.listPOs(req.ctx, req.query);
    if (req.query.format !== 'xlsx') return r;
    return sendXlsx(res, 'fuelapp-purchase-orders', [{ name: 'أوامر الشراء', title: 'أوامر الشراء المفتوحة', note: `${r.rows.length} أمر`, columns: [['number', 'الرقم'], ['po_ref', 'رقم أمر الشراء'], ['title', 'الوصف'], ['supplier', 'المورد'], ['product_ar', 'الوقود'],
      ['total_ml', 'المعتمدة (لتر)', 'l'], ['delivered_ml', 'المسلّمة (لتر)', 'l'], ['reserved_ml', 'المحجوزة (لتر)', 'l'], ['available_ml', 'المتاحة (لتر)', 'l'], ['used_pct', 'المستخدم ٪'], ['valid_to', 'صالح حتى'], ['state_ar', 'الحالة'], ['level_ar', 'التنبيه']], rows: r.rows }]);
  }));
  api.get('/purchase-orders/options', ...C, requireCap('order.create'), h((req) => PO.optionsFor(req.ctx, req.query)));
  api.get('/purchase-orders/:id', ...C, requireCap('order.view'), h(async (req, res) => {
    const r = PO.poDetail(req.ctx, req.params.id);
    if (req.query.format !== 'xlsx') return r;
    const note = `${r.po_ref} · معتمدة ${r.total_ml / 1000} لتر`;
    return sendXlsx(res, 'fuelapp-po-' + r.number, [
      { name: 'المشاريع', title: `أمر الشراء ${r.po_ref}`, note, columns: [['code', 'المشروع'], ['name', 'الاسم'], ['allocated_ml', 'الحصة (لتر)', 'l'], ['delivered_ml', 'المسلّمة (لتر)', 'l'], ['reserved_ml', 'المحجوزة (لتر)', 'l'], ['available_ml', 'المتاحة (لتر)', 'l'], ['shipments', 'الشحنات']], rows: r.projects },
      { name: 'الشحنات', title: `شحنات أمر الشراء ${r.po_ref}`, note, columns: [['order_number', 'الطلب'], ['trip_number', 'الرحلة'], ['created_at', 'التاريخ', 'dt'], ['project_code', 'المشروع'], ['carrier_name', 'الناقل'], ['requested_ml', 'المطلوبة (لتر)', 'l'], ['delivered_ml', 'المسلّمة (لتر)', 'l'], ['delivered_at', 'التسليم', 'dt'], ['created_by_name', 'أنشأه']], rows: r.shipments }]);
  }));
  api.post('/purchase-orders', ...C, requireCap('order.create'), h((req) => PO.createPO(req.ctx, req.body)));
  api.put('/purchase-orders/:id/allocations', ...C, requireCap('order.create'), h((req) => PO.updateAllocations(req.ctx, req.params.id, req.body.allocations)));
  api.post('/purchase-orders/:id/close', ...C, requireCap('order.create'), h((req) => PO.closePO(req.ctx, req.params.id, req.body.reason)));
}
