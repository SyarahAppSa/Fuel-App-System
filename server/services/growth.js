// النمو: قمع العملاء حسب المصدر، التفعيل والتذكيرات الآلية، تقرير الإيرادات، الكوبونات، وبرنامج «ادعُ شركة»
import crypto from 'node:crypto';
import { q, tx, uid, now, nextNumber, audit, notify, notifyUser, HttpError } from '../db.js';
import { flag, setFlag } from './security.js';

const iso = (d, end) => new Date(d + (end ? 'T23:59:59.999+03:00' : 'T00:00:00+03:00')).toISOString();
const riyadhDay = (s) => new Date(new Date(s).getTime() + 3 * 3600e3).toISOString().slice(0, 10);
export function range(f = {}) {
  const today = riyadhDay(Date.now());
  const presets = { today: [today, today], '7d': [riyadhDay(Date.now() - 6 * 864e5), today], '30d': [riyadhDay(Date.now() - 29 * 864e5), today], '90d': [riyadhDay(Date.now() - 89 * 864e5), today], all: ['2020-01-01', today] };
  const [a, b] = f.from || f.to ? [f.from || '2020-01-01', f.to || today] : presets[f.range || '30d'] || presets['30d'];
  return { from: a, to: b, fromIso: iso(a), toIso: iso(b, true), range: f.from || f.to ? 'custom' : f.range || '30d' };
}
const need = (ctx, c = 'platform.view') => { if (!ctx.can(c)) throw new HttpError(403, 'غير مصرح'); };
const SOURCE = (c) => { try { const s = JSON.parse(c.source_json || '{}'); return s.utm_source || (s.referrer ? new URL(s.referrer).hostname.replace(/^www\./, '') : null) || (c.referred_by ? 'دعوة شركة' : 'مباشر/غير معروف'); } catch { return 'مباشر/غير معروف'; } };

/* ---------------- القمع ---------------- */
function companyStages(c) {
  const client = c.type === 'client';
  const orders = client ? q.get("SELECT COUNT(*) n, MIN(created_at) first FROM orders WHERE company_id = ? AND status <> 'cancelled'", c.id) : q.get("SELECT COUNT(*) n, MIN(accepted_at) first FROM trips WHERE carrier_id = ? AND accepted_at IS NOT NULL", c.id);
  const paid = client ? q.get('SELECT COUNT(*) n FROM invoices WHERE client_id = ?', c.id).n : q.get('SELECT COUNT(*) n FROM carrier_settlements WHERE carrier_id = ?', c.id).n;
  const approvedAt = q.get("SELECT at FROM audit_log WHERE entity = 'company' AND entity_id = ? AND action LIKE '%approve%' ORDER BY id LIMIT 1", c.id)?.at || (c.status === 'approved' ? c.created_at : null);
  return { registered: true, approved: c.status === 'approved', approved_at: approvedAt, first_order: orders.n > 0, first_order_at: orders.first, delivered: paid > 0, repeat: orders.n >= 2, orders: orders.n };
}
export function funnel(ctx, f = {}) {
  need(ctx); const r = range(f);
  const cos = q.all("SELECT * FROM companies WHERE type IN ('client','carrier') AND created_at BETWEEN ? AND ? ORDER BY created_at DESC", r.fromIso, r.toIso).filter((c) => (!f.type || c.type === f.type) && (!f.source || SOURCE(c) === f.source));
  const rows = cos.map((c) => ({ id: c.id, name: c.name_ar, type: c.type, status: c.status, created_at: c.created_at, source: SOURCE(c), ...companyStages(c) }));
  const steps = [['registered', 'سجّلوا'], ['approved', 'اعتُمدوا'], ['first_order', 'أول طلب / أول رحلة'], ['delivered', 'أول تسليم مفوتر'], ['repeat', 'طلب متكرر (2+)']].map(([k, label], i, arr) => {
    const n = rows.filter((x) => x[k]).length; const prev = i ? rows.filter((x) => x[arr[i - 1][0]]).length : n;
    return { key: k, label, count: n, of_prev: prev ? Math.round(n / prev * 1000) / 10 : 0, of_all: rows.length ? Math.round(n / rows.length * 1000) / 10 : 0 };
  });
  const sources = {}; for (const x of rows) { sources[x.source] ||= { source: x.source, registered: 0, first_order: 0 }; sources[x.source].registered++; if (x.first_order) sources[x.source].first_order++; }
  return { range: r, steps, sources: Object.values(sources).sort((a, b) => b.registered - a.registered), companies: rows.slice(0, 300), all_sources: [...new Set(q.all("SELECT * FROM companies WHERE type IN ('client','carrier')").map(SOURCE))] };
}

