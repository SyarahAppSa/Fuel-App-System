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

/** العقود والناقل والسائق */
export default function register(api) {
  /* ---------------- العقود والباقات وحجز السعة ---------------- */
  api.get('/contracts', ...CK, h((req) => ({ contracts: Con.listContracts(req.ctx), packages: Con.listPackages(req.ctx), reservations: Con.listReservations(req.ctx),
    carriers: req.ctx.companyType === 'client' ? q.all("SELECT id, name_ar FROM companies WHERE type='carrier' AND status='approved' ORDER BY name_ar") : [] })));
  api.post('/contracts', ...C, requireCap('order.create'), h((req) => Con.createContract(req.ctx, req.body)));
  api.post('/packages', ...C, requireCap('order.create'), h((req) => Con.createPackage(req.ctx, req.body)));
  api.post('/capacity', ...C, requireCap('order.create'), h((req) => Con.createReservation(req.ctx, req.body)));
  api.get('/capacity/check', ...C, requireCap('order.create'), h((req) => Con.carrierCapacity(req.query.carrier_id, req.query.product || 'diesel', req.query.period_start, req.query.period_end)));
  api.post('/carrier/:kind(contract|package|capacity)/:id/:decision(accept|reject)', requireAuth, requireCap('carrier.dispatch'),
    h((req) => Con.carrierDecide(req.ctx, req.params.kind, req.params.id, { decision: req.params.decision, reason: req.body.reason })));

  /* ---------------- الناقل ---------------- */
  api.get('/carrier/overview', ...K, h((req) => {
    const c = req.ctx.companyId;
    return {
      by_status: q.all('SELECT status, COUNT(*) n FROM trips WHERE carrier_id = ? GROUP BY status', c).map((r) => ({ ...r, label: trips.TRIP_STATUS_AR[r.status] })),
      revenue_halalas: q.get("SELECT COALESCE(SUM(o.transport_halalas),0) s FROM trips t JOIN orders o ON o.id = t.order_id WHERE t.carrier_id = ? AND t.status IN ('delivered','under_review','closed')", c).s,
      vehicles: q.get('SELECT COUNT(*) n FROM vehicles WHERE company_id = ?', c).n, drivers: q.get('SELECT COUNT(*) n FROM drivers WHERE company_id = ?', c).n,
      performance: trips.carrierPerformance(c, '', ''),
    };
  }));
  api.post('/carrier/trips/:id/accept', ...K, requireCap('carrier.dispatch'), h((req) => trips.acceptTrip(req.ctx, req.params.id)));
  api.post('/carrier/trips/:id/reject', ...K, requireCap('carrier.dispatch'), h((req) => trips.rejectTrip(req.ctx, req.params.id, req.body.reason)));
  api.post('/carrier/trips/:id/assign', ...K, requireCap('carrier.dispatch'), h((req) => trips.assignTrip(req.ctx, req.params.id, req.body)));
  api.get('/carrier/trips/:id/candidates', ...K, requireCap('carrier.dispatch'), h((req) => {
    const t = q.get('SELECT t.*, o.product, (SELECT COALESCE(SUM(requested_ml),0) FROM trip_stops WHERE trip_id = t.id) quantity_ml FROM trips t JOIN orders o ON o.id = t.order_id WHERE t.id = ? AND t.carrier_id = ?', req.params.id, req.ctx.companyId);
    if (!t) throw new HttpError(404, 'الرحلة غير موجودة');
    return { vehicles: trips.eligibleVehicles(req.ctx.companyId, t.product, t.quantity_ml, t.planned_start, t.planned_end, t.id), drivers: trips.eligibleDrivers(req.ctx.companyId, t.planned_start, t.planned_end, t.id) };
  }));
  api.get('/carrier/fleet', ...K, h((req) => ({
    vehicles: q.all('SELECT * FROM vehicles WHERE company_id = ? ORDER BY plate', req.ctx.companyId),
    drivers: q.all('SELECT d.*, u.email FROM drivers d LEFT JOIN users u ON u.id = d.user_id WHERE d.company_id = ? ORDER BY name', req.ctx.companyId),
    prices: q.all('SELECT rp.*, lp.name loading_point_name FROM route_prices rp JOIN loading_points lp ON lp.id = rp.loading_point_id WHERE carrier_id = ? ORDER BY lp.name, delivery_city', req.ctx.companyId),
    coverage: q.all('SELECT * FROM carrier_coverage WHERE carrier_id = ?', req.ctx.companyId),
    logo_url: q.get('SELECT logo_file_id FROM companies WHERE id = ?', req.ctx.companyId).logo_file_id ? `/api/public/logos/${req.ctx.companyId}` : null,
  })));
  api.post('/carrier/vehicles', ...K, requireCap('carrier.fleet'), h((req) => {
    const b = req.body; if (!b.plate || !b.capacity_liters) throw new HttpError(400, 'اللوحة والسعة مطلوبتان');
    const id = uid('veh_'); q.run('INSERT INTO vehicles(id,company_id,plate,capacity_ml,products,docs_valid_until) VALUES (?,?,?,?,?,?)', id, req.ctx.companyId, b.plate, ML(b.capacity_liters), (b.products || ['diesel']).join(','), b.docs_valid_until || null); return { id };
  }));
  api.post('/carrier/drivers', ...K, requireCap('carrier.fleet'), h((req) => {
    const b = req.body; if (!b.name) throw new HttpError(400, 'الاسم مطلوب');
    const id = uid('drv_'); q.run('INSERT INTO drivers(id,company_id,name,phone,license_no,license_expiry) VALUES (?,?,?,?,?,?)', id, req.ctx.companyId, b.name, b.phone || null, b.license_no || null, b.license_expiry || null); return { id };
  }));
  api.post('/carrier/prices', ...K, requireCap('carrier.prices'), h((req) => {
    const b = req.body; if (!b.loading_point_id || !b.delivery_city || !b.price_sar) throw new HttpError(400, 'أكمل بيانات المسار والسعر');
    const id = uid('rp_');
    tx(() => {
      q.run(`INSERT INTO route_prices(id,carrier_id,loading_point_id,delivery_city,product,pricing_type,price_halalas,waiting_fee_halalas_per_hour,cancel_fee_halalas) VALUES (?,?,?,?,?,?,?,?,?)`,
        id, req.ctx.companyId, b.loading_point_id, b.delivery_city, b.product || 'diesel', b.pricing_type || 'fixed', Math.round(b.price_sar * 100), Math.round((b.waiting_fee_sar || 0) * 100), Math.round((b.cancel_fee_sar || 0) * 100));
      q.run("INSERT OR IGNORE INTO carrier_coverage(id,carrier_id,kind,ref) VALUES (?,?,'loading',?)", uid('cov_'), req.ctx.companyId, b.loading_point_id);
      q.run("INSERT OR IGNORE INTO carrier_coverage(id,carrier_id,kind,ref) VALUES (?,?,'delivery',?)", uid('cov_'), req.ctx.companyId, b.delivery_city);
    });
    return { id };
  }));
  api.post('/carrier/logo', ...K, requireCap('carrier.fleet'), upload.single('logo'), h((req) => {
    if (!req.file || !req.file.mimetype.startsWith('image/')) throw new HttpError(400, 'أرفق صورة الشعار (PNG أو JPG أو WEBP)');
    const f = docs.storeFile(req.ctx, req.file, 'company_logo');
    q.run('UPDATE companies SET logo_file_id = ? WHERE id = ?', f.id, req.ctx.companyId);
    audit(req.ctx, 'company.logo', 'company', req.ctx.companyId); return { ok: true, logo_url: `/api/public/logos/${req.ctx.companyId}` };
  }));
  api.post('/carrier/coverage', ...K, requireCap('carrier.prices'), h((req) => {
    const { kind, ref } = req.body; if (!['loading', 'delivery'].includes(kind) || !ref) throw new HttpError(400, 'حدد نوع التغطية والموقع');
    if (kind === 'loading' && !q.get('SELECT 1 FROM loading_points WHERE id = ?', ref)) throw new HttpError(400, 'نقطة تحميل غير معروفة');
    q.run('INSERT OR IGNORE INTO carrier_coverage(id,carrier_id,kind,ref) VALUES (?,?,?,?)', uid('cov_'), req.ctx.companyId, kind, String(ref).trim()); return { ok: true };
  }));
  api.delete('/carrier/coverage/:id', ...K, requireCap('carrier.prices'), h((req) => { q.run('DELETE FROM carrier_coverage WHERE id = ? AND carrier_id = ?', req.params.id, req.ctx.companyId); return { ok: true }; }));
  api.post('/carrier/prices/:id/toggle', ...K, requireCap('carrier.prices'), h((req) => { q.run('UPDATE route_prices SET active = 1 - active WHERE id = ? AND carrier_id = ?', req.params.id, req.ctx.companyId); return { ok: true }; }));

  /* ---------------- السائق ---------------- */
  api.post('/driver/trips/:id/advance', ...D, h((req) => trips.driverAdvance(req.ctx, req.params.id, req.body)));
  api.post('/driver/trips/:id/stops/:sid/deliver', ...D, h((req) => trips.driverDeliverStop(req.ctx, req.params.id, req.params.sid, req.body)));
  api.post('/driver/trips/:id/photos', ...D, upload.single('photo'), h((req) => {
    const dup = req.body.client_op_id && q.get('SELECT id FROM trip_photos WHERE client_op_id = ?', req.body.client_op_id);
    if (dup) return { ok: true, duplicate: true, id: dup.id };
    trips.driverTrip(req.ctx, req.params.id);
    if (!req.file) throw new HttpError(400, 'أرفق الصورة');
    const f = docs.storeFile(req.ctx, req.file, 'trip_photo');
    return trips.addPhoto(req.ctx, req.params.id, { ...req.body, file_id: f.id, lat: req.body.lat ? Number(req.body.lat) : null, lng: req.body.lng ? Number(req.body.lng) : null });
  }));

}
