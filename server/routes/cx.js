// مسارات «العُهد والطلبات والموافقات»
import fs from 'node:fs';
import path from 'node:path';
import { HttpError, q, UPLOAD_DIR } from '../db.js';
import * as X from '../services/cx.js';
import { storeFile } from '../services/documents.js';
import { h, upload, importUpload, assertSafeXlsx, CK, sendXlsx, reportSheet } from './_http.js';
import { labelsPdf } from '../services/labels.js';

async function readSheet(file) {
  if (!file) throw new HttpError(400, 'اختر ملف Excel');
  assertSafeXlsx(file.buffer);
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(file.buffer);
  const ws = wb.worksheets[0]; if (!ws) throw new HttpError(400, 'الملف فارغ');
  const head = ws.getRow(1).values.slice(1).map((v) => String(v ?? '').trim()); const rows = [];
  const val = (v) => (v == null ? '' : v.richText ? v.richText.map((x) => x.text).join('') : v.text ?? v.result ?? (v instanceof Date ? v.toISOString().slice(0, 10) : v));
  ws.eachRow((r, i) => { if (i === 1) return; const o = {}; head.forEach((k, j) => { o[k] = val(r.getCell(j + 1).value); }); if (Object.values(o).some((v) => String(v).trim())) rows.push(o); });
  return rows;
}
// رابط QR على الملصقات من الإعداد (FUELAPP_PUBLIC_URL) عند ضبطه، لا من ترويسات الطلب
const origin = (req) => (process.env.FUELAPP_PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

// صلاحية الاستيراد تُفحص قبل قراءة الملف المرفوع أو تحليله
const canImport = (req, _res, next) => { try { X.assertImport(req.ctx, req.params.kind); next(); } catch (e) { next(e); } };

export default function register(api) {
  api.get('/cx/me', ...CK, h((req) => ({ perms: X.myPerms(req.ctx), inbox: X.requests(req.ctx, { box: 'inbox' }).length, fulfil: X.requests(req.ctx, { box: 'fulfil' }).length })));
  api.get('/cx/lookups', ...CK, h((req) => ({ types: Object.entries(X.TYPES).map(([key, t]) => ({ key, ...t })), asset_types: X.ASSET_TYPES, warehouses: X.warehouses(req.ctx),
    items: q.all('SELECT id, code, name, unit, tracking, unit_cost_halalas FROM cx_items WHERE company_id = ? AND active = 1 ORDER BY code', req.ctx.companyId),
    branches: q.all('SELECT id, name FROM branches WHERE company_id = ?', req.ctx.companyId), projects: q.all('SELECT id, code, name, branch_id FROM projects WHERE company_id = ?', req.ctx.companyId),
    members: q.all("SELECT m.id, u.name, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = ? AND m.active = 1 AND m.role <> 'driver' ORDER BY u.name", req.ctx.companyId),
    work_orders: X.workOrders(req.ctx, { status: 'open' }).map((w) => ({ id: w.id, no: w.no, title: w.title, target_label: w.target_label })), targets: (req.ctx.companyType === 'client' ? q.all("SELECT 'asset' type, id, code label, name FROM assets WHERE company_id = ? ORDER BY code", req.ctx.companyId) : q.all("SELECT 'vehicle' type, id, plate label, vehicle_type name FROM vehicles WHERE company_id = ? ORDER BY plate", req.ctx.companyId)),
    my_assets: X.myCustody(req.ctx).assets.map((a) => ({ id: a.id, code: a.code, name: a.name })), contracts: X.contractOptions(req.ctx) })));
  api.post('/cx/files', ...CK, upload.single('file'), h((req) => { if (!req.file) throw new HttpError(400, 'اختر ملفًا'); const r = storeFile(req.ctx, req.file, 'cx'); return { file_id: r.id, name: req.file.originalname, mime: req.file.mimetype }; }));
  // العُهد
  api.get('/cx/assets', ...CK, h((req) => X.assets(req.ctx, req.query)));
  api.post('/cx/assets', ...CK, h((req) => X.saveAsset(req.ctx, req.body || {})));
  api.put('/cx/assets/:id', ...CK, h((req) => X.saveAsset(req.ctx, req.body || {}, req.params.id)));
  api.get('/cx/assets/:id', ...CK, h((req) => X.assetDetail(req.ctx, req.params.id)));
  api.post('/cx/assets/:id/action', ...CK, h((req) => X.assetAction(req.ctx, req.params.id, req.body || {})));
  api.get('/cx/my', ...CK, h((req) => X.myCustody(req.ctx)));
  api.post('/cx/asset-moves/:id/confirm', ...CK, h((req) => X.confirmCustody(req.ctx, req.params.id, req.body || {})));
  api.get('/cx/asset-moves/:id/print', ...CK, h((req, res) => { res.type('html').send(X.handoverHtml(req.ctx, req.params.id)); }));
  api.get('/cx/clearance/:mid', ...CK, h((req) => X.clearance(req.ctx, req.params.mid)));
  // QR
  api.get('/cx/scan/:token', ...CK, h((req) => X.scan(req.ctx, req.params.token)));
  api.get('/cx/labels', ...CK, h(async (req, res) => { res.type('html').send(await X.labels(req.ctx, req.query.kind, String(req.query.ids || '').split(',').filter(Boolean), origin(req))); }));
  // المستودعات
  api.get('/cx/warehouses', ...CK, h((req) => X.warehouses(req.ctx)));
  api.post('/cx/warehouses', ...CK, h((req) => X.saveWarehouse(req.ctx, req.body || {})));
  api.put('/cx/warehouses/:id', ...CK, h((req) => X.saveWarehouse(req.ctx, req.body || {}, req.params.id)));
  api.get('/cx/items', ...CK, h((req) => X.items(req.ctx, req.query)));
  api.post('/cx/items', ...CK, h((req) => X.saveItem(req.ctx, req.body || {})));
  api.put('/cx/items/:id', ...CK, h((req) => X.saveItem(req.ctx, req.body || {}, req.params.id)));
  api.get('/cx/items/:id', ...CK, h((req) => X.itemDetail(req.ctx, req.params.id)));
  api.get('/cx/moves', ...CK, h((req) => X.stockMoves(req.ctx, req.query)));
  api.post('/cx/moves', ...CK, h((req) => X.stockMove(req.ctx, req.body || {})));
  api.get('/cx/work-orders', ...CK, h((req) => X.workOrders(req.ctx, req.query)));
  api.post('/cx/work-orders', ...CK, h((req) => X.createWorkOrder(req.ctx, req.body || {})));
  api.get('/cx/work-orders/:id', ...CK, h((req) => X.workOrder(req.ctx, req.params.id)));
  api.post('/cx/work-orders/:id/close', ...CK, h((req) => X.closeWorkOrder(req.ctx, req.params.id)));
  // الاستيراد
  api.get('/cx/import/assets/template', ...CK, h(async (req, res) => {
    const { default: ExcelJS } = await import('exceljs');
    const wb = new ExcelJS.Workbook(); wb.creator = 'هجوم';
    const ws = wb.addWorksheet('الأصول', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
    ws.columns = X.IMPORT_COLS.assets.map(([k, l]) => ({ header: l, key: k, width: k === 'name' ? 34 : k === 'site' ? 26 : 18 }));
    const hr = ws.getRow(1); hr.font = { bold: true, color: { argb: 'FFFFFFFF' } }; hr.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1240' } }; });
    ws.getColumn(1).numFmt = '@'; ws.getColumn(6).numFmt = '@';
    const branches = q.all('SELECT name FROM branches WHERE company_id = ? ORDER BY name', req.ctx.companyId).map((b) => b.name);
    const sites = [...q.all('SELECT code FROM projects WHERE company_id = ? ORDER BY code', req.ctx.companyId).map((p) => p.code), ...q.all('SELECT s.name FROM sites s JOIN projects p ON p.id = s.project_id WHERE p.company_id = ?', req.ctx.companyId).map((x) => x.name)];
    const lists = wb.addWorksheet('القوائم', { views: [{ rightToLeft: true }] });
    lists.getColumn(1).values = ['الأنواع', ...Object.values(X.ASSET_TYPES)]; lists.getColumn(2).values = ['الفروع', ...branches]; lists.getColumn(3).values = ['المشاريع والمواقع', ...sites];
    [1, 2, 3].forEach((c) => { lists.getColumn(c).width = 26; }); lists.getRow(1).font = { bold: true };
    for (let r = 2; r <= X.IMPORT_MAX + 1; r++) {
      ws.getCell(r, 3).dataValidation = { type: 'list', allowBlank: true, formulae: [`'القوائم'!$A$2:$A$${Object.keys(X.ASSET_TYPES).length + 1}`], showErrorMessage: true, errorTitle: 'النوع', error: 'اختر النوع من القائمة' };
      if (branches.length) ws.getCell(r, 4).dataValidation = { type: 'list', allowBlank: true, formulae: [`'القوائم'!$B$2:$B$${branches.length + 1}`] };
    }
    const ins = wb.addWorksheet('التعليمات', { views: [{ rightToLeft: true }] }); ins.getColumn(1).width = 110;
    ['تعليمات رفع الأصول — هجوم', `• الحد الأقصى ${X.IMPORT_MAX} أصل (صف بيانات) في الملف الواحد دون صف العناوين؛ قسّم الأعداد الأكبر إلى أكثر من ملف.`, '• الأعمدة الإلزامية: رقم الأصل، اسم الأصل، النوع. الفرع والمشروع أو الموقع والرقم التسلسلي اختيارية.', '• رقم الأصل فريد داخل الشركة: إذا أعدت رفع نفس الملف تظهر الأصول المسجلة «مكررة» ولا تُنشأ مرة ثانية.', '• النوع والفرع من ورقة «القوائم». المشروع أو الموقع: رمز المشروع أو اسم الموقع المسجل، أو نص الموقع إن لم يكن مسجلًا.', `• مثال صف: AST-0001 | لابتوب Dell Latitude 5440 | لابتوب | ${branches[0] || 'فرع الرياض'} | ${sites[0] || 'PRJ-101'} | DL5440-0001`, '• يصدر لكل أصل يُنشأ رمز QR تلقائيًا، وتُطبع الرموز دفعة واحدة PDF بعد الاعتماد.']
      .forEach((t, i) => { const r = ins.addRow([t]); if (!i) r.font = { bold: true, size: 13 }; });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="fuelapp.xlsx"; filename*=UTF-8''${encodeURIComponent('نموذج رفع الأصول')}.xlsx`);
    res.end(Buffer.from(await wb.xlsx.writeBuffer()));
  }));
  api.post('/cx/import/:kind/errors', ...CK, canImport, importUpload.single('file'), h(async (req, res) => {
    const kind = req.params.kind; const rows = X.importErrorRows(req.ctx, kind, await readSheet(req.file));
    await sendXlsx(res, 'أخطاء رفع ' + (kind === 'assets' ? 'الأصول' : 'الأصناف'), [{ name: 'للتصحيح', columns: [...X.IMPORT_COLS[kind].map(([k, l]) => [k, l]), ['_status', 'الحالة'], ['_reason', 'السبب'], ['_row', 'رقم الصف في الملف الأصلي']], rows }]);
  }));
  api.get('/cx/labels.pdf', ...CK, h(async (req, res) => {
    const d = X.labelData(req.ctx, { kind: req.query.kind || 'asset', ids: String(req.query.ids || '').split(',').filter(Boolean), batch: req.query.batch }, origin(req));
    const pdf = await labelsPdf({ ...d, single: req.query.single === '1', title: 'ملصقات QR — ' + d.company });
    const name = d.labels.length === 1 ? `ملصق ${d.labels[0].code}` : `ملصقات QR (${d.labels.length})`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="fuelapp.pdf"; filename*=UTF-8''${encodeURIComponent(name)}.pdf`);
    res.end(pdf);
  }));
  api.get('/cx/assets/:id/qr.svg', ...CK, h(async (req, res) => {
    const a = X.assetDetail(req.ctx, req.params.id).asset; const QR = await import('qrcode');
    res.type('image/svg+xml'); res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(await QR.toString(`${origin(req)}/x/${a.qr_token}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }));
  }));
  api.get('/cx/import/:kind/template', ...CK, h(async (req, res) => { const cols = X.IMPORT_COLS[req.params.kind]; if (!cols) throw new HttpError(404, 'غير معروف'); await sendXlsx(res, req.params.kind === 'assets' ? 'نموذج العهد' : 'نموذج الأصناف', [{ name: 'البيانات', columns: cols, rows: [] }]); }));
  api.post('/cx/import/:kind/check', ...CK, canImport, importUpload.single('file'), h(async (req) => { const rows = X.importCheck(req.ctx, req.params.kind, await readSheet(req.file)); return { max: X.IMPORT_MAX, rows, summary: { total: rows.length, new: rows.filter((r) => r.status === 'new').length, duplicate: rows.filter((r) => r.status === 'duplicate').length, error: rows.filter((r) => r.status === 'error').length } }; }));
  api.post('/cx/import/:kind/commit', ...CK, canImport, importUpload.single('file'), h(async (req) => X.importCommit(req.ctx, req.params.kind, await readSheet(req.file))));
  // الطلبات والموافقات
  api.get('/cx/requests', ...CK, h((req) => X.requests(req.ctx, req.query)));
  api.post('/cx/requests', ...CK, h((req) => X.createRequest(req.ctx, req.body || {})));
  api.get('/cx/requests/:id', ...CK, h((req) => X.requestDetail(req.ctx, req.params.id)));
  api.put('/cx/requests/:id', ...CK, h((req) => X.editRequest(req.ctx, req.params.id, req.body || {})));
  api.post('/cx/requests/:id/decide', ...CK, h((req) => X.decide(req.ctx, req.params.id, req.body || {})));
  api.post('/cx/requests/:id/cancel', ...CK, h((req) => X.cancelRequest(req.ctx, req.params.id, req.body?.reason)));
  api.post('/cx/requests/:id/fulfil-lines', ...CK, h((req) => X.fulfilLines(req.ctx, req.params.id, req.body || {})));
  api.post('/cx/requests/:id/fulfil', ...CK, h((req) => X.fulfilOther(req.ctx, req.params.id, req.body || {})));
  api.post('/cx/requests/:id/versions', ...CK, h((req) => X.addVersion(req.ctx, req.params.id, req.body || {})));
  api.get('/cx/delegations', ...CK, h((req) => X.delegations(req.ctx)));
  api.post('/cx/delegations', ...CK, h((req) => X.addDelegation(req.ctx, req.body || {})));
  api.post('/cx/delegations/:id/end', ...CK, h((req) => X.endDelegation(req.ctx, req.params.id)));
  // العقود
  api.get('/cx/contracts', ...CK, h((req) => X.contracts(req.ctx, req.query)));
  api.get('/cx/contracts/:id', ...CK, h((req) => X.contractDetail(req.ctx, req.params.id)));
  api.post('/cx/contracts/:id/send', ...CK, h((req) => X.sendContract(req.ctx, req.params.id, req.body || {})));
  api.get('/public/cs/:token', h((req) => X.publicContract(req.params.token)));
  api.get('/public/cs/:token/file', h((req, res) => { const f = X.publicContractFile(req.params.token); res.setHeader('Content-Type', f.mime); res.setHeader('Content-Disposition', `inline; filename="fuelapp"; filename*=UTF-8''${encodeURIComponent(f.original_name || 'contract.pdf')}`); fs.createReadStream(path.join(UPLOAD_DIR, f.storage_path)).pipe(res); }));
  api.post('/public/cs/:token/sign', h((req) => X.signContract(req.params.token, req.body || {})));
  // الإعدادات
  api.get('/cx/flows', ...CK, h((req) => X.flows(req.ctx)));
  api.post('/cx/flows', ...CK, h((req) => X.saveFlow(req.ctx, req.body || {})));
  api.put('/cx/flows/:id', ...CK, h((req) => X.saveFlow(req.ctx, req.body || {}, req.params.id)));
  api.get('/cx/grants', ...CK, h((req) => X.grants(req.ctx)));
  api.put('/cx/grants/:id', ...CK, h((req) => X.saveGrant(req.ctx, req.params.id, req.body || {})));
  api.get('/cx/settings', ...CK, h((req) => X.settings(req.ctx.companyId)));
  api.put('/cx/settings', ...CK, h((req) => X.saveSettings(req.ctx, req.body || {})));
  // اللوحة والتقارير
  api.get('/cx/dashboard', ...CK, h((req) => X.dashboard(req.ctx)));
  api.get('/cx/reports/:kind', ...CK, h(async (req, res) => {
    const r = X.reportSheets(req.ctx, req.params.kind, req.query);
    if (req.query.format !== 'xlsx') return r;
    const { format, ...filters } = req.query;
    await sendXlsx(res, r.title, [reportSheet(req.ctx, { name: r.title, title: r.title, filters, columns: r.columns, rows: r.rows })]);
  }));
}
