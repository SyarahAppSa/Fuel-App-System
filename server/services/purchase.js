// أوامر الشراء المفتوحة: أمر واحد بكمية معتمدة يغطي شحنات كثيرة ويوزَّع على المشاريع
// المعتمدة = المسلّمة + المحجوزة (طلبات مفتوحة لم تُسلَّم) + المتاحة. الأرقام تُحسب لحظيًا من الطلبات والتسليمات.
import { q, tx, uid, now, nextNumber, audit, notify, HttpError, L, ML } from '../db.js';
import { PRODUCTS } from './documents.js';

const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const LIVE = "('awaiting_acceptance','awaiting_assignment','assigned','to_loading','at_loading','loaded','to_delivery','at_site','on_hold')";

/** المسلّم والمحجوز لكل مشروع على أمر شراء */
function usage(poId) {
  const rows = q.all(`SELECT o.project_id,
      COALESCE(SUM(st.delivered_ml),0) delivered,
      COALESCE(SUM(CASE WHEN st.delivered_ml IS NULL AND t.status IN ${LIVE} THEN st.requested_ml ELSE 0 END),0) reserved,
      COUNT(DISTINCT o.id) orders, COUNT(DISTINCT CASE WHEN st.delivered_ml IS NOT NULL THEN t.id END) shipments
    FROM orders o JOIN trips t ON t.order_id = o.id JOIN trip_stops st ON st.trip_id = t.id
    WHERE o.po_id = ? AND o.status NOT IN ('cancelled','rejected') GROUP BY o.project_id`, poId);
  return Object.fromEntries(rows.map((r) => [r.project_id || '_', r]));
}

export function poState(po, ctx) {
  const use = usage(po.id);
  const allocs = q.all('SELECT a.project_id, a.allocated_ml, p.code, p.name FROM po_allocations a JOIN projects p ON p.id = a.project_id WHERE a.po_id = ? ORDER BY p.code', po.id);
  const sum = (k) => Object.values(use).reduce((a, r) => a + r[k], 0);
  const delivered = sum('delivered'), reserved = sum('reserved');
  const allocated = allocs.reduce((a, x) => a + x.allocated_ml, 0);
  const pool = po.total_ml - allocated; // غير موزع: يسحب منه أي مشروع بلا حصة
  const projects = allocs.map((a) => { const u = use[a.project_id] || { delivered: 0, reserved: 0, orders: 0, shipments: 0 };
    return { project_id: a.project_id, code: a.code, name: a.name, allocated_ml: a.allocated_ml, delivered_ml: u.delivered, reserved_ml: u.reserved, available_ml: a.allocated_ml - u.delivered - u.reserved, orders: u.orders, shipments: u.shipments }; });
  // مشاريع سحبت من الرصيد غير الموزع
  const allocatedIds = new Set(allocs.map((a) => a.project_id));
  const poolUse = Object.entries(use).filter(([pid]) => !allocatedIds.has(pid));
  const poolDelivered = poolUse.reduce((a, [, r]) => a + r.delivered, 0), poolReserved = poolUse.reduce((a, [, r]) => a + r.reserved, 0);
  for (const [pid, r] of poolUse) { const p = pid !== '_' && q.get('SELECT code, name FROM projects WHERE id = ?', pid); projects.push({ project_id: pid === '_' ? null : pid, code: p?.code || '—', name: p?.name || 'بلا مشروع', allocated_ml: null, delivered_ml: r.delivered, reserved_ml: r.reserved, available_ml: null, orders: r.orders, shipments: r.shipments, from_pool: true }); }
  const available = po.total_ml - delivered - reserved;
  const pct = po.total_ml ? Math.round(((delivered + reserved) / po.total_ml) * 100) : 0;
  const expired = po.valid_to && po.valid_to < today();
  const status = po.status !== 'active' ? po.status : expired ? 'expired' : available <= 0 ? 'exhausted' : 'active';
  const level = status !== 'active' ? 'closed' : available <= po.total_ml * (po.alert_pct / 100) ? 'low' : po.valid_to && po.valid_to <= new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10) ? 'expiring' : 'ok';
  return { ...po, product_ar: PRODUCTS[po.product], delivered_ml: delivered, reserved_ml: reserved, available_ml: available, allocated_ml: allocated,
    pool_ml: pool, pool_available_ml: pool - poolDelivered - poolReserved, used_pct: pct, state: status, level,
    state_ar: { active: 'ساري', expired: 'منتهي الصلاحية', exhausted: 'مستنفد', closed: 'مغلق', draft: 'مسودة' }[status],
    level_ar: { low: `قارب على النفاد (أقل من ${po.alert_pct}٪)`, expiring: 'تنتهي صلاحيته قريبًا', ok: 'كافٍ', closed: '—' }[level],
    projects: ctx?.scoped ? projects.filter((p) => p.project_id && ctx.inScope(p.project_id)) : projects };
}