/* ---------------- التفعيل ---------------- */
const STAGES = { approved_no_order: 'اعتُمدت ولم تطلب بعد', pending_review: 'سجّلت وتنتظر الاعتماد', no_team: 'اعتُمدت ولم تضف فريقها/أسطولها' };
export function activation(ctx) {
  need(ctx);
  const rows = q.all("SELECT * FROM companies WHERE type IN ('client','carrier') AND status IN ('approved','pending') ORDER BY created_at DESC").map((c) => {
    const s = companyStages(c); if (s.first_order) return null;
    const stage = c.status === 'pending' ? 'pending_review' : c.type === 'carrier' && !q.get('SELECT 1 FROM vehicles WHERE company_id = ?', c.id) ? 'no_team' : 'approved_no_order';
    const since = stage === 'pending_review' ? c.created_at : s.approved_at || c.created_at;
    const rem = q.all('SELECT step, sent_at FROM activation_reminders WHERE company_id = ? AND stage = ? ORDER BY sent_at', c.id, stage);
    const admin = q.get("SELECT u.name, u.email, u.phone FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = ? AND m.role IN ('client_admin','carrier_admin') AND m.active = 1 ORDER BY m.rowid LIMIT 1", c.id);
    return { id: c.id, name: c.name_ar, type: c.type, stage, stage_ar: STAGES[stage], since, hours: Math.round((Date.now() - new Date(since)) / 36e5), source: SOURCE(c), reminders: rem, admin_name: admin?.name, admin_email: admin?.email, demo: !!c.is_demo };
  }).filter(Boolean);
  return { rows, counts: Object.fromEntries(Object.keys(STAGES).map((k) => [k, rows.filter((r) => r.stage === k).length])), stages: STAGES, steps: REMIND_STEPS };
}
const REMIND_STEPS = [['24h', 24, 'ابدأ أول طلب في فيول آب'], ['72h', 72, 'ناقلون معتمدون جاهزون لطلبك الأول'], ['7d', 168, 'نساعدك تبدأ؟ فريق فيول آب جاهز']];
/** تذكيرات آلية لكل مرحلة (مرة واحدة لكل خطوة) — داخل المنصة وتصل واتساب/إيميل حسب تفضيلات المستخدم */
export function remindTick() {
  if (flag('growth.reminders_paused', false)) return 0;
  let sent = 0;
  for (const c of q.all("SELECT * FROM companies WHERE type IN ('client','carrier') AND status = 'approved'")) {
    const s = companyStages(c); if (s.first_order) continue;
    const stage = c.type === 'carrier' && !q.get('SELECT 1 FROM vehicles WHERE company_id = ?', c.id) ? 'no_team' : 'approved_no_order';
    const hours = (Date.now() - new Date(s.approved_at || c.created_at)) / 36e5;
    for (const [step, h, title] of REMIND_STEPS) {
      if (hours < h || q.get('SELECT 1 FROM activation_reminders WHERE company_id = ? AND stage = ? AND step = ?', c.id, stage, step)) continue;
      if (hours > h + 72) { q.run('INSERT OR IGNORE INTO activation_reminders(company_id,stage,step,sent_at) VALUES (?,?,?,?)', c.id, stage, step, now()); continue; } // فات وقتها: لا نرسل متأخرًا
      const body = c.type === 'client' ? (stage === 'approved_no_order' ? 'حسابك جاهز: ارفع مستند أرامكو أو اختر الناقل وحدد الموقع، ونوصل لك الوقود بالصور وتأكيد المستلم.' : '') : stage === 'no_team' ? 'أضف صهاريجك وسائقيك ومناطق الخدمة لتبدأ باستقبال الطلبات.' : 'أكمل الأسعار والتغطية لتظهر للعملاء في البحث.';
      notify(c.id, c.type === 'client' ? 'client_admin' : 'carrier_admin', title, body, c.type === 'client' ? '/orders/new' : '/fleet', `act:${c.id}:${stage}:${step}`);
      q.run('INSERT OR IGNORE INTO activation_reminders(company_id,stage,step,sent_at) VALUES (?,?,?,?)', c.id, stage, step, now()); sent++;
      break;
    }
  }
  return sent;
}

