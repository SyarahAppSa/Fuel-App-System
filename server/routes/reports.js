import * as Trk from '../services/tracking.js';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { q, tx, uid, now, audit, notify, HttpError, ROOT, L, ML } from '../db.js';
import { authMiddleware, requireAuth, requireCap, verifyPassword, createSession, ROLE_LABELS, ROLE_CAPS, projectScope } from '../auth.js';
import * as trips from '../services/trips.js';
import * as inv from '../services/inventory.js';
import * as fuel from '../services/fueling.js';
import * as docs from '../services/documents.js';
import * as rep from '../services/reports.js';
import * as Con from '../services/contracts.js';
import * as Adm from '../services/admin.js';
import * as Fin from '../services/finance.js';
import * as Mk from '../services/market.js';
import * as Bk from '../services/booking.js';
import { hashPassword } from '../auth.js';
import { sampleAramcoPdf } from '../samples.js';
import { h, upload, client, C, CK, K, D, V, XP, A } from './_http.js';

/** الاستثناءات والتقارير */
export default function register(api) {
  /* ---------------- الموافقات والاستثناءات ---------------- */
  api.get('/exceptions', ...C, requireCap('exception.decide', 'fueling.view', 'order.view'), h((req) => q.all(`SELECT e.*, u.name decided_by_name FROM exceptions e LEFT JOIN users u ON u.id = e.decided_by
      WHERE e.company_id = ? ORDER BY CASE e.status WHEN 'open' THEN 0 ELSE 1 END, e.created_at DESC LIMIT 200`, req.ctx.companyId).map((e) => ({ ...e, details: JSON.parse(e.details_json || '{}'), details_json: undefined }))));
  api.post('/exceptions/:id/decide', ...C, requireCap('exception.decide'), h((req) => tx(() => {
    const e = q.get("SELECT * FROM exceptions WHERE id = ? AND company_id = ? AND status = 'open'", req.params.id, req.ctx.companyId);
    if (!e) throw new HttpError(404, 'الاستثناء غير موجود أو معالج');
    const { decision, reason, accepted_liters } = req.body;
    if (!['approved', 'rejected'].includes(decision) || !reason) throw new HttpError(400, 'حدد القرار والسبب');
    if (e.type === 'stock_variance' && decision === 'approved') inv.approveStockVariance(req.ctx, e.ref_id);
    if (e.type === 'stock_variance' && decision === 'rejected') q.run("UPDATE stock_counts SET status='rejected' WHERE id = ?", e.ref_id);
    if (e.type === 'quantity_variance' && e.ref_type === 'trip_stop') {
      const s = q.get('SELECT * FROM trip_stops WHERE id = ?', e.ref_id); const t = q.get('SELECT * FROM trips WHERE id = ?', s.trip_id);
      const qty = decision === 'approved' && accepted_liters ? ML(accepted_liters) : s.delivered_ml;
      if (qty !== s.delivered_ml) q.run('UPDATE trip_stops SET delivered_ml = ? WHERE id = ?', qty, s.id);
      q.run("UPDATE trip_stops SET status = 'confirmed' WHERE id = ?", s.id);
      inv.createReceiptForStop(req.ctx, t, { ...s, delivered_ml: qty }, qty);
    }
    q.run('UPDATE exceptions SET status = ?, decided_by = ?, decided_at = ?, decision_reason = ? WHERE id = ?', decision, req.ctx.userId, now(), reason, e.id);
    audit(req.ctx, 'exception.' + decision, 'exception', e.id, { reason, accepted_liters });
    const tripId = e.ref_type === 'trip' ? e.ref_id : e.ref_type === 'trip_stop' ? q.get('SELECT trip_id FROM trip_stops WHERE id = ?', e.ref_id)?.trip_id : null;
    if (tripId) trips.maybeCloseTrip(req.ctx, tripId);
    return { ok: true };
  })));

  /* ---------------- التقارير ---------------- */
  api.get('/dashboard', ...C, h((req) => rep.dashboard(req.ctx, req.query)));
  api.get('/reports/asset/:id', ...C, requireCap('asset.view'), h((req) => {
    const r = rep.assetReport(req.ctx, req.params.id, req.query);
    // التتبع (إن كان مفعّلًا): الحالة، وموقع المعدة وقت كل عملية تزويد
    const st = Trk.targetState('asset', req.params.id);
    const tracked = !!q.get("SELECT 1 FROM tracking_links WHERE target_type = 'asset' AND target_id = ? LIMIT 1", req.params.id);
    return { ...r, tracking: st, rows: tracked ? r.rows.map((x) => ({ ...x, loc: x.status === 'approved' ? Trk.fuelingLocation(x) : null })) : r.rows };
  }));
  api.get('/reports/cycle', ...C, requireCap('report.view', 'inventory.view'), h((req) => rep.cycleReport(req.ctx)));
  api.get('/reports/fuelings.csv', ...C, requireCap('fueling.view'), h((req, res) => {
    const rows = rep.fuelingRows(req.ctx, { ...req.query, limit: 5000 });
    audit(req.ctx, 'export.fuelings', 'report', null, { rows: rows.length, filters: req.query });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="fuelapp-fuelings.csv"');
    res.send(rep.toCsv(rows, rep.FUELING_CSV_COLS.filter((c) => req.ctx.can('price.view') || c[1] !== 'التكلفة (ر.س)')));
  }));
  // تصدير Excel فعلي (xlsx) لسجل التزويد، من اليمين لليسار
  api.get('/reports/fuelings.xlsx', ...C, requireCap('fueling.view'), h(async (req, res) => {
    const { default: ExcelJS } = await import('exceljs');
    const rows = rep.fuelingRows(req.ctx, { ...req.query, limit: 5000 });
    const cols = rep.FUELING_CSV_COLS.filter((c) => req.ctx.can('price.view') || c[1] !== 'التكلفة (ر.س)');
    const wb = new ExcelJS.Workbook(); wb.creator = 'فيول آب';
    const ws = wb.addWorksheet('سجل التزويد', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
    ws.columns = cols.map((c) => ({ header: c[1], width: Math.max(12, c[1].length + 4) }));
    for (const r of rows) ws.addRow(cols.map((c) => (typeof c[0] === 'function' ? c[0](r) : r[c[0]])));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF000098' } };
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    audit(req.ctx, 'export.fuelings.xlsx', 'report', null, { rows: rows.length });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="fuelapp-fuelings.xlsx"');
    res.end(Buffer.from(await wb.xlsx.writeBuffer()));
  }));
  // مستند أرامكو تجريبي لتجربة الرفع (معلّم بأنه نموذج غير رسمي)
  api.get('/demo/sample-aramco.pdf', requireAuth, h((req, res) => {
    const liters = Math.min(Number(req.query.liters) || 20000, 100000);
    const no = 'SA-DEMO-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + String(Math.floor(Math.random() * 9000) + 1000);
    const lp = q.get('SELECT * FROM loading_points WHERE id = ?', req.query.lp || 'lp_ryd');
    const d = (o) => new Date(Date.now() + o * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${no}.pdf"`);
    res.send(sampleAramcoPdf({ docNumber: no, lpCode: lp.code, lpName: lp.city === 'الرياض' ? 'Riyadh Distribution Plant' : lp.code + ' Plant', liters, issue: d(0), valid: d(30) }));
  }));
  api.get('/audit', ...C, requireCap('org.manage'), h((req) => q.all('SELECT a.*, u.name user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.company_id = ? ORDER BY a.id DESC LIMIT 200', req.ctx.companyId)));

}
