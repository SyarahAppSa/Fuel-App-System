import { requireAuth, requireCap } from '../auth.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HttpError, UPLOAD_DIR } from '../db.js';
import * as Team from '../services/team.js';
import * as Pay from '../services/payments.js';
import { sniffUpload } from '../services/documents.js';
import { h, C, CK, sendXlsx, upload } from './_http.js';

/** إيصال التحويل البنكي (صورة أو PDF) */
function saveReceipt(file) {
  if (!file) return null;
  // النوع من محتوى الملف (التوقيع) والامتداد مشتق منه — لا من نوع العميل أو اسم الملف
  const t = sniffUpload(file.buffer);
  if (!t) throw new HttpError(400, 'الإيصال صورة أو PDF');
  const dir = path.join(UPLOAD_DIR, 'topups'); fs.mkdirSync(dir, { recursive: true });
  const name = crypto.randomBytes(12).toString('hex') + t.ext;
  fs.writeFileSync(path.join(dir, name), file.buffer);
  return { path: 'topups/' + name, name: Buffer.from(file.originalname || 'إيصال', 'latin1').toString('utf8').slice(0, 120), type: t.mime };
}

const TM = [requireAuth, (req, _r, n) => (['client', 'carrier'].includes(req.ctx.companyType) ? n() : n(new HttpError(403, 'غير مصرح'))), requireCap('team.manage')];

