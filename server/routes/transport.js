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
import * as Ops from '../services/operations.js';
import { h, upload, client, C, CK, K, D, V, XP, A } from './_http.js';
import * as Growth from '../services/growth.js';
import * as Sec from '../services/security.js';

/** المستندات والطلبات والرحلات واختيار الناقل */
export default function register(api) {
  /* ---------------- المستندات والطلبات والرحلات (العميل) ---------------- */
  api.get('/documents', ...C, requireCap('order.create', 'doc.view'), h((req) => docs.listDocuments(req.ctx)));
  api.post('/documents', ...C, requireCap('order.create'), upload.single('file'), h((req) => docs.uploadAramcoDocument(req.ctx, req.file)));
  api.get('/documents/:id', ...C, requireCap('order.create', 'doc.view'), h((req) => docs.getDocument(req.ctx, req.params.id)));
  api.post('/documents/:id/approve', ...C, requireCap('order.create'), h((req) => docs.approveDocument(req.ctx, req.params.id, req.body)));
  api.get('/market/search', ...C, requireCap('order.create'), h((req) => trips.searchCarriers(req.query, req.ctx)));
  api.post('/orders', ...C, requireCap('order.create'), h((req) => {
    if (Sec.flag('orders.paused', false)) throw new HttpError(503, Sec.flag('maintenance.message', null) || 'استقبال الطلبات الجديدة موقوف مؤقتًا من إدارة فيول آب — الرحلات الجارية مستمرة');
    if (req.body.promo_code) Growth.checkPromo(req.ctx.companyId, req.body.promo_code); // يُرفض الكود قبل إنشاء الطلب
    const r = trips.createOrder(req.ctx, req.body);
    if (req.body.recurring_id && r.order_id && !r.duplicate) Ops.onRecurringOrdered(req.ctx, req.body.recurring_id, r.order_id);
    if (r.order_id && !r.duplicate) {
      if (req.body.promo_code) r.promo = Growth.attachPromo(req.ctx, r.order_id, req.body.promo_code);
      else Growth.onOrderCreated(q.get('SELECT * FROM orders WHERE id = ?', r.order_id));
    }
    return r;
  }));
  // الدفعة الأولى: دليل الناقلين، ملف الناقل، المفضلون لكل مشروع، التقييم، العرض البديل، صفحات المشروع والموقع
  api.get('/carriers', ...C, h((req) => Bk.carrierDirectory(req.ctx, req.query)));
  api.get('/carriers/:id', ...C, h((req) => Bk.carrierProfile(req.ctx, req.params.id)));
  api.put('/projects/:id/preferred-carriers', ...C, requireCap('order.create', 'org.manage'), h((req) => Bk.setProjectPreferred(req.ctx, req.params.id, req.body.carrier_ids)));
  api.get('/projects/:id', ...C, h((req) => Bk.projectView(req.ctx, req.params.id)));
  api.get('/sites/:id', ...C, h((req) => Bk.siteView(req.ctx, req.params.id)));
  api.put('/sites/:id/access', ...C, requireCap('org.manage', 'inventory.manage', 'receipt.confirm'), h((req) => Bk.updateSiteAccess(req.ctx, req.params.id, req.body)));
  api.get('/ratings', ...C, requireCap('order.create', 'receipt.confirm', 'org.manage', 'order.view'), h((req) => Bk.clientRatings(req.ctx)));
  api.post('/trips/:id/rating', ...C, requireCap('order.create', 'receipt.confirm', 'org.manage'), h((req) => Bk.rateTrip(req.ctx, req.params.id, req.body)));
  api.post('/carrier/trips/:id/counter', requireAuth, requireCap('carrier.dispatch'), h((req) => Bk.proposeCounter(req.ctx, req.params.id, req.body)));
  api.post('/counters/:id/:decision(accept|decline)', ...C, requireCap('order.create'), h((req) => Bk.decideCounter(req.ctx, req.params.id, req.params.decision === 'accept', req.body.note)));
  // «اختر شركة النقل»
  api.get('/market/carriers', ...C, requireCap('order.create'), h((req) => Mk.carrierCards(req.ctx, req.query)));
  api.post('/favorites/:carrierId', ...C, requireCap('order.create'), h((req) => Mk.setFavorite(req.ctx, req.params.carrierId, true)));
  api.delete('/favorites/:carrierId', ...C, requireCap('order.create'), h((req) => Mk.setFavorite(req.ctx, req.params.carrierId, false)));
  api.post('/quote-requests', ...C, requireCap('order.create'), h((req) => Mk.requestQuote(req.ctx, req.body)));
  api.get('/quote-requests', requireAuth, h((req) => Mk.listQuotes(req.ctx)));
  api.post('/carrier/quote-requests/:id/respond', requireAuth, requireCap('carrier.dispatch'), h((req) => Mk.respondQuote(req.ctx, req.params.id, req.body)));
  api.post('/orders/:id/reoffer', ...C, requireCap('order.create'), h((req) => trips.reofferOrder(req.ctx, req.params.id, req.body)));
  api.get('/orders/:id/context', ...C, requireCap('order.create'), h((req) => {
    const o = q.get(`SELECT o.*, ad.doc_number, ad.authorized_ml, lp.name loading_point_name, ca.name_ar carrier_name FROM orders o LEFT JOIN aramco_documents ad ON ad.id = o.aramco_document_id
        JOIN loading_points lp ON lp.id = o.loading_point_id LEFT JOIN companies ca ON ca.id = o.carrier_id WHERE o.id = ? AND o.company_id = ?`, req.params.id, req.ctx.companyId);
    if (!o) throw new HttpError(404, 'الطلب غير موجود');
    const stops = q.all("SELECT s.site_id, s.mode, s.tank_id, SUM(s.requested_ml) ml FROM trip_stops s JOIN trips t ON t.id = s.trip_id WHERE t.order_id = ? AND t.status <> 'cancelled' GROUP BY s.site_id, s.mode, s.tank_id", o.id);
    const ofs = q.all('SELECT f.carrier_id, f.status, f.deadline, f.reason, c.name_ar FROM order_offers f JOIN companies c ON c.id = f.carrier_id WHERE f.order_id = ? ORDER BY f.sent_at', o.id);
    const toHHMM = (iso) => new Date(new Date(iso).getTime() + 3 * 3600e3).toISOString().slice(11, 16);
    return { id: o.id, number: o.number, loading_point_id: o.loading_point_id, loading_point_name: o.loading_point_name, product: o.product, date: o.requested_date, window_start: toHHMM(o.window_start), window_end: toHHMM(o.window_end),
      stops: stops.map((x) => ({ site_id: x.site_id, mode: x.mode, tank_id: x.tank_id, quantity_liters: x.ml / 1000 })), doc_number: o.doc_number, aramco_document_id: o.aramco_document_id,
      needs_carrier: trips.needsCarrier(o.id), offers: ofs.map((f) => ({ ...f, status: f.status === 'pending' && f.deadline < now() ? 'expired' : f.status })) };
  }));
  api.get('/trips', requireAuth, h((req) => {
    const c = req.ctx; const where = []; const p = [];
    if (c.companyType === 'client') { if (!c.can('order.view')) throw new HttpError(403, 'غير مصرح'); where.push('t.company_id = ?'); p.push(c.companyId); { const sc = projectScope(c, 'o.project_id'); if (sc.sql) { where.push(sc.sql.slice(5)); p.push(...sc.params); } } }
    else if (c.role === 'driver') { where.push('t.driver_id = ?'); p.push(c.driverId); }
    else if (c.companyType === 'carrier') { where.push("(t.carrier_id = ? OR (t.status = 'awaiting_acceptance' AND EXISTS (SELECT 1 FROM order_offers f WHERE f.order_id = t.order_id AND f.carrier_id = ? AND f.status = 'pending')))"); p.push(c.companyId, c.companyId); }
    else if (c.can('platform.view')) where.push('1=1');
    if (req.query.status) { where.push('t.status IN (' + req.query.status.split(',').map(() => '?').join(',') + ')'); p.push(...req.query.status.split(',')); }
    const showPrice = c.can('price.view') || c.can('platform.finance');
    return q.all(`SELECT t.id, t.number, t.status, t.planned_start, t.window_start, t.window_end, t.accept_deadline, t.loaded_ml, t.delivered_at, t.created_at, o.number order_number, o.product, o.quantity_ml,
        ${showPrice ? 'o.transport_halalas,' : ''} lp.name loading_point_name, cl.name_ar client_name, ca.name_ar carrier_name, v.plate, d.name driver_name, p.name project_name,
        (SELECT GROUP_CONCAT(st.name, '، ') FROM trip_stops s JOIN sites st ON st.id = s.site_id WHERE s.trip_id = t.id) sites,
        (SELECT GROUP_CONCAT(DISTINCT st.city) FROM trip_stops s JOIN sites st ON st.id = s.site_id WHERE s.trip_id = t.id) cities,
        (SELECT GROUP_CONCAT(DISTINCT s.mode) FROM trip_stops s WHERE s.trip_id = t.id) modes, o.id order_id, o.status order_status,
        (SELECT CASE WHEN f.status = 'pending' AND f.deadline < strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN 'expired' ELSE f.status END FROM order_offers f WHERE f.order_id = o.id ORDER BY f.sent_at DESC LIMIT 1) offer_status
      FROM trips t JOIN orders o ON o.id = t.order_id JOIN loading_points lp ON lp.id = o.loading_point_id JOIN companies cl ON cl.id = t.company_id JOIN companies ca ON ca.id = t.carrier_id
      LEFT JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN drivers d ON d.id = t.driver_id LEFT JOIN projects p ON p.id = o.project_id
      WHERE ${where.join(' AND ')} ORDER BY t.created_at DESC LIMIT 300`, ...p).map((t) => ({ ...t, status_ar: trips.TRIP_STATUS_AR[t.status], client_name: c.companyType === 'carrier' || c.role === 'driver' ? t.client_name : undefined }));
  }));
  api.get('/trips/:id', requireAuth, h((req) => trips.tripView(req.ctx, req.params.id)));
  api.post('/trips/:id/cancel', ...C, requireCap('order.create'), h((req) => trips.cancelTrip(req.ctx, req.params.id, req.body.reason)));
  api.post('/trips/:id/stops/:sid/confirm', ...C, requireCap('receipt.confirm'), h((req) => {
    const s = q.get('SELECT s.* FROM trip_stops s JOIN trips t ON t.id = s.trip_id WHERE s.id = ? AND t.id = ? AND t.company_id = ?', req.params.sid, req.params.id, req.ctx.companyId);
    if (!s) throw new HttpError(404, 'نقطة التسليم غير موجودة');
    if (req.ctx.scopeSiteId && s.site_id !== req.ctx.scopeSiteId) throw new HttpError(403, 'خارج نطاق موقعك');
    return trips.confirmStop(req.ctx, s, req.body);
  }));
  api.get('/trips/:id/report', requireAuth, h((req, res) => { res.type('html').send(rep.tripReportHtml(req.ctx, req.params.id, req.ctx.token)); }));

  // رابط محدود الصلاحية لمستلم الموقع (بدون حساب)
  api.get('/public/receipt/:token', h((req) => {
    const s = q.get(`SELECT s.*, t.number trip_number, t.status trip_status, t.id trip_id, st.name site_name, ca.name_ar carrier_name, v.plate, d.name driver_name, o.product
        FROM trip_stops s JOIN trips t ON t.id = s.trip_id JOIN sites st ON st.id = s.site_id JOIN companies ca ON ca.id = t.carrier_id JOIN orders o ON o.id = t.order_id
        LEFT JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN drivers d ON d.id = t.driver_id WHERE s.receipt_token = ?`, req.params.token);
    if (!s) throw new HttpError(404, 'الرابط غير صالح');
    return { trip_number: s.trip_number, trip_status_ar: trips.TRIP_STATUS_AR[s.trip_status], site_name: s.site_name, carrier_name: s.carrier_name, plate: s.plate, driver_name: s.driver_name,
      product: docs.PRODUCTS[s.product], requested_ml: s.requested_ml, delivered_ml: s.delivered_ml, status: s.status, receiver_ack: s.receiver_ack, receiver_name: s.receiver_name };
  }));
  api.post('/public/receipt/:token', h((req) => {
    const s = q.get('SELECT * FROM trip_stops WHERE receipt_token = ?', req.params.token); if (!s) throw new HttpError(404, 'الرابط غير صالح');
    const { ack, note, name } = req.body; if (!name) throw new HttpError(400, 'اكتب اسم المستلم');
    return trips.confirmStop({ userId: null, userName: name, role: 'site_receiver_link', companyId: null }, s, { ack, note, actorName: name });
  }));

}