const getPo = (ctx, id) => { const po = q.get('SELECT * FROM purchase_orders WHERE id = ? AND company_id = ?', id, ctx.companyId); if (!po) throw new HttpError(404, 'أمر الشراء غير موجود'); return po; };
const visible = (ctx, po) => !ctx.scoped || !q.get('SELECT 1 FROM po_allocations WHERE po_id = ?', po.id) || q.all('SELECT project_id FROM po_allocations WHERE po_id = ?', po.id).some((a) => ctx.inScope(a.project_id));

export function listPOs(ctx, f = {}) {
  let rows = q.all('SELECT po.*, u.name created_by_name FROM purchase_orders po LEFT JOIN users u ON u.id = po.created_by WHERE po.company_id = ? ORDER BY po.status = \'active\' DESC, po.created_at DESC', ctx.companyId)
    .filter((po) => visible(ctx, po)).map((po) => poState(po, ctx));
  const stats = { count: rows.length, active: rows.filter((r) => r.state === 'active').length, low: rows.filter((r) => r.level === 'low').length,
    total_ml: rows.filter((r) => r.state === 'active').reduce((a, r) => a + r.total_ml, 0), available_ml: rows.filter((r) => r.state === 'active').reduce((a, r) => a + Math.max(0, r.available_ml), 0) };
  if (f.state) rows = rows.filter((r) => r.state === f.state || (f.state === 'low' && r.level === 'low'));
  if (f.product) rows = rows.filter((r) => r.product === f.product);
  if (f.q) { const s = String(f.q).toLowerCase(); rows = rows.filter((r) => [r.number, r.po_ref, r.title, r.supplier].some((x) => x && String(x).toLowerCase().includes(s))); }
  return { stats, rows };
}

export function poDetail(ctx, id) {
  const po = getPo(ctx, id);
  if (!visible(ctx, po)) throw new HttpError(404, 'أمر الشراء غير موجود');
  const s = poState(po, ctx);
  const shipments = q.all(`SELECT t.id trip_id, t.number trip_number, t.status, t.delivered_at, o.id order_id, o.number order_number, o.created_at, o.project_id, p.code project_code, ca.name_ar carrier_name, u.name created_by_name,
      (SELECT COALESCE(SUM(requested_ml),0) FROM trip_stops WHERE trip_id = t.id) requested_ml, (SELECT SUM(delivered_ml) FROM trip_stops WHERE trip_id = t.id) delivered_ml
    FROM orders o JOIN trips t ON t.order_id = o.id LEFT JOIN projects p ON p.id = o.project_id JOIN companies ca ON ca.id = t.carrier_id LEFT JOIN users u ON u.id = o.created_by
    WHERE o.po_id = ? AND o.status NOT IN ('cancelled','rejected') ORDER BY o.created_at DESC`, po.id)
    .filter((x) => !ctx.scoped || ctx.inScope(x.project_id));
  return { ...s, shipments, created_by_name: q.get('SELECT name FROM users WHERE id = ?', po.created_by)?.name };
}

function validAllocs(ctx, allocations, totalMl) {
  const list = (allocations || []).filter((a) => a.project_id && Number(a.liters) > 0);
  const seen = new Set();
  for (const a of list) {
    if (seen.has(a.project_id)) throw new HttpError(400, 'مشروع مكرر في التوزيع'); seen.add(a.project_id);
    if (!q.get('SELECT 1 FROM projects WHERE id = ? AND company_id = ?', a.project_id, ctx.companyId)) throw new HttpError(400, 'مشروع غير صالح');
  }
  const sum = list.reduce((s, a) => s + ML(a.liters), 0);
  if (sum > totalMl) throw new HttpError(400, `مجموع حصص المشاريع ${L(sum).toLocaleString('en')} لتر أكبر من كمية الأمر`);
  return list.map((a) => ({ project_id: a.project_id, ml: ML(a.liters) }));
}

