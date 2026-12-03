// أرصدة المعدات: رصيد وقود مخصص لكل معدة باللتر (يُخصم منه عند التزويد).
// كل تغيير يُسجَّل حركةً (قبل/بعد/الفرق/السبب/المستخدم). إن وُجد رصيد عام للفرع أو للشركة
// فإن زيادة رصيد المعدة تُسحب منه والتخفيض يعود إليه، ويُفحص التوفر قبل الاعتماد.
import { q, tx, uid, now, audit, HttpError, L, ML } from '../db.js';
import { readSheet } from './fleet.js';

export const MOVE_AR = { set: 'تعديل يدوي', import: 'رفع Excel', fueling: 'تزويد', correction: 'تصحيح تزويد' };

/** المعدات في نطاق المستخدم مع الفرع والمشروع والرصيد */
export function assetsInScope(ctx, { branch_id, project_id, asset_id, q: s } = {}) {
  const term = String(s || '').trim().toLowerCase();
  return q.all(`SELECT a.id, a.code, a.name, a.category, a.fuel_type, a.status, a.balance_ml, a.project_id, p.code project_code, p.name project_name, p.branch_id, b.name branch_name, si.name site_name
      FROM assets a LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN branches b ON b.id = p.branch_id LEFT JOIN sites si ON si.id = a.site_id
      WHERE a.company_id = ? ORDER BY a.code`, ctx.companyId)
    .filter((a) => (!ctx.scoped || ctx.inScope(a.project_id)) && (!branch_id || a.branch_id === branch_id) && (!project_id || a.project_id === project_id) && (!asset_id || a.id === asset_id)
      && (!term || `${a.code} ${a.name}`.toLowerCase().includes(term)));
}

/** الرصيد العام الذي ترتبط به المعدة: رصيد فرعها إن وُجد، وإلا رصيد الشركة إن وُجد */
function poolFor(companyId, branchId) {
  return (branchId && q.get('SELECT * FROM balance_pools WHERE company_id = ? AND branch_id = ?', companyId, branchId))
    || q.get("SELECT * FROM balance_pools WHERE company_id = ? AND branch_id = ''", companyId) || null;
}
const poolName = (p) => (!p ? null : p.branch_id ? `رصيد ${q.get('SELECT name FROM branches WHERE id = ?', p.branch_id)?.name || 'الفرع'}` : 'رصيد الشركة العام');

export function pools(ctx) {
  return q.all("SELECT bp.*, b.name branch_name FROM balance_pools bp LEFT JOIN branches b ON b.id = bp.branch_id WHERE bp.company_id = ? ORDER BY bp.branch_id", ctx.companyId)
    .filter((p) => !ctx.scoped || !p.branch_id || !ctx.scopeBranchId || p.branch_id === ctx.scopeBranchId)
    .map((p) => ({ branch_id: p.branch_id, name: poolName(p), pool_ml: p.pool_ml, updated_at: p.updated_at }));
}

export function setPool(ctx, { branch_id = '', liters }) {
  if (ctx.scoped) throw new HttpError(403, 'تعديل الرصيد العام لمدير الشركة');
  const ml = ML(liters); if (!(ml >= 0)) throw new HttpError(400, 'رصيد غير صحيح');
  q.run(`INSERT INTO balance_pools(company_id,branch_id,pool_ml,updated_by,updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(company_id,branch_id) DO UPDATE SET pool_ml = excluded.pool_ml, updated_by = excluded.updated_by, updated_at = excluded.updated_at`, ctx.companyId, branch_id || '', ml, ctx.userId, now());
  audit(ctx, 'balance.pool', 'company', ctx.companyId, { branch_id, ml });
  return pools(ctx);
}

/**
 * يحسب أثر مجموعة تغييرات على الأرصدة العامة. changes: [{asset, after_ml}]
 * يعيد لكل رصيد عام: المتاح الآن، المطلوب، المتبقي بعد الاعتماد، وهل يكفي.
 */
function poolImpact(ctx, changes) {
  const m = new Map();
  for (const c of changes) {
    const p = poolFor(ctx.companyId, c.asset.branch_id); if (!p) continue;
    const key = p.branch_id; const delta = c.after_ml - (c.asset.balance_ml || 0);
    const e = m.get(key) || { branch_id: key, name: poolName(p), available_ml: p.pool_ml, needed_ml: 0 };
    e.needed_ml += delta; m.set(key, e);
  }
  return [...m.values()].map((e) => ({ ...e, after_ml: e.available_ml - e.needed_ml, enough: e.available_ml - e.needed_ml >= 0 }));
}

