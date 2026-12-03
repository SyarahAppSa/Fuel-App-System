// محفظة الشركة والفروع، الدفع الآجل، وحجز أرامكو
// المبالغ بالهللة. المتاح يُحسب من دفتر الحركات ناقصًا المحجوز للطلبات المفتوحة (يُحسب لحظيًا،
// فإلغاء الطلب أو رفضه يحرر المبلغ تلقائيًا دون قيود يدوية)
import { q, tx, uid, now, nextNumber, audit, notify, HttpError, L, halalas } from '../db.js';

const sar = (h) => (h / 100).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const OPEN = ['pending_carrier', 'accepted', 'in_progress'];
const BOOKING_AR = { not_required: 'المستند مرفق', pending_ops: 'بانتظار حجز فريق العمليات', client_booking: 'بانتظار حجز العميل', booked: 'محجوز لدى أرامكو' };
export const PAYMENT_AR = { wallet: 'المحفظة', credit: 'آجل', invoice: 'فاتورة' };

/** المتبقي غير المفوتر من طلب مفتوح (يُحجز من الرصيد أو الحد) */
function remainingOf(o) {
  if (!OPEN.includes(o.status)) return 0;
  const total = JSON.parse(o.price_snapshot_json || '{}').total_halalas || 0;
  const invoiced = q.get('SELECT COALESCE(SUM(total_halalas),0) s FROM invoices WHERE order_id = ?', o.id).s;
  const live = q.get("SELECT COUNT(*) n FROM trips WHERE order_id = ? AND status NOT IN ('delivered','under_review','closed','cancelled','rejected')", o.id).n;
  return live ? Math.max(0, total - invoiced) : 0;
}
function reserved(companyId, method, branchId) {
  const rows = q.all(`SELECT id, status, price_snapshot_json FROM orders WHERE company_id = ? AND payment_method = ? AND status IN (${OPEN.map(() => '?').join(',')})`
    + (branchId === undefined ? '' : branchId === null ? ' AND payment_branch_id IS NULL' : ' AND payment_branch_id = ?'), companyId, method, ...OPEN, ...(branchId ? [branchId] : []));
  return rows.reduce((a, o) => a + remainingOf(o), 0);
}
const ledgerSum = (companyId, branchId) => q.get(`SELECT COALESCE(SUM(amount_halalas),0) s FROM wallet_ledger WHERE company_id = ? AND ${branchId ? 'branch_id = ?' : 'branch_id IS NULL'}`, companyId, ...(branchId ? [branchId] : [])).s;
const branchOfProject = (projectId) => (projectId ? q.get('SELECT branch_id FROM projects WHERE id = ?', projectId)?.branch_id || null : null);

/* ------------------------------------------------------------------ */
/* المحفظة                                                              */
/* ------------------------------------------------------------------ */
export function walletView(ctx) {
  const branches = q.all('SELECT * FROM branches WHERE company_id = ? ORDER BY name', ctx.companyId)
    .filter((b) => !ctx.scopeBranchId || b.id === ctx.scopeBranchId);
  const wallet = (b) => { const bal = ledgerSum(ctx.companyId, b?.id); const res = reserved(ctx.companyId, 'wallet', b ? b.id : null); return { branch_id: b?.id || null, name: b ? b.name : 'المحفظة الرئيسية', city: b?.city || null, balance_halalas: bal, reserved_halalas: res, available_halalas: bal - res }; };
  const main = ctx.scopeBranchId ? null : wallet(null);
  const list = branches.map(wallet);
  const ledger = q.all(`SELECT l.*, b.name branch_name, u.name by_name, o.number order_number FROM wallet_ledger l LEFT JOIN branches b ON b.id = l.branch_id LEFT JOIN users u ON u.id = l.created_by
      LEFT JOIN invoices i ON l.ref_type = 'invoice' AND i.id = l.ref_id LEFT JOIN orders o ON o.id = i.order_id
    WHERE l.company_id = ?${ctx.scopeBranchId ? ' AND l.branch_id = ?' : ''} ORDER BY l.created_at DESC, l.rowid DESC LIMIT 200`, ctx.companyId, ...(ctx.scopeBranchId ? [ctx.scopeBranchId] : []));
  const topups = ctx.scopeBranchId ? [] : q.all('SELECT t.*, u.name requested_by_name FROM wallet_topups t LEFT JOIN users u ON u.id = t.requested_by WHERE t.company_id = ? ORDER BY t.created_at DESC LIMIT 30', ctx.companyId);
  const total = (k) => (main ? main[k] : 0) + list.reduce((a, w) => a + w[k], 0);
  return { main, branches: list, totals: { balance_halalas: total('balance_halalas'), reserved_halalas: total('reserved_halalas'), available_halalas: total('available_halalas') }, ledger, topups };
}

// كل مبلغ مُدخل: رقم منتهٍ، أكبر من صفر، وبحد أعلى 10,000,000 ر.س للعملية الواحدة
const amount = (x) => halalas(x);
// الحد الآجل وسقوف الفروع: صفر مسموح، وحد أعلى أوسع (مليار ريال) لأنه سقف تراكمي لا عملية واحدة
const limitAmount = (x) => halalas(x, { allowZero: true, max: 1_000_000_000, msg: 'حد غير صالح' });
const KIND_AR = { topup: 'شحن', allocate: 'توزيع', return: 'استرجاع للرئيسية', capture: 'سداد فاتورة', withdraw: 'سحب للحساب البنكي' };
function entry(ctx, branchId, kind, amt, ref = {}, note) {
  q.run('INSERT INTO wallet_ledger(id,company_id,branch_id,kind,amount_halalas,ref_type,ref_id,note,created_by) VALUES (?,?,?,?,?,?,?,?,?)', uid('wl_'), ctx.companyId, branchId, kind, amt, ref.type || null, ref.id || null, note || KIND_AR[kind], ctx.userId || null);
}