/* ---------------- الإيرادات ---------------- */
export function revenue(ctx, f = {}) {
  need(ctx, 'platform.finance'); const r = range(f);
  const inv = q.all(`SELECT i.*, c.name_ar client_name, k.name_ar carrier_name, COALESCE(json_extract(o.price_snapshot_json,'$.payment_method'), 'invoice') pm FROM invoices i JOIN companies c ON c.id = i.client_id JOIN companies k ON k.id = i.carrier_id JOIN orders o ON o.id = i.order_id
    WHERE i.issued_at BETWEEN ? AND ? ORDER BY i.issued_at DESC`, r.fromIso, r.toIso).filter((i) => (!f.status || (f.status === 'void' ? i.status === 'void' : i.status !== 'void')));
  const live = inv.filter((i) => i.status !== 'void');
  const sum = (a, k) => a.reduce((s, x) => s + (x[k] || 0), 0);
  const days = {}; for (const i of live) { const d = riyadhDay(i.issued_at); days[d] ||= { day: d, fee: 0, gmv: 0, n: 0 }; days[d].fee += i.platform_fee_halalas; days[d].gmv += i.transport_halalas; days[d].n++; }
  const group = (k, label) => { const g = {}; for (const i of live) { const key = i[k]; g[key] ||= { key, label: i[label] || key, fee: 0, gmv: 0, n: 0 }; g[key].fee += i.platform_fee_halalas; g[key].gmv += i.transport_halalas; g[key].n++; } return Object.values(g).sort((a, b) => b.fee - a.fee); };
  const prevLen = new Date(r.toIso) - new Date(r.fromIso);
  const prev = q.get("SELECT COALESCE(SUM(platform_fee_halalas),0) s FROM invoices WHERE status <> 'void' AND issued_at BETWEEN ? AND ?", new Date(new Date(r.fromIso) - prevLen).toISOString(), r.fromIso).s;
  const topups = q.get("SELECT COUNT(*) n, COALESCE(SUM(amount_halalas),0) s FROM wallet_topups WHERE status = 'approved' AND decided_at BETWEEN ? AND ?", r.fromIso, r.toIso);
  const fee = sum(live, 'platform_fee_halalas');
  return { range: r,
    kpis: { fee_halalas: fee, prev_fee_halalas: prev, change_pct: prev ? Math.round((fee - prev) / prev * 1000) / 10 : null, gmv_halalas: sum(live, 'transport_halalas'), vat_halalas: sum(live, 'vat_halalas'), invoices: live.length, take_rate_pct: sum(live, 'transport_halalas') ? Math.round(fee / sum(live, 'transport_halalas') * 1000) / 10 : 0,
      discounts_halalas: sum(live, 'discount_halalas'), outstanding_halalas: live.reduce((a, i) => a + i.total_halalas - i.paid_halalas, 0), void_count: inv.length - live.length, active_clients: new Set(live.map((i) => i.client_id)).size, topups_halalas: topups.s, topups: topups.n },
    daily: Object.values(days).sort((a, b) => a.day.localeCompare(b.day)), by_client: group('client_id', 'client_name').slice(0, 15), by_carrier: group('carrier_id', 'carrier_name').slice(0, 15), by_method: group('pm', 'pm').map((x) => ({ ...x, label: { wallet: 'المحفظة', credit: 'آجل', invoice: 'فاتورة' }[x.key] || x.key })),
    promos: q.all("SELECT p.code, COUNT(r.id) uses, COALESCE(SUM(r.discount_halalas),0) discount FROM promo_redemptions r LEFT JOIN promo_codes p ON p.id = r.promo_id WHERE r.status = 'applied' AND r.created_at BETWEEN ? AND ? GROUP BY r.promo_id", r.fromIso, r.toIso),
    rows: inv.slice(0, 300).map((i) => ({ number: i.number, issued_at: i.issued_at, client_name: i.client_name, carrier_name: i.carrier_name, transport_halalas: i.transport_halalas, platform_fee_halalas: i.platform_fee_halalas, discount_halalas: i.discount_halalas, vat_halalas: i.vat_halalas, total_halalas: i.total_halalas, paid_halalas: i.paid_halalas, status: i.status, pm: i.pm })) };
}