export function createPO(ctx, b) {
  if (ctx.scoped) throw new HttpError(403, 'إصدار أوامر الشراء للمشتريات على مستوى الشركة');
  const total = ML(b.total_liters);
  if (!(total >= ML(1000))) throw new HttpError(400, 'كمية الأمر 1,000 لتر على الأقل');
  if (!PRODUCTS[b.product]) throw new HttpError(400, 'اختر نوع الوقود');
  if (!String(b.po_ref || '').trim()) throw new HttpError(400, 'أدخل رقم أمر الشراء لديكم');
  if (!b.valid_to || b.valid_to < today() || (b.valid_from && b.valid_from > b.valid_to)) throw new HttpError(400, 'تحقق من فترة صلاحية الأمر');
  if (q.get("SELECT 1 FROM purchase_orders WHERE company_id = ? AND po_ref = ? AND status <> 'closed'", ctx.companyId, b.po_ref.trim())) throw new HttpError(409, 'رقم أمر الشراء مستخدم في أمر ساري');
  const alert = b.alert_pct === undefined || b.alert_pct === '' ? 20 : Number(b.alert_pct);
  if (!(alert >= 5 && alert <= 50)) throw new HttpError(400, 'نسبة التنبيه من 5٪ إلى 50٪');
  const allocs = validAllocs(ctx, b.allocations, total);
  return tx(() => {
    const id = uid('po_'), number = nextNumber('purchase_order', 'FA-PO');
    q.run(`INSERT INTO purchase_orders(id,number,company_id,po_ref,title,supplier,product,total_ml,price_halalas_per_l,valid_from,valid_to,alert_pct,status,note,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?)`,
      id, number, ctx.companyId, b.po_ref.trim(), b.title || null, b.supplier || 'أرامكو السعودية', b.product, total, b.price_per_liter ? Math.round(Number(b.price_per_liter) * 100) : null, b.valid_from || today(), b.valid_to, alert, b.note || null, ctx.userId);
    for (const a of allocs) q.run('INSERT INTO po_allocations(po_id,project_id,allocated_ml) VALUES (?,?,?)', id, a.project_id, a.ml);
    audit(ctx, 'po.create', 'purchase_order', id, { po_ref: b.po_ref, total_ml: total, allocations: allocs.length });
    return { id, number };
  });
}

export function updateAllocations(ctx, id, allocations) {
  if (ctx.scoped) throw new HttpError(403, 'توزيع الأمر للمشتريات على مستوى الشركة');
  const po = getPo(ctx, id);
  const allocs = validAllocs(ctx, allocations, po.total_ml);
  const s = poState(po);
  return tx(() => {
    // لا تُخفض حصة مشروع تحت ما سلّمه وحجزه فعلًا
    for (const p of s.projects.filter((x) => x.allocated_ml != null)) {
      const n = allocs.find((a) => a.project_id === p.project_id)?.ml ?? 0;
      if (n < p.delivered_ml + p.reserved_ml) throw new HttpError(409, `حصة ${p.code} أقل من المسلّم والمحجوز فيها (${L(p.delivered_ml + p.reserved_ml).toLocaleString('en')} لتر)`);
    }
    q.run('DELETE FROM po_allocations WHERE po_id = ?', po.id);
    for (const a of allocs) q.run('INSERT INTO po_allocations(po_id,project_id,allocated_ml) VALUES (?,?,?)', po.id, a.project_id, a.ml);
    const after = poState(po);
    if (after.pool_available_ml < 0) throw new HttpError(409, 'المشاريع التي تسحب من الرصيد غير الموزع تحتاج كمية أكبر مما بقي بعد التوزيع');
    audit(ctx, 'po.allocations', 'purchase_order', po.id, { allocations: allocs });
    return { ok: true };
  });
}