/* ---------------- حسابات هجوم البنكية ---------------- */
const IBAN_RE = /^SA\d{22}$/;
const cleanIban = (v) => String(v || '').toUpperCase().replace(/\s+/g, '');
export const fmtIban = (v) => cleanIban(v).replace(/(.{4})/g, '$1 ').trim();
// حسابات تجريبية تظهر حتى يضيف الأدمن حسابات هجوم الرسمية (أرقام غير حقيقية)
const DEMO_BANKS = [
  ['مصرف الراجحي', 'SA0080000000000000000001', '000000000001'], ['البنك الأهلي السعودي', 'SA0010000000000000000002', '000000000002'], ['بنك الرياض', 'SA0020000000000000000003', '000000000003'],
];
export function ensureBankAccounts() {
  if (q.get('SELECT 1 FROM platform_bank_accounts LIMIT 1')) return;
  DEMO_BANKS.forEach(([bank, iban, acc], i) => q.run('INSERT INTO platform_bank_accounts(id,bank_name,beneficiary,iban,account_no,note,sort) VALUES (?,?,?,?,?,?,?)',
    uid('pba_'), bank, 'شركة هجوم لخدمات نقل الوقود', iban, acc, 'حساب تجريبي — استبدله بحساب هجوم الرسمي من الأدمن', i));
}
const shapeBank = (a) => ({ ...a, iban_fmt: fmtIban(a.iban), demo: /^SA00/.test(a.iban) });
export function bankAccounts(all = false) {
  ensureBankAccounts();
  return q.all(`SELECT * FROM platform_bank_accounts${all ? '' : ' WHERE active = 1'} ORDER BY sort, created_at`).map(shapeBank);
}
export function saveBankAccount(ctx, b, id) {
  const iban = cleanIban(b.iban);
  if (!String(b.bank_name || '').trim() || !String(b.beneficiary || '').trim()) throw new HttpError(400, 'اسم البنك واسم المستفيد مطلوبان');
  if (!IBAN_RE.test(iban)) throw new HttpError(400, 'الآيبان السعودي يبدأ بـ SA ويتكون من 24 خانة');
  const vals = [b.bank_name.trim(), b.beneficiary.trim(), iban, String(b.account_no || '').trim() || null, String(b.swift || '').trim().toUpperCase() || null, String(b.note || '').trim() || null, b.active === false || b.active === '0' ? 0 : 1, Number(b.sort) || 0];
  if (id) {
    const before = q.get('SELECT * FROM platform_bank_accounts WHERE id = ?', id); if (!before) throw new HttpError(404, 'الحساب غير موجود');
    q.run('UPDATE platform_bank_accounts SET bank_name=?, beneficiary=?, iban=?, account_no=?, swift=?, note=?, active=?, sort=?, updated_at=? WHERE id = ?', ...vals, now(), id);
    audit(ctx, 'bank_account.update', 'platform_bank_account', id, { before: { bank: before.bank_name, iban: before.iban, active: before.active }, after: { bank: vals[0], iban, active: vals[6] } });
  } else { id = uid('pba_'); q.run('INSERT INTO platform_bank_accounts(id,bank_name,beneficiary,iban,account_no,swift,note,active,sort) VALUES (?,?,?,?,?,?,?,?,?)', id, ...vals); audit(ctx, 'bank_account.create', 'platform_bank_account', id, { bank: vals[0], iban }); }
  return shapeBank(q.get('SELECT * FROM platform_bank_accounts WHERE id = ?', id));
}

/** طلب شحن: العميل يحوّل لأحد حسابات هجوم ثم يرفع مرجع التحويل (والإيصال اختياريًا) */
export function requestTopup(ctx, b, receipt) {
  if (ctx.scopeBranchId) throw new HttpError(403, 'شحن المحفظة الرئيسية لمدير الحساب أو المالية');
  const amt = amount(b.amount_sar);
  if (!String(b.bank_ref || '').trim()) throw new HttpError(400, 'أدخل مرجع التحويل البنكي');
  const accs = bankAccounts();
  const acc = b.bank_account_id ? accs.find((a) => a.id === b.bank_account_id) : accs.length === 1 ? accs[0] : null;
  if (accs.length && !acc) throw new HttpError(400, 'اختر حساب هجوم الذي حوّلت إليه');
  if (b.transfer_date && (!/^\d{4}-\d{2}-\d{2}$/.test(b.transfer_date) || b.transfer_date > new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10))) throw new HttpError(400, 'تاريخ التحويل غير صحيح');
  const dup = q.get("SELECT number FROM wallet_topups WHERE company_id = ? AND bank_ref = ? AND status <> 'rejected'", ctx.companyId, b.bank_ref.trim());
  if (dup) throw new HttpError(409, `مرجع التحويل مسجّل مسبقًا في الطلب ${dup.number}`);
  const id = uid('top_'), number = nextNumber('topup', 'FA-TOP');
  q.run('INSERT INTO wallet_topups(id,number,company_id,amount_halalas,bank_ref,requested_by,bank_account_id,transfer_date,receipt_path,receipt_name,receipt_type) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    id, number, ctx.companyId, amt, b.bank_ref.trim(), ctx.userId, acc?.id || null, b.transfer_date || null, receipt?.path || null, receipt?.name || null, receipt?.type || null);
  audit(ctx, 'wallet.topup.request', 'wallet_topup', id, { amount: amt, bank_ref: b.bank_ref, bank: acc?.bank_name });
  notify('co_fuelapp', 'platform_admin', `طلب شحن محفظة ${number}`, `${ctx.companyName}: ${sar(amt)} ر.س · ${acc?.bank_name || ''}`, '/admin/payments', `top:${id}`);
  return { id, number };
}
export function myTopups(ctx) {
  return q.all('SELECT t.*, a.bank_name, a.iban, u.name requested_by_name FROM wallet_topups t LEFT JOIN platform_bank_accounts a ON a.id = t.bank_account_id LEFT JOIN users u ON u.id = t.requested_by WHERE t.company_id = ? ORDER BY t.created_at DESC LIMIT 100', ctx.companyId)
    .map((t) => ({ ...t, receipt_path: undefined, has_receipt: !!t.receipt_path }));
}
export function topupReceipt(ctx, id) {
  const t = q.get('SELECT * FROM wallet_topups WHERE id = ?', id);
  if (!t?.receipt_path || (ctx.companyType !== 'platform' && t.company_id !== ctx.companyId) || (ctx.companyType === 'platform' && !ctx.can('platform.finance') && !ctx.can('platform.view'))) throw new HttpError(404, 'الإيصال غير موجود');
  return t;
}