function applyChange(ctx, asset, afterMl, kind, reason, batchId) {
  const before = asset.balance_ml;
  const delta = afterMl - (before || 0);
  const p = poolFor(ctx.companyId, asset.branch_id);
  if (p && delta) {
    const left = q.get('SELECT pool_ml FROM balance_pools WHERE company_id = ? AND branch_id = ?', ctx.companyId, p.branch_id).pool_ml;
    if (left - delta < 0) throw new HttpError(409, `${poolName(p)} لا يكفي: المتاح ${L(left)} لتر والمطلوب ${L(delta)} لتر`);
    q.run('UPDATE balance_pools SET pool_ml = pool_ml - ?, updated_by = ?, updated_at = ? WHERE company_id = ? AND branch_id = ?', delta, ctx.userId, now(), ctx.companyId, p.branch_id);
  }
  q.run('UPDATE assets SET balance_ml = ? WHERE id = ?', afterMl, asset.id);
  const id = uid('abm_');
  q.run('INSERT INTO asset_balance_moves(id,company_id,asset_id,kind,before_ml,after_ml,delta_ml,reason,batch_id,created_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
    id, ctx.companyId, asset.id, kind, before, afterMl, delta, reason, batchId || null, ctx.userId);
  return { id, asset_id: asset.id, code: asset.code, before_ml: before, after_ml: afterMl, delta_ml: delta };
}

/** إضافة/تعديل رصيد معدة واحدة من شاشتها */
export function setBalance(ctx, assetId, { liters, reason }) {
  if (!String(reason || '').trim()) throw new HttpError(400, 'سبب التعديل مطلوب');
  if (liters === '' || liters == null || !(Number(liters) >= 0)) throw new HttpError(400, 'أدخل رصيدًا صحيحًا (صفر أو أكثر)');
  const a = assetsInScope(ctx, { asset_id: assetId })[0];
  if (!a) throw new HttpError(404, 'المعدة غير موجودة أو خارج صلاحيتك');
  const after = ML(liters);
  if (after === a.balance_ml) throw new HttpError(400, 'لا يوجد تغيير في الرصيد');
  return tx(() => { const r = applyChange(ctx, a, after, 'set', reason.trim()); audit(ctx, 'balance.set', 'asset', a.id, r); return r; });
}

/** ملف الأرصدة: رقم المعدة واسمها وفرعها ومشروعها والرصيد الحالي وخانة «الرصيد الجديد» فارغة */
export async function exportFile(ctx, f = {}) {
  const rows = assetsInScope(ctx, f);
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook(); wb.creator = 'فيول آب';
  const ws = wb.addWorksheet('أرصدة المعدات', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 3 }] });
  const br = f.branch_id ? q.get('SELECT name FROM branches WHERE id = ?', f.branch_id)?.name : null;
  const pr = f.project_id ? q.get('SELECT code FROM projects WHERE id = ?', f.project_id)?.code : null;
  ws.addRow([`أرصدة المعدات — ${ctx.companyName}`]).font = { bold: true, size: 13 };
  ws.addRow([`الشركة: ${ctx.companyName} | الفرع: ${br || 'كل الفروع'} | المشروع: ${pr || 'كل المشاريع'} | عدد المعدات: ${rows.length} | اكتب الرصيد الجديد باللتر؛ اتركه فارغًا لإبقاء الرصيد، واكتب 0 لتصفيره`]);
  const hr = ws.addRow(['رقم المعدة', 'اسم المعدة', 'الفرع', 'المشروع', 'الرصيد الحالي باللتر', 'الرصيد الجديد']);
  hr.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  hr.eachCell((c, i) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i === 6 ? 'FF0B7A3E' : 'FF000098' } }; });
  for (const a of rows) {
    const r = ws.addRow([a.code, a.name, a.branch_name || '', a.project_code || '', a.balance_ml == null ? 0 : L(a.balance_ml), null]);
    r.getCell(6).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFFAF2' } };
  }
  [14, 30, 18, 14, 20, 18].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.getColumn(5).numFmt = '#,##0.###'; ws.getColumn(6).numFmt = '#,##0.###';
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const AR_NUM = (v) => String(v ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٬,]/g, '').replace('٫', '.').trim();
const field = (row, name) => { const k = Object.keys(row).find((h) => h.replace(/\*/g, '').replace(/\s+/g, ' ').trim() === name); return k ? row[k] : undefined; };

