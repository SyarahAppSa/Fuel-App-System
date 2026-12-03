import { q, audit, HttpError } from '../db.js';
import { requireCap, projectScope } from '../auth.js';
import * as IO from '../services/assetio.js';
import * as QR from '../services/qr.js';
import * as Bal from '../services/balances.js';
import * as rep from '../services/reports.js';
import * as Ops from '../services/operations.js';
import * as inv from '../services/inventory.js';
import { readSheet } from '../services/fleet.js';
import { TRIP_STATUS_AR } from '../services/trips.js';
import { PRODUCTS } from '../services/documents.js';
import { h, upload, importUpload, C, sendXlsx, reportSheet } from './_http.js';
import { recordImport, commitImport } from '../services/assistant.js';

const xlsx = (res, name, buf) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="fuelapp.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}.xlsx`);
  res.end(buf);
};
const CAT_AR = { heavy_equipment: 'معدة ثقيلة', generator: 'مولد', vehicle: 'مركبة', fixed: 'أصل ثابت' };
const STATUS_AR = { active: 'نشطة', inactive: 'غير نشطة', maintenance: 'صيانة' };

/** أسماء الفلاتر بالعربية لسطر التقرير في Excel */
function filterLabels(ctx, f) {
  const name = (t, id, col = 'name') => (id ? q.get(`SELECT ${col} v FROM ${t} WHERE id = ? AND company_id = ?`, id, ctx.companyId)?.v : null);
  return {
    from: f.from, to: f.to,
    'الفرع': name('branches', f.branch_id), 'المشروع': name('projects', f.project_id, 'code'), 'الموقع': name('sites', f.site_id), 'الخزان': name('tanks', f.tank_id, 'code'),
    'المعدة': name('assets', f.asset_id, 'code'), 'التصنيف': CAT_AR[f.category], 'الحالة': f.status, 'طريقة التحقق': { nfc: 'NFC', qr: 'QR', manual: 'يدوي' }[f.verification], 'بحث': f.q,
  };
}
/** فرع المستخدم المقيّد يُفرض على كل التصدير؛ وفرع آخر يُرفض */
function branchGuard(ctx, f) {
  if (ctx.scopeBranchId && f.branch_id && f.branch_id !== ctx.scopeBranchId) throw new HttpError(403, 'هذا الفرع خارج صلاحيتك');
  if (f.project_id && ctx.scoped && !ctx.inScope(f.project_id)) throw new HttpError(403, 'هذا المشروع خارج صلاحيتك');
  return f;
}
const inBranch = (ctx, branchId) => (pid) => !branchId || q.get('SELECT branch_id FROM projects WHERE id = ?', pid)?.branch_id === branchId;