/** اعتماد الشحن من مالية هجوم بعد مطابقة التحويل */
export function decideTopup(ctx, id, approve, note) {
  return tx(() => {
    const t = q.get("SELECT * FROM wallet_topups WHERE id = ? AND status = 'pending'", id);
    if (!t) throw new HttpError(404, 'طلب الشحن غير موجود أو تمت معالجته');
    q.run('UPDATE wallet_topups SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?', approve ? 'approved' : 'rejected', ctx.userId, now(), note || null, t.id);
    if (approve) entry({ companyId: t.company_id, userId: ctx.userId }, null, 'topup', t.amount_halalas, { type: 'wallet_topup', id: t.id }, `شحن ${t.number} · مرجع ${t.bank_ref}`);
    audit(ctx, approve ? 'wallet.topup.approve' : 'wallet.topup.reject', 'wallet_topup', t.id, { amount: t.amount_halalas });
    notify(t.company_id, 'finance', approve ? `أُضيف ${sar(t.amount_halalas)} ر.س لمحفظتك` : `رُفض طلب الشحن ${t.number}`, note || '', '/wallet', `top-d:${t.id}`);
    return { ok: true };
  });
}

export function allocate(ctx, b) {
  if (ctx.scopeBranchId) throw new HttpError(403, 'التوزيع من المحفظة الرئيسية لمدير الحساب أو المالية');
  return tx(() => {
    const amt = amount(b.amount_sar);
    const br = q.get('SELECT * FROM branches WHERE id = ? AND company_id = ?', b.branch_id, ctx.companyId);
    if (!br) throw new HttpError(400, 'اختر الفرع');
    const back = b.direction === 'return';
    const fromBranch = back ? br.id : null;
    const avail = ledgerSum(ctx.companyId, fromBranch) - reserved(ctx.companyId, 'wallet', fromBranch);
    if (amt > avail) throw new HttpError(409, `المتاح غير المحجوز ${sar(avail)} ر.س فقط`);
    entry(ctx, fromBranch, back ? 'return' : 'allocate', -amt, { type: 'branch', id: br.id }, back ? `استرجاع من ${br.name}` : `توزيع إلى ${br.name}`);
    entry(ctx, back ? null : br.id, back ? 'return' : 'allocate', amt, { type: 'branch', id: br.id }, back ? `استرجاع من ${br.name}` : `توزيع من الرئيسية`);
    audit(ctx, back ? 'wallet.return' : 'wallet.allocate', 'branch', br.id, { amount: amt });
    return { ok: true };
  });
}

export function withdraw(ctx, b) {
  if (ctx.scopeBranchId) throw new HttpError(403, 'السحب لمدير الحساب أو المالية');
  return tx(() => {
    const amt = amount(b.amount_sar);
    if (!/^SA\d{22}$/.test(String(b.iban || '').replace(/\s/g, ''))) throw new HttpError(400, 'آيبان سعودي غير صالح (SA + 22 رقمًا)');
    const avail = ledgerSum(ctx.companyId, null) - reserved(ctx.companyId, 'wallet', null);
    if (amt > avail) throw new HttpError(409, `المتاح غير المحجوز في الرئيسية ${sar(avail)} ر.س`);
    entry(ctx, null, 'withdraw', -amt, { type: 'iban', id: String(b.iban).replace(/\s/g, '').slice(-4) }, `سحب إلى آيبان ينتهي بـ ${String(b.iban).replace(/\s/g, '').slice(-4)}`);
    audit(ctx, 'wallet.withdraw', 'company', ctx.companyId, { amount: amt });
    notify('co_fuelapp', 'platform_admin', `طلب سحب من محفظة ${ctx.companyName}`, `${sar(amt)} ر.س`, '/admin/payments', `wd:${ctx.companyId}:${now()}`);
    return { ok: true };
  });
}

/* ------------------------------------------------------------------ */
/* الدفع الآجل                                                          */
/* ------------------------------------------------------------------ */
const creditUsed = (companyId, branchId) => q.get(`SELECT COALESCE(SUM(i.total_halalas - i.paid_halalas),0) s FROM invoices i JOIN orders o ON o.id = i.order_id
  WHERE i.client_id = ? AND o.payment_method = 'credit' AND i.status <> 'void'${branchId ? ' AND o.payment_branch_id = ?' : ''}`, companyId, ...(branchId ? [branchId] : [])).s;

