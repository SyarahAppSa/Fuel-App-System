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

/** هيكل الشركة والمعدات وNFC والتزويد والخزانات */
export default function register(api) {
  /* ---------------- هيكل الشركة العميلة ---------------- */
  api.get('/org', ...C, h((req) => {
    const c = req.ctx.companyId; const sc = projectScope(req.ctx, 'id');
    return {
      branches: q.all('SELECT * FROM branches WHERE company_id = ?', c),
      projects: q.all('SELECT * FROM projects WHERE company_id = ?' + sc.sql + ' ORDER BY code', c, ...sc.params),
      cost_centers: q.all('SELECT * FROM cost_centers WHERE company_id = ? ORDER BY code', c),
      sites: q.all('SELECT * FROM sites WHERE company_id = ?' + projectScope(req.ctx).sql + ' ORDER BY name', c, ...projectScope(req.ctx).params),
      tanks: q.all('SELECT t.*, s.name site_name FROM tanks t JOIN sites s ON s.id = t.site_id WHERE t.company_id = ? ORDER BY t.code', c).map((t) => ({ ...t, ...inv.tankBalance(t.id) })),
      users: req.ctx.can('org.manage') ? q.all('SELECT u.id, u.name, u.email, m.role, m.scope_project_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = ?', c).map((u) => ({ ...u, role_ar: ROLE_LABELS[u.role] })) : [],
    };
  }));
  api.post('/projects', ...C, requireCap('org.manage'), h((req) => {
    const { code, name, budget_liters, budget_sar, cost_center_id } = req.body; if (!code || !name) throw new HttpError(400, 'الرمز والاسم مطلوبان');
    const id = uid('prj_'); q.run('INSERT INTO projects(id,company_id,code,name,budget_ml,budget_halalas,cost_center_id) VALUES (?,?,?,?,?,?,?)', id, req.ctx.companyId, code, name, budget_liters ? ML(budget_liters) : null, budget_sar ? Math.round(budget_sar * 100) : null, cost_center_id || null);
    audit(req.ctx, 'project.create', 'project', id); return { id };
  }));
  api.post('/sites', ...C, requireCap('org.manage'), h((req) => {
    const b = req.body; if (!b.name || !b.city) throw new HttpError(400, 'الاسم والمدينة مطلوبان');
    const id = uid('sit_'); q.run('INSERT INTO sites(id,company_id,project_id,name,city,lat,lng,receiver_name,receiver_phone,access_notes) VALUES (?,?,?,?,?,?,?,?,?,?)', id, req.ctx.companyId, b.project_id || null, b.name, b.city, b.lat || null, b.lng || null, b.receiver_name || null, b.receiver_phone || null, b.access_notes || null);
    audit(req.ctx, 'site.create', 'site', id, { name: b.name, city: b.city, project_id: b.project_id || null });
    return { id };
  }));
  api.post('/tanks', ...C, requireCap('org.manage', 'inventory.manage'), h((req) => {
    const b = req.body; if (!b.site_id || !b.code || !b.capacity_liters) throw new HttpError(400, 'الموقع والرمز والسعة مطلوبة');
    if (!q.get('SELECT 1 FROM sites WHERE id = ? AND company_id = ?', b.site_id, req.ctx.companyId)) throw new HttpError(404, 'الموقع غير موجود');
    const id = uid('tnk_'); q.run('INSERT INTO tanks(id,company_id,site_id,code,name,product,capacity_ml,reorder_ml) VALUES (?,?,?,?,?,?,?,?)', id, req.ctx.companyId, b.site_id, b.code, b.name || b.code, b.product || 'diesel', ML(b.capacity_liters), ML(b.reorder_liters || 0));
    audit(req.ctx, 'tank.create', 'tank', id, { site_id: b.site_id, code: b.code, product: b.product || 'diesel', capacity_liters: Number(b.capacity_liters) });
    return { id };
  }));

  /* ---------------- الأصول ---------------- */
  const assetSelect = `SELECT a.*, p.name project_name, p.code project_code, s.name site_name, cc.code cost_center_code,
      (SELECT display_no FROM nfc_tags WHERE asset_id = a.id AND status='active') tag_display_no,
      (SELECT COUNT(*) FROM nfc_tags WHERE asset_id = a.id AND status='pending_activation') tag_pending,
      (SELECT MAX(created_at) FROM fuelings WHERE asset_id = a.id AND status='approved') last_fueling_at,
      (SELECT meter_value FROM fuelings WHERE asset_id = a.id AND status='approved' AND meter_value IS NOT NULL ORDER BY created_at DESC LIMIT 1) last_meter,
      (SELECT 1 FROM qr_codes WHERE kind='asset' AND ref_id = a.id AND status='active') has_qr,
      (SELECT COALESCE(SUM(quantity_ml),0) FROM fuelings WHERE asset_id = a.id AND status='approved' AND created_at >= ?) month_ml
    FROM assets a LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN sites s ON s.id = a.site_id LEFT JOIN cost_centers cc ON cc.id = a.cost_center_id`;
  const monthStart = () => new Date(Date.now() - 30 * 864e5).toISOString();
  api.get('/assets', ...C, requireCap('asset.view', 'fueling.create'), h((req) => {
    const sc = projectScope(req.ctx, 'a.project_id');
    const where = ['a.company_id = ?']; const p = [monthStart(), req.ctx.companyId];
    for (const k of ['project_id', 'site_id', 'category', 'status']) if (req.query[k]) { where.push(`a.${k} = ?`); p.push(req.query[k]); }
    if (req.query.q) { where.push('(a.code LIKE ? OR a.name LIKE ? OR a.plate_or_serial LIKE ?)'); p.push(...Array(3).fill(`%${req.query.q}%`)); }
    if (req.query.branch_id) { where.push('p.branch_id = ?'); p.push(req.query.branch_id); }
    return q.all(`${assetSelect} WHERE ${where.join(' AND ')}${sc.sql} ORDER BY a.code`, ...p, ...sc.params);
  }));
  api.get('/assets/:id', ...C, requireCap('asset.view', 'fueling.create'), h((req) => {
    const a = q.get(`${assetSelect} WHERE a.id = ? AND a.company_id = ?`, monthStart(), req.params.id, req.ctx.companyId);
    if (!a || (req.ctx.scoped && !req.ctx.inScope(a.project_id))) throw new HttpError(404, 'الأصل غير موجود'); return a;
  }));
  const assetFields = ['code', 'name', 'category', 'fuel_type', 'plate_or_serial', 'project_id', 'site_id', 'cost_center_id', 'status', 'meter_type'];
  function upsertAsset(ctx, b, id) {
    const vals = { ...Object.fromEntries(assetFields.map((k) => [k, b[k] ?? null])), tank_capacity_ml: b.tank_capacity_liters ? ML(b.tank_capacity_liters) : null,
      per_tx_limit_ml: b.per_tx_limit_liters ? ML(b.per_tx_limit_liters) : null, daily_limit_ml: b.daily_limit_liters ? ML(b.daily_limit_liters) : null, monthly_limit_ml: b.monthly_limit_liters ? ML(b.monthly_limit_liters) : null };
    if (!vals.code || !vals.name || !vals.category || !vals.fuel_type) throw new HttpError(400, 'الرقم الداخلي والاسم والتصنيف ونوع الوقود مطلوبة');
    vals.status ||= 'active'; vals.meter_type ||= 'none';
    if (id) {
      delete vals.project_id; delete vals.site_id; delete vals.cost_center_id; // النقل بين المشاريع له إجراء مستقل بتاريخ نفاذ
      const keys = Object.keys(vals); q.run(`UPDATE assets SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE id = ? AND company_id = ?`, ...keys.map((k) => vals[k]), id, ctx.companyId);
      audit(ctx, 'asset.update', 'asset', id, vals); return { id };
    }
    const nid = uid('ast_'); const keys = Object.keys(vals);
    q.run(`INSERT INTO assets(id,company_id,${keys.join(',')}) VALUES (?,?,${keys.map(() => '?').join(',')})`, nid, ctx.companyId, ...keys.map((k) => vals[k]));
    q.run('INSERT INTO asset_assignments(id,asset_id,project_id,site_id,cost_center_id,effective_from,created_by) VALUES (?,?,?,?,?,?,?)', uid('asg_'), nid, vals.project_id, vals.site_id, vals.cost_center_id, now(), ctx.userId);
    return { id: nid };
  }
  api.post('/assets', ...C, requireCap('asset.manage'), h((req) => {
    try { return upsertAsset(req.ctx, req.body); } catch (e) { if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'الرقم الداخلي مستخدم'); throw e; }
  }));
  api.put('/assets/:id', ...C, requireCap('asset.manage'), h((req) => upsertAsset(req.ctx, req.body, req.params.id)));
  api.post('/assets/:id/move', ...C, requireCap('asset.manage'), h((req) => tx(() => {
    const a = q.get('SELECT * FROM assets WHERE id = ? AND company_id = ?', req.params.id, req.ctx.companyId); if (!a) throw new HttpError(404, 'الأصل غير موجود');
    const { project_id, site_id, cost_center_id, effective_from } = req.body;
    const site = q.get('SELECT * FROM sites WHERE id = ? AND company_id = ?', site_id, req.ctx.companyId); if (!site) throw new HttpError(400, 'حدد الموقع الجديد');
    const eff = effective_from ? new Date(effective_from).toISOString() : now();
    q.run('UPDATE assets SET project_id = ?, site_id = ?, cost_center_id = COALESCE(?, cost_center_id) WHERE id = ?', project_id || site.project_id, site.id, cost_center_id || null, a.id);
    q.run('INSERT INTO asset_assignments(id,asset_id,project_id,site_id,cost_center_id,effective_from,created_by) VALUES (?,?,?,?,?,?,?)', uid('asg_'), a.id, project_id || site.project_id, site.id, cost_center_id || a.cost_center_id, eff, req.ctx.userId);
    audit(req.ctx, 'asset.move', 'asset', a.id, { from: a.project_id, to: project_id || site.project_id, eff }); return { ok: true };
  })));
  // استيراد CSV: معاينة وكشف مكرر وتقرير أخطاء لكل صف
  api.post('/assets/import', ...C, requireCap('asset.manage'), h((req) => {
    const { rows, commit } = req.body; if (!Array.isArray(rows)) throw new HttpError(400, 'لا توجد صفوف');
    const projects = Object.fromEntries(q.all('SELECT id, code FROM projects WHERE company_id = ?', req.ctx.companyId).map((p) => [p.code, p.id]));
    const ccs = Object.fromEntries(q.all('SELECT id, code FROM cost_centers WHERE company_id = ?', req.ctx.companyId).map((p) => [p.code, p.id]));
    const sites = Object.fromEntries(q.all('SELECT id, name FROM sites WHERE company_id = ?', req.ctx.companyId).map((p) => [p.name, p.id]));
    const seen = new Set(); const CAT = { 'معدة ثقيلة': 'heavy_equipment', 'مولد': 'generator', 'مركبة': 'vehicle', 'أصل ثابت': 'fixed' };
    const result = rows.map((r, i) => {
      const errors = []; const code = String(r.code || '').trim();
      if (!code) errors.push('الرقم الداخلي مطلوب');
      if (seen.has(code)) errors.push('مكرر داخل الملف'); seen.add(code);
      if (code && q.get('SELECT 1 FROM assets WHERE company_id = ? AND code = ?', req.ctx.companyId, code)) errors.push('موجود مسبقًا في النظام');
      if (!r.name) errors.push('الاسم مطلوب');
      const category = CAT[r.category] || r.category; if (!['heavy_equipment', 'generator', 'vehicle', 'fixed'].includes(category)) errors.push('تصنيف غير معروف');
      const fuel_type = { 'ديزل': 'diesel', 'بنزين 91': 'gasoline91', 'بنزين 95': 'gasoline95' }[r.fuel_type] || r.fuel_type; if (!docs.PRODUCTS[fuel_type]) errors.push('نوع وقود غير معروف');
      if (r.project_code && !projects[r.project_code]) errors.push('رمز المشروع غير موجود');
      if (r.site_name && !sites[r.site_name]) errors.push('الموقع غير موجود');
      if (r.cost_center_code && !ccs[r.cost_center_code]) errors.push('مركز التكلفة غير موجود');
      return { row: i + 2, data: { ...r, category, fuel_type, project_id: projects[r.project_code], site_id: sites[r.site_name], cost_center_id: ccs[r.cost_center_code],
        meter_type: { 'كم': 'km', 'ساعات': 'hours' }[r.meter_type] || r.meter_type || 'none' }, errors };
    });
    const valid = result.filter((r) => !r.errors.length);
    if (commit) tx(() => valid.forEach((r) => upsertAsset(req.ctx, r.data)));
    return { total: rows.length, valid: valid.length, errors: result.filter((r) => r.errors.length), committed: !!commit ? valid.length : 0 };
  }));

  /* ---------------- شرائح NFC ---------------- */
  api.get('/nfc-tags', ...C, requireCap('nfc.manage', 'asset.view'), h((req) => rep.tagControlReport(req.ctx)));
  api.post('/nfc-tags/batch', ...C, requireCap('nfc.manage'), h((req) => fuel.issueTagBatch(req.ctx, req.body)));
  api.post('/nfc-tags/bind', ...C, requireCap('nfc.manage'), h((req) => fuel.bindTag(req.ctx, req.body)));
  api.post('/nfc-tags/:id/:action', ...C, requireCap('nfc.manage'), h((req) => fuel.tagAction(req.ctx, req.params.id, req.params.action, req.body)));
  api.get('/nfc-tags/:id/events', ...C, requireCap('nfc.manage', 'asset.view'), h((req) => q.all(`SELECT e.*, u.name by_name, a.code asset_code FROM nfc_tag_events e LEFT JOIN users u ON u.id = e.by_user LEFT JOIN assets a ON a.id = e.asset_id WHERE e.tag_id = ? AND e.company_id = ? ORDER BY e.at DESC`, req.params.id, req.ctx.companyId)));

  /* ---------------- التزويد ---------------- */
  api.get('/fuel-sources', ...C, requireCap('fueling.create', 'fueling.view'), h((req) => inv.sourcesForSite(req.ctx, req.query.site_id)));
  api.post('/fuelings/authorize', ...C, requireCap('fueling.create'), h((req) => {
    const r = fuel.authorize(req.ctx, req.body);
    if (!r.authorized && req.body.quantity_liters == null) {
      q.run("INSERT INTO authorization_attempts(company_id,uid,tag_id,asset_id,operator_user_id,result,reasons_json) VALUES (?,?,?,?,?,'rejected',?)", req.ctx.companyId, req.body.uid ?? null, r.tag?.id ?? null, r.asset?.id ?? null, req.ctx.userId, JSON.stringify(r.reasons));
      if (r.tag) q.run("INSERT INTO nfc_tag_events(tag_id,company_id,uid,asset_id,action,result,reason,by_user) VALUES (?,?,?,?,'rejected','denied',?,?)", r.tag.id, req.ctx.companyId, req.body.uid, r.asset?.id ?? null, r.reasons.map((x) => x.msg).join('، '), req.ctx.userId);
    }
    return r;
  }));
  api.post('/fuelings', ...C, requireCap('fueling.create'), h((req) => fuel.createFueling(req.ctx, req.body)));
  api.get('/fuelings', ...C, requireCap('fueling.view'), h((req) => rep.fuelingRows(req.ctx, req.query)));
  api.get('/fuelings/:id', ...C, requireCap('fueling.view'), h((req) => {
    const f = q.get('SELECT id, created_at FROM fuelings WHERE id = ? AND company_id = ?', req.params.id, req.ctx.companyId); if (!f) throw new HttpError(404, 'العملية غير موجودة');
    const row = rep.fuelingRows(req.ctx, { limit: 5000 }).find((r) => r.id === f.id); if (!row) throw new HttpError(404, 'العملية غير موجودة');
    const corrections = q.all('SELECT number, quantity_ml, reject_reason reason, created_at FROM fuelings WHERE corrects_fueling_id = ?', f.id);
    return { ...row, source_chain: rep.sourceChain(row), corrections, audit: q.all("SELECT a.*, u.name by_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE entity = 'fueling' AND entity_id = ? ORDER BY id", f.id) };
  }));
  api.post('/fuelings/:id/correct', ...C, requireCap('exception.decide'), h((req) => fuel.correctFueling(req.ctx, req.params.id, req.body)));

  /* ---------------- الخزانات والمخزون ---------------- */
  api.get('/tanks/:id', ...C, requireCap('inventory.view'), h((req) => inv.tankLedger(req.ctx, req.params.id)));
  api.post('/tanks/:id/opening', ...C, requireCap('inventory.manage'), h((req) => inv.openingBalance(req.ctx, req.params.id, req.body)));
  api.post('/tanks/:id/count', ...C, requireCap('inventory.manage'), h((req) => inv.stockCount(req.ctx, req.params.id, req.body)));
  api.post('/tanks/transfer', ...C, requireCap('inventory.manage'), h((req) => inv.transfer(req.ctx, req.body)));

}