/** معاينة ملف الأرصدة قبل الاعتماد */
export async function previewFile(ctx, buf, filename) {
  const raw = await readSheet(buf, filename, 'رقم المعدة');
  if (!raw.length || field(raw[0], 'رقم المعدة') === undefined) throw new HttpError(400, 'الملف لا يحتوي عمود «رقم المعدة» — استخدم ملف الأرصدة المنزّل من المنصة');
  if (field(raw[0], 'الرصيد الجديد') === undefined) throw new HttpError(400, 'الملف لا يحتوي عمود «الرصيد الجديد»');
  return preview(ctx, raw.map((r, i) => ({ row: r.__row || i + 4, code: String(field(r, 'رقم المعدة') ?? '').trim(), value: field(r, 'الرصيد الجديد') })));
}

/** items: [{row, code, value}] — value فارغ = بدون تغيير، 0 = تصفير */
export function preview(ctx, items) {
  const all = q.all(`SELECT a.id, a.code, a.name, a.balance_ml, a.project_id, p.code project_code, p.branch_id, b.name branch_name FROM assets a
    LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN branches b ON b.id = p.branch_id WHERE a.company_id = ?`, ctx.companyId);
  const byCode = new Map(all.map((a) => [a.code.toUpperCase(), a]));
  const count = new Map(); for (const it of items) { const k = it.code.toUpperCase(); if (k) count.set(k, (count.get(k) || 0) + 1); }
  const rows = items.map((it) => {
    const k = it.code.toUpperCase(); const a = byCode.get(k); const v = AR_NUM(it.value);
    const base = { row: it.row, code: it.code, value: it.value ?? '' };
    if (!k) return { ...base, status: 'error', reason: 'رقم المعدة فارغ' };
    if (count.get(k) > 1) return { ...base, status: 'error', reason: 'رقم المعدة مكرر في الملف' };
    if (!a) return { ...base, status: 'error', reason: 'رقم المعدة غير موجود في الشركة' };
    if (ctx.scoped && !ctx.inScope(a.project_id)) return { ...base, status: 'error', reason: 'المعدة خارج صلاحيتك (فرع/مشروع آخر)' };
    const info = { asset_id: a.id, name: a.name, branch_name: a.branch_name, project_code: a.project_code, before_ml: a.balance_ml };
    if (v === '') return { ...base, ...info, status: 'unchanged', after_ml: a.balance_ml, delta_ml: 0 };
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return { ...base, ...info, status: 'error', reason: `الرصيد الجديد «${it.value}» ليس رقمًا صحيحًا` };
    const after = ML(n);
    if (after === a.balance_ml) return { ...base, ...info, status: 'unchanged', after_ml: after, delta_ml: 0 };
    return { ...base, ...info, status: 'change', after_ml: after, delta_ml: after - (a.balance_ml || 0) };
  });
  const changes = rows.filter((r) => r.status === 'change');
  const impact = poolImpact(ctx, changes.map((c) => ({ asset: byCode.get(c.code.toUpperCase()), after_ml: c.after_ml })));
  return {
    rows, impact, can_commit: changes.length > 0 && impact.every((p) => p.enough),
    summary: { total: rows.length, change: changes.length, unchanged: rows.filter((r) => r.status === 'unchanged').length, error: rows.filter((r) => r.status === 'error').length,
      increase_ml: changes.reduce((s, r) => s + Math.max(0, r.delta_ml), 0), decrease_ml: changes.reduce((s, r) => s - Math.min(0, r.delta_ml), 0) },
  };
}

/** اعتماد التغييرات الصحيحة من الملف كحركات بنفس رقم الدفعة */
export function commit(ctx, items, reason) {
  if (!String(reason || '').trim()) throw new HttpError(400, 'سبب التعديل مطلوب');
  const p = preview(ctx, items);
  const changes = p.rows.filter((r) => r.status === 'change');
  if (!changes.length) throw new HttpError(400, 'لا توجد تغييرات صحيحة للاعتماد');
  const short = p.impact.find((x) => !x.enough);
  if (short) throw new HttpError(409, `${short.name} لا يكفي: المتاح ${L(short.available_ml)} لتر والمطلوب ${L(short.needed_ml)} لتر`);
  return tx(() => {
    const batch = uid('abb_');
    const done = changes.map((c) => applyChange(ctx, assetsInScope(ctx, { asset_id: c.asset_id })[0], c.after_ml, 'import', reason.trim(), batch));
    audit(ctx, 'balance.import', 'company', ctx.companyId, { batch, count: done.length, skipped_errors: p.summary.error });
    return { batch_id: batch, applied: done, skipped: p.summary.error, unchanged: p.summary.unchanged };
  });
}