export function creditView(ctx, companyId = ctx.companyId) {
  const acc = q.get('SELECT c.*, u.name approved_by_name FROM credit_accounts c LEFT JOIN users u ON u.id = c.approved_by WHERE c.company_id = ?', companyId);
  const used = creditUsed(companyId), res = reserved(companyId, 'credit');
  const caps = q.all('SELECT b.id branch_id, b.name, b.city, cc.cap_halalas FROM branches b LEFT JOIN credit_branch_caps cc ON cc.branch_id = b.id AND cc.company_id = b.company_id WHERE b.company_id = ? ORDER BY b.name', companyId)
    .filter((b) => !ctx.scopeBranchId || b.branch_id === ctx.scopeBranchId)
    .map((b) => { const u = creditUsed(companyId, b.branch_id), r = reserved(companyId, 'credit', b.branch_id); return { ...b, cap_halalas: b.cap_halalas ?? null, used_halalas: u, reserved_halalas: r, available_halalas: b.cap_halalas == null ? null : b.cap_halalas - u - r }; });
  const overdue = q.get(`SELECT COALESCE(SUM(i.total_halalas - i.paid_halalas),0) s FROM invoices i JOIN orders o ON o.id = i.order_id WHERE i.client_id = ? AND o.payment_method = 'credit' AND i.status <> 'paid' AND i.due_at < ?`, companyId, now()).s;
  return { account: acc || null, limit_halalas: acc?.limit_halalas || 0, terms_days: acc?.terms_days || null, status: acc?.status || 'none',
    used_halalas: used, reserved_halalas: res, available_halalas: acc ? acc.limit_halalas - used - res : 0, overdue_halalas: overdue, caps_total_halalas: caps.reduce((a, c) => a + (c.cap_halalas || 0), 0), branches: caps };
}

/** مالية هجوم تحدد الحد وأيام السداد */
export function setCreditAccount(ctx, companyId, b) {
  const c = q.get("SELECT * FROM companies WHERE id = ? AND type = 'client'", companyId);
  if (!c) throw new HttpError(404, 'الشركة غير موجودة');
  const limit = limitAmount(b.limit_sar), days = Number(b.terms_days);
  if (!(days >= 1 && days <= 180)) throw new HttpError(400, 'أيام السداد من 1 إلى 180');
  const caps = q.get('SELECT COALESCE(SUM(cap_halalas),0) s FROM credit_branch_caps WHERE company_id = ?', companyId).s;
  if (limit < caps) throw new HttpError(409, `مجموع سقوف الفروع ${sar(caps)} ر.س أكبر من الحد الجديد — اطلب من العميل خفضها أولًا`);
  const status = b.status === 'suspended' ? 'suspended' : 'active';
  q.run(`INSERT INTO credit_accounts(company_id,limit_halalas,terms_days,status,approved_by,approved_at,note) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(company_id) DO UPDATE SET limit_halalas = excluded.limit_halalas, terms_days = excluded.terms_days, status = excluded.status, approved_by = excluded.approved_by, approved_at = excluded.approved_at, note = excluded.note`,
    companyId, limit, days, status, ctx.userId, now(), b.note || null);
  audit(ctx, 'credit.set', 'company', companyId, { limit, days, status });
  notify(companyId, 'finance', `حد الدفع الآجل: ${sar(limit)} ر.س`, `السداد خلال ${days} يومًا${status === 'suspended' ? ' — موقوف' : ''}`, '/wallet', `credit:${companyId}:${now()}`);
  return { ok: true };
}

/** العميل يوزع سقوف الفروع ضمن الحد المعتمد */
export function setBranchCaps(ctx, caps) {
  if (ctx.scopeBranchId) throw new HttpError(403, 'توزيع السقوف لمدير الحساب أو المالية');
  const acc = q.get('SELECT * FROM credit_accounts WHERE company_id = ?', ctx.companyId);
  if (!acc) throw new HttpError(409, 'لا يوجد حد آجل معتمد لشركتك');
  return tx(() => {
    let sum = 0;
    for (const c of caps || []) {
      if (!q.get('SELECT 1 FROM branches WHERE id = ? AND company_id = ?', c.branch_id, ctx.companyId)) throw new HttpError(400, 'فرع غير صالح');
      const v = halalas(c.cap_sar || 0, { allowZero: true, max: 1_000_000_000, msg: 'سقف غير صالح' });
      const committed = creditUsed(ctx.companyId, c.branch_id) + reserved(ctx.companyId, 'credit', c.branch_id);
      if (v < committed) throw new HttpError(409, `سقف الفرع أقل من المستخدم والمحجوز فيه (${sar(committed)} ر.س)`);
      sum += v;
      q.run('INSERT INTO credit_branch_caps(company_id,branch_id,cap_halalas) VALUES (?,?,?) ON CONFLICT(company_id,branch_id) DO UPDATE SET cap_halalas = excluded.cap_halalas', ctx.companyId, c.branch_id, v);
    }
    if (sum > acc.limit_halalas) throw new HttpError(409, `مجموع السقوف ${sar(sum)} يتجاوز الحد المعتمد ${sar(acc.limit_halalas)} ر.س`);
    audit(ctx, 'credit.caps', 'company', ctx.companyId, { caps });
    return { ok: true, total_halalas: sum };
  });
}

/* ------------------------------------------------------------------ */
/* ربط الدفع بإنشاء الطلب                                               */
/* ------------------------------------------------------------------ */
/** خيارات الدفع المتاحة لمشروع معين بمبلغ معين (تعرضها خطوة الملخص) */
export function paymentOptions(ctx, projectId, totalHalalas) {
  const branch = branchOfProject(projectId);
  const w = ledgerSum(ctx.companyId, branch) - reserved(ctx.companyId, 'wallet', branch);
  const cv = creditView({ ...ctx, scopeBranchId: null });
  const cap = branch ? cv.branches.find((b) => b.branch_id === branch) : null;
  const creditAvail = cv.status !== 'active' ? 0 : Math.min(cv.available_halalas, cap && cap.available_halalas != null ? cap.available_halalas : cv.available_halalas);
  const auth = activeAuthorization(ctx.companyId, branch, null);
  return {
    branch_id: branch, branch_name: branch ? q.get('SELECT name FROM branches WHERE id = ?', branch).name : 'المحفظة الرئيسية',
    wallet: { available_halalas: w, enough: totalHalalas == null || w >= totalHalalas },
    credit: { enabled: cv.status === 'active', available_halalas: creditAvail, enough: cv.status === 'active' && (totalHalalas == null || creditAvail >= totalHalalas), terms_days: cv.terms_days, booking_by_ops: !!auth },
    invoice: { enabled: true },
  };
}