/** إضافة المعدات جماعيًا، رموز QR، أرصدة المعدات، وتصدير Excel لكل تقارير العميل */
export default function register(api) {
  // نطاق الفرع/المشروع على كل تعديل لمعدة (للمستخدم المقيد ولموظف الدعم المقيد بفرع)
  const assetScope = (req, _res, next) => {
    if (req.method === 'GET' || !req.ctx || ['import'].includes(req.params.id)) return next();
    const a = q.get('SELECT project_id FROM assets WHERE id = ? AND company_id = ?', req.params.id, req.ctx.companyId);
    if (!a || (req.ctx.scoped && !req.ctx.inScope(a.project_id))) return next(new HttpError(404, 'المعدة غير موجودة أو خارج نطاقك'));
    next();
  };
  api.all('/assets/:id', assetScope); api.all('/assets/:id/*', assetScope);
  api.post('/assets', (req, _res, next) => {
    if (req.ctx?.scoped) { const pid = req.body?.project_id || q.get('SELECT project_id FROM sites WHERE id = ?', req.body?.site_id || '')?.project_id; if (!req.ctx.inScope(pid)) return next(new HttpError(403, 'المشروع خارج نطاقك')); }
    next();
  });
  /* ---------------- استيراد المعدات من Excel ---------------- */
  const sheetRows = async (req) => {
    if (req.file) return readSheet(req.file.buffer, req.file.originalname, 'رقم المعدة');
    if (Array.isArray(req.body?.rows)) return req.body.rows;
    throw new HttpError(400, 'أرفق ملف Excel');
  };
  api.get('/assets/import/template.xlsx', ...C, requireCap('asset.manage'), h(async (req, res) => xlsx(res, 'نموذج-استيراد-المعدات', await IO.template(req.ctx))));
  api.post('/assets/import/check', ...C, requireCap('asset.manage'), importUpload.single('file'), h(async (req) => {
    const rows = await sheetRows(req); if (!rows.length) throw new HttpError(400, 'الملف فارغ');
    if (rows.length > 2000) throw new HttpError(400, 'الحد الأقصى 2000 معدة في الملف');
    const chk = IO.check(req.ctx, rows);
    if (req.file) recordImport(req.ctx, 'assets', Buffer.from(req.file.originalname, 'latin1').toString('utf8'), { total: chk.summary.total, ok: chk.summary.new, duplicate: chk.summary.duplicate },
      chk.rows.filter((r) => r.status !== 'new').map((r) => ({ row: r.row, ref: r.data.code, reason: r.status === 'duplicate' ? 'رقم المعدة موجود مسبقًا في الشركة' : r.errors.join('؛ ') })));
    return { ...chk, raw: rows };
  }));
  api.post('/assets/import/commit', ...C, requireCap('asset.manage'), h((req) => { const r = IO.commitNew(req.ctx, req.body.rows || []); commitImport(req.ctx, 'assets', r.created.length); return r; }));
  api.post('/assets/import/update', ...C, requireCap('asset.manage'), h((req) => {
    if (req.body.confirm !== true) throw new HttpError(400, 'تحديث المعدات الموجودة يحتاج اعتمادًا صريحًا');
    return IO.updateDuplicates(req.ctx, req.body.rows || [], req.body.codes);
  }));
  api.post('/assets/import/rejected.xlsx', ...C, requireCap('asset.manage'), h(async (req, res) => {
    const { buf } = await IO.rejectedFile(req.ctx, req.body.rows || [], !!req.body.include_duplicates);
    xlsx(res, 'معدات-تحتاج-تصحيح', buf);
  }));

  /* ---------------- رموز QR ---------------- */
  const KINDS = ['asset', 'tank'];
  const kind = (k) => { if (!KINDS.includes(k)) throw new HttpError(400, 'نوع غير معروف'); return k; };
  // المسح من الجوال: أي مستخدم في الشركة، والنتيجة حسب صلاحيته
  api.get('/qr/resolve/:token', ...C, h((req) => QR.resolve(req.ctx, req.params.token)));
  api.get('/qr', ...C, requireCap('asset.view', 'inventory.view'), h((req) => QR.list(req.ctx, req.query)));
  api.get('/qr/:kind(asset|tank)/:id', ...C, requireCap('asset.view', 'inventory.view'), h((req) => ({ history: QR.history(req.ctx, kind(req.params.kind), req.params.id) })));
  api.post('/qr/issue', ...C, requireCap('asset.manage', 'inventory.manage'), h((req) => QR.issueMany(req.ctx, (req.body.items || []).map((i) => ({ kind: kind(i.kind), id: i.id })))));
  api.post('/qr/:kind/:id/disable', ...C, requireCap('asset.manage', 'inventory.manage'), h((req) => QR.disable(req.ctx, kind(req.params.kind), req.params.id, req.body)));
  // صفحة الملصقات: ?items=asset:ast_1,tank:tnk_1
  api.get('/qr/labels', ...C, requireCap('asset.manage', 'inventory.manage'), h(async (req, res) => {
    const items = String(req.query.items || '').split(',').filter(Boolean).map((x) => { const [k, id] = x.split(':'); return { kind: kind(k), id }; });
    if (!items.length) throw new HttpError(400, 'اختر معدات أو خزانات');
    if (items.length > 300) throw new HttpError(400, 'الحد الأقصى 300 ملصق في المرة');
    // الرابط المطبوع على الملصق من الإعداد (FUELAPP_PUBLIC_URL) لا من ترويسات الطلب
    const origin = (process.env.FUELAPP_PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    res.type('html').send(await QR.labelsHtml(req.ctx, items, origin));
  }));

  /* ---------------- أرصدة المعدات ---------------- */
  api.get('/balances', ...C, requireCap('asset.view'), h((req) => Bal.board(req.ctx, branchGuard(req.ctx, req.query))));
  api.put('/assets/:id/balance', ...C, requireCap('asset.manage'), h((req) => Bal.setBalance(req.ctx, req.params.id, req.body)));
  api.put('/balances/pool', ...C, requireCap('asset.manage'), h((req) => Bal.setPool(req.ctx, req.body)));
  api.get('/balances/export.xlsx', ...C, requireCap('asset.view'), h(async (req, res) => {
    const buf = await Bal.exportFile(req.ctx, branchGuard(req.ctx, req.query)); audit(req.ctx, 'export.balances', 'report', null, req.query);
    xlsx(res, 'أرصدة-المعدات', buf);
  }));
  const balItems = async (req) => {
    if (req.file) return null;
    if (!Array.isArray(req.body.items)) throw new HttpError(400, 'لا توجد صفوف');
    return req.body.items;
  };
  api.post('/balances/import/check', ...C, requireCap('asset.manage'), importUpload.single('file'), h(async (req) => {
    if (req.file) {
      const r = await Bal.previewFile(req.ctx, req.file.buffer, req.file.originalname);
      recordImport(req.ctx, 'balances', Buffer.from(req.file.originalname, 'latin1').toString('utf8'), { total: r.summary.total, ok: r.summary.change + r.summary.unchanged }, r.rows.filter((x) => x.status === 'error').map((x) => ({ row: x.row, ref: x.code, reason: x.reason })));
      return { ...r, items: r.rows.map(({ row, code, value }) => ({ row, code, value })) };
    }
    return Bal.preview(req.ctx, await balItems(req));
  }));
  api.post('/balances/import/commit', ...C, requireCap('asset.manage'), h((req) => { const r = Bal.commit(req.ctx, req.body.items || [], req.body.reason); commitImport(req.ctx, 'balances', r.applied.length); return r; }));
  api.post('/balances/import/errors.xlsx', ...C, requireCap('asset.manage'), h(async (req, res) => xlsx(res, 'أخطاء-ملف-الأرصدة', await Bal.errorsFile(req.ctx, req.body.items || []))));
  api.get('/balances/moves', ...C, requireCap('asset.view'), h(async (req, res) => {
    const f = branchGuard(req.ctx, req.query); const rows = Bal.moves(req.ctx, f);
    if (req.query.format !== 'xlsx') return { rows: rows.slice(0, 500), total: rows.length, total_delta_ml: rows.reduce((s, r) => s + r.delta_ml, 0) };
    audit(req.ctx, 'export.balance_moves', 'report', null, req.query);
    return sendXlsx(res, 'سجل-حركات-الأرصدة', [reportSheet(req.ctx, { name: 'حركات الأرصدة', title: 'سجل حركات أرصدة المعدات', filters: filterLabels(req.ctx, f), rows,
      columns: [['created_at', 'التاريخ', 'dt'], ['asset_code', 'رقم المعدة'], ['asset_name', 'اسم المعدة'], ['branch_name', 'الفرع'], ['project_code', 'المشروع'], ['kind_ar', 'نوع الحركة'],
        ['before_ml', 'الرصيد قبل (لتر)', 'l'], ['after_ml', 'الرصيد بعد (لتر)', 'l'], ['delta_ml', 'الفرق (لتر)', 'l'], ['reason', 'السبب'], ['fueling_number', 'عملية التزويد'], ['user_name', 'المستخدم']],
      totals: { delta_ml: rows.reduce((s, r) => s + r.delta_ml, 0) } })]);
  }));

  /* ---------------- ملخص سجل التزويد (كل الصفحات) ---------------- */
  api.get('/fuelings/summary', ...C, requireCap('fueling.view'), h((req) => rep.fuelingSummary(rep.fuelingRows(req.ctx, { ...branchGuard(req.ctx, req.query), limit: 'all' }))));

  /* ---------------- تصدير Excel لكل تقارير العميل ---------------- */
  // كل التصديرات: كل السجلات المطابقة للفلاتر (لا حد للصفحات)، بعناوين عربية، وأرقام قابلة للجمع
  api.get('/export/fuelings.xlsx', ...C, requireCap('fueling.view'), h(async (req, res) => {
    const f = branchGuard(req.ctx, req.query);
    const rows = rep.fuelingRows(req.ctx, { ...f, limit: 'all' }); const s = rep.fuelingSummary(rows);
    const cost = req.ctx.can('price.view');
    audit(req.ctx, 'export.fuelings', 'report', null, { rows: rows.length, filters: f });
    return sendXlsx(res, 'تقرير-التزويد', [reportSheet(req.ctx, { name: 'عمليات التزويد', title: 'تقرير التزويد وعمليات NFC وQR', filters: filterLabels(req.ctx, f), rows,
      columns: [['number', 'رقم العملية'], ['created_at', 'الوقت (الرياض)', 'dt'], ['branch_name', 'الفرع'], ['project_code', 'المشروع'], ['site_name', 'الموقع'], ['asset_code', 'رقم المعدة'], ['asset_name', 'المعدة'],
        ['verification_ar', 'طريقة التحقق'], ['tag_display_no', 'الشريحة'], ['product', 'نوع الوقود', 'prod'], ['quantity_ml', 'اللترات', 'l'], ...(cost ? [['cost_halalas', 'التكلفة (ر.س)', 'sar']] : []),
        ['meter_value', 'قراءة العداد'], ['meter_unit', 'وحدة العداد'], ['operator_name', 'المشغّل'], ['source_ar', 'المصدر'], ['trip_number', 'رحلة المصدر'], ['order_number', 'طلب النقل'],
        ['status_ar', 'الحالة'], ['exception_flag', 'استثناء'], ['corrects_number', 'يصحح العملية']],
      rows: rows.map((r) => ({ ...r, source_ar: r.source_type === 'tank' ? 'خزان ' + (r.tank_code || '') : 'تزويد مباشر', status_ar: { approved: 'معتمدة', rejected: 'مرفوضة', draft: 'مسودة' }[r.status] || r.status })),
      totals: { quantity_ml: s.liters_ml, ...(cost ? { cost_halalas: s.cost_halalas } : {}) } }),
    { name: 'الملخص', columns: [['k', 'البند'], ['v', 'القيمة']], rows: [{ k: 'عدد العمليات', v: s.count }, { k: 'العمليات المعتمدة', v: s.approved }, { k: 'إجمالي اللترات المعتمدة', v: s.liters_ml / 1000 },
      ...Object.entries(s.by_verification).map(([k, v]) => ({ k: `عمليات بالتحقق ${k}`, v }))] }]);
  }));

  api.get('/export/assets.xlsx', ...C, requireCap('asset.view'), h(async (req, res) => {
    const f = branchGuard(req.ctx, req.query);
    const sc = projectScope(req.ctx, 'a.project_id'); const where = ['a.company_id = ?']; const p = [req.ctx.companyId];
    for (const k of ['project_id', 'site_id', 'category', 'status']) if (f[k]) { where.push(`a.${k} = ?`); p.push(f[k]); }
    if (f.branch_id) { where.push('pr.branch_id = ?'); p.push(f.branch_id); }
    if (f.q) { where.push('(a.code LIKE ? OR a.name LIKE ? OR a.plate_or_serial LIKE ?)'); p.push(...Array(3).fill(`%${f.q}%`)); }
    const rows = q.all(`SELECT a.*, pr.code project_code, b.name branch_name, s.name site_name, (SELECT display_no FROM nfc_tags WHERE asset_id = a.id AND status='active') tag_no,
        (SELECT 1 FROM qr_codes WHERE kind='asset' AND ref_id = a.id AND status='active') has_qr,
        (SELECT COALESCE(SUM(quantity_ml),0) FROM fuelings WHERE asset_id = a.id AND status='approved' AND created_at >= ?) used_30d_ml,
        (SELECT MAX(created_at) FROM fuelings WHERE asset_id = a.id AND status='approved') last_fueling_at
      FROM assets a LEFT JOIN projects pr ON pr.id = a.project_id LEFT JOIN branches b ON b.id = pr.branch_id LEFT JOIN sites s ON s.id = a.site_id
      WHERE ${where.join(' AND ')}${sc.sql} ORDER BY a.code`, new Date(Date.now() - 30 * 864e5).toISOString(), ...p, ...sc.params)
      .map((a) => ({ ...a, category_ar: CAT_AR[a.category], status_ar: STATUS_AR[a.status], qr_ar: a.has_qr ? 'صادر' : '—', meter_ar: { hours: 'ساعات', km: 'كم', none: 'بدون' }[a.meter_type] }));
    return sendXlsx(res, 'تقرير-المعدات', [reportSheet(req.ctx, { name: 'المعدات والمركبات', title: 'تقرير المعدات والمركبات', filters: filterLabels(req.ctx, f), rows,
      columns: [['code', 'رقم المعدة'], ['name', 'اسم المعدة'], ['category_ar', 'النوع'], ['plate_or_serial', 'اللوحة / الرقم التسلسلي'], ['branch_name', 'الفرع'], ['project_code', 'المشروع'], ['site_name', 'الموقع'],
        ['fuel_type', 'نوع الوقود', 'prod'], ['tank_capacity_ml', 'سعة الخزان (لتر)', 'l'], ['meter_ar', 'العداد'], ['status_ar', 'الحالة'], ['tag_no', 'شريحة NFC'], ['qr_ar', 'رمز QR'],
        ['balance_ml', 'الرصيد (لتر)', 'l'], ['monthly_limit_ml', 'السقف الشهري (لتر)', 'l'], ['used_30d_ml', 'استهلاك 30 يومًا (لتر)', 'l'], ['last_fueling_at', 'آخر تزويد', 'dt']],
      totals: { used_30d_ml: rows.reduce((s, r) => s + r.used_30d_ml, 0), balance_ml: rows.reduce((s, r) => s + (r.balance_ml || 0), 0) } })]);
  }));

  api.get('/export/tanks.xlsx', ...C, requireCap('inventory.view'), h(async (req, res) => {
    const f = branchGuard(req.ctx, req.query); const okB = inBranch(req.ctx, f.branch_id);
    const tanks = q.all('SELECT t.*, s.name site_name, s.project_id, p.code project_code, b.name branch_name FROM tanks t JOIN sites s ON s.id = t.site_id LEFT JOIN projects p ON p.id = s.project_id LEFT JOIN branches b ON b.id = p.branch_id WHERE t.company_id = ? ORDER BY t.code', req.ctx.companyId)
      .filter((t) => (!req.ctx.scoped || req.ctx.inScope(t.project_id)) && okB(t.project_id) && (!f.project_id || t.project_id === f.project_id) && (!f.site_id || t.site_id === f.site_id) && (!f.tank_id || t.id === f.tank_id))
      .map((t) => { const b = inv.tankBalance(t.id); return { ...t, ...b, type_ar: t.mobile ? 'صهريج متنقل' : 'خزان ثابت', fill_pct: Math.round((b.book_ml / t.capacity_ml) * 100), below_reorder: b.book_ml <= t.reorder_ml ? 'نعم' : '' }; });
    const from = f.from ? new Date(f.from + 'T00:00:00+03:00').toISOString() : '0000'; const to = f.to ? new Date(f.to + 'T23:59:59.999+03:00').toISOString() : '9999';
    const KIND = { opening: 'رصيد افتتاحي', receipt: 'استلام', issue: 'صرف', transfer_in: 'تحويل وارد', transfer_out: 'تحويل صادر', adjustment: 'تسوية جرد', reversal: 'تصحيح' };
    const moves = tanks.flatMap((t) => inv.tankLedger(req.ctx, t.id).movements.filter((m) => m.effective_at >= from && m.effective_at <= to)
      .map((m) => ({ ...m, tank_code: t.code, site_name: t.site_name, kind_ar: KIND[m.kind] || m.kind, status_ar: { approved: 'معتمدة', pending: 'معلقة', rejected: 'مرفوضة' }[m.status] || m.status })));
    const appr = moves.filter((m) => m.status === 'approved');
    return sendXlsx(res, 'تقرير-الخزانات-والمخزون', [
      reportSheet(req.ctx, { name: 'الخزانات', title: 'تقرير الخزانات والمخزون', filters: filterLabels(req.ctx, f), rows: tanks,
        columns: [['code', 'رقم الخزان'], ['name', 'اسم الخزان'], ['type_ar', 'النوع'], ['branch_name', 'الفرع'], ['project_code', 'المشروع'], ['site_name', 'الموقع'], ['product', 'نوع الوقود', 'prod'],
          ['capacity_ml', 'السعة (لتر)', 'l'], ['book_ml', 'الرصيد الدفتري (لتر)', 'l'], ['available_ml', 'المتاح (لتر)', 'l'], ['fill_pct', 'نسبة الامتلاء ٪'], ['reorder_ml', 'حد إعادة الطلب (لتر)', 'l'], ['below_reorder', 'تحت حد الطلب']],
        totals: { capacity_ml: tanks.reduce((s, t) => s + t.capacity_ml, 0), book_ml: tanks.reduce((s, t) => s + t.book_ml, 0), available_ml: tanks.reduce((s, t) => s + t.available_ml, 0) } }),
      reportSheet(req.ctx, { name: 'حركات المخزون', title: 'حركات الخزانات خلال الفترة', filters: filterLabels(req.ctx, f), rows: moves,
        columns: [['effective_at', 'التاريخ', 'dt'], ['tank_code', 'الخزان'], ['site_name', 'الموقع'], ['kind_ar', 'نوع الحركة'], ['quantity_ml', 'الكمية (لتر)', 'l'], ['running_ml', 'الرصيد بعد الحركة (لتر)', 'l'],
          ['fueling_number', 'عملية التزويد'], ['asset_label', 'المعدة'], ['trip_number', 'الرحلة'], ['note', 'ملاحظة'], ['status_ar', 'الحالة'], ['by_name', 'المستخدم']],
        totals: { quantity_ml: appr.reduce((s, m) => s + m.quantity_ml, 0) } })]);
  }));

  api.get('/export/consumption.xlsx', ...C, requireCap('asset.view'), h(async (req, res) => {
    const f = branchGuard(req.ctx, req.query); const okB = inBranch(req.ctx, f.branch_id);
    // الاستهلاك لكل معدة خلال الفترة المحددة من نفس سجل التزويد المعتمد
    const fr = rep.fuelingRows(req.ctx, { ...f, status: 'approved', limit: 'all' });
    const board = Ops.equipmentBoard(req.ctx, { project_id: f.project_id }).rows;
    const assets = q.all('SELECT a.id, a.project_id, b.name branch_name FROM assets a LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN branches b ON b.id = p.branch_id WHERE a.company_id = ?', req.ctx.companyId);
    const meta = Object.fromEntries(assets.map((a) => [a.id, a]));
    const rows = board.filter((r) => okB(meta[r.id]?.project_id) && (!f.asset_id || r.id === f.asset_id)).map((r) => {
      const mine = fr.filter((x) => x.asset_id === r.id);
      return { ...r, branch_name: meta[r.id]?.branch_name, period_ml: mine.reduce((s, x) => s + x.quantity_ml, 0), period_n: mine.length, period_cost: mine.reduce((s, x) => s + (x.cost_halalas || 0), 0),
        rate_ar: r.rate == null ? '' : `${r.rate} ${r.rate_unit || ''}`, flags_ar: r.flags.join(' · '), category_ar: CAT_AR[r.category] };
    });
    const cost = req.ctx.can('price.view');
    return sendXlsx(res, 'تقرير-استهلاك-الوقود', [reportSheet(req.ctx, { name: 'استهلاك المعدات', title: 'تقرير استهلاك الوقود للمعدات', filters: filterLabels(req.ctx, f), rows,
      columns: [['code', 'رقم المعدة'], ['name', 'اسم المعدة'], ['category_ar', 'النوع'], ['branch_name', 'الفرع'], ['project_code', 'المشروع'], ['site_name', 'الموقع'],
        ['period_n', 'عدد عمليات الفترة'], ['period_ml', 'لترات الفترة', 'l'], ...(cost ? [['period_cost', 'تكلفة الفترة (ر.س)', 'sar']] : []), ['used_30d_ml', 'استهلاك 30 يومًا (لتر)', 'l'],
        ['month_ml', 'استهلاك الشهر (لتر)', 'l'], ['monthly_limit_ml', 'السقف الشهري (لتر)', 'l'], ['budget_pct', 'من السقف ٪'], ['rate_ar', 'معدل الاستهلاك'], ['peer_median', 'وسيط المعدات المماثلة'], ['flags_ar', 'تنبيهات']],
      totals: { period_n: rows.reduce((s, r) => s + r.period_n, 0), period_ml: rows.reduce((s, r) => s + r.period_ml, 0), ...(cost ? { period_cost: rows.reduce((s, r) => s + r.period_cost, 0) } : {}), used_30d_ml: rows.reduce((s, r) => s + r.used_30d_ml, 0) } })]);
  }));

  api.get('/export/trips.xlsx', ...C, requireCap('order.view'), h(async (req, res) => {
    const f = branchGuard(req.ctx, req.query); const c = req.ctx;
    const where = ['o.company_id = ?']; const p = [c.companyId];
    { const sc = projectScope(c, 'o.project_id'); if (sc.sql) { where.push(sc.sql.slice(5)); p.push(...sc.params); } }
    if (f.project_id) { where.push('o.project_id = ?'); p.push(f.project_id); }
    if (f.branch_id) { where.push('pr.branch_id = ?'); p.push(f.branch_id); }
    if (f.status) { where.push('t.status IN (' + f.status.split(',').map(() => '?').join(',') + ')'); p.push(...f.status.split(',')); }
    if (f.from) { where.push('o.created_at >= ?'); p.push(new Date(f.from + 'T00:00:00+03:00').toISOString()); }
    if (f.to) { where.push('o.created_at <= ?'); p.push(new Date(f.to + 'T23:59:59.999+03:00').toISOString()); }
    const price = c.can('price.view');
    const rows = q.all(`SELECT o.number order_number, o.created_at, o.requested_date, o.product, o.quantity_ml, o.status order_status, o.transport_halalas, t.number trip_number, t.status, t.loaded_ml, t.delivered_at,
        (SELECT COALESCE(SUM(delivered_ml),0) FROM trip_stops WHERE trip_id = t.id) delivered_ml, lp.name loading_point_name, ca.name_ar carrier_name, v.plate, d.name driver_name, pr.code project_code, b.name branch_name, ad.doc_number,
        (SELECT GROUP_CONCAT(st.name, '، ') FROM trip_stops s JOIN sites st ON st.id = s.site_id WHERE s.trip_id = t.id) sites
      FROM orders o LEFT JOIN trips t ON t.order_id = o.id LEFT JOIN loading_points lp ON lp.id = o.loading_point_id LEFT JOIN companies ca ON ca.id = COALESCE(t.carrier_id, o.carrier_id)
      LEFT JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN drivers d ON d.id = t.driver_id LEFT JOIN projects pr ON pr.id = o.project_id LEFT JOIN branches b ON b.id = pr.branch_id LEFT JOIN aramco_documents ad ON ad.id = o.aramco_document_id
      WHERE ${where.join(' AND ')} ORDER BY o.created_at DESC`, ...p).map((r) => ({ ...r, status_ar: r.status ? TRIP_STATUS_AR[r.status] || r.status : 'بدون رحلة', transport_halalas: price ? r.transport_halalas : null }));
    return sendXlsx(res, 'تقرير-الطلبات-والرحلات', [reportSheet(c, { name: 'الطلبات والرحلات', title: 'تقرير الطلبات والرحلات', filters: filterLabels(c, f), rows,
      columns: [['order_number', 'رقم الطلب'], ['created_at', 'تاريخ الطلب', 'dt'], ['requested_date', 'تاريخ التحميل'], ['trip_number', 'رقم الرحلة'], ['status_ar', 'حالة الرحلة'], ['branch_name', 'الفرع'], ['project_code', 'المشروع'],
        ['sites', 'المواقع'], ['loading_point_name', 'نقطة التحميل'], ['doc_number', 'مستند أرامكو'], ['product', 'نوع الوقود', 'prod'], ['quantity_ml', 'الكمية المطلوبة (لتر)', 'l'], ['loaded_ml', 'المحمّل (لتر)', 'l'],
        ['delivered_ml', 'المسلّم (لتر)', 'l'], ['carrier_name', 'الناقل'], ['plate', 'الصهريج'], ['driver_name', 'السائق'], ['delivered_at', 'وقت التسليم', 'dt'], ...(price ? [['transport_halalas', 'أجرة النقل (ر.س)', 'sar']] : [])],
      totals: { quantity_ml: rows.reduce((s, r) => s + (r.quantity_ml || 0), 0), loaded_ml: rows.reduce((s, r) => s + (r.loaded_ml || 0), 0), delivered_ml: rows.reduce((s, r) => s + (r.delivered_ml || 0), 0), ...(price ? { transport_halalas: rows.reduce((s, r) => s + (r.transport_halalas || 0), 0) } : {}) } })]);
  }));

  api.get('/export/projects.xlsx', ...C, requireCap('report.view', 'asset.view'), h(async (req, res) => {
    const f = branchGuard(req.ctx, req.query); const okB = inBranch(req.ctx, f.branch_id);
    const fr = rep.fuelingRows(req.ctx, { ...f, status: 'approved', limit: 'all' });
    const price = req.ctx.can('price.view');
    const projects = Ops.budgets(req.ctx).filter((p) => okB(p.id) && (!f.project_id || p.id === f.project_id)).map((p) => {
      const pr = q.get('SELECT b.name branch_name, (SELECT COUNT(*) FROM assets WHERE project_id = ?) assets, (SELECT COUNT(*) FROM sites WHERE project_id = ?) sites FROM projects x LEFT JOIN branches b ON b.id = x.branch_id WHERE x.id = ?', p.id, p.id, p.id);
      const mine = fr.filter((x) => x.project_id === p.id);
      return { ...p, ...pr, period_ml: mine.reduce((s, x) => s + x.quantity_ml, 0), period_n: mine.length, period_cost: price ? mine.reduce((s, x) => s + (x.cost_halalas || 0), 0) : null };
    });
    const byBranch = {};
    for (const p of projects) { const b = (byBranch[p.branch_name || 'بدون فرع'] ||= { branch: p.branch_name || 'بدون فرع', projects: 0, assets: 0, period_n: 0, period_ml: 0, received_ml: 0, issued_ml: 0, budget_ml: 0 });
      b.projects++; b.assets += p.assets; b.period_n += p.period_n; b.period_ml += p.period_ml; b.received_ml += p.received_ml; b.issued_ml += p.issued_ml; b.budget_ml += p.budget_ml || 0; }
    const branches = Object.values(byBranch);
    const sum = (a, k) => a.reduce((s, r) => s + (r[k] || 0), 0);
    return sendXlsx(res, 'تقرير-الفروع-والمشاريع', [
      reportSheet(req.ctx, { name: 'الفروع', title: 'تقرير الفروع', filters: filterLabels(req.ctx, f), rows: branches,
        columns: [['branch', 'الفرع'], ['projects', 'عدد المشاريع'], ['assets', 'عدد المعدات'], ['period_n', 'عمليات التزويد في الفترة'], ['period_ml', 'لترات الفترة', 'l'], ['received_ml', 'المستلم إجمالًا (لتر)', 'l'], ['issued_ml', 'المصروف إجمالًا (لتر)', 'l'], ['budget_ml', 'الميزانية (لتر)', 'l']],
        totals: { projects: sum(branches, 'projects'), assets: sum(branches, 'assets'), period_n: sum(branches, 'period_n'), period_ml: sum(branches, 'period_ml'), received_ml: sum(branches, 'received_ml'), issued_ml: sum(branches, 'issued_ml'), budget_ml: sum(branches, 'budget_ml') } }),
      reportSheet(req.ctx, { name: 'المشاريع', title: 'تقرير المشاريع', filters: filterLabels(req.ctx, f), rows: projects,
        columns: [['code', 'رمز المشروع'], ['name', 'اسم المشروع'], ['branch_name', 'الفرع'], ['sites', 'المواقع'], ['assets', 'المعدات'], ['period_n', 'عمليات الفترة'], ['period_ml', 'لترات الفترة', 'l'],
          ...(price ? [['period_cost', 'تكلفة الفترة (ر.س)', 'sar']] : []), ['requested_ml', 'المطلوب نقله (لتر)', 'l'], ['received_ml', 'المستلم (لتر)', 'l'], ['issued_ml', 'المصروف (لتر)', 'l'], ['in_stock_ml', 'في المخزون (لتر)', 'l'],
          ['budget_ml', 'الميزانية (لتر)', 'l'], ['budget_pct', 'من الميزانية ٪'], ['remaining_ml', 'المتبقي (لتر)', 'l']],
        totals: { period_n: sum(projects, 'period_n'), period_ml: sum(projects, 'period_ml'), requested_ml: sum(projects, 'requested_ml'), received_ml: sum(projects, 'received_ml'), issued_ml: sum(projects, 'issued_ml'), ...(price ? { period_cost: sum(projects, 'period_cost') } : {}) } })]);
  }));

  api.get('/export/forecast.xlsx', ...C, requireCap('inventory.view'), h(async (req, res) => {
    const f = branchGuard(req.ctx, req.query);
    const rows = Ops.tankForecast(req.ctx).filter((t) => (!f.project_id || q.get('SELECT project_id FROM sites WHERE id = ?', t.site_id)?.project_id === f.project_id) && inBranch(req.ctx, f.branch_id)(q.get('SELECT project_id FROM sites WHERE id = ?', t.site_id)?.project_id));
    return sendXlsx(res, 'توقع-النفاد', [reportSheet(req.ctx, { name: 'توقع النفاد', title: 'توقع نفاد الخزانات', filters: filterLabels(req.ctx, f), rows,
      columns: [['code', 'الخزان'], ['name', 'الاسم'], ['site_name', 'الموقع'], ['project_code', 'المشروع'], ['product', 'نوع الوقود', 'prod'], ['capacity_ml', 'السعة (لتر)', 'l'], ['book_ml', 'الرصيد (لتر)', 'l'],
        ['daily_ml', 'متوسط الصرف اليومي (لتر)', 'l'], ['days_left', 'أيام متبقية'], ['incoming_ml', 'وارد مجدول (لتر)', 'l'], ['suggest_ml', 'الكمية المقترحة (لتر)', 'l'], ['order_by', 'اطلب قبل'], ['level_ar', 'الحالة']],
      totals: { book_ml: rows.reduce((s, r) => s + r.book_ml, 0), suggest_ml: rows.reduce((s, r) => s + r.suggest_ml, 0) } })]);
  }));
}