/* ---------------- الكوبونات ---------------- */
export function promos(ctx) { need(ctx); return q.all('SELECT p.*, (SELECT COUNT(*) FROM promo_redemptions r WHERE r.promo_id = p.id AND r.status <> \'cancelled\') used, (SELECT COALESCE(SUM(discount_halalas),0) FROM promo_redemptions r WHERE r.promo_id = p.id AND r.status = \'applied\') discount FROM promo_codes p ORDER BY created_at DESC'); }
export function savePromo(ctx, b, id) {
  need(ctx, 'platform.admin');
  const code = String(b.code || '').trim().toUpperCase(); if (!/^[A-Z0-9_-]{3,20}$/.test(code)) throw new HttpError(400, 'الكود من 3 إلى 20 حرفًا إنجليزيًا أو رقمًا');
  const kind = b.kind === 'fixed' ? 'fixed' : 'percent'; const value = kind === 'percent' ? Math.round(Number(b.value)) : Math.round(Number(b.value) * 100);
  if (kind === 'percent' ? !(value > 0 && value <= 100) : !(value > 0)) throw new HttpError(400, 'قيمة الخصم غير صالحة');
  const row = [code, kind, value, b.max_uses ? Number(b.max_uses) : null, b.first_order_only ? 1 : 0, b.expires_on || null, b.note || null, b.marketer || null, b.active === false ? 0 : 1];
  if (id) { q.run('UPDATE promo_codes SET code=?, kind=?, value=?, max_uses=?, first_order_only=?, expires_on=?, note=?, marketer=?, active=? WHERE id = ?', ...row, id); audit(ctx, 'promo.update', 'promo', id, { code, kind, value }); return { ok: true, id }; }
  if (q.get('SELECT 1 FROM promo_codes WHERE code = ?', code)) throw new HttpError(409, 'الكود مستخدم');
  const nid = uid('prm_'); q.run('INSERT INTO promo_codes(code,kind,value,max_uses,first_order_only,expires_on,note,marketer,active,id,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)', ...row, nid, ctx.userId);
  audit(ctx, 'promo.create', 'promo', nid, { code, kind, value }); return { ok: true, id: nid };
}
/** التحقق من كوبون لشركة عميلة — الخصم على رسوم خدمة فيول آب فقط (لا يمس أجرة الناقل) */
export function checkPromo(companyId, code) {
  const p = q.get('SELECT * FROM promo_codes WHERE code = ? AND active = 1', String(code || '').trim().toUpperCase());
  if (!p) throw new HttpError(404, 'الكود غير صحيح أو غير فعّال');
  if (p.expires_on && p.expires_on < riyadhDay(Date.now())) throw new HttpError(409, 'انتهت صلاحية الكود');
  if (p.max_uses && q.get("SELECT COUNT(*) n FROM promo_redemptions WHERE promo_id = ? AND status <> 'cancelled'", p.id).n >= p.max_uses) throw new HttpError(409, 'استُنفد الكود');
  if (q.get("SELECT 1 FROM promo_redemptions WHERE promo_id = ? AND company_id = ? AND status <> 'cancelled'", p.id, companyId)) throw new HttpError(409, 'استخدمت شركتك هذا الكود مسبقًا');
  if (p.first_order_only && q.get("SELECT 1 FROM orders WHERE company_id = ? AND status <> 'cancelled'", companyId)) throw new HttpError(409, 'الكود للطلب الأول فقط');
  return { ok: true, code: p.code, kind: p.kind, value: p.kind === 'percent' ? p.value : p.value / 100, label: p.kind === 'percent' ? `خصم ${p.value}% على رسوم خدمة فيول آب` : `خصم ${p.value / 100} ر.س على رسوم خدمة فيول آب` };
}
export function attachPromo(ctx, orderId, code) {
  const p = checkPromo(ctx.companyId, code); const row = q.get('SELECT id FROM promo_codes WHERE code = ?', p.code);
  q.run('UPDATE orders SET promo_code = ? WHERE id = ? AND company_id = ?', p.code, orderId, ctx.companyId);
  q.run('INSERT INTO promo_redemptions(id,promo_id,company_id,order_id) VALUES (?,?,?,?)', uid('prr_'), row.id, ctx.companyId, orderId);
  audit(ctx, 'promo.reserve', 'order', orderId, { code: p.code }); return p;
}
/** عند إصدار الفاتورة: يُطبق خصم الكوبون أو خصم الدعوة على رسوم المنصة (مرة لكل طلب) */
export function discountFor(order, fee) {
  if (!fee) return { discount: 0 };
  const red = q.get("SELECT r.*, p.kind, p.value FROM promo_redemptions r LEFT JOIN promo_codes p ON p.id = r.promo_id WHERE r.order_id = ? AND r.status = 'reserved'", order.id);
  if (red) { const d = red.promo_id ? Math.min(fee, red.kind === 'percent' ? Math.round(fee * red.value / 100) : red.value) : Math.min(fee, Math.round(fee * (red.discount_halalas || 0) / 100)); return { discount: d, redemption: red.id }; }
  return { discount: 0 };
}
export function markDiscount(redemptionId, invoiceId, discount) { q.run("UPDATE promo_redemptions SET status = 'applied', invoice_id = ?, discount_halalas = ? WHERE id = ?", invoiceId, discount, redemptionId); }
export function releaseOrderPromo(orderId) { q.run("UPDATE promo_redemptions SET status = 'cancelled' WHERE order_id = ? AND status = 'reserved'", orderId); }

