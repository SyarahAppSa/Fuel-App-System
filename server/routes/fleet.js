import { recordImport, commitImport } from '../services/assistant.js';
import { requireAuth, requireCap } from '../auth.js';
import { HttpError } from '../db.js';
import * as Fleet from '../services/fleet.js';
import { h, upload, C, K, sendXlsx } from './_http.js';

const F = [...K, requireCap('carrier.fleet')];
const sendTemplate = (res, buf, name) => { res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename="fuelapp.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}.xlsx`); res.end(buf); };
const fileRows = async (req) => { if (!req.file) throw new HttpError(400, 'ارفع ملف Excel أو CSV'); const rows = await Fleet.readSheet(req.file.buffer, req.file.originalname); if (!rows.length) throw new HttpError(400, 'الملف فارغ أو بلا صف عناوين'); if (rows.length > 2000) throw new HttpError(400, 'الحد 2,000 صف في الملف الواحد'); return rows; };
const STATE = { valid: 'سارية', expiring: 'تنتهي خلال 30 يومًا', expired: 'منتهية', missing: 'غير مسجلة' };

/** قوائم الأسطول الموحدة، الرفع من ملف، كود تفعيل السائق، والفواتير */
export default function register(api) {
  // السائقون
  api.get('/carrier/drivers', ...K, h(async (req, res) => {
    const r = Fleet.driverList(req.ctx, req.query);
    if (req.query.format !== 'xlsx') return r;
    return sendXlsx(res, 'fuelapp-drivers', [{ name: 'السائقون', title: `السائقون — ${req.ctx.companyName}`, note: `العدد ${r.rows.length}`, columns: [['name', 'اسم السائق'], ['phone', 'رقم الجوال'], ['national_id', 'رقم الهوية'], ['license_no', 'رقم الرخصة'], ['license_expiry', 'انتهاء الرخصة'], ['license_ar', 'حالة الرخصة'], ['internal_no', 'الرقم الداخلي'], ['activation_code', 'كود التفعيل'], ['activated_ar', 'التطبيق'], ['last_plate', 'آخر مركبة'], ['trips_done', 'رحلات منفذة'], ['status_ar', 'الحالة']],
      rows: r.rows.map((d) => ({ ...d, license_ar: STATE[d.license_state], activated_ar: d.activated ? 'مفعّل' : 'لم يُفعَّل', status_ar: d.status === 'active' ? 'نشط' : 'غير نشط' })) }]);
  }));
  api.put('/carrier/drivers/:id', ...F, h((req) => Fleet.saveDriver(req.ctx, req.body, req.params.id)));
  api.post('/carrier/drivers/:id/status', ...F, h((req) => Fleet.setDriverStatus(req.ctx, req.params.id, req.body.status)));
  api.post('/carrier/drivers/:id/code', ...F, h((req) => Fleet.regenerateCode(req.ctx, req.params.id)));
  api.delete('/carrier/drivers/:id', ...F, h((req) => Fleet.deleteDriver(req.ctx, req.params.id)));
  api.get('/carrier/drivers-template', ...K, h(async (_req, res) => sendTemplate(res, await Fleet.driversTemplate(), 'نموذج-رفع-السائقين')));
  const rec = (req, kind, chk, ref) => { if (req.file) recordImport(req.ctx, kind, Buffer.from(req.file.originalname, 'latin1').toString('utf8'), { total: chk.summary.total, ok: chk.summary.new, duplicate: chk.summary.duplicate },
    chk.rows.filter((r) => r.status !== 'new').map((r) => ({ row: r.row, ref: ref(r), reason: r.status === 'duplicate' ? `مسجل مسبقًا${r.existing ? ': ' + r.existing : ''}` : r.errors.join('؛ ') }))); return chk; };
  api.post('/carrier/drivers-import', ...F, upload.single('file'), h(async (req) => { const rows = await fileRows(req);
    if (req.query.commit === '1') { const r = Fleet.importDrivers(req.ctx, rows); commitImport(req.ctx, 'drivers', r.created.length); return r; }
    return rec(req, 'drivers', Fleet.checkDrivers(req.ctx, rows), (r) => r.data.name || r.data.phone); }));
  api.post('/auth/driver', h((req) => Fleet.driverLogin(req.body || {})));

  // المركبات
  api.get('/carrier/vehicles', ...K, h(async (req, res) => {
    const r = Fleet.vehicleList(req.ctx, req.query);
    if (req.query.format !== 'xlsx') return r;
    return sendXlsx(res, 'fuelapp-vehicles', [{ name: 'المركبات', title: `المركبات — ${req.ctx.companyName}`, note: `العدد ${r.rows.length}`, columns: [['plate', 'لوحة المركبة'], ['internal_no', 'الرقم الداخلي'], ['vehicle_type', 'نوع المركبة'], ['make', 'الماركة'], ['model', 'الموديل'], ['capacity_ml', 'السعة (لتر)', 'l'], ['products_ar', 'نوع الوقود'], ['docs_valid_until', 'انتهاء الوثائق'], ['docs_ar', 'حالة الوثائق'], ['trips_done', 'رحلات منفذة'], ['delivered_ml', 'المسلّم (لتر)', 'l'], ['current_trip', 'الرحلة الحالية'], ['status_ar', 'الحالة']],
      rows: r.rows.map((v) => ({ ...v, docs_ar: STATE[v.docs_state], status_ar: { active: 'نشطة', maintenance: 'صيانة', suspended: 'موقوفة' }[v.status] })) }]);
  }));
  api.put('/carrier/vehicles/:id', ...F, h((req) => Fleet.saveVehicle(req.ctx, req.body, req.params.id)));
  api.delete('/carrier/vehicles/:id', ...F, h((req) => Fleet.deleteVehicle(req.ctx, req.params.id)));
  api.post('/carrier/vehicles-bulk-status', ...F, h((req) => Fleet.bulkVehicleStatus(req.ctx, req.body.ids, req.body.status)));
  api.get('/carrier/vehicles-template', ...K, h(async (_req, res) => sendTemplate(res, await Fleet.vehiclesTemplate(), 'نموذج-رفع-المركبات')));
  api.post('/carrier/vehicles-import', ...F, upload.single('file'), h(async (req) => { const rows = await fileRows(req);
    if (req.query.commit === '1') { const r = Fleet.importVehicles(req.ctx, rows); commitImport(req.ctx, 'vehicles', r.created); return r; }
    return rec(req, 'vehicles', Fleet.checkVehicles(req.ctx, rows), (r) => r.data.plate); }));

  // فواتير العميل بنمط فواتير الزكاة
  api.get('/invoices', ...C, requireCap('finance.view', 'order.view'), h(async (req, res) => {
    const r = Fleet.invoiceList(req.ctx, req.query);
    if (req.query.format !== 'xlsx') return r;
    return sendXlsx(res, 'fuelapp-invoices', [{ name: 'الفواتير', title: 'الفواتير الضريبية', note: `${r.rows.length} فاتورة`, columns: [['number', 'رقم الفاتورة'], ['invoice_type', 'نوع الفاتورة'], ['document_type', 'نوع المستند'], ['issued_at', 'التاريخ', 'dt'], ['trip_number', 'الرحلة'], ['carrier_name', 'الناقل'], ['branch_name', 'الفرع'], ['project_code', 'المشروع'], ['payment_ar', 'الدفع'],
      ['before_vat_halalas', 'المبلغ قبل الضريبة', 'sar'], ['vat_halalas', 'الضريبة', 'sar'], ['total_halalas', 'الإجمالي شامل الضريبة', 'sar'], ['paid_halalas', 'المدفوع', 'sar'], ['status_ar', 'الحالة']], rows: r.rows }]);
  }));
  api.get('/invoices/:id/print', requireAuth, h(async (req, res) => { res.type('html').send(await Fleet.invoiceHtml(req.ctx, req.params.id)); }));
}