/** ملف Excel بالصفوف المرفوضة لتصحيحها وإعادة رفعها */
export async function errorsFile(ctx, items) {
  const p = preview(ctx, items);
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('أخطاء الأرصدة', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 3 }] });
  ws.addRow([`أخطاء ملف الأرصدة — ${ctx.companyName}`]).font = { bold: true, size: 13 };
  ws.addRow(['صحح الصفوف ثم أعد رفع الملف؛ عمود السبب يُتجاهل عند الرفع']);
  const hr = ws.addRow(['رقم المعدة', 'الرصيد الجديد', 'الصف في الملف', 'سبب الرفض']); hr.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  hr.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC00000' } }; });
  for (const r of p.rows.filter((x) => x.status === 'error')) ws.addRow([r.code, r.value === '' ? null : r.value, r.row, r.reason]);
  [16, 16, 14, 50].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** سجل حركات الأرصدة مع الفلاتر */
export function moves(ctx, { branch_id, project_id, asset_id, from, to, kind } = {}) {
  const ids = new Set(assetsInScope(ctx, { branch_id, project_id, asset_id }).map((a) => a.id));
  const cond = []; const args = [ctx.companyId];
  if (from) { cond.push("m.created_at >= ?"); args.push(new Date(from + 'T00:00:00+03:00').toISOString()); }
  if (to) { cond.push("m.created_at < ?"); args.push(new Date(new Date(to + 'T00:00:00+03:00').getTime() + 864e5).toISOString()); }
  if (kind) { cond.push('m.kind = ?'); args.push(kind); }
  return q.all(`SELECT m.*, a.code asset_code, a.name asset_name, p.code project_code, b.name branch_name, u.name user_name, f.number fueling_number
      FROM asset_balance_moves m JOIN assets a ON a.id = m.asset_id LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN branches b ON b.id = p.branch_id
      LEFT JOIN users u ON u.id = m.created_by LEFT JOIN fuelings f ON f.id = m.ref_id
      WHERE m.company_id = ?${cond.map((c) => ' AND ' + c).join('')} ORDER BY m.created_at DESC, m.rowid DESC`, ...args)
    .filter((m) => ids.has(m.asset_id)).map((m) => ({ ...m, kind_ar: MOVE_AR[m.kind] || m.kind }));
}

/* ---------------- الربط بالتزويد ---------------- */
/** هل يكفي رصيد المعدة؟ (المعدة بلا رصيد مسجل لا تُقيد) */
export function checkFueling(asset, qtyMl) {
  if (asset.balance_ml == null || !(qtyMl > 0)) return null;
  return qtyMl > asset.balance_ml ? { code: 'asset_balance', msg: `الكمية أكبر من رصيد المعدة (${L(asset.balance_ml)} لتر)` } : null;
}
export function onFueling(ctx, assetId, qtyMl, fuelingId, kind = 'fueling', reason = null) {
  const a = q.get('SELECT id, balance_ml FROM assets WHERE id = ?', assetId);
  if (!a || a.balance_ml == null || !qtyMl) return;
  const after = a.balance_ml - qtyMl;
  q.run('UPDATE assets SET balance_ml = ? WHERE id = ?', after, a.id);
  q.run('INSERT INTO asset_balance_moves(id,company_id,asset_id,kind,before_ml,after_ml,delta_ml,reason,ref_id,created_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
    uid('abm_'), ctx.companyId, a.id, kind, a.balance_ml, after, -qtyMl, reason, fuelingId, ctx.userId);
}

/** ملخص لصفحة الأرصدة */
export function board(ctx, f = {}) {
  const rows = assetsInScope(ctx, f).map((a) => {
    const last = q.get('SELECT created_at, kind FROM asset_balance_moves WHERE asset_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', a.id);
    return { ...a, last_move_at: last?.created_at || null, last_move_kind: last ? MOVE_AR[last.kind] : null };
  });
  const tracked = rows.filter((r) => r.balance_ml != null);
  return { rows, pools: pools(ctx), stats: { assets: rows.length, tracked: tracked.length, total_ml: tracked.reduce((s, r) => s + r.balance_ml, 0), zero: tracked.filter((r) => r.balance_ml <= 0).length } };
}