function activeAuthorization(companyId, branchId, loadingPointId) {
  return q.all("SELECT * FROM aramco_authorizations WHERE company_id = ? AND status = 'approved' AND valid_until >= ?", companyId, now().slice(0, 10))
    .find((a) => (!a.branches || !branchId || a.branches.split(',').includes(branchId)) && (!a.loading_points || !loadingPointId || a.loading_points.split(',').includes(loadingPointId))) || null;
}

/** يُستدعى داخل معاملة إنشاء الطلب: يتحقق من الرصيد/الحد ويحدد مسار حجز أرامكو */
export function onOrderCreated(ctx, orderId, body) {
  const o = q.get('SELECT * FROM orders WHERE id = ?', orderId);
  const method = body.payment_method || 'invoice';
  if (!['wallet', 'credit', 'invoice'].includes(method)) throw new HttpError(400, 'طريقة دفع غير صالحة');
  const branch = branchOfProject(o.project_id);
  const total = JSON.parse(o.price_snapshot_json || '{}').total_halalas || 0;
  if (o.package_id && method !== 'invoice') throw new HttpError(400, 'طلبات الباقة مدفوعة مسبقًا');
  if (method === 'wallet') {
    const avail = ledgerSum(ctx.companyId, branch) - reserved(ctx.companyId, 'wallet', branch);
    if (total > avail) throw new HttpError(409, `رصيد ${branch ? 'محفظة الفرع' : 'المحفظة'} المتاح ${sar(avail)} ر.س أقل من قيمة الطلب ${sar(total)} ر.س`);
  }
  let booking = o.aramco_document_id ? 'not_required' : null;
  if (method === 'credit') {
    const cv = creditView({ ...ctx, scopeBranchId: null });
    if (cv.status !== 'active') throw new HttpError(409, 'لا يوجد حد آجل نشط لشركتك');
    if (total > cv.available_halalas) throw new HttpError(409, `المتاح من الحد الآجل ${sar(cv.available_halalas)} ر.س أقل من قيمة الطلب ${sar(total)} ر.س`);
    const cap = branch && cv.branches.find((b) => b.branch_id === branch);
    if (cap && cap.cap_halalas != null && total > cap.available_halalas) throw new HttpError(409, `المتاح من سقف الفرع ${sar(cap.available_halalas)} ر.س أقل من قيمة الطلب`);
    if (!o.aramco_document_id) booking = activeAuthorization(ctx.companyId, branch, o.loading_point_id) ? 'pending_ops' : 'client_booking';
  }
  q.run('UPDATE orders SET payment_method = ?, payment_branch_id = ?, aramco_booking_status = ?, aramco_booking_mode = ? WHERE id = ?', method, branch, booking, booking === 'pending_ops' ? 'ops' : booking === 'client_booking' ? 'client' : null, o.id);
  if (booking === 'pending_ops') notify('co_fuelapp', 'platform_ops', `حجز أرامكو مطلوب: ${o.number}`, `${ctx.companyName} · ${L(o.quantity_ml).toLocaleString('en')} لتر`, '/admin/bookings', `book:${o.id}`);
}

/** يتحقق قبل إعادة الطرح على ناقل آخر أن الرصيد/الحد ما زال يغطي الطلب */
export function assertStillFunded(ctx, orderId) {
  const o = q.get('SELECT * FROM orders WHERE id = ? AND company_id = ?', orderId, ctx.companyId);
  if (!o || !['wallet', 'credit'].includes(o.payment_method)) return;
  const total = JSON.parse(o.price_snapshot_json || '{}').total_halalas || 0;
  const avail = o.payment_method === 'wallet' ? ledgerSum(ctx.companyId, o.payment_branch_id) - reserved(ctx.companyId, 'wallet', o.payment_branch_id) : creditView({ ...ctx, scopeBranchId: null }).available_halalas;
  if (total > avail) throw new HttpError(409, `${o.payment_method === 'wallet' ? 'رصيد المحفظة' : 'الحد الآجل'} المتاح ${sar(avail)} ر.س لا يغطي الطلب`);
}

/** عند إصدار فاتورة الرحلة: السداد من المحفظة فورًا، أو الاستحقاق حسب أيام الآجل */
export function onInvoiceIssued(invoiceId) {
  const i = q.get('SELECT i.*, o.payment_method, o.payment_branch_id FROM invoices i JOIN orders o ON o.id = i.order_id WHERE i.id = ?', invoiceId);
  if (!i) return;
  if (i.payment_method === 'wallet') {
    entry({ companyId: i.client_id, userId: null }, i.payment_branch_id, 'capture', -i.total_halalas, { type: 'invoice', id: i.id }, `سداد فاتورة ${i.number}`);
    q.run("UPDATE invoices SET paid_halalas = total_halalas, status = 'paid', paid_at = ? WHERE id = ?", now(), i.id);
  } else if (i.payment_method === 'credit') {
    const days = q.get('SELECT terms_days FROM credit_accounts WHERE company_id = ?', i.client_id)?.terms_days || 30;
    q.run('UPDATE invoices SET due_at = ? WHERE id = ?', new Date(new Date(i.issued_at).getTime() + days * 864e5).toISOString(), i.id);
  }
}