/* ---------------- ادعُ شركة واكسب ----------------
 * المدعوة: خصم invitee_pct% على رسوم المنصة في أول طلب.
 * الداعي: عن كل شركة مدعوة تكمل أول تسليم (بعد فترة الانتظار) خصم reward_pct% على رسوم فاتورته الجاية،
 * ويتجمّع حتى max_pct% في الفاتورة الواحدة، والزائد ينتقل للفاتورة التي بعدها. (اختياريًا: مبلغ في المحفظة reward_sar)
 */
export const refSettings = () => ({ enabled: true, invitee_pct: 10, reward_pct: 10, max_pct: 50, reward_sar: 0, hold_days: 14, ...flag('referral.settings', {}) });
export function saveRefSettings(ctx, b) {
  need(ctx, 'platform.admin');
  const pct = (v, d) => Math.max(0, Math.min(100, Math.round(Number(v ?? d) || 0)));
  const s = { enabled: !!b.enabled, invitee_pct: pct(b.invitee_pct, 10), reward_pct: pct(b.reward_pct, 10), max_pct: Math.max(1, pct(b.max_pct, 50)), reward_sar: Math.max(0, Number(b.reward_sar) || 0), hold_days: Math.max(7, Math.round(Number(b.hold_days) || 14)) };
  setFlag(ctx, 'referral.settings', s); return s;
}
export function referralCode(companyId) {
  const c = q.get('SELECT referral_code FROM companies WHERE id = ?', companyId); if (c?.referral_code) return c.referral_code;
  let code; do { code = 'FA' + crypto.randomBytes(3).toString('hex').toUpperCase(); } while (q.get('SELECT 1 FROM companies WHERE referral_code = ?', code));
  q.run('UPDATE companies SET referral_code = ? WHERE id = ?', code, companyId); return code;
}
/** الخصم المتجمّع للداعي (نسبة) = مكافآت مصروفة − ما استُهلك في الفواتير */
export function creditPct(companyId) {
  const earned = q.get("SELECT COALESCE(SUM(reward_pct),0) s FROM referrals WHERE referrer_company_id = ? AND status = 'rewarded'", companyId).s;
  const used = q.get('SELECT COALESCE(SUM(pct),0) s FROM referral_uses WHERE company_id = ?', companyId).s;
  return Math.max(0, earned - used);
}
export function myReferrals(ctx) {
  const s = refSettings(); const code = referralCode(ctx.companyId);
  const rows = q.all('SELECT r.*, c.name_ar invitee_name, c.status invitee_status FROM referrals r JOIN companies c ON c.id = r.invitee_company_id WHERE r.referrer_company_id = ? ORDER BY r.created_at DESC', ctx.companyId)
    .map((r) => ({ ...r, status_ar: { registered: 'سجّلت — بانتظار أول تسليم', qualified: `أكملت أول تسليم — يُضاف خصمك بعد ${s.hold_days} يومًا`, rewarded: `أُضيف ${r.reward_pct || s.reward_pct}% لخصمك`, cancelled: 'ملغاة' }[r.status] }));
  const avail = creditPct(ctx.companyId);
  const steps = Math.max(1, Math.round(s.max_pct / Math.max(1, s.reward_pct)));
  const earnedCount = rows.filter((r) => ['qualified', 'rewarded'].includes(r.status)).length;
  return { code, path: `/i/${code}`, settings: s, rows,
    stats: { visits: q.get('SELECT COUNT(*) n FROM referral_visits WHERE code = ?', code).n, registered: rows.length, subscribed: earnedCount, next_discount_pct: Math.min(avail, s.max_pct), banked_pct: avail },
    progress: { steps, done: Math.min(steps, earnedCount), target_pct: s.max_pct },
    used: q.all('SELECT u.*, i.number FROM referral_uses u JOIN invoices i ON i.id = u.invoice_id WHERE u.company_id = ? ORDER BY u.at DESC LIMIT 20', ctx.companyId),
    earned_sar: rows.filter((r) => r.status === 'rewarded').reduce((a, r) => a + (r.reward_halalas || 0), 0) / 100 };
}
/** زيارة رابط الدعوة (مرة لكل جهاز) */
export function visit(code, visitor) {
  const c = q.get('SELECT id FROM companies WHERE referral_code = ?', String(code || '').toUpperCase()); if (!c) throw new HttpError(404, 'رابط الدعوة غير صالح');
  q.run('INSERT OR IGNORE INTO referral_visits(code,visitor) VALUES (?,?)', String(code).toUpperCase(), String(visitor || '').slice(0, 64) || uid('v'));
  return { ok: true, company: q.get('SELECT name_ar FROM companies WHERE id = ?', c.id).name_ar, invitee_pct: refSettings().invitee_pct };
}
/** عند تسجيل شركة برمز دعوة */
export function onRegistered(companyId, code) {
  const s = refSettings(); if (!s.enabled || !code) return;
  const ref = q.get('SELECT id FROM companies WHERE referral_code = ? AND id <> ?', String(code).toUpperCase(), companyId); if (!ref) return;
  q.run('UPDATE companies SET referred_by = ? WHERE id = ?', ref.id, companyId);
  q.run('INSERT OR IGNORE INTO referrals(id,referrer_company_id,invitee_company_id,code) VALUES (?,?,?,?)', uid('ref_'), ref.id, companyId, String(code).toUpperCase());
}
/** خصم الشركة المدعوة على طلبها الأول (يُحجز عند إنشاء الطلب) */
export function onOrderCreated(order) {
  const s = refSettings(); if (!s.enabled || !s.invitee_pct || order.promo_code) return;
  const r = q.get("SELECT * FROM referrals WHERE invitee_company_id = ? AND status = 'registered'", order.company_id); if (!r) return;
  if (q.get("SELECT 1 FROM promo_redemptions WHERE referral_id = ? AND status <> 'cancelled'", r.id)) return;
  q.run('INSERT INTO promo_redemptions(id,referral_id,company_id,order_id,discount_halalas) VALUES (?,?,?,?,?)', uid('prr_'), r.id, order.company_id, order.id, s.invitee_pct); // النسبة تُخزن هنا حتى الفوترة
}
/** خصم الداعي المتجمّع على الفاتورة (بعد أي كوبون) */
export function referrerCredit(companyId, fee) {
  const s = refSettings(); const avail = creditPct(companyId); if (!avail || !fee) return null;
  const pct = Math.min(avail, s.max_pct); return { pct, discount: Math.round(fee * pct / 100) };
}
export function consumeCredit(companyId, invoiceId, pct, discount) { q.run('INSERT OR IGNORE INTO referral_uses(id,company_id,invoice_id,pct,discount_halalas) VALUES (?,?,?,?,?)', uid('rfu_'), companyId, invoiceId, pct, discount); }
/** أول تسليم مفوتر للمدعوة يؤهل المكافأة؛ تُضاف بعد فترة الانتظار */
export function onInvoice(inv) {
  const r = q.get("SELECT * FROM referrals WHERE invitee_company_id = ? AND status = 'registered'", inv.client_id); if (!r) return;
  const s = refSettings();
  q.run("UPDATE referrals SET status = 'qualified', qualified_at = ?, reward_pct = ?, reward_halalas = ?, reward_due_at = ? WHERE id = ?", now(), s.reward_pct, Math.round(s.reward_sar * 100), new Date(Date.now() + s.hold_days * 864e5).toISOString(), r.id);
  notify(r.referrer_company_id, null, 'أكملت شركة دعوتها أول تسليم 🎁', `يُضاف لك خصم ${s.reward_pct}% على فاتورتك الجاية بعد ${s.hold_days} يومًا`, '/referrals', `refq:${r.id}`);
}
export function rewardTick() {
  let n = 0;
  for (const r of q.all("SELECT * FROM referrals WHERE status = 'qualified' AND reward_due_at <= ?", now())) {
    tx(() => {
      if (!q.get("SELECT 1 FROM invoices WHERE client_id = ? AND status <> 'void'", r.invitee_company_id)) { q.run("UPDATE referrals SET status = 'cancelled', cancel_reason = 'أُلغيت فاتورة الشركة المدعوة' WHERE id = ?", r.id); return; }
      if (r.reward_halalas > 0) q.run("INSERT INTO wallet_ledger(id,company_id,branch_id,kind,amount_halalas,ref_type,ref_id,note) VALUES (?,?,NULL,'topup',?,'referral',?,?)", uid('wl_'), r.referrer_company_id, r.reward_halalas, r.id, 'مكافأة «ادعُ شركة»');
      q.run("UPDATE referrals SET status = 'rewarded', rewarded_at = ? WHERE id = ?", now(), r.id);
      notify(r.referrer_company_id, null, `أُضيف ${r.reward_pct || 0}% لخصمك الجاي 🎁`, `خصمك الجاي على رسوم فيول آب: ${Math.min(creditPct(r.referrer_company_id), refSettings().max_pct)}%`, '/referrals', `refr:${r.id}`); n++;
    });
  }
  return n;
}
export function referralsAdmin(ctx) {
  need(ctx);
  return { settings: refSettings(), rows: q.all('SELECT r.*, a.name_ar referrer_name, b.name_ar invitee_name FROM referrals r JOIN companies a ON a.id = r.referrer_company_id JOIN companies b ON b.id = r.invitee_company_id ORDER BY r.created_at DESC LIMIT 300'),
    stats: { registered: q.get('SELECT COUNT(*) n FROM referrals').n, qualified: q.get("SELECT COUNT(*) n FROM referrals WHERE status IN ('qualified','rewarded')").n, rewarded_sar: q.get("SELECT COALESCE(SUM(reward_halalas),0) s FROM referrals WHERE status = 'rewarded'").s / 100, referrer_discount_sar: q.get('SELECT COALESCE(SUM(discount_halalas),0) s FROM referral_uses').s / 100, visits: q.get('SELECT COUNT(*) n FROM referral_visits').n,
      invitee_discount_sar: q.get("SELECT COALESCE(SUM(discount_halalas),0) s FROM promo_redemptions WHERE referral_id IS NOT NULL AND status = 'applied'").s / 100 } };
}