/** المستخدمون والصلاحيات، المحفظة والآجل، حجز أرامكو، والتقرير الموحد */
export default function register(api) {
  // الفريق
  api.get('/team', ...TM, h((req) => Team.listTeam(req.ctx)));
  api.post('/team/invite', ...TM, h((req) => Team.invite(req.ctx, req.body)));
  api.post('/team/invites/:id/revoke', ...TM, h((req) => Team.revokeInvite(req.ctx, req.params.id)));
  api.put('/team/:id', ...TM, h((req) => Team.updateMember(req.ctx, req.params.id, req.body)));
  api.post('/team/:id/:action(suspend|reactivate)', ...TM, h((req) => Team.setSuspended(req.ctx, req.params.id, req.params.action === 'suspend', req.body?.reason)));
  api.get('/public/invite/:token', h((req) => Team.inviteInfo(req.params.token)));
  api.post('/public/invite/:token/accept', h((req) => Team.acceptInvite(req.params.token, req.body || {})));

  // المحفظة والآجل (العميل)
  api.get('/wallet', ...C, requireCap('wallet.manage', 'finance.view', 'order.create'), h((req) => ({ wallet: Pay.walletView(req.ctx), credit: Pay.creditView(req.ctx), authorizations: Pay.authorizations(req.ctx.companyId) })));
  // شحن المحفظة: حسابات هجوم البنكية + طلب الشحن بمرجع التحويل والإيصال
  api.get('/wallet/bank-accounts', ...C, requireCap('wallet.manage', 'finance.view'), h(() => Pay.bankAccounts().map(({ id, bank_name, beneficiary, iban, iban_fmt, account_no, swift, demo, note }) => ({ id, bank_name, beneficiary, iban, iban_fmt, account_no, swift, demo, note: demo ? 'حساب تجريبي — للعرض فقط' : null }))));
  api.get('/wallet/topups', ...C, requireCap('wallet.manage', 'finance.view'), h((req) => Pay.myTopups(req.ctx)));
  api.post('/wallet/topups', ...C, requireCap('wallet.manage'), upload.single('receipt'), h((req) => Pay.requestTopup(req.ctx, req.body, saveReceipt(req.file))));
  api.get('/topups/:id/receipt', requireAuth, h((req, res) => { const t = Pay.topupReceipt(req.ctx, req.params.id); res.setHeader('Content-Type', t.receipt_type); res.setHeader('Content-Disposition', `inline; filename="fuelapp"; filename*=UTF-8''${encodeURIComponent(t.receipt_name || 'receipt')}`); res.setHeader('Cache-Control', 'private, no-store'); res.sendFile(path.join(UPLOAD_DIR, t.receipt_path), { cacheControl: false }); }));
  api.get('/admin/bank-accounts', requireAuth, requireCap('platform.view'), h(() => Pay.bankAccounts(true)));
  api.post('/admin/bank-accounts', requireAuth, requireCap('platform.finance'), h((req) => Pay.saveBankAccount(req.ctx, req.body)));
  api.put('/admin/bank-accounts/:id', requireAuth, requireCap('platform.finance'), h((req) => Pay.saveBankAccount(req.ctx, req.body, req.params.id)));
  api.post('/wallet/allocate', ...C, requireCap('wallet.manage'), h((req) => Pay.allocate(req.ctx, req.body)));
  api.post('/wallet/withdraw', ...C, requireCap('wallet.manage'), h((req) => Pay.withdraw(req.ctx, req.body)));
  api.put('/credit/caps', ...C, requireCap('wallet.manage'), h((req) => Pay.setBranchCaps(req.ctx, req.body.caps)));
  api.get('/payment-options', ...C, requireCap('order.create'), h((req) => Pay.paymentOptions(req.ctx, req.query.project_id || null, req.query.total_halalas ? Number(req.query.total_halalas) : null)));
  api.post('/aramco/authorizations', ...C, requireCap('team.manage'), h((req) => Pay.submitAuthorization(req.ctx, req.body)));
  api.post('/orders/:id/aramco-booking', requireAuth, h((req) => Pay.recordBooking(req.ctx, req.params.id, req.body)));
  api.get('/loading-map', ...C, h((req) => Pay.loadingMap(req.ctx)));

  // التقرير الموحد داخل المنصة
  api.get('/reports/unified', ...C, requireCap('report.view', 'finance.view', 'order.view'), h(async (req, res) => {
    const r = Pay.unifiedReport(req.ctx, req.query);
    if (req.query.format !== 'xlsx') return { ...r, orders: r.orders.slice(0, 200), trips: r.trips.slice(0, 200), ledger: r.ledger.slice(0, 200), dues: r.dues.slice(0, 200) };
    const note = [r.filters.from && `من ${r.filters.from}`, r.filters.to && `إلى ${r.filters.to}`, r.filters.branch_id && 'فرع محدد', r.filters.project_id && 'مشروع محدد'].filter(Boolean).join(' · ') || 'كل الفترات';
    const sheets = [
      { name: 'الملخص', title: `التقرير الموحد — ${req.ctx.companyName}`, note, columns: [['k', 'البند'], ['v', 'القيمة']], rows: [
        { k: 'الطلبات', v: r.summary.orders }, { k: 'الكمية المطلوبة (لتر)', v: r.summary.ordered_ml / 1000 }, { k: 'الرحلات', v: r.summary.trips }, { k: 'الكمية المسلّمة (لتر)', v: r.summary.delivered_ml / 1000 },
        { k: 'حجوزات أرامكو', v: r.summary.bookings }, { k: 'حجوزات بانتظار التنفيذ', v: r.summary.pending_bookings },
        ...(r.can_money ? [{ k: 'وارد المحافظ (ر.س)', v: r.summary.ledger_in_halalas / 100 }, { k: 'منصرف المحافظ (ر.س)', v: r.summary.ledger_out_halalas / 100 }, { k: 'إجمالي الاستحقاقات (ر.س)', v: r.summary.dues_total_halalas / 100 }, { k: 'المتبقي (ر.س)', v: r.summary.dues_outstanding_halalas / 100 }] : [])] },
      { name: 'الطلبات', note, title: 'الطلبات', columns: [['number', 'الطلب'], ['created_at', 'التاريخ', 'dt'], ['branch_name', 'الفرع'], ['project_code', 'المشروع'], ['product', 'الوقود', 'prod'], ['quantity_ml', 'الكمية (لتر)', 'l'], ['carrier_name', 'الناقل'], ['loading_point_name', 'نقطة التحميل'], ['po_ref', 'أمر الشراء'], ['payment_ar', 'الدفع'], ['booking_ar', 'حجز أرامكو'], ...(r.show_price ? [['total_halalas', 'الإجمالي (ر.س)', 'sar']] : []), ['status_ar', 'الحالة'], ['created_by_name', 'أنشأه']], rows: r.orders },
      { name: 'الرحلات', note, title: 'الرحلات', columns: [['number', 'الرحلة'], ['order_number', 'الطلب'], ['branch_name', 'الفرع'], ['project_code', 'المشروع'], ['carrier_name', 'الناقل'], ['plate', 'الصهريج'], ['driver_name', 'السائق'], ['planned_start', 'الموعد', 'dt'], ['requested_ml', 'المطلوب (لتر)', 'l'], ['delivered_ml', 'المسلّم (لتر)', 'l'], ['receiver_ack', 'المستلم'], ['delivered_at', 'التسليم', 'dt'], ['status_ar', 'الحالة']], rows: r.trips },
      { name: 'حجوزات أرامكو', note, title: 'حجوزات أرامكو', columns: [['number', 'الطلب'], ['created_at', 'التاريخ', 'dt'], ['branch_name', 'الفرع'], ['loading_point_name', 'نقطة التحميل'], ['product', 'الوقود', 'prod'], ['quantity_ml', 'الكمية (لتر)', 'l'], ['booking_ar', 'الحالة'], ['by_ar', 'الحاجز'], ['ref', 'المرجع'], ['booked_at', 'وقت الحجز', 'dt']], rows: r.bookings },
      ...(r.can_money ? [
        { name: 'حركات المحافظ', note, title: 'حركات المحافظ', columns: [['created_at', 'التاريخ', 'dt'], ['wallet_name', 'المحفظة'], ['kind_ar', 'النوع'], ['amount_halalas', 'المبلغ (ر.س)', 'sar'], ['note', 'البيان'], ['by_name', 'بواسطة']], rows: r.ledger },
        { name: 'الاستحقاقات', note, title: 'الاستحقاقات', columns: [['number', 'الفاتورة'], ['order_number', 'الطلب'], ['branch_name', 'الفرع'], ['project_code', 'المشروع'], ['carrier_name', 'الناقل'], ['payment_ar', 'الدفع'], ['issued_at', 'الإصدار', 'dt'], ['due_at', 'الاستحقاق', 'dt'], ['total_halalas', 'الإجمالي', 'sar'], ['paid_halalas', 'المدفوع', 'sar'], ['outstanding_halalas', 'المتبقي', 'sar'], ['status_ar', 'الحالة']], rows: r.dues }] : []),
    ];
    return sendXlsx(res, 'fuelapp-unified', sheets);
  }));

  // إدارة هجوم: الحد الآجل، الشحن، التفويضات، وطابور حجوزات أرامكو
  api.get('/admin/payments', requireAuth, requireCap('platform.view'), h((req) => ({
    topups: Pay.pendingTopups(), credit: Pay.creditAccounts(req.ctx), authorizations: Pay.authorizations(null), bookings: Pay.bookingQueue(req.query.status || 'pending_ops'),
  })));
  api.put('/admin/companies/:id/credit', requireAuth, requireCap('platform.finance'), h((req) => Pay.setCreditAccount(req.ctx, req.params.id, req.body)));
  api.post('/admin/topups/:id/:d(approve|reject)', requireAuth, requireCap('platform.finance'), h((req) => Pay.decideTopup(req.ctx, req.params.id, req.params.d === 'approve', req.body?.note)));
  api.post('/admin/aramco-authorizations/:id/:d(approve|reject)', requireAuth, requireCap('platform.manage', 'platform.admin'), h((req) => Pay.reviewAuthorization(req.ctx, req.params.id, req.params.d === 'approve', req.body?.note)));
}