/* ------------------------------------------------------------------ */
/* حجز أرامكو                                                            */
/* ------------------------------------------------------------------ */
export function submitAuthorization(ctx, b) {
  if (ctx.scopeBranchId) throw new HttpError(403, 'التفويض لمدير الحساب');
  if (!String(b.aramco_customer_no || '').trim() || !String(b.authorized_name || '').trim()) throw new HttpError(400, 'أدخل رقم العميل لدى أرامكو واسم المفوِّض');
  if (!b.valid_until || b.valid_until < now().slice(0, 10)) throw new HttpError(400, 'حدد تاريخ انتهاء مستقبلي للتفويض');
  const id = uid('aza_');
  q.run('INSERT INTO aramco_authorizations(id,company_id,aramco_customer_no,authorized_name,letter_file_id,branches,loading_points,valid_until,submitted_by) VALUES (?,?,?,?,?,?,?,?,?)',
    id, ctx.companyId, b.aramco_customer_no.trim(), b.authorized_name.trim(), b.letter_file_id || null, (b.branches || []).join(',') || null, (b.loading_points || []).join(',') || null, b.valid_until, ctx.userId);
  audit(ctx, 'aramco.auth.submit', 'aramco_authorization', id, { customer_no: b.aramco_customer_no });
  notify('co_fuelapp', 'platform_admin', `تفويض حجز أرامكو بانتظار المراجعة`, ctx.companyName, '/admin/bookings', `aza:${id}`);
  return { id };
}

export function reviewAuthorization(ctx, id, approve, note) {
  const a = q.get("SELECT * FROM aramco_authorizations WHERE id = ? AND status = 'pending'", id);
  if (!a) throw new HttpError(404, 'التفويض غير موجود أو تمت مراجعته');
  q.run('UPDATE aramco_authorizations SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ? WHERE id = ?', approve ? 'approved' : 'rejected', ctx.userId, now(), note || null, a.id);
  audit(ctx, approve ? 'aramco.auth.approve' : 'aramco.auth.reject', 'aramco_authorization', a.id, { note });
  notify(a.company_id, 'client_admin', approve ? 'اعتُمد تفويض الحجز لدى أرامكو' : 'رُفض تفويض الحجز لدى أرامكو', note || '', '/wallet', `aza-d:${a.id}`);
  return { ok: true };
}

export function authorizations(companyId) {
  return q.all('SELECT a.*, c.name_ar company_name, u.name reviewed_by_name FROM aramco_authorizations a JOIN companies c ON c.id = a.company_id LEFT JOIN users u ON u.id = a.reviewed_by WHERE ' + (companyId ? 'a.company_id = ?' : '1=1') + ' ORDER BY a.created_at DESC', ...(companyId ? [companyId] : []))
    .map((a) => ({ ...a, expired: a.valid_until < now().slice(0, 10) }));
}

/** طابور حجوزات أرامكو لفريق العمليات */
export function bookingQueue(status) {
  const st = status || 'pending_ops';
  return q.all(`SELECT o.id, o.number, o.product, o.quantity_ml, o.requested_date, o.aramco_booking_status, o.aramco_booking_mode, o.aramco_booking_ref, o.aramco_booked_at, o.aramco_booking_note, o.created_at,
      c.name_ar client_name, c.id client_id, lp.name loading_point_name, lp.code loading_point_code, b.name branch_name, (SELECT id FROM trips WHERE order_id = o.id LIMIT 1) trip_id,
      (SELECT aramco_customer_no FROM aramco_authorizations a WHERE a.company_id = o.company_id AND a.status = 'approved' ORDER BY a.created_at DESC LIMIT 1) aramco_customer_no
    FROM orders o JOIN companies c ON c.id = o.company_id JOIN loading_points lp ON lp.id = o.loading_point_id LEFT JOIN branches b ON b.id = o.payment_branch_id
    WHERE o.aramco_booking_status ${st === 'all' ? 'IS NOT NULL' : '= ?'} AND o.status NOT IN ('cancelled','rejected') ORDER BY o.requested_date, o.created_at`, ...(st === 'all' ? [] : [st]))
    .map((x) => ({ ...x, booking_ar: BOOKING_AR[x.aramco_booking_status] }));
}

/** تسجيل مرجع الحجز: من فريق العمليات (بتفويض) أو من العميل نفسه */
export function recordBooking(ctx, orderId, b) {
  return tx(() => {
    const o = q.get('SELECT * FROM orders WHERE id = ?', orderId);
    const isOps = ctx.can('platform.manage');
    const isClient = o && o.company_id === ctx.companyId && ctx.can('order.create');
    if (!o || (!isOps && !isClient)) throw new HttpError(404, 'الطلب غير موجود');
    if (!['pending_ops', 'client_booking'].includes(o.aramco_booking_status)) throw new HttpError(409, 'الطلب لا يحتاج حجزًا أو محجوز مسبقًا');
    if (isClient && !isOps && o.aramco_booking_status !== 'client_booking') throw new HttpError(409, 'فريق العمليات يتولى حجز هذا الطلب');
    if (b.failed) {
      if (!isOps) throw new HttpError(403, 'غير مصرح');
      if (!String(b.note || '').trim()) throw new HttpError(400, 'اكتب سبب تعذّر الحجز');
      q.run("UPDATE orders SET aramco_booking_status = 'client_booking', aramco_booking_mode = 'client', aramco_booking_note = ? WHERE id = ?", b.note, o.id);
      audit(ctx, 'aramco.booking.failed', 'order', o.id, { note: b.note });
      notify(o.company_id, 'procurement', `تعذّر حجز أرامكو بالنيابة للطلب ${o.number}`, `${b.note} — احجز من حسابك وارفع المرجع`, '/trips/' + q.get('SELECT id FROM trips WHERE order_id = ? LIMIT 1', o.id)?.id, `book-f:${o.id}`);
      return { ok: true, status: 'client_booking' };
    }
    const ref = String(b.ref || '').trim();
    if (ref.length < 4) throw new HttpError(400, 'أدخل مرجع الحجز لدى أرامكو');
    if (q.get('SELECT 1 FROM orders WHERE aramco_booking_ref = ? AND id <> ?', ref, o.id)) throw new HttpError(409, 'هذا المرجع مستخدم في طلب آخر');
    q.run("UPDATE orders SET aramco_booking_status = 'booked', aramco_booking_ref = ?, aramco_booked_by = ?, aramco_booked_at = ?, aramco_booking_note = ? WHERE id = ?", ref, ctx.userId, now(), b.note || o.aramco_booking_note, o.id);
    audit(ctx, 'aramco.booking.record', 'order', o.id, { ref, by: isOps ? 'ops' : 'client' });
    const trip = q.get('SELECT id, carrier_id, accepted_at FROM trips WHERE order_id = ? LIMIT 1', o.id);
    notify(o.company_id, 'procurement', `حُجز الطلب ${o.number} لدى أرامكو`, `المرجع ${ref}`, '/trips/' + trip?.id, `book-ok:${o.id}`);
    if (trip?.accepted_at) notify(trip.carrier_id, 'dispatcher', `جاهز للتحميل: ${o.number}`, `مرجع أرامكو ${ref}`, '/trips/' + trip.id, `book-ok-c:${o.id}`);
    return { ok: true, status: 'booked' };
  });
}