export function closePO(ctx, id, reason) {
  const po = getPo(ctx, id);
  if (ctx.scoped) throw new HttpError(403, 'غير مصرح');
  if (po.status === 'closed') throw new HttpError(409, 'الأمر مغلق مسبقًا');
  if (!String(reason || '').trim()) throw new HttpError(400, 'اكتب سبب الإغلاق');
  if (poState(po).reserved_ml > 0) throw new HttpError(409, 'على الأمر شحنات مفتوحة — انتظر تسليمها أو ألغها أولًا');
  q.run("UPDATE purchase_orders SET status = 'closed', closed_at = ?, closed_by = ?, close_reason = ? WHERE id = ?", now(), ctx.userId, reason, po.id);
  audit(ctx, 'po.close', 'purchase_order', po.id, { reason });
  return { ok: true };
}

/** أوامر الشراء الصالحة لطلب جديد (نوع الوقود + المشروع + التاريخ) مع المتاح للمشروع */
export function optionsFor(ctx, { product, project_id, date }) {
  const d = date || today();
  return q.all("SELECT * FROM purchase_orders WHERE company_id = ? AND status = 'active' AND product = ? AND (valid_from IS NULL OR valid_from <= ?) AND valid_to >= ? ORDER BY valid_to", ctx.companyId, product, d, d)
    .map((po) => { const s = poState(po); const line = s.projects.find((p) => p.project_id === project_id && !p.from_pool);
      const projectAvail = line ? line.available_ml : s.pool_available_ml;
      return { id: po.id, number: po.number, po_ref: po.po_ref, title: po.title, valid_to: po.valid_to, available_ml: Math.min(s.available_ml, projectAvail), po_available_ml: s.available_ml, project_allocated_ml: line?.allocated_ml ?? null, from_pool: !line, level: s.level }; })
    .filter((o) => o.available_ml > 0);
}

/** داخل معاملة إنشاء الطلب: يتحقق من الأمر ويربط الطلب به، ويُلغى الطلب كله إن تجاوز المتاح */
export function onOrderCreated(ctx, orderId, poId) {
  if (!poId) return;
  const o = q.get('SELECT * FROM orders WHERE id = ?', orderId);
  const po = q.get('SELECT * FROM purchase_orders WHERE id = ? AND company_id = ?', poId, ctx.companyId);
  if (!po) throw new HttpError(404, 'أمر الشراء غير موجود');
  if (po.status !== 'active') throw new HttpError(409, 'أمر الشراء غير ساري');
  if (po.product !== o.product) throw new HttpError(409, `أمر الشراء لـ${PRODUCTS[po.product]} والطلب لـ${PRODUCTS[o.product]}`);
  if (o.requested_date > po.valid_to || (po.valid_from && o.requested_date < po.valid_from)) throw new HttpError(409, `موعد الطلب خارج صلاحية أمر الشراء (حتى ${po.valid_to})`);
  const before = poState(po);
  const line = before.projects.find((p) => p.project_id === o.project_id && !p.from_pool);
  const projAvail = line ? line.available_ml : before.pool_available_ml;
  const avail = Math.min(before.available_ml, projAvail);
  if (o.quantity_ml > avail) throw new HttpError(409, `الكمية ${L(o.quantity_ml).toLocaleString('en')} لتر أكبر من المتاح على أمر الشراء ${po.po_ref} ${line ? 'لهذا المشروع' : 'من الرصيد غير الموزع'} (${L(Math.max(0, avail)).toLocaleString('en')} لتر)`);
  q.run('UPDATE orders SET po_id = ? WHERE id = ?', po.id, o.id);
  const after = poState(po);
  if (after.level === 'low') notify(po.company_id, 'procurement', `أمر الشراء ${po.po_ref} قارب على النفاد`, `المتاح ${L(after.available_ml).toLocaleString('en')} لتر من ${L(po.total_ml).toLocaleString('en')} — جهّز أمرًا جديدًا`, '/purchase-orders/' + po.id, `po-low:${po.id}`);
  if (line && line.allocated_ml && after.projects.find((p) => p.project_id === o.project_id)?.available_ml <= line.allocated_ml * 0.1)
    notify(po.company_id, 'project_manager', `حصة ${line.code} من أمر ${po.po_ref} قاربت على النفاد`, `المتبقي ${L(after.projects.find((p) => p.project_id === o.project_id).available_ml).toLocaleString('en')} لتر`, '/purchase-orders/' + po.id, `po-proj-low:${po.id}:${o.project_id}`);
}

/** تنبيهات الملخص الصباحي */
export function poAlerts(ctx) {
  return listPOs(ctx).rows.filter((r) => r.state === 'active' && ['low', 'expiring'].includes(r.level));
}