/** منع بدء التحميل قبل الحجز لدى أرامكو */
export function assertBookedForLoading(orderId) {
  const o = q.get('SELECT aramco_booking_status FROM orders WHERE id = ?', orderId);
  if (o && ['pending_ops', 'client_booking'].includes(o.aramco_booking_status)) throw new HttpError(409, 'الطلب لم يُحجز لدى أرامكو بعد — لا يمكن بدء التوجه للتحميل');
}

/** نقاط التحميل المؤهلة لحساب العميل (لخريطة الطلب) */
export function loadingMap(ctx) {
  const elig = Object.fromEntries(q.all('SELECT * FROM client_loading_points WHERE client_id = ?', ctx.companyId).map((x) => [x.loading_point_id, x]));
  const anyElig = Object.keys(elig).length > 0;
  return q.all('SELECT * FROM loading_points ORDER BY name').map((p) => {
    const e = elig[p.id];
    const all = (p.products || 'diesel,gasoline91,gasoline95').split(',');
    return { id: p.id, code: p.code, name: p.name, city: p.city, lat: p.lat, lng: p.lng, kind: p.kind || 'توزيع', hours: p.hours || '24 ساعة',
      products: all, eligible: anyElig ? !!e : true, eligible_products: e ? e.products.split(',') : anyElig ? [] : all, aramco_customer_no: e?.aramco_customer_no || null };
  });
}

/* ------------------------------------------------------------------ */
/* التقرير الموحد: الطلبات، الرحلات، الحجوزات، حركات المحافظ، الاستحقاقات   */
/* ------------------------------------------------------------------ */
export function unifiedReport(ctx, f = {}) {
  const from = f.from ? new Date(f.from + 'T00:00:00+03:00').toISOString() : '0000';
  const to = f.to ? new Date(f.to + 'T23:59:59.999+03:00').toISOString() : '9999';
  const branch = ctx.scopeBranchId || f.branch_id || null;
  if (ctx.scopeBranchId && f.branch_id && f.branch_id !== ctx.scopeBranchId) throw new HttpError(403, 'الفرع خارج نطاقك');
  const ow = ['o.company_id = ?', 'o.created_at BETWEEN ? AND ?']; const op = [ctx.companyId, from, to];
  if (branch) { ow.push('p.branch_id = ?'); op.push(branch); }
  if (f.project_id) { if (!ctx.inScope(f.project_id)) throw new HttpError(403, 'المشروع خارج نطاقك'); ow.push('o.project_id = ?'); op.push(f.project_id); }
  if (ctx.scopeProjects) { ow.push(ctx.scopeProjects.length ? `o.project_id IN (${ctx.scopeProjects.map(() => '?').join(',')})` : '1 = 0'); op.push(...ctx.scopeProjects); }
  const W = ow.join(' AND ');
  const ST = { pending_carrier: 'بانتظار الناقل', accepted: 'مقبول', in_progress: 'قيد التنفيذ', completed: 'مكتمل', cancelled: 'ملغى', rejected: 'مرفوض' };
  const showPrice = ctx.can('price.view') || ctx.can('finance.view');
  const orders = q.all(`SELECT o.*, p.code project_code, b.name branch_name, ca.name_ar carrier_name, lp.name loading_point_name, ad.doc_number, u.name created_by_name, po.po_ref
      FROM orders o LEFT JOIN projects p ON p.id = o.project_id LEFT JOIN branches b ON b.id = p.branch_id LEFT JOIN companies ca ON ca.id = o.carrier_id
      JOIN loading_points lp ON lp.id = o.loading_point_id LEFT JOIN aramco_documents ad ON ad.id = o.aramco_document_id LEFT JOIN users u ON u.id = o.created_by LEFT JOIN purchase_orders po ON po.id = o.po_id
    WHERE ${W} ORDER BY o.created_at DESC`, ...op).map((o) => ({ ...o, status_ar: ST[o.status], payment_ar: PAYMENT_AR[o.payment_method || 'invoice'], booking_ar: BOOKING_AR[o.aramco_booking_status] || (o.doc_number ? 'المستند مرفق' : '—'),
      total_halalas: showPrice ? JSON.parse(o.price_snapshot_json || '{}').total_halalas ?? null : null, transport_halalas: showPrice ? o.transport_halalas : null }));
  const trips = q.all(`SELECT t.number, t.status, t.planned_start, t.delivered_at, o.number order_number, p.code project_code, b.name branch_name, ca.name_ar carrier_name, v.plate, d.name driver_name,
      (SELECT COALESCE(SUM(requested_ml),0) FROM trip_stops WHERE trip_id = t.id) requested_ml, (SELECT SUM(delivered_ml) FROM trip_stops WHERE trip_id = t.id) delivered_ml,
      (SELECT GROUP_CONCAT(COALESCE(receiver_ack,'بانتظار'), '، ') FROM trip_stops WHERE trip_id = t.id) receiver_ack
    FROM trips t JOIN orders o ON o.id = t.order_id LEFT JOIN projects p ON p.id = o.project_id LEFT JOIN branches b ON b.id = p.branch_id JOIN companies ca ON ca.id = t.carrier_id
      LEFT JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN drivers d ON d.id = t.driver_id WHERE ${W} ORDER BY t.planned_start DESC`, ...op)
    .map((t) => ({ ...t, status_ar: ({ awaiting_acceptance: 'بانتظار القبول', awaiting_assignment: 'بانتظار الإسناد', assigned: 'مسندة', to_loading: 'للتحميل', at_loading: 'عند التحميل', loaded: 'محملة', to_delivery: 'للتسليم', at_site: 'في الموقع', delivered: 'مسلّمة', under_review: 'مراجعة', closed: 'مغلقة', cancelled: 'ملغاة', rejected: 'مرفوضة', on_hold: 'متوقفة' })[t.status],
      receiver_ack: (t.receiver_ack || '').replace(/confirmed/g, 'أكد').replace(/disputed/g, 'اعترض') }));
  const bookings = orders.filter((o) => o.aramco_booking_status || o.doc_number).map((o) => ({ number: o.number, created_at: o.created_at, branch_name: o.branch_name, project_code: o.project_code, loading_point_name: o.loading_point_name, product: o.product, quantity_ml: o.quantity_ml,
    booking_ar: o.booking_ar, by_ar: o.aramco_booking_mode === 'ops' ? 'فريق العمليات' : o.aramco_booking_mode === 'client' ? 'العميل' : o.doc_number ? 'العميل (مستند)' : '—', ref: o.aramco_booking_ref || o.doc_number || '', booked_at: o.aramco_booked_at }));
  const canMoney = ctx.can('finance.view') || ctx.can('wallet.manage');
  const lw = ['l.company_id = ?', 'l.created_at BETWEEN ? AND ?']; const lp = [ctx.companyId, from, to];
  if (branch) { lw.push('l.branch_id = ?'); lp.push(branch); }
  const ledger = canMoney ? q.all(`SELECT l.*, COALESCE(b.name, 'المحفظة الرئيسية') wallet_name, u.name by_name FROM wallet_ledger l LEFT JOIN branches b ON b.id = l.branch_id LEFT JOIN users u ON u.id = l.created_by
    WHERE ${lw.join(' AND ')} ORDER BY l.created_at DESC`, ...lp).map((l) => ({ ...l, kind_ar: KIND_AR[l.kind] || l.kind })) : [];
  const dues = canMoney ? q.all(`SELECT i.number, i.issued_at, i.due_at, i.total_halalas, i.paid_halalas, i.total_halalas - i.paid_halalas outstanding_halalas, i.status, o.number order_number, o.payment_method, p.code project_code, b.name branch_name, ca.name_ar carrier_name
      FROM invoices i JOIN orders o ON o.id = i.order_id LEFT JOIN projects p ON p.id = o.project_id LEFT JOIN branches b ON b.id = p.branch_id JOIN companies ca ON ca.id = i.carrier_id
    WHERE ${W.replace('o.created_at BETWEEN', 'i.issued_at BETWEEN')} ORDER BY i.due_at`, ...op).map((i) => ({ ...i, payment_ar: PAYMENT_AR[i.payment_method || 'invoice'], status_ar: i.status === 'paid' ? 'مسددة' : i.due_at < now() ? 'متأخرة' : 'مستحقة' })) : [];
  const sum = (a, k) => a.reduce((s, x) => s + (x[k] || 0), 0);
  return { filters: { from: f.from || null, to: f.to || null, branch_id: branch, project_id: f.project_id || null }, can_money: canMoney, show_price: showPrice,
    summary: { orders: orders.length, ordered_ml: sum(orders, 'quantity_ml'), trips: trips.length, delivered_ml: sum(trips, 'delivered_ml'), bookings: bookings.length, pending_bookings: bookings.filter((b) => b.booking_ar.startsWith('بانتظار')).length,
      ledger_in_halalas: ledger.filter((l) => l.amount_halalas > 0).reduce((a, l) => a + l.amount_halalas, 0), ledger_out_halalas: -ledger.filter((l) => l.amount_halalas < 0).reduce((a, l) => a + l.amount_halalas, 0),
      dues_total_halalas: sum(dues, 'total_halalas'), dues_outstanding_halalas: sum(dues, 'outstanding_halalas') },
    orders, trips, bookings, ledger, dues };
}

export function pendingTopups() {
  return q.all("SELECT t.*, c.name_ar company_name, u.name requested_by_name, a.bank_name FROM wallet_topups t JOIN companies c ON c.id = t.company_id LEFT JOIN users u ON u.id = t.requested_by LEFT JOIN platform_bank_accounts a ON a.id = t.bank_account_id ORDER BY t.status = 'pending' DESC, t.created_at DESC LIMIT 50")
    .map((t) => ({ ...t, receipt_path: undefined, has_receipt: !!t.receipt_path }));
}
export function creditAccounts(ctx) {
  return q.all("SELECT id, name_ar FROM companies WHERE type = 'client' AND status = 'approved' ORDER BY name_ar").map((c) => { const v = creditView({ ...ctx, companyId: c.id, scopeBranchId: null }, c.id); return { company_id: c.id, name: c.name_ar, ...v, branches: undefined, account: undefined }; });
}
